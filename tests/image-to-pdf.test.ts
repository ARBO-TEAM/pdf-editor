import { describe, expect, test } from "bun:test";
import { unzlibSync } from "fflate";
import { PDFArray, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import {
  buildPdfFromImages,
  computeImagePageLayout,
  DEFAULT_IMAGE_TO_PDF_CONFIG,
  detectSupportedImageMime,
  generateSampleImageFiles,
  type ImagePaperSize,
  type ImageRotation,
  type ImageToPdfConfig,
  type ImageToPdfInput,
  imageToPdfConfigSchema,
  MM_TO_PT,
  PAPER_DIMENSIONS_MM,
  PAPER_SIZE_OPTIONS,
  rotateImageAngle,
} from "../src/lib/image-to-pdf";

function extractContentStream(doc: PDFDocument, pageIndex: number): string {
  const page = doc.getPage(pageIndex);
  const contents = page.node.Contents();
  if (!contents) {
    return "";
  }

  const streams: PDFRawStream[] = [];
  if (contents instanceof PDFRawStream) {
    streams.push(contents);
  } else if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i++) {
      const entry = contents.lookup(i);
      if (entry instanceof PDFRawStream) {
        streams.push(entry);
      }
    }
  }

  const decoder = new TextDecoder("latin1");
  return streams
    .map((stream) => {
      const filter = stream.dict.get(PDFName.of("Filter"));
      const isFlate =
        filter instanceof PDFName && filter.asString() === "/FlateDecode";
      const bytes = isFlate
        ? unzlibSync(stream.getContents())
        : stream.getContents();
      return decoder.decode(bytes);
    })
    .join("\n");
}

function transformUnitSquare(
  matrix: readonly [number, number, number, number, number, number],
  u: number,
  v: number,
): readonly [number, number] {
  const [a, b, c, d, e, f] = matrix;
  return [a * u + c * v + e, b * u + d * v + f];
}

function parseCombinedCtmForDraw(
  content: string,
): readonly [number, number, number, number, number, number] {
  const drawIndex = content.search(/\/\S+\s+Do/);
  expect(drawIndex).toBeGreaterThanOrEqual(0);
  const beforeDraw = content.slice(0, drawIndex);
  const cmMatches = [
    ...beforeDraw.matchAll(
      /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+cm/g,
    ),
  ];
  expect(cmMatches.length).toBeGreaterThan(0);

  let current: [number, number, number, number, number, number] = [
    1, 0, 0, 1, 0, 0,
  ];
  for (const match of cmMatches) {
    const next: [number, number, number, number, number, number] = [
      Number(match[1]),
      Number(match[2]),
      Number(match[3]),
      Number(match[4]),
      Number(match[5]),
      Number(match[6]),
    ];
    const [a1, b1, c1, d1, e1, f1] = next;
    const [a2, b2, c2, d2, e2, f2] = current;
    current = [
      a1 * a2 + b1 * c2,
      a1 * b2 + b1 * d2,
      c1 * a2 + d1 * c2,
      c1 * b2 + d1 * d2,
      e1 * a2 + f1 * c2 + e2,
      e1 * b2 + f1 * d2 + f2,
    ];
  }
  return current;
}

describe("detectSupportedImageMime", () => {
  test("recognizes PNG, JPEG, JPG, and WebP by MIME type", () => {
    expect(detectSupportedImageMime("file.bin", "image/png")).toBe("image/png");
    expect(detectSupportedImageMime("file.bin", "image/jpeg")).toBe(
      "image/jpeg",
    );
    expect(detectSupportedImageMime("file.bin", " IMAGE/JPG ")).toBe(
      "image/jpeg",
    );
    expect(detectSupportedImageMime("file.bin", "image/webp")).toBe(
      "image/webp",
    );
  });

  test("falls back to lowercase filename extension when MIME is empty or generic", () => {
    expect(detectSupportedImageMime("scan.PNG", "")).toBe("image/png");
    expect(
      detectSupportedImageMime("photo.JPG", "application/octet-stream"),
    ).toBe("image/jpeg");
    expect(detectSupportedImageMime("photo.jpeg", "")).toBe("image/jpeg");
    expect(detectSupportedImageMime("asset.WebP", "")).toBe("image/webp");
  });

  test("returns null for unsupported types and extensions", () => {
    expect(detectSupportedImageMime("doc.pdf", "application/pdf")).toBeNull();
    expect(detectSupportedImageMime("anim.gif", "image/gif")).toBeNull();
    expect(detectSupportedImageMime("vector.svg", "image/svg+xml")).toBeNull();
    expect(detectSupportedImageMime("noext", "")).toBeNull();
  });
});

