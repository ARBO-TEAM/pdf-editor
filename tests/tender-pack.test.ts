import { describe, expect, test } from "bun:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  INDONESIAN_TENDER_PACK_SLOTS,
  parseTitleBlockText,
} from "../src/lib/indonesian-standards";
import type { NormalizedTextItem } from "../src/lib/pdf-worker";
import {
  buildTenderPackPdf,
  buildTitleBlockZipEntries,
  extractRegionText,
  splitPdfByMaxBytes,
} from "../src/lib/tender-pack";

async function makeSamplePdfBuffer(
  labels: string[],
  padBytes = 0,
): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const label of labels) {
    const page = doc.addPage([595, 842]);
    page.drawText(label, { x: 48, y: 760, size: 16, font });
    if (padBytes > 0) {
      const filler = "X".repeat(padBytes);
      page.drawText(filler, { x: 48, y: 720, size: 1, font });
    }
  }
  const bytes = await doc.save();
  return new Uint8Array(bytes).buffer;
}

async function readPagesText(bytes: Uint8Array): Promise<string[]> {
  const proxy = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    verbosity: 0,
  }).promise;
  try {
    const pages: string[] = [];
    for (let i = 1; i <= proxy.numPages; i++) {
      const page = await proxy.getPage(i);
      const content = await page.getTextContent();
      pages.push(
        content.items.map((item) => ("str" in item ? item.str : "")).join(" "),
      );
    }
    return pages;
  } finally {
    await proxy.cleanup();
  }
}

describe("buildTenderPackPdf", () => {
  test("assembles TOC, section dividers, page numbers, and Bates stamps accurately", async () => {
    const adminBuf = await makeSamplePdfBuffer([
      "NIB Perusahaan",
      "Akta Pendirian",
    ]);
    const bqBuf = await makeSamplePdfBuffer(["Rekap RAB"]);

    const adminSlot = INDONESIAN_TENDER_PACK_SLOTS[0]!;
    const bqSlot = INDONESIAN_TENDER_PACK_SLOTS[5]!;

    const result = await buildTenderPackPdf(
      [
        {
          slot: adminSlot,
          items: [{ name: "admin.pdf", buffer: adminBuf, pageCount: 2 }],
        },
        {
          slot: bqSlot,
          items: [{ name: "bq.pdf", buffer: bqBuf, pageCount: 1 }],
        },
      ],
      {
        packType: "lpse",
        batesPrefix: "LELANG",
        batesStart: 10,
        addToc: true,
        addDividers: true,
        addPageNumbers: true,
        lpseLimitMb: 10,
      },
    );

    // 1 TOC + (1 divider + 2 pages) + (1 divider + 1 page) = 6 pages
    expect(result.totalPages).toBe(6);
    expect(result.tocEntries).toEqual([
      {
        code: "01-ADM",
        label: adminSlot.label,
        startPage: 2,
        pageCount: 2,
      },
      {
        code: "06-RAB",
        label: bqSlot.label,
        startPage: 5,
        pageCount: 1,
      },
    ]);

    const loaded = await PDFDocument.load(result.bytes);
    expect(loaded.getPageCount()).toBe(6);

    const texts = await readPagesText(result.bytes);
    expect(texts[0]).toContain("DAFTAR ISI");
    expect(texts[0]).toContain("01-ADM");
    expect(texts[0]).toContain("06-RAB");
    expect(texts[0]).toContain("LELANG-0010");
    expect(texts[0]).toContain("Hal 1 dari 6");

    expect(texts[1]).toContain("BAGIAN 01-ADM");
    expect(texts[1]).toContain("LELANG-0011");

    expect(texts[4]).toContain("BAGIAN 06-RAB");
    expect(texts[5]).toContain("Rekap RAB");
    expect(texts[5]).toContain("LELANG-0015");
    expect(texts[5]).toContain("Hal 6 dari 6");
  });

  test("supports disabling TOC, dividers, and page numbers while keeping Bates", async () => {
    const buf = await makeSamplePdfBuffer(["Surat Penawaran"]);
    const slot = INDONESIAN_TENDER_PACK_SLOTS[1]!;

    const result = await buildTenderPackPdf(
      [{ slot, items: [{ name: "pnw.pdf", buffer: buf, pageCount: 1 }] }],
      {
        packType: "pho",
        batesPrefix: "PHO",
        batesStart: 1,
        addToc: false,
        addDividers: false,
        addPageNumbers: false,
        lpseLimitMb: 20,
      },
    );

    expect(result.totalPages).toBe(1);
    const texts = await readPagesText(result.bytes);
    expect(texts[0]).toContain("Surat Penawaran");
    expect(texts[0]).toContain("PHO-0001");
    expect(texts[0]).not.toContain("Hal 1 dari 1");
  });

  test("throws when all slots are empty", async () => {
    const slot = INDONESIAN_TENDER_PACK_SLOTS[0]!;
    await expect(
      buildTenderPackPdf([{ slot, items: [] }], {
        packType: "lpse",
        batesPrefix: "LELANG",
        batesStart: 1,
        addToc: true,
        addDividers: true,
        addPageNumbers: true,
        lpseLimitMb: 10,
      }),
    ).rejects.toThrow();
  });
});

