import { describe, expect, test } from "bun:test";
import {
  PAPER_SIZES_MM,
  computeNupLayout,
  computeScaleAndPlacement,
  formatOutputFilename,
  mmToPt,
  parseHeaderFooterTemplate,
  parsePageRanges,
  ptToMm,
} from "../src/lib/pdf-math";

describe("parseHeaderFooterTemplate", () => {
  test("replaces all supported template variables", () => {
    const result = parseHeaderFooterTemplate(
      "Hal {page}/{total} - {filename} ({date}) [{page}]",
      {
        page: 3,
        total: 12,
        date: "2026-12-18",
        filename: "laporan.pdf",
      },
    );

    expect(result).toBe("Hal 3/12 - laporan.pdf (2026-12-18) [3]");
  });

  test("returns plain text unchanged when no variables are present", () => {
    const result = parseHeaderFooterTemplate("Dokumen Rahasia", {
      page: 1,
      total: 1,
      date: "2026-12-18",
      filename: "a.pdf",
    });

    expect(result).toBe("Dokumen Rahasia");
  });
});

describe("PAPER_SIZES_MM and unit conversions", () => {
  test("defines A4, F4, and Letter dimensions in millimeters", () => {
    expect(PAPER_SIZES_MM.A4).toEqual({ width: 210, height: 297 });
    expect(PAPER_SIZES_MM.F4).toEqual({ width: 215, height: 330 });
    expect(PAPER_SIZES_MM.Letter).toEqual({ width: 215.9, height: 279.4 });
  });

  test("converts accurately between millimeters and PDF points", () => {
    expect(mmToPt(25.4)).toBeCloseTo(72, 6);
    expect(ptToMm(72)).toBeCloseTo(25.4, 6);
    expect(ptToMm(mmToPt(210))).toBeCloseTo(210, 6);
    expect(mmToPt(ptToMm(595.28))).toBeCloseTo(595.28, 6);
  });
});

describe("computeScaleAndPlacement", () => {
  test("computes fit and fill for portrait source into landscape target", () => {
    const fit = computeScaleAndPlacement(200, 400, 800, 400, "fit");
    expect(fit.scale).toBeCloseTo(1, 6);
    expect(fit.width).toBeCloseTo(200, 6);
    expect(fit.height).toBeCloseTo(400, 6);
    expect(fit.x).toBeCloseTo(300, 6);
    expect(fit.y).toBeCloseTo(0, 6);

    const fill = computeScaleAndPlacement(200, 400, 800, 400, "fill");
    expect(fill.scale).toBeCloseTo(4, 6);
    expect(fill.width).toBeCloseTo(800, 6);
    expect(fill.height).toBeCloseTo(1600, 6);
    expect(fill.x).toBeCloseTo(0, 6);
    expect(fill.y).toBeCloseTo(-600, 6);
  });

  test("computes fit and fill for landscape source into portrait target", () => {
    const fit = computeScaleAndPlacement(400, 200, 400, 800, "fit");
    expect(fit.scale).toBeCloseTo(1, 6);
    expect(fit.width).toBeCloseTo(400, 6);
    expect(fit.height).toBeCloseTo(200, 6);
    expect(fit.x).toBeCloseTo(0, 6);
    expect(fit.y).toBeCloseTo(300, 6);

    const fill = computeScaleAndPlacement(400, 200, 400, 800, "fill");
    expect(fill.scale).toBeCloseTo(4, 6);
    expect(fill.width).toBeCloseTo(1600, 6);
    expect(fill.height).toBeCloseTo(800, 6);
    expect(fill.x).toBeCloseTo(-600, 6);
    expect(fill.y).toBeCloseTo(0, 6);
  });

  test("throws on non-positive source or destination dimensions", () => {
    expect(() => computeScaleAndPlacement(0, 100, 200, 200, "fit")).toThrow();
    expect(() => computeScaleAndPlacement(100, 100, 200, -1, "fill")).toThrow();
  });
});

