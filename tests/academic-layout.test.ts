import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import {
  ACADEMIC_PAPER_SIZES_MM,
  buildHandoutPdf,
  buildSkripsiPdf,
  computeHandoutRows,
  type HandoutConfig,
  resolveSkripsiPageLabel,
  type SkripsiConfig,
  toRoman,
} from "../src/lib/academic-layout";
import { mmToPt } from "../src/lib/pdf-math";

async function createSamplePdf(
  pageCount: number,
  widthPt = 595,
  heightPt = 842,
): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    const page = doc.addPage([widthPt, heightPt]);
    page.drawText(`Sample page ${i + 1}`, {
      x: 40,
      y: heightPt - 60,
      size: 12,
    });
  }
  const bytes = await doc.save();
  return new Uint8Array(bytes).slice().buffer;
}

describe("toRoman", () => {
  test("converts integers 1..3999 to lowercase and uppercase Roman numerals", () => {
    expect(toRoman(1)).toBe("i");
    expect(toRoman(4)).toBe("iv");
    expect(toRoman(9)).toBe("ix");
    expect(toRoman(14)).toBe("xiv");
    expect(toRoman(42)).toBe("xlii");
    expect(toRoman(2026)).toBe("mmxxvi");
    expect(toRoman(3999)).toBe("mmmcmxcix");

    expect(toRoman(14, false)).toBe("XIV");
    expect(toRoman(2026, false)).toBe("MMXXVI");
  });

  test("throws on zero, negative, non-integer, or out-of-range inputs", () => {
    expect(() => toRoman(0)).toThrow();
    expect(() => toRoman(-5)).toThrow();
    expect(() => toRoman(1.5)).toThrow();
    expect(() => toRoman(4000)).toThrow();
    expect(() => toRoman(Number.NaN)).toThrow();
  });
});

describe("resolveSkripsiPageLabel", () => {
  test("skips cover while counting it as i when romanStartPage is 1", () => {
    const cfg = {
      skipCoverPage: true,
      romanStartPage: 1,
      bab1StartPage: 4,
    };

    expect(resolveSkripsiPageLabel(1, cfg)).toEqual({
      text: "",
      section: "skip",
    });
    expect(resolveSkripsiPageLabel(2, cfg)).toEqual({
      text: "ii",
      section: "roman",
    });
    expect(resolveSkripsiPageLabel(3, cfg)).toEqual({
      text: "iii",
      section: "roman",
    });
    expect(resolveSkripsiPageLabel(4, cfg)).toEqual({
      text: "1",
      section: "arabic",
    });
    expect(resolveSkripsiPageLabel(5, cfg)).toEqual({
      text: "2",
      section: "arabic",
    });
  });

  test("starts Roman i on page 2 when romanStartPage is 2", () => {
    const cfg = {
      skipCoverPage: true,
      romanStartPage: 2,
      bab1StartPage: 4,
    };

    expect(resolveSkripsiPageLabel(1, cfg)).toEqual({
      text: "",
      section: "skip",
    });
    expect(resolveSkripsiPageLabel(2, cfg)).toEqual({
      text: "i",
      section: "roman",
    });
    expect(resolveSkripsiPageLabel(3, cfg)).toEqual({
      text: "ii",
      section: "roman",
    });
    expect(resolveSkripsiPageLabel(4, cfg)).toEqual({
      text: "1",
      section: "arabic",
    });
  });

  test("numbers page 1 as i when skipCoverPage is false", () => {
    const cfg = {
      skipCoverPage: false,
      romanStartPage: 1,
      bab1StartPage: 3,
    };

    expect(resolveSkripsiPageLabel(1, cfg)).toEqual({
      text: "i",
      section: "roman",
    });
    expect(resolveSkripsiPageLabel(2, cfg)).toEqual({
      text: "ii",
      section: "roman",
    });
    expect(resolveSkripsiPageLabel(3, cfg)).toEqual({
      text: "1",
      section: "arabic",
    });
  });

  test("skips front pages before romanStartPage and rejects invalid page numbers", () => {
    const cfg = {
      skipCoverPage: false,
      romanStartPage: 3,
      bab1StartPage: 5,
    };

    expect(resolveSkripsiPageLabel(1, cfg).section).toBe("skip");
    expect(resolveSkripsiPageLabel(2, cfg).section).toBe("skip");
    expect(resolveSkripsiPageLabel(3, cfg)).toEqual({
      text: "i",
      section: "roman",
    });
    expect(resolveSkripsiPageLabel(5, cfg)).toEqual({
      text: "1",
      section: "arabic",
    });
    expect(() => resolveSkripsiPageLabel(0, cfg)).toThrow();
  });
});

