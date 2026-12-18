import { z } from "zod";

const MAX_PDF_BYTES = 200 * 1024 * 1024;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const UNSAFE_FILENAME_RE = /[\\/:*?"<>|]/;

export const pdfFileSchema = z
  .object({
    name: z.string(),
    size: z.number(),
    type: z.string(),
  })
  .refine(
    (file) =>
      file.name.toLowerCase().endsWith(".pdf") ||
      file.type === "application/pdf",
    { message: "File must be a PDF (.pdf or application/pdf)" },
  )
  .refine((file) => file.size > 0 && file.size <= MAX_PDF_BYTES, {
    message: "PDF size must be between 1 byte and 200 MB",
  });

export const outputFilenameSchema = z
  .string()
  .trim()
  .min(1, "Filename is required")
  .max(160, "Filename must be 160 characters or fewer")
  .refine((name) => !name.includes("..") && !UNSAFE_FILENAME_RE.test(name), {
    message: "Filename contains invalid path or special characters",
  });

export function pageRangeSchema(maxPages?: number) {
  return z
    .string()
    .trim()
    .min(1, "Page range is required")
    .refine(
      (value) => {
        const segments = value.split(",");
        for (const raw of segments) {
          const part = raw.trim();
          const match = /^(\d+)(?:-(\d+))?$/.exec(part);
          if (!match || match[1] === undefined) return false;

          const start = Number(match[1]);
          const end = match[2] !== undefined ? Number(match[2]) : start;

          if (start < 1 || start > end) return false;
          if (maxPages !== undefined && end > maxPages) return false;
        }
        return true;
      },
      {
        message:
          maxPages !== undefined
            ? `Enter valid page ranges between 1 and ${maxPages} (e.g. 1-3, 5)`
            : "Enter valid page ranges (e.g. 1-3, 5)",
      },
    );
}

export const paperResizeSchema = z.object({
  preset: z.enum(["A4", "F4", "Letter", "Custom"]),
  widthMm: z.number().min(20).max(2000),
  heightMm: z.number().min(20).max(2000),
  mode: z.enum(["fit", "fill"]),
});

export const nupSchema = z.object({
  pagesPerSheet: z.union([z.literal(2), z.literal(4), z.literal(6)]),
  preset: z.enum(["A4", "F4", "Letter"]),
  marginMm: z.number().min(0).max(40),
});

export const headerFooterSchema = z.object({
  topLeft: z.string().max(120),
  topCenter: z.string().max(120),
  topRight: z.string().max(120),
  bottomLeft: z.string().max(120),
  bottomCenter: z.string().max(120),
  bottomRight: z.string().max(120),
  fontSize: z.number().min(6).max(36),
  marginPt: z.number().min(8).max(100),
  colorHex: z.string().regex(HEX_COLOR_RE, "Color must be a 6-digit hex code"),
});

export const pageNumberSchema = z.object({
  position: z.enum([
    "bottom-center",
    "bottom-right",
    "bottom-left",
    "top-center",
    "top-right",
    "top-left",
  ]),
  format: z.enum(["number", "page-of-total", "dash"]),
  startFrom: z.number().int().min(1).max(9999),
  fontSize: z.number().min(6).max(36),
  marginPt: z.number().min(8).max(100),
});

export const watermarkSchema = z.object({
  text: z.string().trim().min(1).max(120),
  opacity: z.number().min(0.05).max(1),
  fontSize: z.number().min(12).max(144),
  rotation: z.number().min(-180).max(180),
  colorHex: z.string().regex(HEX_COLOR_RE, "Color must be a 6-digit hex code"),
});

export const metadataSchema = z.object({
  title: z.string().max(300),
  author: z.string().max(200),
  subject: z.string().max(500),
  keywords: z.string().max(500),
  creator: z.string().max(200),
  producer: z.string().max(200),
});

export const protectSchema = z.object({
  userPassword: z.string().min(1).max(128),
  ownerPassword: z.string().max(128),
  bits: z.union([z.literal(256), z.literal(128)]),
  allowPrint: z.boolean(),
  allowExtract: z.boolean(),
  allowModify: z.boolean(),
  allowAnnotate: z.boolean(),
});

export const unlockSchema = z.object({
  password: z.string().min(1).max(128),
});

export const cropSchema = z.object({
  topMm: z.number().min(0).max(200),
  rightMm: z.number().min(0).max(200),
  bottomMm: z.number().min(0).max(200),
  leftMm: z.number().min(0).max(200),
});

export const ocrSchema = z.object({
  languages: z.array(z.enum(["eng", "ind"])).min(1),
  outputMode: z.enum(["txt", "md", "csv", "pdf"]),
  preprocess: z.enum(["none", "contrast", "bw"]).default("none"),
});

export const compressSchema = z.object({
  level: z.enum(["low", "medium", "high"]),
  useQpdf: z.boolean(),
});

export const scaleCalibrationSchema = z.object({
  mode: z.enum(["two-point", "ratio"]),
  knownLengthMm: z.number().min(1).max(1_000_000),
  scaleDenominator: z.number().int().min(1).max(5000),
});

export const takeoffMeasurementConfigSchema = z.object({
  thicknessMm: z.number().min(10).max(5000),
  densityTonPerM3: z.number().min(0.5).max(5),
  pieceMark: z.string().trim().min(1).max(40),
});

export const posterTilingSchema = z.object({
  targetPreset: z.enum(["A3", "A4", "Letter"]),
  orientation: z.enum(["auto", "portrait", "landscape"]),
  overlapMm: z.number().min(0).max(30),
  scalePercent: z.number().min(25).max(200),
  addCutMarks: z.boolean(),
  addLabels: z.boolean(),
});

export const lpseSplitSizeSchema = z.object({
  maxMb: z.number().min(1).max(100),
});

export const dataPackConfigSchema = z.object({
  packType: z.enum(["lpse", "pho"]),
  batesPrefix: z.string().trim().max(24),
  batesStart: z.number().int().min(1).max(99999),
  addToc: z.boolean(),
  addDividers: z.boolean(),
  addPageNumbers: z.boolean(),
  lpseLimitMb: z.union([z.literal(10), z.literal(20)]),
});

export const titleBlockRegionSchema = z.object({
  nx: z.number().min(0).max(0.95),
  ny: z.number().min(0).max(0.95),
  nw: z.number().min(0.05).max(1),
  nh: z.number().min(0.05).max(1),
});

export const auditConfigSchema = z.object({
  limitMb: z.union([z.literal(10), z.literal(20)]),
});

export const batchPipelineSchema = z.object({
  enableCompress: z.boolean(),
  compressLevel: z.enum(["low", "medium", "high"]),
  limitMb: z.union([z.literal(10), z.literal(20)]),
  enableWatermark: z.boolean(),
  watermarkText: z.string().trim().max(120),
  enableHeaderFooter: z.boolean(),
  headerRight: z.string().max(120),
  enableFlatten: z.boolean(),
  enableProtect: z.boolean(),
  userPassword: z.string().max(128),
});

export const formFieldConfigSchema = z.object({
  fieldName: z.string().trim().min(1).max(60),
  fieldType: z.enum(["text", "checkbox", "dropdown"]),
  optionsText: z.string().max(240),
  fontSize: z.number().min(8).max(24),
});

export const parafAllPagesSchema = z.object({
  mode: z.enum(["all", "range", "except-first"]),
  rangeText: z.string().max(80),
  position: z.enum(["bottom-right", "bottom-left", "top-right", "top-left"]),
  widthPt: z.number().min(24).max(160),
  marginPt: z.number().min(8).max(80),
  addMeteraiGuide: z.boolean(),
});