describe("computeNupLayout", () => {
  const sheetConfigs = [
    { label: "portrait", width: 600, height: 800, margin: 20 },
    { label: "landscape", width: 800, height: 600, margin: 24 },
  ] as const;

  for (const pagesPerSheet of [2, 4, 6] as const) {
    for (const sheet of sheetConfigs) {
      test(`lays out ${pagesPerSheet}-up on ${sheet.label} sheet without overlap`, () => {
        const layout = computeNupLayout(
          pagesPerSheet,
          sheet.width,
          sheet.height,
          sheet.margin,
        );

        expect(layout.cells).toHaveLength(pagesPerSheet);
        expect(layout.cols * layout.rows).toBe(pagesPerSheet);

        for (const cell of layout.cells) {
          expect(cell.width).toBeGreaterThan(0);
          expect(cell.height).toBeGreaterThan(0);
          expect(cell.x).toBeGreaterThanOrEqual(sheet.margin - 1e-9);
          expect(cell.x + cell.width).toBeLessThanOrEqual(
            sheet.width - sheet.margin + 1e-9,
          );
          expect(cell.y).toBeGreaterThanOrEqual(sheet.margin - 1e-9);
          expect(cell.y + cell.height).toBeLessThanOrEqual(
            sheet.height - sheet.margin + 1e-9,
          );
        }

        for (let i = 0; i < layout.cells.length; i++) {
          const a = layout.cells[i];
          if (!a) throw new Error(`Missing cell at index ${i}`);

          for (let j = i + 1; j < layout.cells.length; j++) {
            const b = layout.cells[j];
            if (!b) throw new Error(`Missing cell at index ${j}`);

            const separatedX =
              a.x + a.width <= b.x + 1e-9 || b.x + b.width <= a.x + 1e-9;
            const separatedY =
              a.y + a.height <= b.y + 1e-9 || b.y + b.height <= a.y + 1e-9;

            expect(separatedX || separatedY).toBe(true);
          }
        }

        for (let r = 0; r < layout.rows; r++) {
          for (let c = 0; c < layout.cols; c++) {
            const idx = r * layout.cols + c;
            const cell = layout.cells[idx];
            if (!cell) throw new Error(`Missing cell at row ${r}, col ${c}`);

            if (c > 0) {
              const prevCol = layout.cells[idx - 1];
              if (!prevCol)
                throw new Error(`Missing previous column cell at ${idx - 1}`);
              expect(cell.x).toBeGreaterThan(prevCol.x);
              expect(cell.y).toBeCloseTo(prevCol.y, 6);
            }

            if (r > 0) {
              const prevRow = layout.cells[(r - 1) * layout.cols + c];
              if (!prevRow) throw new Error("Missing previous row cell");
              expect(cell.y).toBeLessThan(prevRow.y);
            }
          }
        }
      });
    }
  }
});

describe("parsePageRanges", () => {
  test("parses valid ranges and deduplicates overlapping pages", () => {
    expect(parsePageRanges("1, 3-5, 8", 10)).toEqual([1, 3, 4, 5, 8]);
    expect(parsePageRanges("4, 2-4, 1-2", 5)).toEqual([1, 2, 3, 4]);
  });

  test("throws on out-of-bounds and inverted ranges", () => {
    expect(() => parsePageRanges("0", 5)).toThrow();
    expect(() => parsePageRanges("1-6", 5)).toThrow();
    expect(() => parsePageRanges("5-2", 10)).toThrow();
    expect(() => parsePageRanges("", 5)).toThrow();
    expect(() => parsePageRanges("1, ", 5)).toThrow();
    expect(() => parsePageRanges("1", 0)).toThrow();
  });
});

describe("formatOutputFilename", () => {
  test("formats standard tool suffixes", () => {
    expect(formatOutputFilename("dokumen.pdf", "merged")).toBe(
      "dokumen_merged.pdf",
    );
    expect(formatOutputFilename("kontrak.pdf", "redacted")).toBe(
      "kontrak_redacted.pdf",
    );
  });

  test("sanitizes invalid filename characters and supports custom extensions", () => {
    expect(formatOutputFilename("a:b/c*d?.pdf", "clean")).toBe(
      "a_b_c_d__clean.pdf",
    );
    expect(formatOutputFilename("scan.pdf", "ocr", "txt")).toBe("scan_ocr.txt");
    expect(formatOutputFilename("arsip.pdf", "images", ".zip")).toBe(
      "arsip_images.zip",
    );
    expect(formatOutputFilename("...", "merged")).toBe("document_merged.pdf");
  });
});
