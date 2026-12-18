import { describe, expect, test } from "bun:test";
import { PDFDocument, rgb } from "pdf-lib";
import { mmToPt } from "../src/lib/pdf-math";
import {
  BOOKLET_PAPER_SIZES_MM,
  bleedConfigSchema,
  bookletConfigSchema,
  buildBleedPdf,
  buildBookletPdf,
  computeBleedGeometry,
  computeBookletSpreads,
  resolveMarkMarginMm,
} from "../src/lib/print-layout";

async function createSamplePdf(
  pageCount: number,
  widthPt = mmToPt(210),
  heightPt = mmToPt(297),
): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    const page = doc.addPage([widthPt, heightPt]);
    page.drawRectangle({
      x: 24,
      y: 24,
      width: Math.max(10, widthPt - 48),
      height: Math.max(10, heightPt - 48),
      color: rgb(0.92, 0.94, 0.98),
    });
  }
  const bytes = await doc.save();
  return new Uint8Array(bytes).slice().buffer;
}

describe("computeBookletSpreads", () => {
  test("computes saddle-stitch spreads for 4 pages (left & right binding)", () => {
    expect(computeBookletSpreads(4, "left")).toEqual([
      { sheetNumber: 1, side: "front", leftPage: 4, rightPage: 1 },
      { sheetNumber: 1, side: "back", leftPage: 2, rightPage: 3 },
    ]);

    expect(computeBookletSpreads(4, "right")).toEqual([
      { sheetNumber: 1, side: "front", leftPage: 1, rightPage: 4 },
      { sheetNumber: 1, side: "back", leftPage: 3, rightPage: 2 },
    ]);
  });

  test("computes saddle-stitch spreads for 8 pages (left & right binding)", () => {
    expect(computeBookletSpreads(8, "left")).toEqual([
      { sheetNumber: 1, side: "front", leftPage: 8, rightPage: 1 },
      { sheetNumber: 1, side: "back", leftPage: 2, rightPage: 7 },
      { sheetNumber: 2, side: "front", leftPage: 6, rightPage: 3 },
      { sheetNumber: 2, side: "back", leftPage: 4, rightPage: 5 },
    ]);

    expect(computeBookletSpreads(8, "right")).toEqual([
      { sheetNumber: 1, side: "front", leftPage: 1, rightPage: 8 },
      { sheetNumber: 1, side: "back", leftPage: 7, rightPage: 2 },
      { sheetNumber: 2, side: "front", leftPage: 3, rightPage: 6 },
      { sheetNumber: 2, side: "back", leftPage: 5, rightPage: 4 },
    ]);
  });

  test("auto-pads 5 and 6 pages with null blanks to a multiple of 4", () => {
    expect(computeBookletSpreads(6, "left")).toEqual([
      { sheetNumber: 1, side: "front", leftPage: null, rightPage: 1 },
      { sheetNumber: 1, side: "back", leftPage: 2, rightPage: null },
      { sheetNumber: 2, side: "front", leftPage: 6, rightPage: 3 },
      { sheetNumber: 2, side: "back", leftPage: 4, rightPage: 5 },
    ]);

    expect(computeBookletSpreads(6, "right")).toEqual([
      { sheetNumber: 1, side: "front", leftPage: 1, rightPage: null },
      { sheetNumber: 1, side: "back", leftPage: null, rightPage: 2 },
      { sheetNumber: 2, side: "front", leftPage: 3, rightPage: 6 },
      { sheetNumber: 2, side: "back", leftPage: 5, rightPage: 4 },
    ]);

    expect(computeBookletSpreads(5, "left")).toEqual([
      { sheetNumber: 1, side: "front", leftPage: null, rightPage: 1 },
      { sheetNumber: 1, side: "back", leftPage: 2, rightPage: null },
      { sheetNumber: 2, side: "front", leftPage: null, rightPage: 3 },
      { sheetNumber: 2, side: "back", leftPage: 4, rightPage: 5 },
    ]);

    expect(computeBookletSpreads(5, "right")).toEqual([
      { sheetNumber: 1, side: "front", leftPage: 1, rightPage: null },
      { sheetNumber: 1, side: "back", leftPage: null, rightPage: 2 },
      { sheetNumber: 2, side: "front", leftPage: 3, rightPage: null },
      { sheetNumber: 2, side: "back", leftPage: 5, rightPage: 4 },
    ]);
  });

  test("throws on invalid totalPages", () => {
    expect(() => computeBookletSpreads(0)).toThrow();
    expect(() => computeBookletSpreads(-4)).toThrow();
    expect(() => computeBookletSpreads(3.5)).toThrow();
    expect(() => computeBookletSpreads(Number.NaN)).toThrow();
  });
});

