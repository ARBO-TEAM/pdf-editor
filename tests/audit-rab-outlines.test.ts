import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import {
  summarizeTakeoffByCategory,
  TAKEOFF_RAB_CATEGORIES,
} from "../src/lib/construction-math";
import {
  evaluateTenderAuditRow,
  formatTenderAuditCsv,
  parsePrecastOcrToCsv,
} from "../src/lib/indonesian-standards";
import {
  auditConfigSchema,
  batchPipelineSchema,
  formFieldConfigSchema,
  parafAllPagesSchema,
} from "../src/lib/schemas";
import { buildTenderPackPdf, type PackSlotGroup } from "../src/lib/tender-pack";

async function onePagePdf(): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  const bytes = await doc.save();
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

describe("evaluateTenderAuditRow", () => {
  test("marks a clean small file as siap", () => {
    const row = evaluateTenderAuditRow(
      {
        name: "a.pdf",
        bytes: 2 * 1024 * 1024,
        pageCount: 5,
        isEncrypted: false,
        hasAuthorOrCreator: false,
        sampleTextChars: 400,
      },
      10,
    );
    expect(row.status).toBe("siap");
    expect(row.issues).toHaveLength(0);
  });

  test("flags size, encryption, scan, and metadata issues", () => {
    const row = evaluateTenderAuditRow(
      {
        name: "b.pdf",
        bytes: 12 * 1024 * 1024,
        pageCount: 3,
        isEncrypted: false,
        hasAuthorOrCreator: true,
        sampleTextChars: 0,
      },
      10,
    );
    expect(row.status).toBe("perhatian");
    expect(row.lpsePass).toBe(false);
    expect(row.needsOcr).toBe(true);
    expect(row.issues.length).toBe(3);

    const locked = evaluateTenderAuditRow(
      {
        name: "c.pdf",
        bytes: 1024,
        pageCount: 0,
        isEncrypted: true,
        hasAuthorOrCreator: false,
        sampleTextChars: 0,
      },
      20,
    );
    expect(locked.issues).toContain("File masih terkunci kata sandi");
  });

  test("formats RFC-4180 audit CSV", () => {
    const row = evaluateTenderAuditRow(
      {
        name: 'x, "y".pdf',
        bytes: 1024,
        pageCount: 1,
        isEncrypted: false,
        hasAuthorOrCreator: false,
        sampleTextChars: 100,
      },
      10,
    );
    const csv = formatTenderAuditCsv([row], 10);
    const lines = csv.split("\n");
    expect(lines[0]).toContain("Status Audit");
    expect(lines[1]).toContain('"x, ""y"".pdf"');
    expect(lines[1]).toContain("Siap Unggah");
  });
});

describe("parsePrecastOcrToCsv rab", () => {
  test("extracts volume and unit rows", () => {
    const { rowCount, csv } = parsePrecastOcrToCsv(
      "1 Galian tanah pondasi 24,50 m3\n2 Pasang panel dinding precast 120 m2\nCatatan umum",
      "rab",
    );
    expect(rowCount).toBe(2);
    const lines = csv.split("\n");
    expect(lines[0]).toBe("Baris,Uraian Pekerjaan,Volume,Satuan,Catatan");
    expect(lines[1]).toContain("24.50,m3");
    expect(lines[2]).toContain("120,m2");
  });
});

describe("summarizeTakeoffByCategory", () => {
  test("groups by category with Umum fallback", () => {
    expect(TAKEOFF_RAB_CATEGORIES).toContain("Pondasi");
    const rows = summarizeTakeoffByCategory([
      {
        id: "1",
        page: 1,
        kind: "area",
        label: "a",
        pieceMark: "P1",
        areaSqM: 10,
        volumeM3: 2,
        category: "Pondasi",
      },
      {
        id: "2",
        page: 1,
        kind: "count",
        label: "b",
        pieceMark: "W-1",
        count: 4,
      },
      {
        id: "3",
        page: 1,
        kind: "area",
        label: "c",
        pieceMark: "P2",
        areaSqM: 5,
        volumeM3: 1,
        category: "Pondasi",
      },
    ]);
    const pondasi = rows.find((r) => r.category === "Pondasi");
    expect(pondasi?.areaSqM).toBe(15);
    expect(pondasi?.volumeM3).toBe(3);
    expect(rows.find((r) => r.category === "Umum")?.count).toBe(4);
  });
});

describe("new schemas", () => {
  test("validate audit, batch, form field, and paraf configs", () => {
    expect(auditConfigSchema.safeParse({ limitMb: 10 }).success).toBe(true);
    expect(auditConfigSchema.safeParse({ limitMb: 15 }).success).toBe(false);
    expect(
      batchPipelineSchema.safeParse({
        enableCompress: true,
        compressLevel: "medium",
        limitMb: 10,
        enableWatermark: false,
        watermarkText: "",
        enableHeaderFooter: false,
        headerRight: "",
        enableFlatten: false,
        enableProtect: false,
        userPassword: "",
      }).success,
    ).toBe(true);
    expect(
      formFieldConfigSchema.safeParse({
        fieldName: "",
        fieldType: "text",
        optionsText: "",
        fontSize: 12,
      }).success,
    ).toBe(false);
    expect(
      parafAllPagesSchema.safeParse({
        mode: "all",
        rangeText: "",
        position: "bottom-right",
        widthPt: 60,
        marginPt: 24,
        addMeteraiGuide: true,
      }).success,
    ).toBe(true);
  });
});

describe("buildTenderPackPdf outlines", () => {
  test("writes native outlines by default", async () => {
    const slotGroups: PackSlotGroup[] = [
      {
        slot: {
          id: "admin",
          code: "01-ADM",
          label: "Administrasi",
          description: "x",
        },
        items: [{ name: "a.pdf", buffer: await onePagePdf(), pageCount: 1 }],
      },
    ];
    const result = await buildTenderPackPdf(slotGroups, {
      packType: "lpse",
      batesPrefix: "LELANG",
      batesStart: 1,
      addToc: true,
      addDividers: true,
      addPageNumbers: true,
      lpseLimitMb: 10,
    });
    const doc = await PDFDocument.load(result.bytes);
    const outlines = doc.catalog.get(
      (await import("pdf-lib")).PDFName.of("Outlines"),
    );
    expect(outlines).toBeDefined();
  });
});
