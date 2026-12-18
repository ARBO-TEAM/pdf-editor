import { describe, expect, test } from "bun:test";
import { PDFDocument, PDFName } from "pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { applyPdfOutlines } from "../src/lib/pdf-outlines";

async function createBlankPdf(pageCount: number): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    doc.addPage([595, 842 - i * 20]);
  }
  return doc;
}

describe("applyPdfOutlines", () => {
  test("writes top-level /Outlines and PageMode /UseOutlines readable by pdfjs-dist", async () => {
    const doc = await createBlankPdf(4);
    applyPdfOutlines(doc, [
      { title: "Daftar Isi", pageIndex: 0 },
      { title: "01-ADM - Dokumen Administrasi", pageIndex: 1 },
      { title: "06-RAB - Daftar Kuantitas & Harga", pageIndex: 3 },
    ]);

    expect(doc.catalog.get(PDFName.of("PageMode"))).toBe(
      PDFName.of("UseOutlines"),
    );
    expect(doc.catalog.get(PDFName.of("Outlines"))).toBeDefined();

    const bytes = await doc.save();
    const proxy = await pdfjs.getDocument({
      data: new Uint8Array(bytes),
      verbosity: 0,
    }).promise;

    try {
      const pageMode = await proxy.getPageMode();
      expect(pageMode).toBe("UseOutlines");

      const outline = await proxy.getOutline();
      expect(outline).not.toBeNull();
      expect(outline).toHaveLength(3);
      expect(outline?.map((item) => item.title)).toEqual([
        "Daftar Isi",
        "01-ADM - Dokumen Administrasi",
        "06-RAB - Daftar Kuantitas & Harga",
      ]);

      const resolvedIndices: number[] = [];
      for (const item of outline ?? []) {
        const dest = Array.isArray(item.dest) ? item.dest : null;
        const ref = dest?.[0] as Parameters<typeof proxy.getPageIndex>[0];
        resolvedIndices.push(await proxy.getPageIndex(ref));
      }
      expect(resolvedIndices).toEqual([0, 1, 3]);
    } finally {
      await proxy.cleanup();
    }
  });

  test("ignores invalid, negative, non-integer, blank, and out-of-bounds entries", async () => {
    const doc = await createBlankPdf(2);
    applyPdfOutlines(doc, [
      { title: "Negatif", pageIndex: -1 },
      { title: "Lewat Batas", pageIndex: 2 },
      { title: "NaN", pageIndex: Number.NaN },
      { title: "Pecahan", pageIndex: 0.5 },
      { title: "   ", pageIndex: 0 },
      { title: "Halaman Kedua", pageIndex: 1 },
    ]);

    const bytes = await doc.save();
    const proxy = await pdfjs.getDocument({
      data: new Uint8Array(bytes),
      verbosity: 0,
    }).promise;

    try {
      const outline = await proxy.getOutline();
      expect(outline).toHaveLength(1);
      expect(outline?.[0]?.title).toBe("Halaman Kedua");
      const dest = Array.isArray(outline?.[0]?.dest) ? outline[0].dest : null;
      const ref = dest?.[0] as Parameters<typeof proxy.getPageIndex>[0];
      expect(await proxy.getPageIndex(ref)).toBe(1);
    } finally {
      await proxy.cleanup();
    }
  });

  test("returns early without touching catalog when entries are empty or all invalid", async () => {
    const emptyDoc = await createBlankPdf(2);
    applyPdfOutlines(emptyDoc, []);
    expect(emptyDoc.catalog.get(PDFName.of("Outlines"))).toBeUndefined();
    expect(emptyDoc.catalog.get(PDFName.of("PageMode"))).toBeUndefined();

    const invalidOnlyDoc = await createBlankPdf(2);
    applyPdfOutlines(invalidOnlyDoc, [
      { title: "Out", pageIndex: 5 },
      { title: "", pageIndex: 0 },
    ]);
    expect(invalidOnlyDoc.catalog.get(PDFName.of("Outlines"))).toBeUndefined();
    expect(invalidOnlyDoc.catalog.get(PDFName.of("PageMode"))).toBeUndefined();

    const zeroPageDoc = await PDFDocument.create();
    applyPdfOutlines(zeroPageDoc, [{ title: "Cover", pageIndex: 0 }]);
    expect(zeroPageDoc.catalog.get(PDFName.of("Outlines"))).toBeUndefined();
  });
});
