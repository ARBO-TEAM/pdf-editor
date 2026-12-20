import { zlibSync } from "fflate";
import {
  clip,
  degrees,
  endPath,
  PDFDocument,
  popGraphicsState,
  pushGraphicsState,
  type Rotation,
  rectangle,
} from "pdf-lib";
import { z } from "zod";

export type ImagePaperSize = "original" | "A4" | "F4" | "Letter" | "A3" | "A5";
export type ImageOrientation = "auto" | "portrait" | "landscape";
export type ImageFitMode = "contain" | "cover";
export type ImageCompressionMode = "original" | "jpeg";
export type ImageRotation = 0 | 90 | 180 | 270;
export type SupportedImageMime = "image/png" | "image/jpeg" | "image/webp";

export const imageToPdfConfigSchema = z.object({
  paperSize: z.enum(["original", "A4", "F4", "Letter", "A3", "A5"]),
  orientation: z.enum(["auto", "portrait", "landscape"]),
  marginMm: z
    .number("Margin harus berupa angka.")
    .finite("Margin harus berupa angka.")
    .min(0, "Margin minimal 0 mm.")
    .max(40, "Margin maksimal 40 mm."),
  fitMode: z.enum(["contain", "cover"]),
  compressionMode: z.enum(["original", "jpeg"]),
  jpegQuality: z
    .number("Kualitas JPEG harus berupa angka.")
    .finite("Kualitas JPEG harus berupa angka.")
    .min(50, "Kualitas minimal 50%.")
    .max(100, "Kualitas maksimal 100%."),
});

export type ImageToPdfConfig = z.infer<typeof imageToPdfConfigSchema>;

export const DEFAULT_IMAGE_TO_PDF_CONFIG: ImageToPdfConfig = {
  paperSize: "A4",
  orientation: "auto",
  marginMm: 10,
  fitMode: "contain",
  compressionMode: "original",
  jpegQuality: 85,
};

export const PAPER_SIZE_OPTIONS: ReadonlyArray<{
  value: ImagePaperSize;
  label: string;
  dimensionsLabel: string;
}> = [
  { value: "A4", label: "A4", dimensionsLabel: "210 × 297 mm" },
  { value: "F4", label: "F4 / Folio", dimensionsLabel: "215 × 330 mm" },
  { value: "Letter", label: "Letter", dimensionsLabel: "215.9 × 279.4 mm" },
  { value: "A3", label: "A3", dimensionsLabel: "297 × 420 mm" },
  { value: "A5", label: "A5", dimensionsLabel: "148 × 210 mm" },
  {
    value: "original",
    label: "Sesuai Gambar",
    dimensionsLabel: "Ukuran asli",
  },
];

export const PAPER_DIMENSIONS_MM: Record<
  Exclude<ImagePaperSize, "original">,
  readonly [number, number]
> = {
  A4: [210, 297],
  F4: [215, 330],
  Letter: [215.9, 279.4],
  A3: [297, 420],
  A5: [148, 210],
};

export const MM_TO_PT = 72 / 25.4;

export interface ImageToPdfInput {
  name: string;
  type: "image/png" | "image/jpeg";
  bytes: Uint8Array;
  width: number;
  height: number;
  rotation: ImageRotation;
}

export interface ImagePageLayout {
  pageWidthPt: number;
  pageHeightPt: number;
  contentX: number;
  contentY: number;
  contentWidthPt: number;
  contentHeightPt: number;
  drawX: number;
  drawY: number;
  drawWidth: number;
  drawHeight: number;
}

const MIME_MAP: Record<string, SupportedImageMime> = {
  "image/png": "image/png",
  "image/jpeg": "image/jpeg",
  "image/jpg": "image/jpeg",
  "image/webp": "image/webp",
};

const EXT_MIME_MAP: Record<string, SupportedImageMime> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

export function detectSupportedImageMime(
  filename: string,
  mimeType: string,
): SupportedImageMime | null {
  const normalizedMime = mimeType.trim().toLowerCase();
  const matchedMime = MIME_MAP[normalizedMime];
  if (matchedMime) {
    return matchedMime;
  }

  const normalizedName = filename.trim().toLowerCase();
  const dotIndex = normalizedName.lastIndexOf(".");
  if (dotIndex === -1) {
    return null;
  }
  const ext = normalizedName.slice(dotIndex);
  return EXT_MIME_MAP[ext] ?? null;
}

export function rotateImageAngle(
  current: ImageRotation,
  delta: 90 | -90,
): ImageRotation {
  const normalized = (((current + delta) % 360) + 360) % 360;
  switch (normalized) {
    case 90:
      return 90;
    case 180:
      return 180;
    case 270:
      return 270;
    default:
      return 0;
  }
}

