import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import {
  AUTO_TARGET_PROFILES,
  applyGrayscaleToRgba,
  buildPdfFromJpegPages,
  compressPageConfigSchema,
  DEFAULT_COMPRESS_PAGE_CONFIG,
  formatTargetMbLabel,
  getTargetProfiles,
  mbToBytes,
  runTargetCompressionSearch,
} from "../src/lib/pdf-compress";

const TINY_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01,
  0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x03,
  0x02, 0x02, 0x03, 0x02, 0x02, 0x03, 0x03, 0x03, 0x03, 0x04, 0x03, 0x03, 0x04,
  0x05, 0x08, 0x05, 0x05, 0x04, 0x04, 0x05, 0x0a, 0x07, 0x07, 0x06, 0x08, 0x0c,
  0x0a, 0x0c, 0x0c, 0x0b, 0x0a, 0x0b, 0x0b, 0x0d, 0x0e, 0x12, 0x10, 0x0d, 0x0e,
  0x11, 0x0e, 0x0b, 0x0b, 0x10, 0x16, 0x10, 0x11, 0x13, 0x14, 0x15, 0x15, 0x15,
  0x0c, 0x0f, 0x17, 0x18, 0x16, 0x14, 0x18, 0x12, 0x14, 0x15, 0x14, 0xff, 0xc0,
  0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4,
  0x00, 0x14, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x09, 0xff, 0xc4, 0x00, 0x14, 0x10, 0x01,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
  0xd2, 0xcf, 0x20, 0xff, 0xd9,
]);

describe("compressPageConfigSchema", () => {
  test("accepts valid default config and rejects out-of-range values", () => {
    expect(
      compressPageConfigSchema.parse(DEFAULT_COMPRESS_PAGE_CONFIG),
    ).toEqual(DEFAULT_COMPRESS_PAGE_CONFIG);

    expect(
      compressPageConfigSchema.safeParse({
        ...DEFAULT_COMPRESS_PAGE_CONFIG,
        rasterDpi: 59,
      }).success,
    ).toBe(false);
    expect(
      compressPageConfigSchema.safeParse({
        ...DEFAULT_COMPRESS_PAGE_CONFIG,
        rasterDpi: 221,
      }).success,
    ).toBe(false);
    expect(
      compressPageConfigSchema.safeParse({
        ...DEFAULT_COMPRESS_PAGE_CONFIG,
        rasterQuality: 24,
      }).success,
    ).toBe(false);
    expect(
      compressPageConfigSchema.safeParse({
        ...DEFAULT_COMPRESS_PAGE_CONFIG,
        rasterQuality: 96,
      }).success,
    ).toBe(false);
    expect(
      compressPageConfigSchema.safeParse({
        ...DEFAULT_COMPRESS_PAGE_CONFIG,
        targetMb: 0.05,
      }).success,
    ).toBe(false);
    expect(
      compressPageConfigSchema.safeParse({
        ...DEFAULT_COMPRESS_PAGE_CONFIG,
        targetMb: 101,
      }).success,
    ).toBe(false);
    expect(
      compressPageConfigSchema.safeParse({
        ...DEFAULT_COMPRESS_PAGE_CONFIG,
        targetMb: Number.NaN,
      }).success,
    ).toBe(false);
  });
});

describe("mbToBytes and formatTargetMbLabel", () => {
  test("converts MB to exact binary MiB bytes", () => {
    expect(mbToBytes(0.5)).toBe(524_288);
    expect(mbToBytes(1)).toBe(1_048_576);
    expect(mbToBytes(10)).toBe(10_485_760);
  });

  test("formats sub-1 MB as KB and >= 1 MB cleanly", () => {
    expect(formatTargetMbLabel(0.5)).toBe("512 KB");
    expect(formatTargetMbLabel(0.25)).toBe("256 KB");
    expect(formatTargetMbLabel(1)).toBe("1 MB");
    expect(formatTargetMbLabel(10)).toBe("10 MB");
    expect(formatTargetMbLabel(1.5)).toBe("1.5 MB");
    expect(formatTargetMbLabel(2.34)).toBe("2.3 MB");
  });
});

describe("applyGrayscaleToRgba", () => {
  test("converts RGB to BT.601 luma in-place while preserving alpha", () => {
    const rgba = new Uint8ClampedArray([
      255, 0, 0, 128, 0, 255, 0, 255, 0, 0, 255, 42,
    ]);
    applyGrayscaleToRgba(rgba);

    expect(Array.from(rgba)).toEqual([
      76, 76, 76, 128, 150, 150, 150, 255, 29, 29, 29, 42,
    ]);
  });
});