describe("buildBookletPdf", () => {
  test("produces exact landscape sheet output count and padding metadata", async () => {
    const src6 = await createSamplePdf(6);
    const result = await buildBookletPdf(src6, {
      paperPreset: "A4",
      binding: "left",
      marginMm: 5,
      gutterMm: 6,
      drawFoldLine: true,
    });

    expect(result.sheetCount).toBe(2);
    expect(result.outputPages).toBe(4);
    expect(result.blankPagesAdded).toBe(2);

    const outDoc = await PDFDocument.load(result.bytes);
    expect(outDoc.getPageCount()).toBe(4);
    const first = outDoc.getPages()[0];
    if (!first) throw new Error("Missing booklet output page");
    const size = first.getSize();
    expect(size.width).toBeCloseTo(mmToPt(BOOKLET_PAPER_SIZES_MM.A4.height), 2);
    expect(size.height).toBeCloseTo(mmToPt(BOOKLET_PAPER_SIZES_MM.A4.width), 2);
  });

  test("supports right binding and A3 landscape without blank padding on 4 pages", async () => {
    const src4 = await createSamplePdf(4);
    const result = await buildBookletPdf(src4, {
      paperPreset: "A3",
      binding: "right",
      marginMm: 10,
      gutterMm: 8,
      drawFoldLine: false,
    });

    expect(result.sheetCount).toBe(1);
    expect(result.outputPages).toBe(2);
    expect(result.blankPagesAdded).toBe(0);

    const outDoc = await PDFDocument.load(result.bytes);
    expect(outDoc.getPageCount()).toBe(2);
    const first = outDoc.getPages()[0];
    if (!first) throw new Error("Missing booklet output page");
    const size = first.getSize();
    expect(size.width).toBeCloseTo(mmToPt(420), 2);
    expect(size.height).toBeCloseTo(mmToPt(297), 2);
  });
});

describe("computeBleedGeometry", () => {
  test("expands page symmetrically and aligns trim and bleed boxes", () => {
    const srcW = mmToPt(210);
    const srcH = mmToPt(297);
    const bleedPt = mmToPt(3);
    const markMarginPt = mmToPt(10);

    const geo = computeBleedGeometry(srcW, srcH, bleedPt, markMarginPt);

    expect(geo.trimW).toBeCloseTo(srcW, 6);
    expect(geo.trimH).toBeCloseTo(srcH, 6);
    expect(geo.bleedW).toBeCloseTo(mmToPt(216), 6);
    expect(geo.bleedH).toBeCloseTo(mmToPt(303), 6);
    expect(geo.outW).toBeCloseTo(mmToPt(236), 6);
    expect(geo.outH).toBeCloseTo(mmToPt(323), 6);
    expect(geo.bleedX).toBeCloseTo(markMarginPt, 6);
    expect(geo.bleedY).toBeCloseTo(markMarginPt, 6);
    expect(geo.trimX).toBeCloseTo(markMarginPt + bleedPt, 6);
    expect(geo.trimY).toBeCloseTo(markMarginPt + bleedPt, 6);
  });

  test("throws on invalid source or margin values", () => {
    expect(() => computeBleedGeometry(0, 100, 10, 10)).toThrow();
    expect(() => computeBleedGeometry(100, -5, 10, 10)).toThrow();
    expect(() => computeBleedGeometry(100, 100, -1, 10)).toThrow();
    expect(() => computeBleedGeometry(100, 100, 10, -2)).toThrow();
  });
});