describe("buildSkripsiPdf", () => {
  const baseConfig: SkripsiConfig = {
    paperPreset: "A4",
    topCm: 4,
    leftCm: 4,
    bottomCm: 3,
    rightCm: 3,
    skipCoverPage: true,
    romanStartPage: 1,
    bab1StartPage: 3,
    romanPosition: "bottom-center",
    arabicPosition: "top-right",
    fontSize: 11,
    drawMarginGuide: false,
  };

  test("produces valid A4 output preserving page count", async () => {
    const srcBuffer = await createSamplePdf(5);
    const result = await buildSkripsiPdf(srcBuffer, baseConfig);

    expect(result.pageCount).toBe(5);
    expect(result.bytes.byteLength).toBeGreaterThan(0);

    const outDoc = await PDFDocument.load(result.bytes);
    expect(outDoc.getPageCount()).toBe(5);
    const firstSize = outDoc.getPages()[0]?.getSize();
    expect(firstSize?.width).toBeCloseTo(
      mmToPt(ACADEMIC_PAPER_SIZES_MM.A4.width),
      2,
    );
    expect(firstSize?.height).toBeCloseTo(
      mmToPt(ACADEMIC_PAPER_SIZES_MM.A4.height),
      2,
    );
  });

  test("produces valid B5 output with margin verification guide", async () => {
    const srcBuffer = await createSamplePdf(4, 612, 792);
    const result = await buildSkripsiPdf(srcBuffer, {
      ...baseConfig,
      paperPreset: "B5",
      topCm: 2.5,
      leftCm: 3,
      bottomCm: 2.5,
      rightCm: 2.5,
      arabicPosition: "bottom-right",
      drawMarginGuide: true,
    });

    expect(result.pageCount).toBe(4);
    const outDoc = await PDFDocument.load(result.bytes);
    const firstSize = outDoc.getPages()[0]?.getSize();
    expect(firstSize?.width).toBeCloseTo(
      mmToPt(ACADEMIC_PAPER_SIZES_MM.B5.width),
      2,
    );
    expect(firstSize?.height).toBeCloseTo(
      mmToPt(ACADEMIC_PAPER_SIZES_MM.B5.height),
      2,
    );
  });
});

describe("computeHandoutRows", () => {
  const sheetW = mmToPt(ACADEMIC_PAPER_SIZES_MM.A4.width);
  const sheetH = mmToPt(ACADEMIC_PAPER_SIZES_MM.A4.height);
  const marginPt = mmToPt(14);
  const headerPt = mmToPt(13);

  for (const slidesPerPage of [2, 3, 4] as const) {
    test(`lays out ${slidesPerPage} rows inside A4 margins without overlap`, () => {
      const rows = computeHandoutRows(
        slidesPerPage,
        sheetW,
        sheetH,
        marginPt,
        headerPt,
      );

      expect(rows).toHaveLength(slidesPerPage);

      for (const row of rows) {
        for (const box of [row.slideBox, row.notesBox]) {
          expect(box.width).toBeGreaterThan(0);
          expect(box.height).toBeGreaterThan(0);
          expect(box.x).toBeGreaterThanOrEqual(marginPt - 1e-6);
          expect(box.x + box.width).toBeLessThanOrEqual(
            sheetW - marginPt + 1e-6,
          );
          expect(box.y).toBeGreaterThanOrEqual(marginPt - 1e-6);
          expect(box.y + box.height).toBeLessThanOrEqual(
            sheetH - marginPt - headerPt + 1e-6,
          );
        }

        expect(row.slideBox.x + row.slideBox.width).toBeLessThan(
          row.notesBox.x,
        );
        expect(row.slideBox.y).toBeCloseTo(row.notesBox.y, 6);
        expect(row.slideBox.height).toBeCloseTo(row.notesBox.height, 6);
      }

      for (let i = 0; i < rows.length - 1; i++) {
        const upper = rows[i];
        const lower = rows[i + 1];
        if (!upper || !lower) {
          throw new Error(`Missing row pair at index ${i}`);
        }
        expect(lower.slideBox.y + lower.slideBox.height).toBeLessThan(
          upper.slideBox.y,
        );
      }
    });
  }

  test("reserves bottom summary strip when bottomSummaryPt is specified", () => {
    const bottomSummaryPt = mmToPt(32);
    const rows = computeHandoutRows(
      3,
      sheetW,
      sheetH,
      marginPt,
      headerPt,
      bottomSummaryPt,
    );
    const lastRow = rows[rows.length - 1];
    expect(lastRow?.slideBox.y).toBeGreaterThanOrEqual(
      marginPt + bottomSummaryPt - 1e-6,
    );
  });
});

describe("buildHandoutPdf", () => {
  const baseConfig: HandoutConfig = {
    slidesPerPage: 3,
    layoutStyle: "side-notes",
    headerTitle: "Kalkulus Lanjut - Minggu 5",
    courseDate: "18 Des 2026",
    lineSpacingMm: 8,
    showSlideNumber: true,
  };

  for (const slidesPerPage of [2, 3, 4] as const) {
    test(`creates Math.ceil(7 / ${slidesPerPage}) A4 pages for side-notes`, async () => {
      const srcBuffer = await createSamplePdf(7, 720, 405);
      const result = await buildHandoutPdf(srcBuffer, {
        ...baseConfig,
        slidesPerPage,
      });

      const expectedPages = Math.ceil(7 / slidesPerPage);
      expect(result.slideCount).toBe(7);
      expect(result.outputPages).toBe(expectedPages);

      const outDoc = await PDFDocument.load(result.bytes);
      expect(outDoc.getPageCount()).toBe(expectedPages);
      const firstSize = outDoc.getPages()[0]?.getSize();
      expect(firstSize?.width).toBeCloseTo(
        mmToPt(ACADEMIC_PAPER_SIZES_MM.A4.width),
        2,
      );
      expect(firstSize?.height).toBeCloseTo(
        mmToPt(ACADEMIC_PAPER_SIZES_MM.A4.height),
        2,
      );
    });
  }

  test("creates valid Cornell layout PDF with exact page count", async () => {
    const srcBuffer = await createSamplePdf(10, 720, 405);
    const result = await buildHandoutPdf(srcBuffer, {
      ...baseConfig,
      slidesPerPage: 3,
      layoutStyle: "cornell",
      lineSpacingMm: 7,
      showSlideNumber: false,
    });

    expect(result.slideCount).toBe(10);
    expect(result.outputPages).toBe(Math.ceil(10 / 3));

    const outDoc = await PDFDocument.load(result.bytes);
    expect(outDoc.getPageCount()).toBe(4);
  });
});
