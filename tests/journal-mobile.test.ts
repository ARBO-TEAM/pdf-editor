import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import {
  buildJournalMobilePdf,
  computeJournalSliceRegions,
  DEFAULT_JOURNAL_MOBILE_CONFIG,
  estimateJournalMobilePages,
  JOURNAL_MOBILE_PRESETS,
  type JournalMobileConfig,
  journalMobileConfigSchema,
  TARGET_DEVICE_WIDTH_PT,
} from "../src/lib/journal-mobile";

async function createJournalPdf(
  pageCount: number,
  widthPt = 595,
  heightPt = 842,
): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    const page = doc.addPage([widthPt, heightPt]);
    page.drawText(`Journal Page ${i + 1} - Left Column`, {
      x: 50,
      y: heightPt - 120,
      size: 11,
    });
    page.drawText(`Journal Page ${i + 1} - Right Column`, {
      x: widthPt / 2 + 20,
      y: heightPt - 120,
      size: 11,
    });
  }
  const bytes = await doc.save();
  return new Uint8Array(bytes).slice().buffer;
}

describe("journalMobileConfigSchema", () => {
  test("accepts default config and all built-in presets", () => {
    expect(
      journalMobileConfigSchema.safeParse(DEFAULT_JOURNAL_MOBILE_CONFIG)
        .success,
    ).toBe(true);

    for (const preset of JOURNAL_MOBILE_PRESETS) {
      expect(journalMobileConfigSchema.safeParse(preset.config).success).toBe(
        true,
      );
    }
  });

  test("rejects out-of-range and unsupported config values", () => {
    expect(
      journalMobileConfigSchema.safeParse({
        ...DEFAULT_JOURNAL_MOBILE_CONFIG,
        columns: 4,
      }).success,
    ).toBe(false);

    expect(
      journalMobileConfigSchema.safeParse({
        ...DEFAULT_JOURNAL_MOBILE_CONFIG,
        firstPageHeaderPercent: 50,
      }).success,
    ).toBe(false);

    expect(
      journalMobileConfigSchema.safeParse({
        ...DEFAULT_JOURNAL_MOBILE_CONFIG,
        headerMarginPercent: 20,
      }).success,
    ).toBe(false);

    expect(
      journalMobileConfigSchema.safeParse({
        ...DEFAULT_JOURNAL_MOBILE_CONFIG,
        gutterOverlapPercent: 6,
      }).success,
    ).toBe(false);

    expect(
      journalMobileConfigSchema.safeParse({
        ...DEFAULT_JOURNAL_MOBILE_CONFIG,
        paddingPt: 2,
      }).success,
    ).toBe(false);

    expect(
      journalMobileConfigSchema.safeParse({
        ...DEFAULT_JOURNAL_MOBILE_CONFIG,
        targetDevice: "desktop",
      }).success,
    ).toBe(false);
  });
});

describe("computeJournalSliceRegions", () => {
  const widthPt = 600;
  const heightPt = 800;

  test("slices page 1 with full-width header followed by 2 columns split top/bottom", () => {
    const regions = computeJournalSliceRegions(
      widthPt,
      heightPt,
      0,
      DEFAULT_JOURNAL_MOBILE_CONFIG,
    );

    expect(regions).toHaveLength(5);
    expect(regions.map((r) => r.label)).toEqual([
      "Judul & Abstrak",
      "Kolom 1 (Atas)",
      "Kolom 1 (Bawah)",
      "Kolom 2 (Atas)",
      "Kolom 2 (Bawah)",
    ]);

    const contentLeft = widthPt * 0.04;
    const contentRight = widthPt * 0.96;
    const contentBottom = heightPt * 0.05;
    const contentTop = heightPt * 0.95;

    const header = regions[0];
    const col1Top = regions[1];
    const col1Bottom = regions[2];
    const col2Top = regions[3];
    const col2Bottom = regions[4];

    if (!header || !col1Top || !col1Bottom || !col2Top || !col2Bottom) {
      throw new Error("Expected 5 regions");
    }

    expect(header.left).toBeCloseTo(contentLeft, 6);
    expect(header.right).toBeCloseTo(contentRight, 6);
    expect(header.top).toBeCloseTo(contentTop, 6);
    expect(header.bottom).toBeCloseTo(col1Top.top, 6);

    for (const r of regions) {
      expect(r.left).toBeGreaterThanOrEqual(contentLeft - 1e-6);
      expect(r.right).toBeLessThanOrEqual(contentRight + 1e-6);
      expect(r.bottom).toBeGreaterThanOrEqual(contentBottom - 1e-6);
      expect(r.top).toBeLessThanOrEqual(contentTop + 1e-6);
      expect(r.right).toBeGreaterThan(r.left);
      expect(r.top).toBeGreaterThan(r.bottom);
    }

    const contentWidth = contentRight - contentLeft;
    const expectedOverlapX = contentWidth * 0.015;
    expect(col1Top.right - col2Top.left).toBeCloseTo(expectedOverlapX, 6);
    expect(col1Top.top).toBeGreaterThan(col1Bottom.top);
    expect(col1Bottom.bottom).toBeCloseTo(contentBottom, 6);
    expect(col2Bottom.bottom).toBeCloseTo(contentBottom, 6);
  });

  test("omits full-width header on page 2+ and when firstPageHeaderPercent is 0", () => {
    const page2Regions = computeJournalSliceRegions(
      widthPt,
      heightPt,
      1,
      DEFAULT_JOURNAL_MOBILE_CONFIG,
    );
    expect(page2Regions).toHaveLength(4);
    expect(page2Regions.map((r) => r.label)).toEqual([
      "Kolom 1 (Atas)",
      "Kolom 1 (Bawah)",
      "Kolom 2 (Atas)",
      "Kolom 2 (Bawah)",
    ]);

    const noHeaderPage1 = computeJournalSliceRegions(widthPt, heightPt, 0, {
      ...DEFAULT_JOURNAL_MOBILE_CONFIG,
      firstPageHeaderPercent: 0,
    });
    expect(noHeaderPage1).toHaveLength(4);
    expect(noHeaderPage1[0]?.top).toBeCloseTo(heightPt * 0.95, 6);
  });

  test("supports 3-column single-slice layout with zero gutter overlap", () => {
    const cfg: JournalMobileConfig = {
      ...DEFAULT_JOURNAL_MOBILE_CONFIG,
      columns: 3,
      verticalSlicesPerColumn: 1,
      gutterOverlapPercent: 0,
      firstPageHeaderPercent: 20,
    };

    const page1 = computeJournalSliceRegions(widthPt, heightPt, 0, cfg);
    expect(page1).toHaveLength(4);
    expect(page1.map((r) => r.label)).toEqual([
      "Judul & Abstrak",
      "Kolom 1",
      "Kolom 2",
      "Kolom 3",
    ]);

    const page2 = computeJournalSliceRegions(widthPt, heightPt, 1, cfg);
    expect(page2).toHaveLength(3);
    expect(page2[0]?.right).toBeCloseTo(page2[1]?.left ?? 0, 6);
    expect(page2[1]?.right).toBeCloseTo(page2[2]?.left ?? 0, 6);
  });

  test("throws on invalid page geometry or negative page index", () => {
    expect(() =>
      computeJournalSliceRegions(0, 800, 0, DEFAULT_JOURNAL_MOBILE_CONFIG),
    ).toThrow();
    expect(() =>
      computeJournalSliceRegions(600, -10, 0, DEFAULT_JOURNAL_MOBILE_CONFIG),
    ).toThrow();
    expect(() =>
      computeJournalSliceRegions(600, 800, -1, DEFAULT_JOURNAL_MOBILE_CONFIG),
    ).toThrow();
  });
});