describe("buildPdfFromJpegPages", () => {
  test("builds a PDF preserving exact original page pt dimensions", async () => {
    const bytes = await buildPdfFromJpegPages([
      { jpegBytes: TINY_JPEG_BYTES, widthPt: 595.28, heightPt: 841.89 },
      { jpegBytes: TINY_JPEG_BYTES, widthPt: 842, heightPt: 595 },
    ]);

    expect(bytes.byteLength).toBeGreaterThan(0);
    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBe(2);

    const p1 = loaded.getPages()[0]?.getSize();
    const p2 = loaded.getPages()[1]?.getSize();
    expect(p1?.width).toBeCloseTo(595.28, 1);
    expect(p1?.height).toBeCloseTo(841.89, 1);
    expect(p2?.width).toBeCloseTo(842, 1);
    expect(p2?.height).toBeCloseTo(595, 1);
  });

  test("rejects empty page lists and invalid dimensions", async () => {
    await expect(buildPdfFromJpegPages([])).rejects.toThrow();
    await expect(
      buildPdfFromJpegPages([
        { jpegBytes: TINY_JPEG_BYTES, widthPt: 0, heightPt: 400 },
      ]),
    ).rejects.toThrow();
  });
});

describe("getTargetProfiles", () => {
  test("includes grayscale fallback when enabled and omits it when disabled", () => {
    const withGray = getTargetProfiles(true);
    expect(withGray).toHaveLength(AUTO_TARGET_PROFILES.length);
    expect(withGray.some((p) => p.grayscale)).toBe(true);

    const colorOnly = getTargetProfiles(false);
    expect(colorOnly.length).toBeLessThan(withGray.length);
    expect(colorOnly.every((p) => !p.grayscale)).toBe(true);
  });
});

describe("runTargetCompressionSearch", () => {
  test("returns baseline immediately when baseline already fits target", async () => {
    const baseline = new Uint8Array(500);
    let calls = 0;

    const result = await runTargetCompressionSearch(
      1000,
      AUTO_TARGET_PROFILES,
      async () => {
        calls += 1;
        return new Uint8Array(100);
      },
      baseline,
    );

    expect(calls).toBe(0);
    expect(result.metTarget).toBe(true);
    expect(result.usedBaseline).toBe(true);
    expect(result.appliedProfile).toBeNull();
    expect(result.bestBytes).toBe(baseline);
    expect(result.attempts).toEqual([]);
  });

  test("stops at the first (highest-quality) profile that meets target", async () => {
    const profiles = AUTO_TARGET_PROFILES.slice(0, 4);
    const sizes = [1500, 950, 700, 400];
    const calledIds: string[] = [];

    const result = await runTargetCompressionSearch(
      1000,
      profiles,
      async (profile, index) => {
        calledIds.push(profile.id);
        return new Uint8Array(sizes[index] ?? 2000);
      },
      new Uint8Array(2000),
    );

    expect(calledIds).toEqual([profiles[0]!.id, profiles[1]!.id]);
    expect(result.metTarget).toBe(true);
    expect(result.usedBaseline).toBe(false);
    expect(result.appliedProfile?.id).toBe(profiles[1]!.id);
    expect(result.bestBytes.byteLength).toBe(950);
    expect(result.attempts).toHaveLength(2);
    expect(result.attempts[0]?.metTarget).toBe(false);
    expect(result.attempts[1]?.metTarget).toBe(true);
  });

  test("returns smallest overall result when no profile meets target", async () => {
    const profiles = AUTO_TARGET_PROFILES.slice(0, 3);
    const sizes = [1800, 1200, 1400];

    const result = await runTargetCompressionSearch(
      1000,
      profiles,
      async (_profile, index) => new Uint8Array(sizes[index] ?? 2000),
      new Uint8Array(2000),
    );

    expect(result.metTarget).toBe(false);
    expect(result.usedBaseline).toBe(false);
    expect(result.appliedProfile?.id).toBe(profiles[1]!.id);
    expect(result.bestBytes.byteLength).toBe(1200);
    expect(result.attempts).toHaveLength(3);
  });

  test("keeps baseline when all raster profiles end up larger than baseline", async () => {
    const baseline = new Uint8Array(1100);
    const profiles = AUTO_TARGET_PROFILES.slice(0, 2);

    const result = await runTargetCompressionSearch(
      1000,
      profiles,
      async () => new Uint8Array(1600),
      baseline,
    );

    expect(result.metTarget).toBe(false);
    expect(result.usedBaseline).toBe(true);
    expect(result.appliedProfile).toBeNull();
    expect(result.bestBytes).toBe(baseline);
  });
});