export function computeImagePageLayout(
  imgWidthPx: number,
  imgHeightPx: number,
  rotation: ImageRotation,
  config: ImageToPdfConfig,
): ImagePageLayout {
  const swapped = rotation === 90 || rotation === 270;
  const effW = Math.max(1, swapped ? imgHeightPx : imgWidthPx);
  const effH = Math.max(1, swapped ? imgWidthPx : imgHeightPx);
  const marginPt = Math.max(0, config.marginMm) * MM_TO_PT;

  if (config.paperSize === "original") {
    return {
      pageWidthPt: effW + marginPt * 2,
      pageHeightPt: effH + marginPt * 2,
      contentX: marginPt,
      contentY: marginPt,
      contentWidthPt: effW,
      contentHeightPt: effH,
      drawX: marginPt,
      drawY: marginPt,
      drawWidth: effW,
      drawHeight: effH,
    };
  }

  const [baseWmm, baseHmm] = PAPER_DIMENSIONS_MM[config.paperSize];
  const resolvedOrientation =
    config.orientation === "auto"
      ? effW > effH
        ? "landscape"
        : "portrait"
      : config.orientation;

  const pageWidthMm = resolvedOrientation === "landscape" ? baseHmm : baseWmm;
  const pageHeightMm = resolvedOrientation === "landscape" ? baseWmm : baseHmm;
  const pageWidthPt = pageWidthMm * MM_TO_PT;
  const pageHeightPt = pageHeightMm * MM_TO_PT;

  const contentWidthPt = Math.max(1, pageWidthPt - marginPt * 2);
  const contentHeightPt = Math.max(1, pageHeightPt - marginPt * 2);
  const contentX = (pageWidthPt - contentWidthPt) / 2;
  const contentY = (pageHeightPt - contentHeightPt) / 2;

  const scaleX = contentWidthPt / effW;
  const scaleY = contentHeightPt / effH;
  const scale =
    config.fitMode === "cover"
      ? Math.max(scaleX, scaleY)
      : Math.min(scaleX, scaleY);

  const drawWidth = effW * scale;
  const drawHeight = effH * scale;
  const drawX = contentX + (contentWidthPt - drawWidth) / 2;
  const drawY = contentY + (contentHeightPt - drawHeight) / 2;

  return {
    pageWidthPt,
    pageHeightPt,
    contentX,
    contentY,
    contentWidthPt,
    contentHeightPt,
    drawX,
    drawY,
    drawWidth,
    drawHeight,
  };
}

interface ImagePlacement {
  x: number;
  y: number;
  width: number;
  height: number;
  rotate: Rotation;
}

function resolveRotatedPlacement(
  layout: ImagePageLayout,
  rotation: ImageRotation,
): ImagePlacement {
  const { drawX, drawY, drawWidth, drawHeight } = layout;
  switch (rotation) {
    case 0:
      return {
        x: drawX,
        y: drawY,
        width: drawWidth,
        height: drawHeight,
        rotate: degrees(0),
      };
    case 90:
      return {
        x: drawX,
        y: drawY + drawHeight,
        width: drawHeight,
        height: drawWidth,
        rotate: degrees(-90),
      };
    case 180:
      return {
        x: drawX + drawWidth,
        y: drawY + drawHeight,
        width: drawWidth,
        height: drawHeight,
        rotate: degrees(180),
      };
    case 270:
      return {
        x: drawX + drawWidth,
        y: drawY,
        width: drawHeight,
        height: drawWidth,
        rotate: degrees(90),
      };
  }
}

export async function buildPdfFromImages(
  items: readonly ImageToPdfInput[],
  config: ImageToPdfConfig,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const parsedConfig = imageToPdfConfigSchema.parse(config);
  if (items.length === 0) {
    throw new Error("Pilih minimal satu gambar untuk dikonversi ke PDF.");
  }

  const doc = await PDFDocument.create();
  const shouldClip =
    parsedConfig.fitMode === "cover" && parsedConfig.paperSize !== "original";

  for (const item of items) {
    const embedded =
      item.type === "image/png"
        ? await doc.embedPng(item.bytes)
        : await doc.embedJpg(item.bytes);

    const layout = computeImagePageLayout(
      item.width,
      item.height,
      item.rotation,
      parsedConfig,
    );
    const page = doc.addPage([layout.pageWidthPt, layout.pageHeightPt]);
    const placement = resolveRotatedPlacement(layout, item.rotation);

    if (shouldClip) {
      page.pushOperators(
        pushGraphicsState(),
        rectangle(
          layout.contentX,
          layout.contentY,
          layout.contentWidthPt,
          layout.contentHeightPt,
        ),
        clip(),
        endPath(),
      );
      page.drawImage(embedded, placement);
      page.pushOperators(popGraphicsState());
    } else {
      page.drawImage(embedded, placement);
    }
  }

  const bytes = await doc.save();
  return { bytes, pageCount: items.length };
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i] ?? 0;
    const entry = CRC_TABLE[(crc ^ byte) & 0xff] ?? 0;
    crc = entry ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeU32BE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeU32BE(out, 0, data.length);
  for (let i = 0; i < 4; i++) {
    out[4 + i] = type.charCodeAt(i);
  }
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  writeU32BE(out, 8 + data.length, crc);
  return out;
}

