import { describe, expect, test } from "bun:test";
import {
  cropSchema,
  dataPackConfigSchema,
  headerFooterSchema,
  lpseSplitSizeSchema,
  nupSchema,
  ocrSchema,
  outputFilenameSchema,
  pageRangeSchema,
  paperResizeSchema,
  pdfFileSchema,
  posterTilingSchema,
  protectSchema,
  scaleCalibrationSchema,
  takeoffMeasurementConfigSchema,
  titleBlockRegionSchema,
  unlockSchema,
  watermarkSchema,
} from "../src/lib/schemas";

describe("pdfFileSchema", () => {
  test("accepts valid PDF files within size limits", () => {
    expect(
      pdfFileSchema.safeParse({
        name: "laporan.pdf",
        size: 1024,
        type: "application/pdf",
      }).success,
    ).toBe(true);

    expect(
      pdfFileSchema.safeParse({
        name: "tanpa-ekstensi",
        size: 512,
        type: "application/pdf",
      }).success,
    ).toBe(true);
  });

  test("rejects non-PDF files, empty files, and oversized files", () => {
    expect(
      pdfFileSchema.safeParse({
        name: "foto.png",
        size: 1024,
        type: "image/png",
      }).success,
    ).toBe(false);

    expect(
      pdfFileSchema.safeParse({
        name: "kosong.pdf",
        size: 0,
        type: "application/pdf",
      }).success,
    ).toBe(false);

    expect(
      pdfFileSchema.safeParse({
        name: "besar.pdf",
        size: 200 * 1024 * 1024 + 1,
        type: "application/pdf",
      }).success,
    ).toBe(false);
  });
});

describe("outputFilenameSchema", () => {
  test("accepts safe filenames and rejects traversal or invalid characters", () => {
    expect(outputFilenameSchema.safeParse("dokumen_merged.pdf").success).toBe(
      true,
    );
    expect(outputFilenameSchema.safeParse("   ").success).toBe(false);
    expect(outputFilenameSchema.safeParse("../secret.pdf").success).toBe(false);
    expect(outputFilenameSchema.safeParse("bad:name?.pdf").success).toBe(false);
    expect(outputFilenameSchema.safeParse("a".repeat(161)).success).toBe(false);
  });
});

describe("pageRangeSchema", () => {
  test("validates syntax and maxPages bounds", () => {
    const unbounded = pageRangeSchema();
    expect(unbounded.safeParse("1-3, 5").success).toBe(true);
    expect(unbounded.safeParse("5-2").success).toBe(false);
    expect(unbounded.safeParse("0").success).toBe(false);
    expect(unbounded.safeParse("abc").success).toBe(false);

    const bounded = pageRangeSchema(10);
    expect(bounded.safeParse("1-10").success).toBe(true);
    expect(bounded.safeParse("1-11").success).toBe(false);
    expect(bounded.safeParse("").success).toBe(false);
  });
});

describe("paperResizeSchema", () => {
  test("validates presets, dimensions, and scale modes", () => {
    expect(
      paperResizeSchema.safeParse({
        preset: "A4",
        widthMm: 210,
        heightMm: 297,
        mode: "fit",
      }).success,
    ).toBe(true);

    expect(
      paperResizeSchema.safeParse({
        preset: "Custom",
        widthMm: 19,
        heightMm: 297,
        mode: "fill",
      }).success,
    ).toBe(false);

    expect(
      paperResizeSchema.safeParse({
        preset: "B5",
        widthMm: 176,
        heightMm: 250,
        mode: "fit",
      }).success,
    ).toBe(false);
  });
});

describe("nupSchema", () => {
  test("validates pagesPerSheet, preset, and marginMm", () => {
    expect(
      nupSchema.safeParse({
        pagesPerSheet: 4,
        preset: "F4",
        marginMm: 10,
      }).success,
    ).toBe(true);

    expect(
      nupSchema.safeParse({
        pagesPerSheet: 3,
        preset: "A4",
        marginMm: 10,
      }).success,
    ).toBe(false);

    expect(
      nupSchema.safeParse({
        pagesPerSheet: 2,
        preset: "Letter",
        marginMm: 41,
      }).success,
    ).toBe(false);
  });
});

describe("headerFooterSchema", () => {
  test("validates 6 zones, typography bounds, and 6-digit hex color", () => {
    expect(
      headerFooterSchema.safeParse({
        topLeft: "{filename}",
        topCenter: "",
        topRight: "{date}",
        bottomLeft: "Rahasia",
        bottomCenter: "{page}/{total}",
        bottomRight: "",
        fontSize: 10,
        marginPt: 24,
        colorHex: "#1e293b",
      }).success,
    ).toBe(true);

    expect(
      headerFooterSchema.safeParse({
        topLeft: "",
        topCenter: "",
        topRight: "",
        bottomLeft: "",
        bottomCenter: "",
        bottomRight: "",
        fontSize: 5,
        marginPt: 24,
        colorHex: "#1e293b",
      }).success,
    ).toBe(false);

    expect(
      headerFooterSchema.safeParse({
        topLeft: "",
        topCenter: "",
        topRight: "",
        bottomLeft: "",
        bottomCenter: "",
        bottomRight: "",
        fontSize: 10,
        marginPt: 24,
        colorHex: "123456",
      }).success,
    ).toBe(false);
  });
});