describe("buildJournalMobilePdf", () => {
  test("builds vector-sliced phone PDF with exact page count and proportional heights", async () => {
    const srcBuffer = await createJournalPdf(3, 595, 842);
    const result = await buildJournalMobilePdf(
      srcBuffer,
      DEFAULT_JOURNAL_MOBILE_CONFIG,
    );

    const expectedOutputPages = estimateJournalMobilePages(
      3,
      DEFAULT_JOURNAL_MOBILE_CONFIG,
    );
    expect(result.sourcePages).toBe(3);
    expect(result.outputPages).toBe(expectedOutputPages);
    expect(result.outputPages).toBe(13);

    const outDoc = await PDFDocument.load(result.bytes);
    expect(outDoc.getPageCount()).toBe(13);

    const expectedRegionsPage1 = computeJournalSliceRegions(
      595,
      842,
      0,
      DEFAULT_JOURNAL_MOBILE_CONFIG,
    );
    const headerRegion = expectedRegionsPage1[0];
    if (!headerRegion) {
      throw new Error("Missing header region");
    }

    const innerW =
      TARGET_DEVICE_WIDTH_PT.phone -
      DEFAULT_JOURNAL_MOBILE_CONFIG.paddingPt * 2;
    const expectedHeaderH =
      ((headerRegion.top - headerRegion.bottom) /
        (headerRegion.right - headerRegion.left)) *
        innerW +
      DEFAULT_JOURNAL_MOBILE_CONFIG.paddingPt * 2;

    const firstOutSize = outDoc.getPages()[0]?.getSize();
    expect(firstOutSize?.width).toBeCloseTo(TARGET_DEVICE_WIDTH_PT.phone, 2);
    expect(firstOutSize?.height).toBeCloseTo(expectedHeaderH, 2);
  });

  test("respects ereader and tablet widths and handles blank source pages", async () => {
    const doc = await PDFDocument.create();
    const p1 = doc.addPage([595, 842]);
    p1.drawText("Content page", { x: 40, y: 780, size: 12 });
    doc.addPage([595, 842]);
    const bytes = await doc.save();
    const buffer = new Uint8Array(bytes).slice().buffer;

    const ereaderResult = await buildJournalMobilePdf(buffer, {
      ...DEFAULT_JOURNAL_MOBILE_CONFIG,
      targetDevice: "ereader",
      firstPageHeaderPercent: 0,
      verticalSlicesPerColumn: 1,
    });
    expect(ereaderResult.sourcePages).toBe(2);
    expect(ereaderResult.outputPages).toBe(4);

    const ereaderDoc = await PDFDocument.load(ereaderResult.bytes);
    expect(ereaderDoc.getPages()[0]?.getSize().width).toBeCloseTo(
      TARGET_DEVICE_WIDTH_PT.ereader,
      2,
    );

    const tabletResult = await buildJournalMobilePdf(buffer, {
      ...DEFAULT_JOURNAL_MOBILE_CONFIG,
      targetDevice: "tablet",
      columns: 3,
      firstPageHeaderPercent: 0,
      verticalSlicesPerColumn: 1,
    });
    expect(tabletResult.outputPages).toBe(6);

    const tabletDoc = await PDFDocument.load(tabletResult.bytes);
    expect(tabletDoc.getPages()[0]?.getSize().width).toBeCloseTo(
      TARGET_DEVICE_WIDTH_PT.tablet,
      2,
    );
  });
});