type RgbPixel = readonly [number, number, number];

function encodeRgbPng(
  width: number,
  height: number,
  pixelAt: (x: number, y: number) => RgbPixel,
): Uint8Array {
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, width);
  writeU32BE(ihdr, 4, height);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = 1 + width * 3;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixelAt(x, y);
      const idx = rowStart + 1 + x * 3;
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
    }
  }

  const compressed = zlibSync(raw);
  const chunks = [
    signature,
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", compressed),
    makePngChunk("IEND", new Uint8Array(0)),
  ];

  const totalLen = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const png = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    png.set(chunk, offset);
    offset += chunk.length;
  }
  return png;
}

function bytesToPngFile(bytes: Uint8Array, filename: string): File {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy], filename, { type: "image/png" });
}

interface SampleSpec {
  filename: string;
  width: number;
  height: number;
  pixelAt: (x: number, y: number) => RgbPixel;
}

const SAMPLE_SPECS: readonly SampleSpec[] = [
  {
    filename: "contoh-01-sampul.png",
    width: 320,
    height: 420,
    pixelAt: (x, y) => {
      if (x < 14 || x >= 306 || y < 14 || y >= 406) {
        return [18, 42, 74];
      }
      if (y < 120) {
        const stripe = (x + y) % 32 < 8;
        return stripe ? [37, 99, 235] : [29, 78, 216];
      }
      if (y >= 165 && y < 225 && x >= 44 && x < 276) {
        return [219, 234, 254];
      }
      if (y >= 255 && y < 275 && x >= 44 && x < 210) {
        return [59, 130, 246];
      }
      if (y >= 295 && y < 310 && x >= 44 && x < 250) {
        return [148, 163, 184];
      }
      return [248, 250, 252];
    },
  },
  {
    filename: "contoh-02-foto-horizontal.png",
    width: 420,
    height: 280,
    pixelAt: (x, y) => {
      if (x < 10 || x >= 410 || y < 10 || y >= 270) {
        return [255, 255, 255];
      }
      if (y < 155) {
        const t = y / 155;
        const sunDx = x - 310;
        const sunDy = y - 68;
        if (sunDx * sunDx + sunDy * sunDy <= 32 * 32) {
          return [253, 224, 71];
        }
        return [
          Math.round(56 + t * 92),
          Math.round(189 + t * 35),
          Math.round(248 - t * 20),
        ];
      }
      const ridge =
        165 + Math.round(Math.sin(x / 46) * 20 + Math.cos(x / 23) * 8);
      if (y < ridge) {
        return [16, 122, 92];
      }
      if (y < 215) {
        return [5, 150, 105];
      }
      return [4, 120, 87];
    },
  },
  {
    filename: "contoh-03-halaman-catatan.png",
    width: 320,
    height: 420,
    pixelAt: (x, y) => {
      if (x < 10 || x >= 310 || y < 10 || y >= 410) {
        return [226, 232, 240];
      }
      if (y < 64) {
        return [217, 119, 6];
      }
      if (x >= 46 && x < 49) {
        return [239, 68, 68];
      }
      if (y >= 92 && (y - 92) % 28 === 0 && x >= 24 && x < 296) {
        return [148, 163, 184];
      }
      if (y >= 100 && y < 110 && x >= 62 && x < 236) {
        return [51, 65, 85];
      }
      if (y >= 128 && y < 138 && x >= 62 && x < 270) {
        return [71, 85, 105];
      }
      if (y >= 156 && y < 166 && x >= 62 && x < 210) {
        return [71, 85, 105];
      }
      return [255, 251, 235];
    },
  },
  {
    filename: "contoh-04-lampiran.png",
    width: 400,
    height: 300,
    pixelAt: (x, y) => {
      if (x < 12 || x >= 388 || y < 12 || y >= 288) {
        return [71, 85, 105];
      }
      if (y < 52) {
        return [124, 58, 237];
      }
      const inGridLine =
        x >= 36 &&
        x <= 364 &&
        y >= 80 &&
        y <= 260 &&
        ((x - 36) % 82 === 0 || (y - 80) % 45 === 0);
      if (inGridLine) {
        return [196, 181, 253];
      }
      if (y >= 80 && y < 125 && x >= 36 && x < 364) {
        return [237, 233, 254];
      }
      if (x >= 56 && x < 116 && y >= 155 && y < 245) {
        return [167, 139, 250];
      }
      if (x >= 146 && x < 206 && y >= 195 && y < 245) {
        return [192, 132, 252];
      }
      if (x >= 236 && x < 296 && y >= 135 && y < 245) {
        return [124, 58, 237];
      }
      return [250, 245, 255];
    },
  },
];

export function generateSampleImageFiles(): File[] {
  return SAMPLE_SPECS.map((spec) =>
    bytesToPngFile(
      encodeRgbPng(spec.width, spec.height, spec.pixelAt),
      spec.filename,
    ),
  );
}
