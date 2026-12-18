import { describe, expect, test } from "bun:test";
import {
  applyGrayscaleToRgba,
  computeContactSheetGrid,
  contactSheetConfigSchema,
  estimateImageDpi,
  evaluateDpiStatus,
  formatDpiReportCsv,
  getContactSheetDimensionsPt,
  type ImageDpiReportRow,
  printCheckConfigSchema,
  sanitizeWinAnsi,
} from "../src/lib/print-media";

describe("estimateImageDpi", () => {
  test("computes ~300 DPI for a full-bleed Letter 300 DPI raster", () => {
    const letterW = 8.5 * 72;
    const letterH = 11 * 72;
    expect(estimateImageDpi(2550, 3300, letterW, letterH)).toBe(300);
  });

  test("returns the limiting axis DPI when aspect ratios differ", () => {
    const pageW = 10 * 72;
    const pageH = 10 * 72;
    expect(estimateImageDpi(3000, 1200, pageW, pageH)).toBe(120);
  });

  test("guards against zero, negative, and non-finite inputs", () => {
    expect(estimateImageDpi(0, 1000, 595, 842)).toBe(0);
    expect(estimateImageDpi(1000, 0, 595, 842)).toBe(0);
    expect(estimateImageDpi(1000, 1000, 0, 842)).toBe(0);
    expect(estimateImageDpi(1000, 1000, 595, -10)).toBe(0);
    expect(estimateImageDpi(Number.NaN, 1000, 595, 842)).toBe(0);
  });
});

describe("evaluateDpiStatus", () => {
  test("marks DPI at or above threshold as siap-cetak", () => {
    expect(evaluateDpiStatus(300, 300)).toBe("siap-cetak");
    expect(evaluateDpiStatus(360, 300)).toBe("siap-cetak");
    expect(evaluateDpiStatus(150, 150)).toBe("siap-cetak");
  });

  test("marks DPI below threshold as peringatan", () => {
    expect(evaluateDpiStatus(299, 300)).toBe("peringatan");
    expect(evaluateDpiStatus(72, 150)).toBe("peringatan");
    expect(evaluateDpiStatus(0, 150)).toBe("peringatan");
  });
});

describe("formatDpiReportCsv", () => {
  test("formats header and rows with threshold and status", () => {
    const rows: ImageDpiReportRow[] = [
      {
        page: 1,
        imageIndex: 1,
        pixelWidth: 2480,
        pixelHeight: 3508,
        estimatedDpi: 300,
        status: "siap-cetak",
      },
      {
        page: 2,
        imageIndex: 1,
        pixelWidth: 640,
        pixelHeight: 480,
        estimatedDpi: 58,
        status: "peringatan",
      },
    ];

    const csv = formatDpiReportCsv(rows, 300);
    const lines = csv.split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("Halaman");
    expect(lines[0]).toContain("Estimasi DPI");
    expect(lines[1]).toBe("1,1,2480,3508,300,300,siap-cetak");
    expect(lines[2]).toBe("2,1,640,480,58,300,peringatan");
  });

  test("returns only header line when there are no images", () => {
    const csv = formatDpiReportCsv([], 300);
    expect(csv.split("\n")).toHaveLength(1);
  });
});

describe("applyGrayscaleToRgba", () => {
  test("converts RGBA pixels using Rec.601 luminance while preserving alpha", () => {
    const pixels = new Uint8ClampedArray([255, 0, 0, 200, 0, 255, 0, 128]);
    applyGrayscaleToRgba(pixels, "grayscale");
    expect(Array.from(pixels)).toEqual([76, 76, 76, 200, 150, 150, 150, 128]);
  });

  test("thresholds high-contrast-bw at 165 while preserving alpha", () => {
    const pixels = new Uint8ClampedArray([
      100, 100, 100, 255, 200, 200, 200, 90,
    ]);
    applyGrayscaleToRgba(pixels, "high-contrast-bw", 165);
    expect(Array.from(pixels)).toEqual([0, 0, 0, 255, 255, 255, 255, 90]);
  });
});

