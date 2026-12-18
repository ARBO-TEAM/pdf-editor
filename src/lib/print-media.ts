import type { PDFFont } from "pdf-lib";
import { z } from "zod";
import { mmToPt } from "./pdf-math";

export interface ImageDpiReportRow {
  page: number;
  imageIndex: number;
  pixelWidth: number;
  pixelHeight: number;
  estimatedDpi: number;
  status: "siap-cetak" | "peringatan";
}

export const printCheckConfigSchema = z.object({
  mode: z.enum(["grayscale", "high-contrast-bw"]),
  renderDpi: z.union([z.literal(150), z.literal(200), z.literal(300)]),
  minDpiThreshold: z.union([z.literal(150), z.literal(300)]),
});

export type PrintCheckConfig = z.infer<typeof printCheckConfigSchema>;

export function estimateImageDpi(
  pixelWidth: number,
  pixelHeight: number,
  pageWidthPt: number,
  pageHeightPt: number,
): number {
  if (
    !Number.isFinite(pixelWidth) ||
    !Number.isFinite(pixelHeight) ||
    !Number.isFinite(pageWidthPt) ||
    !Number.isFinite(pageHeightPt) ||
    pixelWidth <= 0 ||
    pixelHeight <= 0 ||
    pageWidthPt <= 0 ||
    pageHeightPt <= 0
  ) {
    return 0;
  }

  const pageWidthIn = pageWidthPt / 72;
  const pageHeightIn = pageHeightPt / 72;
  if (pageWidthIn <= 0 || pageHeightIn <= 0) {
    return 0;
  }

  return Math.round(
    Math.min(pixelWidth / pageWidthIn, pixelHeight / pageHeightIn),
  );
}

export function evaluateDpiStatus(
  dpi: number,
  minDpi: number,
): "siap-cetak" | "peringatan" {
  return dpi >= minDpi ? "siap-cetak" : "peringatan";
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

export function formatDpiReportCsv(
  rows: ReadonlyArray<ImageDpiReportRow>,
  minDpi: number,
): string {
  const header = [
    "Halaman",
    "Indeks Gambar",
    "Lebar Piksel",
    "Tinggi Piksel",
    "Estimasi DPI",
    "Ambang Minimum DPI",
    "Status",
  ].join(",");

  if (rows.length === 0) {
    return header;
  }

  const body = rows.map((row) =>
    [
      row.page,
      row.imageIndex,
      row.pixelWidth,
      row.pixelHeight,
      row.estimatedDpi,
      minDpi,
      row.status,
    ]
      .map(escapeCsvCell)
      .join(","),
  );

  return [header, ...body].join("\n");
}

export function applyGrayscaleToRgba(
  data: Uint8ClampedArray,
  mode: PrintCheckConfig["mode"],
  bwThreshold = 165,
): void {
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const out =
      mode === "high-contrast-bw"
        ? lum >= bwThreshold
          ? 255
          : 0
        : Math.round(lum);
    data[i] = out;
    data[i + 1] = out;
    data[i + 2] = out;
  }
}

export const CONTACT_SHEET_PAPERS_MM = {
  A4: { width: 210, height: 297 },
  A3: { width: 297, height: 420 },
  Letter: { width: 215.9, height: 279.4 },
} as const;

export const contactSheetConfigSchema = z.object({
  paperPreset: z.enum(["A4", "A3", "Letter"]),
  orientation: z.enum(["portrait", "landscape"]),
  cols: z.number().int().min(1).max(6),
  rows: z.number().int().min(1).max(6),
  marginMm: z.number().min(5).max(30),
  gapMm: z.number().min(2).max(20),
  headerTitle: z.string().max(100),
  showCaptions: z.boolean(),
  showBorder: z.boolean(),
  bgTone: z.enum(["white", "paper", "dark"]),
});

export type ContactSheetConfig = z.infer<typeof contactSheetConfigSchema>;

export interface ContactCellRect {
  x: number;
  y: number;
  width: number;
  height: number;
  captionY: number;
  imageHeight: number;
}

export interface ContactSheetTonePalette {
  label: string;
  bg: readonly [number, number, number];
  cellBg: readonly [number, number, number];
  ink: readonly [number, number, number];
  muted: readonly [number, number, number];
  border: readonly [number, number, number];
}

export const CONTACT_SHEET_TONES: Record<
  ContactSheetConfig["bgTone"],
  ContactSheetTonePalette