describe("splitPdfByMaxBytes", () => {
  test("packs contiguous pages up to maxMb and flags oversized single pages", async () => {
    // Each page ~65 KB uncompressed text payload -> with 0.1 MB (~104 KB) limit,
    // 1 page fits (<104 KB), 2 pages exceed (>104 KB), forcing 1-page chunks or multi-page when small.
    const smallBuf = await makeSamplePdfBuffer(["P1", "P2", "P3"]);
    const singleChunk = await splitPdfByMaxBytes(smallBuf, 1);
    expect(singleChunk.oversizedPages).toEqual([]);
    expect(singleChunk.chunks).toHaveLength(1);
    expect(singleChunk.chunks[0]?.startPage).toBe(1);
    expect(singleChunk.chunks[0]?.endPage).toBe(3);

    // Each single-page PDF with Helvetica font is ~900-1100 bytes;
    // at 0.0012 MB (~1258 bytes) 1 page fits while 2 pages exceed, yielding 3 compliant chunks.
    const paddedBuf = await makeSamplePdfBuffer(
      ["Halaman A", "Halaman B", "Halaman C"],
      400,
    );
    const multiChunk = await splitPdfByMaxBytes(paddedBuf, 0.0012);
    expect(multiChunk.chunks.length).toBeGreaterThanOrEqual(2);
    expect(multiChunk.oversizedPages).toEqual([]);

    // At 0.0005 MB (~524 bytes), even a single page exceeds the limit.
    const oversizedResult = await splitPdfByMaxBytes(paddedBuf, 0.0005);
    expect(oversizedResult.chunks).toHaveLength(3);
    expect(oversizedResult.oversizedPages).toEqual([1, 2, 3]);
    expect(oversizedResult.chunks.every((c) => c.oversizedSinglePage)).toBe(
      true,
    );
  });
});

describe("extractRegionText and buildTitleBlockZipEntries", () => {
  test("filters normalized text items inside title block box in reading order", () => {
    const items: NormalizedTextItem[] = [
      { str: "DENAH UTAMA LANTAI 1", x: 0.1, y: 0.1, w: 0.3, h: 0.03 },
      { str: "NO. GAMBAR:", x: 0.58, y: 0.76, w: 0.1, h: 0.02 },
      { str: "PC-W101", x: 0.7, y: 0.76, w: 0.1, h: 0.02 },
      { str: "REV: R2", x: 0.58, y: 0.82, w: 0.08, h: 0.02 },
      { str: "PIECE MARK: W-101", x: 0.58, y: 0.88, w: 0.15, h: 0.02 },
    ];

    const joined = extractRegionText(items, {
      nx: 0.55,
      ny: 0.72,
      nw: 0.45,
      nh: 0.28,
    });
    expect(joined).toBe("NO. GAMBAR: PC-W101\nREV: R2\nPIECE MARK: W-101");

    const parsed = parseTitleBlockText(joined, 1);
    expect(parsed.drawingNo).toBe("PC-W101");
    expect(parsed.revision).toBe("R2");
    expect(parsed.pieceMark).toBe("W-101");
  });

  test("builds 1-page PDFs per title block entry and deduplicates colliding filenames", async () => {
    const buf = await makeSamplePdfBuffer(["Sheet 1", "Sheet 2"]);
    const entries = await buildTitleBlockZipEntries(buf, [
      {
        page: 1,
        drawingNo: "PC-W101",
        revision: "R0",
        pieceMark: "W-101",
        title: "Panel 1",
      },
      {
        page: 2,
        drawingNo: "PC-W101",
        revision: "R0",
        pieceMark: "W-102",
        title: "Panel 2",
      },
    ]);

    expect(Object.keys(entries)).toEqual([
      "PC-W101_R0.pdf",
      "PC-W101_R0_hal2.pdf",
    ]);
    const sheet1 = await PDFDocument.load(entries["PC-W101_R0.pdf"]!);
    expect(sheet1.getPageCount()).toBe(1);
    const sheet2 = await PDFDocument.load(entries["PC-W101_R0_hal2.pdf"]!);
    expect(sheet2.getPageCount()).toBe(1);
  });
});
