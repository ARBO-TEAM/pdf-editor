import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import {
  buildThesisAuditCsv,
  buildThesisAuditPdf,
  DEFAULT_THESIS_AUDIT_CONFIG,
  evaluateThesisAudit,
  type ThesisAuditInput,
  thesisAuditConfigSchema,
} from "../src/lib/thesis-audit";

const A4_PT = { width: 595.28, height: 841.89 };
const A4_LANDSCAPE_PT = { width: 841.89, height: 595.28 };
const LETTER_PT = { width: 612, height: 792 };
const RICH_TEXT =
  "Penelitian ini menganalisis pengaruh penambahan abu terbang terhadap kuat tekan beton pracetak mutu tinggi pada umur tujuh dan dua puluh delapan hari.";

function baseInput(
  overrides: Partial<ThesisAuditInput> = {},
): ThesisAuditInput {
  return {
    filename: "skripsi-raka.pdf",
    fileSizeBytes: 1_200_000,
    encrypted: false,
    pageSizesPt: [A4_PT, A4_PT],
    pageTexts: [RICH_TEXT, RICH_TEXT],
    metadata: {},
    ...overrides,
  };
}

describe("thesisAuditConfigSchema", () => {
  test("validates defaults and rejects non-positive values", () => {
    expect(
      thesisAuditConfigSchema.safeParse(DEFAULT_THESIS_AUDIT_CONFIG).success,
    ).toBe(true);
    expect(
      thesisAuditConfigSchema.safeParse({
        maxFileSizeMb: 0,
        minWordsPerPage: 15,
      }).success,
    ).toBe(false);
    expect(
      thesisAuditConfigSchema.safeParse({
        maxFileSizeMb: 5,
        minWordsPerPage: 0,
      }).success,
    ).toBe(false);
  });
});

describe("evaluateThesisAudit", () => {
  test("marks compliant A4 document as readyForUpload with all checks passing", () => {
    const report = evaluateThesisAudit(baseInput());
    expect(report.readyForUpload).toBe(true);
    expect(report.pageCount).toBe(2);
    expect(report.a4CompliantPages).toBe(2);
    expect(report.nonA4Pages).toEqual([]);
    expect(report.blankPages).toEqual([]);
    expect(report.lowTextPages).toEqual([]);
    expect(report.hasDirtyMetadata).toBe(false);
    expect(report.checks.every((c) => c.status === "pass")).toBe(true);
  });

  test("fails oversized files and encrypted PDFs", () => {
    const oversized = evaluateThesisAudit(
      baseInput({ fileSizeBytes: 6 * 1024 * 1024 }),
      { maxFileSizeMb: 5, minWordsPerPage: 15 },
    );
    expect(oversized.readyForUpload).toBe(false);
    expect(oversized.checks.find((c) => c.id === "file-size")?.status).toBe(
      "fail",
    );

    const encrypted = evaluateThesisAudit(baseInput({ encrypted: true }));
    expect(encrypted.readyForUpload).toBe(false);
    expect(encrypted.pageCount).toBe(0);
    expect(encrypted.checks.find((c) => c.id === "encryption")?.status).toBe(
      "fail",
    );
  });

  test("accepts A4 portrait/landscape within ±4mm tolerance and flags non-A4 pages", () => {
    const report = evaluateThesisAudit(
      baseInput({
        pageSizesPt: [
          { width: 595.28 + 8, height: 841.89 - 8 },
          A4_LANDSCAPE_PT,
          LETTER_PT,
        ],
        pageTexts: [RICH_TEXT, RICH_TEXT, RICH_TEXT],
      }),
    );
    expect(report.a4CompliantPages).toBe(2);
    expect(report.nonA4Pages).toEqual([3]);
    expect(report.checks.find((c) => c.id === "page-size")?.status).toBe(
      "warn",
    );
  });

  test("detects blank pages and low-text pages using minWordsPerPage", () => {
    const report = evaluateThesisAudit(
      baseInput({
        pageSizesPt: [A4_PT, A4_PT, A4_PT],
        pageTexts: [RICH_TEXT, "   \n  ", "BAB I PENDAHULUAN"],
      }),
      { maxFileSizeMb: 5, minWordsPerPage: 10 },
    );
    expect(report.blankPages).toEqual([2]);
    expect(report.lowTextPages).toEqual([3]);
    expect(report.checks.find((c) => c.id === "blank-pages")?.status).toBe(
      "warn",
    );
    expect(report.checks.find((c) => c.id === "low-text-pages")?.status).toBe(
      "warn",
    );
    expect(report.readyForUpload).toBe(true);
  });

  test("flags leftover Creator and Producer metadata", () => {
    const report = evaluateThesisAudit(
      baseInput({
        metadata: {
          title: "Skripsi Final",
          creator: "Microsoft Word",
          producer: "pdf-lib (https://github.com/Hopding/pdf-lib)",
        },
      }),
    );
    expect(report.hasDirtyMetadata).toBe(true);
    expect(report.metadataFields.length).toBe(3);
    expect(report.checks.find((c) => c.id === "metadata")?.status).toBe("warn");
  });
});

describe("exports", () => {
  test("buildThesisAuditCsv emits UTF-8 BOM and RFC-4180 escaped cells", () => {
    const report = evaluateThesisAudit(
      baseInput({
        filename: 'skripsi, "revisi 1".pdf',
        pageTexts: [RICH_TEXT, ""],
      }),
    );
    const csv = buildThesisAuditCsv(report);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"skripsi, ""revisi 1"".pdf"');
    expect(csv).toContain("[LOLOS]");
    expect(csv).toContain("[PERINGATAN]");
    expect(csv).toContain("Kosong");
  });

  test("buildThesisAuditPdf generates valid A4 PDF and paginates long reports", async () => {
    const pageCount = 60;
    const report = evaluateThesisAudit(
      baseInput({
        pageSizesPt: Array.from({ length: pageCount }, () => A4_PT),
        pageTexts: Array.from({ length: pageCount }, (_, i) =>
          i === 4 ? "" : RICH_TEXT,
        ),
        metadata: { creator: "pdf-lib" },
      }),
    );

    const built = await buildThesisAuditPdf(report);
    expect(built.pageCount).toBeGreaterThan(1);
    const loaded = await PDFDocument.load(built.bytes);
    expect(loaded.getPageCount()).toBe(built.pageCount);
    const { width, height } = loaded.getPage(0).getSize();
    expect(Math.round(width)).toBe(595);
    expect(Math.round(height)).toBe(842);
  });
});