> = {
  white: {
    label: "Putih",
    bg: [1, 1, 1],
    cellBg: [0.98, 0.98, 0.98],
    ink: [0.11, 0.12, 0.14],
    muted: [0.35, 0.38, 0.43],
    border: [0.82, 0.84, 0.87],
  },
  paper: {
    label: "Kertas Hangat",
    bg: [0.965, 0.961, 0.945],
    cellBg: [1, 1, 1],
    ink: [0.11, 0.12, 0.14],
    muted: [0.32, 0.35, 0.39],
    border: [0.83, 0.81, 0.77],
  },
  dark: {
    label: "Gelap",
    bg: [0.09, 0.1, 0.12],
    cellBg: [0.14, 0.16, 0.19],
    ink: [0.93, 0.94, 0.95],
    muted: [0.68, 0.72, 0.76],
    border: [0.27, 0.3, 0.35],
  },
};

export function getContactSheetDimensionsPt(
  paperPreset: ContactSheetConfig["paperPreset"],
  orientation: ContactSheetConfig["orientation"],
): { width: number; height: number } {
  const paper = CONTACT_SHEET_PAPERS_MM[paperPreset];
  const shortPt = mmToPt(Math.min(paper.width, paper.height));
  const longPt = mmToPt(Math.max(paper.width, paper.height));
  return orientation === "landscape"
    ? { width: longPt, height: shortPt }
    : { width: shortPt, height: longPt };
}

export function computeContactSheetGrid(params: {
  sheetW: number;
  sheetH: number;
  cols: number;
  rows: number;
  marginPt: number;
  gapPt: number;
  headerHeightPt: number;
  captionHeightPt: number;
}): ContactCellRect[] {
  const {
    sheetW,
    sheetH,
    cols,
    rows,
    marginPt,
    gapPt,
    headerHeightPt,
    captionHeightPt,
  } = params;

  if (
    cols < 1 ||
    rows < 1 ||
    !Number.isInteger(cols) ||
    !Number.isInteger(rows) ||
    sheetW <= 0 ||
    sheetH <= 0
  ) {
    return [];
  }

  const safeMargin = Math.max(0, marginPt);
  const safeGap = Math.max(0, gapPt);
  const safeHeader = Math.max(0, headerHeightPt);

  const usableW = Math.max(0, sheetW - safeMargin * 2);
  const gridTopY = sheetH - safeMargin - safeHeader;
  const usableH = Math.max(0, gridTopY - safeMargin);

  const cellW = Math.max(0, (usableW - safeGap * (cols - 1)) / cols);
  const cellH = Math.max(0, (usableH - safeGap * (rows - 1)) / rows);
  const safeCaptionH = Math.min(Math.max(0, captionHeightPt), cellH);
  const imageHeight = Math.max(0, cellH - safeCaptionH);

  const cells: ContactCellRect[] = [];

  for (let r = 0; r < rows; r++) {
    const y = gridTopY - (r + 1) * cellH - r * safeGap;
    const captionY =
      safeCaptionH > 0 ? y + Math.min(4, safeCaptionH * 0.25) : y;

    for (let c = 0; c < cols; c++) {
      const x = safeMargin + c * (cellW + safeGap);
      cells.push({
        x,
        y,
        width: cellW,
        height: cellH,
        captionY,
        imageHeight,
      });
    }
  }

  return cells;
}

const WIN_ANSI_REPLACEMENTS: Record<string, string> = {
  "\u2018": "'",
  "\u2019": "'",
  "\u201C": '"',
  "\u201D": '"',
  "\u2013": "-",
  "\u2014": "-",
  "\u2026": "...",
  "\u2022": "-",
  "\t": " ",
  "\r": " ",
  "\n": " ",
};

export function sanitizeWinAnsi(text: string): string {
  let out = "";
  for (const ch of text.normalize("NFC")) {
    const mapped = WIN_ANSI_REPLACEMENTS[ch];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    const code = ch.codePointAt(0) ?? 63;
    out +=
      (code >= 32 && code <= 126) || (code >= 160 && code <= 255) ? ch : "?";
  }
  return out;
}

export function truncateWinAnsiToWidth(
  rawText: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string {
  const clean = sanitizeWinAnsi(rawText).trim();
  if (!clean || maxWidth <= 0) {
    return "";
  }
  if (font.widthOfTextAtSize(clean, fontSize) <= maxWidth) {
    return clean;
  }

  const ellipsis = "...";
  const ellipsisW = font.widthOfTextAtSize(ellipsis, fontSize);
  if (ellipsisW >= maxWidth) {
    return "";
  }

  let end = clean.length - 1;
  while (
    end > 0 &&
    font.widthOfTextAtSize(clean.slice(0, end), fontSize) + ellipsisW > maxWidth
  ) {
    end -= 1;
  }

  return `${clean.slice(0, end).trimEnd()}${ellipsis}`;
}