describe("rotateImageAngle", () => {
  test("wraps clockwise and counter-clockwise across all 4 angles", () => {
    expect(rotateImageAngle(0, 90)).toBe(90);
    expect(rotateImageAngle(90, 90)).toBe(180);
    expect(rotateImageAngle(180, 90)).toBe(270);
    expect(rotateImageAngle(270, 90)).toBe(0);

    expect(rotateImageAngle(0, -90)).toBe(270);
    expect(rotateImageAngle(270, -90)).toBe(180);
    expect(rotateImageAngle(180, -90)).toBe(90);
    expect(rotateImageAngle(90, -90)).toBe(0);
  });
});

describe("imageToPdfConfigSchema", () => {
  test("accepts default config and boundary values", () => {
    expect(imageToPdfConfigSchema.parse(DEFAULT_IMAGE_TO_PDF_CONFIG)).toEqual(
      DEFAULT_IMAGE_TO_PDF_CONFIG,
    );
    expect(
      imageToPdfConfigSchema.parse({
        ...DEFAULT_IMAGE_TO_PDF_CONFIG,
        marginMm: 0,
        jpegQuality: 50,
      }).marginMm,
    ).toBe(0);
    expect(
      imageToPdfConfigSchema.parse({
        ...DEFAULT_IMAGE_TO_PDF_CONFIG,
        marginMm: 40,
        jpegQuality: 100,
      }).jpegQuality,
    ).toBe(100);
  });

  test("rejects out-of-range and non-finite numeric fields", () => {
    expect(
      imageToPdfConfigSchema.safeParse({
        ...DEFAULT_IMAGE_TO_PDF_CONFIG,
        marginMm: -1,
      }).success,
    ).toBe(false);
    expect(
      imageToPdfConfigSchema.safeParse({
        ...DEFAULT_IMAGE_TO_PDF_CONFIG,
        marginMm: 41,
      }).success,
    ).toBe(false);
    expect(
      imageToPdfConfigSchema.safeParse({
        ...DEFAULT_IMAGE_TO_PDF_CONFIG,
        marginMm: Number.NaN,
      }).success,
    ).toBe(false);
    expect(
      imageToPdfConfigSchema.safeParse({
        ...DEFAULT_IMAGE_TO_PDF_CONFIG,
        jpegQuality: 49,
      }).success,
    ).toBe(false);
    expect(
      imageToPdfConfigSchema.safeParse({
        ...DEFAULT_IMAGE_TO_PDF_CONFIG,
        jpegQuality: 101,
      }).success,
    ).toBe(false);
    expect(
      imageToPdfConfigSchema.safeParse({
        ...DEFAULT_IMAGE_TO_PDF_CONFIG,
        jpegQuality: Number.POSITIVE_INFINITY,
      }).success,
    ).toBe(false);
  });

  test("exposes all expected paper size options", () => {
    const values = PAPER_SIZE_OPTIONS.map((option) => option.value);
    expect(values).toContain("original");
    expect(values).toContain("A4");
    expect(values).toContain("F4");
    expect(values).toContain("Letter");
    expect(values).toContain("A3");
    expect(values).toContain("A5");
  });
});

