import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import {
  buildColorModePdf,
  detectDarkBackground,
  pdfColorModeSchema,
  transformRgbaForColorMode,
} from "../src/lib/pdf-color-mode";

const TINY_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02,
  0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44,
  0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x00, 0x03, 0x01, 0x01,
  0x00, 0x18, 0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

function makeSolidRgba(
  r: number,
  g: number,
  b: number,
  a = 255,
  pixels = 16,
): Uint8ClampedArray {
  const arr = new Uint8ClampedArray(pixels * 4);
  for (let i = 0; i < pixels; i++) {
    const o = i * 4;
    arr[o] = r;
    arr[o + 1] = g;
    arr[o + 2] = b;
    arr[o + 3] = a;
  }
  return arr;
}

describe("pdfColorModeSchema", () => {
  test("applies sensible defaults and validates DPI and contrast ranges", () => {
    const parsed = pdfColorModeSchema.parse({ mode: "dark-night" });
    expect(parsed).toEqual({
      mode: "dark-night",
      dpi: 150,
      contrast: 105,
      grayscale: false,
      preserveLightPages: true,
    });

    expect(
      pdfColorModeSchema.safeParse({ mode: "dark-night", dpi: 99 }).success,
    ).toBe(false);
    expect(
      pdfColorModeSchema.safeParse({ mode: "dark-night", dpi: 221 }).success,
    ).toBe(false);
    expect(
      pdfColorModeSchema.safeParse({ mode: "dark-night", contrast: 75 })
        .success,
    ).toBe(false);
    expect(
      pdfColorModeSchema.safeParse({ mode: "dark-night", contrast: 160 })
        .success,
    ).toBe(false);
  });
});

describe("detectDarkBackground", () => {
  test("identifies dark slides vs light documents accurately", () => {
    const darkSlide = makeSolidRgba(18, 24, 38, 255, 100);
    const darkResult = detectDarkBackground(darkSlide);
    expect(darkResult.isDark).toBe(true);
    expect(darkResult.avgLuminance).toBeLessThan(115);

    const lightDoc = makeSolidRgba(248, 248, 248, 255, 100);
    const lightResult = detectDarkBackground(lightDoc);
    expect(lightResult.isDark).toBe(false);
    expect(lightResult.avgLuminance).toBeGreaterThan(240);

    const largeDark = makeSolidRgba(20, 20, 20, 255, 10_000);
    expect(detectDarkBackground(largeDark).isDark).toBe(true);

    expect(detectDarkBackground(new Uint8ClampedArray(0))).toEqual({
      isDark: false,
      avgLuminance: 255,
    });
  });
});

describe("transformRgbaForColorMode", () => {
  test("maps pure white and pure black to exact palette endpoints for all 4 modes", () => {
    const twoPixels = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 180]);
    const snapshot = new Uint8ClampedArray(twoPixels);

    const darkNight = transformRgbaForColorMode(twoPixels, "dark-night");
    expect(Array.from(darkNight.slice(0, 4))).toEqual([0x14, 0x18, 0x21, 255]);
    expect(Array.from(darkNight.slice(4, 8))).toEqual([0xe8, 0xed, 0xf5, 180]);
    expect(Array.from(twoPixels)).toEqual(Array.from(snapshot));

    const darkSepia = transformRgbaForColorMode(twoPixels, "dark-sepia");
    expect(Array.from(darkSepia.slice(0, 4))).toEqual([0x1e, 0x1a, 0x15, 255]);
    expect(Array.from(darkSepia.slice(4, 8))).toEqual([0xef, 0xe3, 0xce, 180]);

    const lightSepia = transformRgbaForColorMode(twoPixels, "light-sepia");
    expect(Array.from(lightSepia.slice(0, 4))).toEqual([0xf6, 0xee, 0xdb, 255]);
    expect(Array.from(lightSepia.slice(4, 8))).toEqual([0x26, 0x20, 0x18, 180]);

    const slideLight = transformRgbaForColorMode(
      twoPixels,
      "slide-dark-to-light",
    );
    expect(Array.from(slideLight.slice(0, 4))).toEqual([0x18, 0x1c, 0x24, 255]);
    expect(Array.from(slideLight.slice(4, 8))).toEqual([0xff, 0xff, 0xff, 180]);
  });

  test("preserves chromatic hue during smart inversion and supports neutral grayscale", () => {
    const redPixel = new Uint8ClampedArray([220, 30, 30, 255]);
    const invertedRed = transformRgbaForColorMode(redPixel, "dark-night", {
      contrast: 100,
    });
    expect(invertedRed[0]).toBeGreaterThan(invertedRed[1] ?? 0);
    expect(invertedRed[0]).toBeGreaterThan(invertedRed[2] ?? 0);

    const graySlide = transformRgbaForColorMode(
      new Uint8ClampedArray([15, 30, 60, 255, 240, 200, 80, 255]),
      "slide-dark-to-light",
      { grayscale: true },
    );
    expect(graySlide[0]).toBe(graySlide[1]);
    expect(graySlide[1]).toBe(graySlide[2]);
    expect(graySlide[4]).toBe(graySlide[5]);
    expect(graySlide[5]).toBe(graySlide[6]);
    expect(graySlide[0] ?? 0).toBeGreaterThan(graySlide[4] ?? 255);
  });

  test("increases mid-tone separation when contrast is raised", () => {
    const midPair = new Uint8ClampedArray([
      160, 160, 160, 255, 95, 95, 95, 255,
    ]);
    const lowContrast = transformRgbaForColorMode(midPair, "light-sepia", {
      contrast: 85,
    });
    const highContrast = transformRgbaForColorMode(midPair, "light-sepia", {
      contrast: 145,
    });

    const lowDiff = Math.abs((lowContrast[0] ?? 0) - (lowContrast[4] ?? 0));
    const highDiff = Math.abs((highContrast[0] ?? 0) - (highContrast[4] ?? 0));
    expect(highDiff).toBeGreaterThan(lowDiff);
  });
});

describe("buildColorModePdf", () => {
  test("embeds PNG pages preserving exact original page pt dimensions", async () => {
    const result = await buildColorModePdf([
      { pngBytes: TINY_PNG_BYTES, widthPt: 960, heightPt: 540 },
      { pngBytes: TINY_PNG_BYTES, widthPt: 595.28, heightPt: 841.89 },
    ]);

    expect(result.pageCount).toBe(2);
    expect(result.bytes.byteLength).toBeGreaterThan(0);

    const loaded = await PDFDocument.load(result.bytes);
    expect(loaded.getPageCount()).toBe(2);

    const page1 = loaded.getPages()[0]?.getSize();
    const page2 = loaded.getPages()[1]?.getSize();
    expect(page1?.width).toBeCloseTo(960, 1);
    expect(page1?.height).toBeCloseTo(540, 1);
    expect(page2?.width).toBeCloseTo(595.28, 1);
    expect(page2?.height).toBeCloseTo(841.89, 1);
  });

  test("rejects empty page lists and invalid page dimensions", async () => {
    await expect(buildColorModePdf([])).rejects.toThrow();
    await expect(
      buildColorModePdf([
        { pngBytes: TINY_PNG_BYTES, widthPt: 0, heightPt: 540 },
      ]),
    ).rejects.toThrow();
  });
});