describe("watermarkSchema", () => {
  test("validates text, opacity, fontSize, rotation, and colorHex", () => {
    expect(
      watermarkSchema.safeParse({
        text: "RAHASIA",
        opacity: 0.3,
        fontSize: 48,
        rotation: -45,
        colorHex: "#ef4444",
      }).success,
    ).toBe(true);

    expect(
      watermarkSchema.safeParse({
        text: "   ",
        opacity: 0.3,
        fontSize: 48,
        rotation: 0,
        colorHex: "#ef4444",
      }).success,
    ).toBe(false);

    expect(
      watermarkSchema.safeParse({
        text: "DRAFT",
        opacity: 0.01,
        fontSize: 48,
        rotation: 0,
        colorHex: "#ef4444",
      }).success,
    ).toBe(false);
  });
});

describe("protectSchema and unlockSchema", () => {
  test("validates protection settings and password lengths", () => {
    expect(
      protectSchema.safeParse({
        userPassword: "secret",
        ownerPassword: "",
        bits: 256,
        allowPrint: true,
        allowExtract: false,
        allowModify: false,
        allowAnnotate: true,
      }).success,
    ).toBe(true);

    expect(
      protectSchema.safeParse({
        userPassword: "",
        ownerPassword: "",
        bits: 128,
        allowPrint: true,
        allowExtract: true,
        allowModify: true,
        allowAnnotate: true,
      }).success,
    ).toBe(false);

    expect(
      protectSchema.safeParse({
        userPassword: "secret",
        ownerPassword: "",
        bits: 64,
        allowPrint: true,
        allowExtract: true,
        allowModify: true,
        allowAnnotate: true,
      }).success,
    ).toBe(false);

    expect(unlockSchema.safeParse({ password: "secret" }).success).toBe(true);
    expect(unlockSchema.safeParse({ password: "" }).success).toBe(false);
  });
});

describe("cropSchema", () => {
  test("validates non-negative margins up to 200mm", () => {
    expect(
      cropSchema.safeParse({
        topMm: 10,
        rightMm: 15,
        bottomMm: 10,
        leftMm: 15,
      }).success,
    ).toBe(true);

    expect(
      cropSchema.safeParse({
        topMm: -1,
        rightMm: 0,
        bottomMm: 0,
        leftMm: 0,
      }).success,
    ).toBe(false);

    expect(
      cropSchema.safeParse({
        topMm: 0,
        rightMm: 201,
        bottomMm: 0,
        leftMm: 0,
      }).success,
    ).toBe(false);
  });
});

describe("ocrSchema", () => {
  test("validates language selection and output mode", () => {
    expect(
      ocrSchema.safeParse({
        languages: ["ind", "eng"],
        outputMode: "pdf",
      }).success,
    ).toBe(true);

    expect(
      ocrSchema.safeParse({
        languages: [],
        outputMode: "txt",
      }).success,
    ).toBe(false);

    expect(
      ocrSchema.safeParse({
        languages: ["fra"],
        outputMode: "txt",
      }).success,
    ).toBe(false);
  });
});

describe("scaleCalibrationSchema", () => {
  test("validates calibration mode, known length, and integer scale denominator", () => {
    expect(
      scaleCalibrationSchema.safeParse({
        mode: "two-point",
        knownLengthMm: 5000,
        scaleDenominator: 100,
      }).success,
    ).toBe(true);

    expect(
      scaleCalibrationSchema.safeParse({
        mode: "ratio",
        knownLengthMm: 1,
        scaleDenominator: 5000,
      }).success,
    ).toBe(true);

    expect(
      scaleCalibrationSchema.safeParse({
        mode: "two-point",
        knownLengthMm: 0,
        scaleDenominator: 100,
      }).success,
    ).toBe(false);

    expect(
      scaleCalibrationSchema.safeParse({
        mode: "ratio",
        knownLengthMm: 1000,
        scaleDenominator: 100.5,
      }).success,
    ).toBe(false);

    expect(
      scaleCalibrationSchema.safeParse({
        mode: "invalid",
        knownLengthMm: 1000,
        scaleDenominator: 100,
      }).success,
    ).toBe(false);
  });
});