describe("computeImagePageLayout", () => {
  test("computes original page size with margins and rotation swap", () => {
    const config: ImageToPdfConfig = {
      ...DEFAULT_IMAGE_TO_PDF_CONFIG,
      paperSize: "original",
      marginMm: 10,
    };
    const marginPt = 10 * MM_TO_PT;

    const upright = computeImagePageLayout(400, 200, 0, config);
    expect(upright.pageWidthPt).toBeCloseTo(400 + marginPt * 2, 5);
    expect(upright.pageHeightPt).toBeCloseTo(200 + marginPt * 2, 5);
    expect(upright.drawX).toBeCloseTo(marginPt, 5);
    expect(upright.drawY).toBeCloseTo(marginPt, 5);
    expect(upright.drawWidth).toBeCloseTo(400, 5);
    expect(upright.drawHeight).toBeCloseTo(200, 5);

    const rotated = computeImagePageLayout(400, 200, 90, config);
    expect(rotated.pageWidthPt).toBeCloseTo(200 + marginPt * 2, 5);
    expect(rotated.pageHeightPt).toBeCloseTo(400 + marginPt * 2, 5);
    expect(rotated.drawWidth).toBeCloseTo(200, 5);
    expect(rotated.drawHeight).toBeCloseTo(400, 5);
  });

  test("matches exact standard paper dimensions including Indonesian F4", () => {
    const sizes: Array<Exclude<ImagePaperSize, "original">> = [
      "A4",
      "F4",
      "Letter",
      "A3",
      "A5",
    ];
    for (const paperSize of sizes) {
      const [wMm, hMm] = PAPER_DIMENSIONS_MM[paperSize];
      const layout = computeImagePageLayout(300, 500, 0, {
        ...DEFAULT_IMAGE_TO_PDF_CONFIG,
        paperSize,
        orientation: "portrait",
        marginMm: 0,
      });
      expect(layout.pageWidthPt).toBeCloseTo(wMm * MM_TO_PT, 5);
      expect(layout.pageHeightPt).toBeCloseTo(hMm * MM_TO_PT, 5);
    }
    expect(PAPER_DIMENSIONS_MM.F4).toEqual([215, 330]);
  });

  test("resolves auto, portrait, and landscape orientation with rotation", () => {
    const autoBase: ImageToPdfConfig = {
      ...DEFAULT_IMAGE_TO_PDF_CONFIG,
      paperSize: "A4",
      orientation: "auto",
      marginMm: 10,
    };

    const portraitAuto = computeImagePageLayout(300, 500, 0, autoBase);
    expect(portraitAuto.pageHeightPt).toBeGreaterThan(portraitAuto.pageWidthPt);

    const landscapeAuto = computeImagePageLayout(500, 300, 0, autoBase);
    expect(landscapeAuto.pageWidthPt).toBeGreaterThan(
      landscapeAuto.pageHeightPt,
    );

    const rotatedAuto = computeImagePageLayout(300, 500, 90, autoBase);
    expect(rotatedAuto.pageWidthPt).toBeGreaterThan(rotatedAuto.pageHeightPt);

    const forcedPortrait = computeImagePageLayout(500, 300, 0, {
      ...autoBase,
      orientation: "portrait",
    });
    expect(forcedPortrait.pageHeightPt).toBeGreaterThan(
      forcedPortrait.pageWidthPt,
    );

    const forcedLandscape = computeImagePageLayout(300, 500, 0, {
      ...autoBase,
      orientation: "landscape",
    });
    expect(forcedLandscape.pageWidthPt).toBeGreaterThan(
      forcedLandscape.pageHeightPt,
    );
  });

  test("scales and centers contain versus cover within content box", () => {
    const base: ImageToPdfConfig = {
      ...DEFAULT_IMAGE_TO_PDF_CONFIG,
      paperSize: "A4",
      orientation: "portrait",
      marginMm: 10,
    };

    const contain = computeImagePageLayout(600, 300, 0, {
      ...base,
      fitMode: "contain",
    });
    expect(contain.drawWidth).toBeCloseTo(contain.contentWidthPt, 5);
    expect(contain.drawHeight).toBeLessThan(contain.contentHeightPt);
    expect(contain.drawX).toBeCloseTo(contain.contentX, 5);
    expect(contain.drawY).toBeCloseTo(
      contain.contentY + (contain.contentHeightPt - contain.drawHeight) / 2,
      5,
    );

    const cover = computeImagePageLayout(600, 300, 0, {
      ...base,
      fitMode: "cover",
    });
    expect(cover.drawHeight).toBeCloseTo(cover.contentHeightPt, 5);
    expect(cover.drawWidth).toBeGreaterThan(cover.contentWidthPt);
    expect(cover.drawX).toBeCloseTo(
      cover.contentX + (cover.contentWidthPt - cover.drawWidth) / 2,
      5,
    );
    expect(cover.drawY).toBeCloseTo(cover.contentY, 5);
  });

  test("clamps content box to at least 1 pt on extreme margins", () => {
    const layout = computeImagePageLayout(400, 400, 0, {
      ...DEFAULT_IMAGE_TO_PDF_CONFIG,
      paperSize: "A5",
      marginMm: 200,
    });
    expect(layout.contentWidthPt).toBe(1);
    expect(layout.contentHeightPt).toBe(1);
    expect(layout.contentX).toBeCloseTo((layout.pageWidthPt - 1) / 2, 5);
    expect(layout.contentY).toBeCloseTo((layout.pageHeightPt - 1) / 2, 5);
  });
});