describe("computeContactSheetGrid", () => {
  const presets = [
    { cols: 2, rows: 2 },
    { cols: 3, rows: 3 },
    { cols: 4, rows: 3 },
    { cols: 1, rows: 1 },
    { cols: 6, rows: 6 },
  ];

  for (const { cols, rows } of presets) {
    test(`${cols}x${rows}: exact count, inside margins, zero overlap, top-to-bottom order`, () => {
      const sheetW = 595.28;
      const sheetH = 841.89;
      const marginPt = 34;
      const gapPt = 14;
      const headerHeightPt = 26;
      const captionHeightPt = 16;

      const cells = computeContactSheetGrid({
        sheetW,
        sheetH,
        cols,
        rows,
        marginPt,
        gapPt,
        headerHeightPt,
        captionHeightPt,
      });

      expect(cells).toHaveLength(cols * rows);

      for (const cell of cells) {
        expect(cell.width).toBeGreaterThan(0);
        expect(cell.height).toBeGreaterThan(0);
        expect(cell.x).toBeGreaterThanOrEqual(marginPt - 1e-6);
        expect(cell.y).toBeGreaterThanOrEqual(marginPt - 1e-6);
        expect(cell.x + cell.width).toBeLessThanOrEqual(
          sheetW - marginPt + 1e-6,
        );
        expect(cell.y + cell.height).toBeLessThanOrEqual(
          sheetH - marginPt - headerHeightPt + 1e-6,
        );
        expect(cell.imageHeight + captionHeightPt).toBeCloseTo(cell.height, 6);
        expect(cell.captionY).toBeGreaterThanOrEqual(cell.y);
        expect(cell.captionY).toBeLessThan(cell.y + captionHeightPt);
      }

      for (let i = 0; i < cells.length; i++) {
        for (let j = i + 1; j < cells.length; j++) {
          const a = cells[i];
          const b = cells[j];
          if (!a || !b) throw new Error("missing cell");
          const overlaps =
            a.x < b.x + b.width - 1e-6 &&
            b.x < a.x + a.width - 1e-6 &&
            a.y < b.y + b.height - 1e-6 &&
            b.y < a.y + a.height - 1e-6;
          expect(overlaps).toBe(false);
        }
      }

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols - 1; c++) {
          const left = cells[r * cols + c];
          const right = cells[r * cols + c + 1];
          if (!left || !right) throw new Error("missing row neighbor");
          expect(right.x - (left.x + left.width)).toBeCloseTo(gapPt, 5);
          expect(left.y).toBeCloseTo(right.y, 5);
        }
        if (r < rows - 1) {
          const upper = cells[r * cols];
          const lower = cells[(r + 1) * cols];
          if (!upper || !lower) throw new Error("missing column neighbor");
          expect(upper.y).toBeGreaterThan(lower.y);
          expect(upper.y - (lower.y + lower.height)).toBeCloseTo(gapPt, 5);
        }
      }
    });
  }

  test("returns empty array for invalid dimensions or grid counts", () => {
    expect(
      computeContactSheetGrid({
        sheetW: 595,
        sheetH: 842,
        cols: 0,
        rows: 2,
        marginPt: 20,
        gapPt: 10,
        headerHeightPt: 0,
        captionHeightPt: 0,
      }),
    ).toEqual([]);
  });
});

describe("getContactSheetDimensionsPt & sanitizeWinAnsi", () => {
  test("swaps sheet width and height cleanly between portrait and landscape", () => {
    const portrait = getContactSheetDimensionsPt("A4", "portrait");
    const landscape = getContactSheetDimensionsPt("A4", "landscape");
    expect(portrait.height).toBeGreaterThan(portrait.width);
    expect(landscape.width).toBeCloseTo(portrait.height, 6);
    expect(landscape.height).toBeCloseTo(portrait.width, 6);
  });

  test("replaces non-WinAnsi characters safely", () => {
    expect(sanitizeWinAnsi("Desain \u2014 \u201CUtama\u201D \u4e2d")).toBe(
      'Desain - "Utama" ?',
    );
  });
});

describe("printCheckConfigSchema", () => {
  test("accepts valid configurations", () => {
    expect(
      printCheckConfigSchema.safeParse({
        mode: "grayscale",
        renderDpi: 200,
        minDpiThreshold: 300,
      }).success,
    ).toBe(true);
    expect(
      printCheckConfigSchema.safeParse({
        mode: "high-contrast-bw",
        renderDpi: 300,
        minDpiThreshold: 150,
      }).success,
    ).toBe(true);
  });

  test("rejects unsupported mode, renderDpi, or minDpiThreshold", () => {
    expect(
      printCheckConfigSchema.safeParse({
        mode: "sepia",
        renderDpi: 200,
        minDpiThreshold: 300,
      }).success,
    ).toBe(false);
    expect(
      printCheckConfigSchema.safeParse({
        mode: "grayscale",
        renderDpi: 72,
        minDpiThreshold: 300,
      }).success,
    ).toBe(false);
    expect(
      printCheckConfigSchema.safeParse({
        mode: "grayscale",
        renderDpi: 150,
        minDpiThreshold: 200,
      }).success,
    ).toBe(false);
  });
});

describe("contactSheetConfigSchema", () => {
  const validBase = {
    paperPreset: "A4" as const,
    orientation: "portrait" as const,
    cols: 3,
    rows: 3,
    marginMm: 12,
    gapMm: 6,
    headerTitle: "Portofolio & Moodboard",
    showCaptions: true,
    showBorder: true,
    bgTone: "paper" as const,
  };

  test("accepts valid configurations at boundaries", () => {
    expect(contactSheetConfigSchema.safeParse(validBase).success).toBe(true);
    expect(
      contactSheetConfigSchema.safeParse({
        ...validBase,
        paperPreset: "A3",
        orientation: "landscape",
        cols: 6,
        rows: 1,
        marginMm: 30,
        gapMm: 2,
        headerTitle: "",
        bgTone: "dark",
      }).success,
    ).toBe(true);
  });

  test("rejects invalid ranges, non-integers, and long titles", () => {
    expect(
      contactSheetConfigSchema.safeParse({ ...validBase, cols: 0 }).success,
    ).toBe(false);
    expect(
      contactSheetConfigSchema.safeParse({ ...validBase, rows: 7 }).success,
    ).toBe(false);
    expect(
      contactSheetConfigSchema.safeParse({ ...validBase, cols: 2.5 }).success,
    ).toBe(false);
    expect(
      contactSheetConfigSchema.safeParse({ ...validBase, marginMm: 4 }).success,
    ).toBe(false);
    expect(
      contactSheetConfigSchema.safeParse({ ...validBase, gapMm: 25 }).success,
    ).toBe(false);
    expect(
      contactSheetConfigSchema.safeParse({
        ...validBase,
        headerTitle: "a".repeat(101),
      }).success,
    ).toBe(false);
    expect(
      contactSheetConfigSchema.safeParse({
        ...validBase,
        bgTone: "neon",
      }).success,
    ).toBe(false);
  });
});