describe("buildBleedPdf", () => {
  test("expands each page accurately and sets TrimBox and BleedBox", async () => {
    const srcW = mmToPt(210);
    const srcH = mmToPt(297);
    const src = await createSamplePdf(3, srcW, srcH);

    const config = {
      bleedMm: 3,
      markOffsetMm: 3,
      markLengthMm: 7,
      addCropMarks: true,
      addRegistrationMarks: true,
      addColorBars: true,
      bgFillHex: "#f5f5f0",
    };

    const result = await buildBleedPdf(src, config);
    expect(result.pageCount).toBe(3);

    const outDoc = await PDFDocument.load(result.bytes);
    expect(outDoc.getPageCount()).toBe(3);

    const expectedMarkMarginPt = mmToPt(resolveMarkMarginMm(config));
    const expectedGeo = computeBleedGeometry(
      srcW,
      srcH,
      mmToPt(config.bleedMm),
      expectedMarkMarginPt,
    );

    for (const page of outDoc.getPages()) {
      const size = page.getSize();
      expect(size.width).toBeCloseTo(expectedGeo.outW, 2);
      expect(size.height).toBeCloseTo(expectedGeo.outH, 2);

      const trim = page.getTrimBox();
      expect(trim.x).toBeCloseTo(expectedGeo.trimX, 2);
      expect(trim.y).toBeCloseTo(expectedGeo.trimY, 2);
      expect(trim.width).toBeCloseTo(expectedGeo.trimW, 2);
      expect(trim.height).toBeCloseTo(expectedGeo.trimH, 2);

      const bleed = page.getBleedBox();
      expect(bleed.x).toBeCloseTo(expectedGeo.bleedX, 2);
      expect(bleed.y).toBeCloseTo(expectedGeo.bleedY, 2);
      expect(bleed.width).toBeCloseTo(expectedGeo.bleedW, 2);
      expect(bleed.height).toBeCloseTo(expectedGeo.bleedH, 2);
    }
  });

  test("omits slug margin when all print marks are disabled", async () => {
    const srcW = mmToPt(100);
    const srcH = mmToPt(150);
    const src = await createSamplePdf(1, srcW, srcH);

    const result = await buildBleedPdf(src, {
      bleedMm: 5,
      markOffsetMm: 3,
      markLengthMm: 7,
      addCropMarks: false,
      addRegistrationMarks: false,
      addColorBars: false,
      bgFillHex: "#ffffff",
    });

    const outDoc = await PDFDocument.load(result.bytes);
    const first = outDoc.getPages()[0];
    if (!first) throw new Error("Missing bleed output page");
    const size = first.getSize();
    expect(size.width).toBeCloseTo(mmToPt(110), 2);
    expect(size.height).toBeCloseTo(mmToPt(160), 2);
  });
});

describe("print-layout Zod schemas", () => {
  test("validates bookletConfigSchema bounds and enums", () => {
    expect(
      bookletConfigSchema.safeParse({
        paperPreset: "F4",
        binding: "right",
        marginMm: 0,
        gutterMm: 25,
        drawFoldLine: true,
      }).success,
    ).toBe(true);

    expect(
      bookletConfigSchema.safeParse({
        paperPreset: "B5",
        binding: "left",
        marginMm: 5,
        gutterMm: 5,
        drawFoldLine: false,
      }).success,
    ).toBe(false);

    expect(
      bookletConfigSchema.safeParse({
        paperPreset: "A4",
        binding: "left",
        marginMm: -1,
        gutterMm: 5,
        drawFoldLine: true,
      }).success,
    ).toBe(false);

    expect(
      bookletConfigSchema.safeParse({
        paperPreset: "A4",
        binding: "left",
        marginMm: 5,
        gutterMm: 26,
        drawFoldLine: true,
      }).success,
    ).toBe(false);
  });

  test("validates bleedConfigSchema bounds and hex color", () => {
    expect(
      bleedConfigSchema.safeParse({
        bleedMm: 3,
        markOffsetMm: 2,
        markLengthMm: 6,
        addCropMarks: true,
        addRegistrationMarks: false,
        addColorBars: true,
        bgFillHex: "#1a2B3c",
      }).success,
    ).toBe(true);

    expect(
      bleedConfigSchema.safeParse({
        bleedMm: 21,
        markOffsetMm: 2,
        markLengthMm: 6,
        addCropMarks: true,
        addRegistrationMarks: true,
        addColorBars: false,
        bgFillHex: "#ffffff",
      }).success,
    ).toBe(false);

    expect(
      bleedConfigSchema.safeParse({
        bleedMm: 3,
        markOffsetMm: 0.5,
        markLengthMm: 6,
        addCropMarks: true,
        addRegistrationMarks: true,
        addColorBars: false,
        bgFillHex: "#ffffff",
      }).success,
    ).toBe(false);

    expect(
      bleedConfigSchema.safeParse({
        bleedMm: 3,
        markOffsetMm: 3,
        markLengthMm: 2,
        addCropMarks: true,
        addRegistrationMarks: true,
        addColorBars: false,
        bgFillHex: "#ffffff",
      }).success,
    ).toBe(false);

    expect(
      bleedConfigSchema.safeParse({
        bleedMm: 3,
        markOffsetMm: 3,
        markLengthMm: 7,
        addCropMarks: true,
        addRegistrationMarks: true,
        addColorBars: false,
        bgFillHex: "#fff",
      }).success,
    ).toBe(false);
  });
});