describe("buildPdfFromImages", () => {
  test("throws an Indonesian error when given no images", async () => {
    await expect(
      buildPdfFromImages([], DEFAULT_IMAGE_TO_PDF_CONFIG),
    ).rejects.toThrow("Pilih minimal satu gambar");
  });

  test("validates config with Zod before generating PDF", async () => {
    const sample = generateSampleImageFiles()[0]!;
    const input: ImageToPdfInput = {
      name: sample.name,
      type: "image/png",
      bytes: new Uint8Array(await sample.arrayBuffer()),
      width: 320,
      height: 420,
      rotation: 0,
    };
    await expect(
      buildPdfFromImages([input], {
        ...DEFAULT_IMAGE_TO_PDF_CONFIG,
        marginMm: 99,
      }),
    ).rejects.toThrow();
  });

  test("maps all 4 clockwise rotations to exact bounding box and corner orientation", async () => {
    const sample = generateSampleImageFiles()[1]!;
    const sampleBytes = new Uint8Array(await sample.arrayBuffer());
    const rotations: readonly ImageRotation[] = [0, 90, 180, 270];
    const items: ImageToPdfInput[] = rotations.map((rotation) => ({
      name: `${rotation}-${sample.name}`,
      type: "image/png",
      bytes: sampleBytes,
      width: 420,
      height: 280,
      rotation,
    }));

    const config: ImageToPdfConfig = {
      ...DEFAULT_IMAGE_TO_PDF_CONFIG,
      paperSize: "A4",
      orientation: "auto",
      marginMm: 10,
      fitMode: "contain",
    };
    const result = await buildPdfFromImages(items, config);
    expect(result.pageCount).toBe(4);

    const doc = await PDFDocument.load(result.bytes);
    expect(doc.getPageCount()).toBe(4);

    for (let i = 0; i < rotations.length; i++) {
      const rotation = rotations[i]!;
      const layout = computeImagePageLayout(420, 280, rotation, config);
      const page = doc.getPage(i);
      expect(page.getWidth()).toBeCloseTo(layout.pageWidthPt, 3);
      expect(page.getHeight()).toBeCloseTo(layout.pageHeightPt, 3);

      const content = extractContentStream(doc, i);
      expect(content).not.toMatch(/\bW\s+n\b/);

      const ctm = parseCombinedCtmForDraw(content);
      const corners = [
        transformUnitSquare(ctm, 0, 0),
        transformUnitSquare(ctm, 1, 0),
        transformUnitSquare(ctm, 0, 1),
        transformUnitSquare(ctm, 1, 1),
      ];
      const xs = corners.map((pt) => pt[0]);
      const ys = corners.map((pt) => pt[1]);

      expect(Math.min(...xs)).toBeCloseTo(layout.drawX, 2);
      expect(Math.max(...xs)).toBeCloseTo(layout.drawX + layout.drawWidth, 2);
      expect(Math.min(...ys)).toBeCloseTo(layout.drawY, 2);
      expect(Math.max(...ys)).toBeCloseTo(layout.drawY + layout.drawHeight, 2);

      const topLeft = corners[2]!;
      const expectedTopLeft: Record<ImageRotation, readonly [number, number]> =
        {
          0: [layout.drawX, layout.drawY + layout.drawHeight],
          90: [
            layout.drawX + layout.drawWidth,
            layout.drawY + layout.drawHeight,
          ],
          180: [layout.drawX + layout.drawWidth, layout.drawY],
          270: [layout.drawX, layout.drawY],
        };
      expect(topLeft[0]).toBeCloseTo(expectedTopLeft[rotation][0], 2);
      expect(topLeft[1]).toBeCloseTo(expectedTopLeft[rotation][1], 2);
    }
  });

  test("emits clipping operators matching the content box when fitMode is cover on a standard paper size", async () => {
    const sample = generateSampleImageFiles()[1]!;
    const input: ImageToPdfInput = {
      name: sample.name,
      type: "image/png",
      bytes: new Uint8Array(await sample.arrayBuffer()),
      width: 420,
      height: 280,
      rotation: 0,
    };

    const config: ImageToPdfConfig = {
      ...DEFAULT_IMAGE_TO_PDF_CONFIG,
      paperSize: "F4",
      orientation: "portrait",
      marginMm: 12,
      fitMode: "cover",
    };
    const layout = computeImagePageLayout(420, 280, 0, config);
    const result = await buildPdfFromImages([input], config);
    const doc = await PDFDocument.load(result.bytes);
    const content = extractContentStream(doc, 0);

    const clipMatch = content.match(
      /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+re\s+W\s+n\b/,
    );
    expect(clipMatch).not.toBeNull();
    expect(Number(clipMatch?.[1])).toBeCloseTo(layout.contentX, 2);
    expect(Number(clipMatch?.[2])).toBeCloseTo(layout.contentY, 2);
    expect(Number(clipMatch?.[3])).toBeCloseTo(layout.contentWidthPt, 2);
    expect(Number(clipMatch?.[4])).toBeCloseTo(layout.contentHeightPt, 2);
    expect(content).toMatch(/\bq\b/);
    expect(content).toMatch(/\bQ\b/);
  });

  test("does not emit clipping operators when paperSize is original even if fitMode is cover", async () => {
    const sample = generateSampleImageFiles()[0]!;
    const input: ImageToPdfInput = {
      name: sample.name,
      type: "image/png",
      bytes: new Uint8Array(await sample.arrayBuffer()),
      width: 320,
      height: 420,
      rotation: 0,
    };

    const result = await buildPdfFromImages([input], {
      ...DEFAULT_IMAGE_TO_PDF_CONFIG,
      paperSize: "original",
      fitMode: "cover",
    });
    const doc = await PDFDocument.load(result.bytes);
    const content = extractContentStream(doc, 0);

    expect(content).not.toMatch(/\bW\s+n\b/);
  });
});