describe("takeoffMeasurementConfigSchema", () => {
  test("validates slab thickness, concrete density, and trimmed pieceMark", () => {
    expect(
      takeoffMeasurementConfigSchema.safeParse({
        thicknessMm: 200,
        densityTonPerM3: 2.4,
        pieceMark: "PC-01",
      }).success,
    ).toBe(true);

    expect(
      takeoffMeasurementConfigSchema.safeParse({
        thicknessMm: 9,
        densityTonPerM3: 2.4,
        pieceMark: "PC-01",
      }).success,
    ).toBe(false);

    expect(
      takeoffMeasurementConfigSchema.safeParse({
        thicknessMm: 200,
        densityTonPerM3: 5.5,
        pieceMark: "PC-01",
      }).success,
    ).toBe(false);

    expect(
      takeoffMeasurementConfigSchema.safeParse({
        thicknessMm: 200,
        densityTonPerM3: 2.4,
        pieceMark: "   ",
      }).success,
    ).toBe(false);
  });
});

describe("posterTilingSchema", () => {
  test("validates paper preset, orientation, overlap, scale, and flags", () => {
    expect(
      posterTilingSchema.safeParse({
        targetPreset: "A3",
        orientation: "auto",
        overlapMm: 10,
        scalePercent: 100,
        addCutMarks: true,
        addLabels: true,
      }).success,
    ).toBe(true);

    expect(
      posterTilingSchema.safeParse({
        targetPreset: "F4",
        orientation: "portrait",
        overlapMm: 10,
        scalePercent: 100,
        addCutMarks: false,
        addLabels: false,
      }).success,
    ).toBe(false);

    expect(
      posterTilingSchema.safeParse({
        targetPreset: "A4",
        orientation: "landscape",
        overlapMm: 31,
        scalePercent: 100,
        addCutMarks: true,
        addLabels: false,
      }).success,
    ).toBe(false);

    expect(
      posterTilingSchema.safeParse({
        targetPreset: "Letter",
        orientation: "auto",
        overlapMm: 0,
        scalePercent: 20,
        addCutMarks: true,
        addLabels: true,
      }).success,
    ).toBe(false);
  });
});

describe("lpseSplitSizeSchema", () => {
  test("validates split size bounds between 1 and 100 MB", () => {
    expect(lpseSplitSizeSchema.safeParse({ maxMb: 10 }).success).toBe(true);
    expect(lpseSplitSizeSchema.safeParse({ maxMb: 20 }).success).toBe(true);
    expect(lpseSplitSizeSchema.safeParse({ maxMb: 0.5 }).success).toBe(false);
    expect(lpseSplitSizeSchema.safeParse({ maxMb: 101 }).success).toBe(false);
  });
});

describe("dataPackConfigSchema", () => {
  test("validates packType, Bates options, boolean flags, and LPSE limit", () => {
    const parsed = dataPackConfigSchema.safeParse({
      packType: "lpse",
      batesPrefix: "  LELANG  ",
      batesStart: 1,
      addToc: true,
      addDividers: true,
      addPageNumbers: false,
      lpseLimitMb: 10,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.batesPrefix).toBe("LELANG");
    }

    expect(
      dataPackConfigSchema.safeParse({
        packType: "pho",
        batesPrefix: "",
        batesStart: 99999,
        addToc: false,
        addDividers: false,
        addPageNumbers: true,
        lpseLimitMb: 20,
      }).success,
    ).toBe(true);

    expect(
      dataPackConfigSchema.safeParse({
        packType: "other",
        batesPrefix: "DOC",
        batesStart: 1,
        addToc: true,
        addDividers: true,
        addPageNumbers: true,
        lpseLimitMb: 10,
      }).success,
    ).toBe(false);

    expect(
      dataPackConfigSchema.safeParse({
        packType: "lpse",
        batesPrefix: "A".repeat(25),
        batesStart: 1,
        addToc: true,
        addDividers: true,
        addPageNumbers: true,
        lpseLimitMb: 10,
      }).success,
    ).toBe(false);

    expect(
      dataPackConfigSchema.safeParse({
        packType: "lpse",
        batesPrefix: "DOC",
        batesStart: 0,
        addToc: true,
        addDividers: true,
        addPageNumbers: true,
        lpseLimitMb: 15,
      }).success,
    ).toBe(false);
  });
});

describe("titleBlockRegionSchema", () => {
  test("validates normalized title block crop coordinates", () => {
    expect(
      titleBlockRegionSchema.safeParse({
        nx: 0.65,
        ny: 0.75,
        nw: 0.35,
        nh: 0.25,
      }).success,
    ).toBe(true);

    expect(
      titleBlockRegionSchema.safeParse({
        nx: 0.96,
        ny: 0.5,
        nw: 0.2,
        nh: 0.2,
      }).success,
    ).toBe(false);

    expect(
      titleBlockRegionSchema.safeParse({
        nx: 0.1,
        ny: 0.1,
        nw: 0.04,
        nh: 0.2,
      }).success,
    ).toBe(false);

    expect(
      titleBlockRegionSchema.safeParse({
        nx: -0.01,
        ny: 0.1,
        nw: 0.5,
        nh: 1.01,
      }).success,
    ).toBe(false);
  });
});