describe("generateSampleImageFiles", () => {
  test("produces 4 distinct valid PNG files mixing portrait and landscape", async () => {
    const files = generateSampleImageFiles();
    expect(files.map((file) => file.name)).toEqual([
      "contoh-01-sampul.png",
      "contoh-02-foto-horizontal.png",
      "contoh-03-halaman-catatan.png",
      "contoh-04-lampiran.png",
    ]);

    const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
    const probeDoc = await PDFDocument.create();
    const byteStrings = new Set<string>();
    const inputs: ImageToPdfInput[] = [];

    for (const file of files) {
      expect(file.type).toBe("image/png");
      const bytes = new Uint8Array(await file.arrayBuffer());
      expect([...bytes.slice(0, 8)]).toEqual(pngSignature);
      const embedded = await probeDoc.embedPng(bytes);
      expect(embedded.width).toBeGreaterThan(0);
      expect(embedded.height).toBeGreaterThan(0);
      byteStrings.add(Buffer.from(bytes).toString("base64"));
      inputs.push({
        name: file.name,
        type: "image/png",
        bytes,
        width: embedded.width,
        height: embedded.height,
        rotation: 0,
      });
    }

    expect(byteStrings.size).toBe(4);

    const pdf = await buildPdfFromImages(inputs, {
      ...DEFAULT_IMAGE_TO_PDF_CONFIG,
      paperSize: "A4",
      orientation: "auto",
    });
    expect(pdf.pageCount).toBe(4);
    const loaded = await PDFDocument.load(pdf.bytes);
    const orientations = Array.from({ length: 4 }, (_, idx) => {
      const page = loaded.getPage(idx);
      return page.getWidth() > page.getHeight() ? "landscape" : "portrait";
    });
    expect(orientations).toEqual([
      "portrait",
      "landscape",
      "portrait",
      "landscape",
    ]);
  });
});
