import { PDFDocument, type PDFFont, rgb, StandardFonts } from "pdf-lib";
import { z } from "zod";
import {
  buildDrawingFilename,
  type DataPackSlotPreset,
  formatBatesLabel,
  type TitleBlockEntry,
} from "./indonesian-standards";
import { mmToPt } from "./pdf-math";
import { applyPdfOutlines, type PdfOutlineEntry } from "./pdf-outlines";
import type { NormalizedTextItem } from "./pdf-worker";
import { dataPackConfigSchema, titleBlockRegionSchema } from "./schemas";

export type DataPackConfig = z.infer<typeof dataPackConfigSchema>;
export type TitleBlockRegion = z.infer<typeof titleBlockRegionSchema>;

export interface PackSlotInputItem {
  name: string;
  buffer: ArrayBuffer;
  pageCount: number;
}

export interface PackSlotGroup {
  slot: DataPackSlotPreset;
  items: PackSlotInputItem[];
}

export interface TenderPackTocEntry {
  code: string;
  label: string;
  startPage: number;
  pageCount: number;
}

export interface TenderPackBuildResult {
  bytes: Uint8Array;
  totalPages: number;
  tocEntries: TenderPackTocEntry[];
}

export interface LpseSplitChunk {
  startPage: number;
  endPage: number;
  bytes: Uint8Array;
  oversizedSinglePage: boolean;
}

export interface LpseSplitResult {
  chunks: LpseSplitChunk[];
  oversizedPages: number[];
}

const A4_WIDTH_PT = mmToPt(210);
const A4_HEIGHT_PT = mmToPt(297);
const TOC_ROWS_PER_PAGE = 20;
const BYTES_PER_MIB = 1024 * 1024;

function toWinAnsiSafe(text: string): string {
  return text.replace(/[^\x20-\x7E\xA0-\xFF]/g, " ").trim();
}

function fitTextToWidth(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string {
  const clean = toWinAnsiSafe(text);
  if (font.widthOfTextAtSize(clean, fontSize) <= maxWidth) {
    return clean;
  }
  const ellipsis = "...";
  let trimmed = clean;
  while (
    trimmed.length > 0 &&
    font.widthOfTextAtSize(`${trimmed}${ellipsis}`, fontSize) > maxWidth
  ) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed ? `${trimmed.trimEnd()}${ellipsis}` : ellipsis;
}

function drawTocPages(
  doc: PDFDocument,
  entries: TenderPackTocEntry[],
  config: DataPackConfig,
  totalPages: number,
  helvetica: PDFFont,
  helveticaBold: PDFFont,
): void {
  const tocPageCount = Math.max(
    1,
    Math.ceil(entries.length / TOC_ROWS_PER_PAGE),
  );
  const heading =
    config.packType === "lpse"
      ? "DAFTAR ISI PAKET DOKUMEN LELANG (LPSE / SPSE)"
      : "DAFTAR ISI PAKET SERAH TERIMA (PHO / FHO)";
  const dateLabel = new Date().toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  for (let p = 0; p < tocPageCount; p++) {
    const page = doc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
    const margin = 48;
    const contentWidth = A4_WIDTH_PT - margin * 2;
    let y = A4_HEIGHT_PT - 58;

    page.drawRectangle({
      x: margin,
      y: y - 4,
      width: 4,
      height: 28,
      color: rgb(0.17, 0.37, 0.37),
    });

    page.drawText(heading, {
      x: margin + 12,
      y: y + 8,
      size: 13,
      font: helveticaBold,
      color: rgb(0.11, 0.12, 0.14),
    });
    page.drawText(
      toWinAnsiSafe(
        `Tanggal Susun: ${dateLabel}  |  Total Halaman: ${totalPages}  |  Batas LPSE: ${config.lpseLimitMb} MB`,
      ),
      {
        x: margin + 12,
        y: y - 7,
        size: 8.5,
        font: helvetica,
        color: rgb(0.35, 0.39, 0.44),
      },
    );

    y -= 38;
    page.drawLine({
      start: { x: margin, y },
      end: { x: A4_WIDTH_PT - margin, y },
      thickness: 1,
      color: rgb(0.75, 0.78, 0.82),
    });

    y -= 20;
    const colCodeX = margin;
    const colTitleX = margin + 74;
    const colStartX = margin + contentWidth - 115;
    const colCountX = margin + contentWidth - 50;

    page.drawText("Kode", {
      x: colCodeX,
      y,
      size: 9,
      font: helveticaBold,
      color: rgb(0.2, 0.24, 0.29),
    });
    page.drawText("Bagian Dokumen", {
      x: colTitleX,
      y,
      size: 9,
      font: helveticaBold,
      color: rgb(0.2, 0.24, 0.29),
    });
    page.drawText("Hal. Mulai", {
      x: colStartX,
      y,
      size: 9,
      font: helveticaBold,
      color: rgb(0.2, 0.24, 0.29),
    });
    page.drawText("Jml. Hal", {
      x: colCountX,
      y,
      size: 9,
      font: helveticaBold,
      color: rgb(0.2, 0.24, 0.29),
    });

    y -= 8;
    page.drawLine({
      start: { x: margin, y },
      end: { x: A4_WIDTH_PT - margin, y },
      thickness: 0.75,
      color: rgb(0.84, 0.86, 0.89),
    });

    const slice = entries.slice(
      p * TOC_ROWS_PER_PAGE,
      (p + 1) * TOC_ROWS_PER_PAGE,
    );

    for (const row of slice) {
      y -= 26;
      page.drawText(toWinAnsiSafe(row.code), {
        x: colCodeX,
        y,
        size: 9.5,
        font: helveticaBold,
        color: rgb(0.17, 0.37, 0.37),
      });
      page.drawText(
        fitTextToWidth(row.label, helvetica, 9.5, colStartX - colTitleX - 12),
        {
          x: colTitleX,
          y,
          size: 9.5,
          font: helvetica,
          color: rgb(0.14, 0.16, 0.19),
        },
      );
      page.drawText(String(row.startPage), {
        x: colStartX + 16,
        y,
        size: 9.5,
        font: helveticaBold,
        color: rgb(0.14, 0.16, 0.19),
      });
      page.drawText(String(row.pageCount), {
        x: colCountX + 14,
        y,
        size: 9.5,
        font: helvetica,
        color: rgb(0.35, 0.39, 0.44),
      });

      page.drawLine({
        start: { x: margin, y: y - 9 },
        end: { x: A4_WIDTH_PT - margin, y: y - 9 },
        thickness: 0.4,
        color: rgb(0.9, 0.91, 0.93),
      });
    }
  }
}

function drawDividerPage(
  doc: PDFDocument,
  group: PackSlotGroup,
  helvetica: PDFFont,
  helveticaBold: PDFFont,
): void {
  const page = doc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
  const margin = 56;
  const centerY = A4_HEIGHT_PT * 0.56;

  page.drawRectangle({
    x: margin,
    y: centerY - 24,
    width: 6,
    height: 112,
    color: rgb(0.17, 0.37, 0.37),
  });

  page.drawText(toWinAnsiSafe(`BAGIAN ${group.slot.code}`), {
    x: margin + 20,
    y: centerY + 68,
    size: 12,
    font: helveticaBold,
    color: rgb(0.17, 0.37, 0.37),
  });

  page.drawText(
    fitTextToWidth(
      group.slot.label,
      helveticaBold,
      20,
      A4_WIDTH_PT - margin * 2 - 24,
    ),
    {
      x: margin + 20,
      y: centerY + 38,
      size: 20,
      font: helveticaBold,
      color: rgb(0.11, 0.12, 0.14),
    },
  );

  page.drawText(
    fitTextToWidth(
      group.slot.description,
      helvetica,
      10.5,
      A4_WIDTH_PT - margin * 2 - 24,
    ),
    {
      x: margin + 20,
      y: centerY + 14,
      size: 10.5,
      font: helvetica,
      color: rgb(0.35, 0.39, 0.44),
    },
  );

  const totalSlotPages = group.items.reduce(
    (sum, item) => sum + item.pageCount,
    0,
  );
  page.drawText(
    toWinAnsiSafe(
      `Lampiran (${group.items.length} file · ${totalSlotPages} halaman):`,
    ),
    {
      x: margin + 20,
      y: centerY - 18,
      size: 9.5,
      font: helveticaBold,
      color: rgb(0.24, 0.28, 0.33),
    },
  );

  group.items.slice(0, 8).forEach((item, idx) => {
    const line = `${idx + 1}. ${item.name} (${item.pageCount} hal)`;
    page.drawText(
      fitTextToWidth(line, helvetica, 9, A4_WIDTH_PT - margin * 2 - 30),
      {
        x: margin + 26,
        y: centerY - 36 - idx * 15,
        size: 9,
        font: helvetica,
        color: rgb(0.35, 0.39, 0.44),
      },
    );
  });
}

/**
 * Assemble a structured Indonesian tender (LPSE) or handover (PHO/FHO) PDF pack
 * with optional Table of Contents, section divider sheets, page numbering, and Bates stamps.
 */
export async function buildTenderPackPdf(
  slotGroups: ReadonlyArray<PackSlotGroup>,
  config: DataPackConfig,
  options: { addOutlines?: boolean } = {},
): Promise<TenderPackBuildResult> {
  const filledGroups = slotGroups.filter((group) => group.items.length > 0);
  if (filledGroups.length === 0) {
    throw new Error("Unggah minimal 1 file PDF ke salah satu slot dokumen.");
  }

  const tocPageCount = config.addToc
    ? Math.max(1, Math.ceil(filledGroups.length / TOC_ROWS_PER_PAGE))
    : 0;

  let cursorPage = 1 + tocPageCount;
  const tocEntries: TenderPackTocEntry[] = filledGroups.map((group) => {
    const contentPages = group.items.reduce(
      (sum, item) => sum + item.pageCount,
      0,
    );
    const startPage = cursorPage;
    cursorPage += (config.addDividers ? 1 : 0) + contentPages;
    return {
      code: group.slot.code,
      label: group.slot.label,
      startPage,
      pageCount: contentPages,
    };
  });

  const totalPages = cursorPage - 1;
  const merged = await PDFDocument.create();
  const helvetica = await merged.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await merged.embedFont(StandardFonts.HelveticaBold);

  if (config.addToc) {
    drawTocPages(
      merged,
      tocEntries,
      config,
      totalPages,
      helvetica,
      helveticaBold,
    );
  }

  for (const group of filledGroups) {
    if (config.addDividers) {
      drawDividerPage(merged, group, helvetica, helveticaBold);
    }
    for (const item of group.items) {
      const src = await PDFDocument.load(item.buffer);
      const copied = await merged.copyPages(src, src.getPageIndices());
      for (const page of copied) {
        merged.addPage(page);
      }
    }
  }

  const pages = merged.getPages();
  const actualTotal = pages.length;
  pages.forEach((page, pageIndex) => {
    const { width } = page.getSize();
    const batesText = toWinAnsiSafe(
      formatBatesLabel(config.batesPrefix, config.batesStart, pageIndex),
    );
    const batesWidth = helveticaBold.widthOfTextAtSize(batesText, 8.5);
    const batesX = Math.max(20, width - 22 - batesWidth);

    page.drawText(batesText, {
      x: batesX,
      y: 16,
      size: 8.5,
      font: helveticaBold,
      color: rgb(0.15, 0.23, 0.35),
    });

    if (config.addPageNumbers) {
      const pageLabel = `Hal ${pageIndex + 1} dari ${actualTotal}`;
      const labelWidth = helvetica.widthOfTextAtSize(pageLabel, 8.5);
      const centeredX = (width - labelWidth) / 2;
      const pageX =
        centeredX + labelWidth + 12 <= batesX ? Math.max(20, centeredX) : 20;
      page.drawText(pageLabel, {
        x: pageX,
        y: 16,
        size: 8.5,
        font: helvetica,
        color: rgb(0.32, 0.37, 0.44),
      });
    }
  });

  if (options.addOutlines !== false) {
    const outlineEntries: PdfOutlineEntry[] = [];
    if (config.addToc) {
      outlineEntries.push({ title: "Daftar Isi Paket", pageIndex: 0 });
    }
    for (const entry of tocEntries) {
      outlineEntries.push({
        title: `${entry.code} - ${entry.label}`,
        pageIndex: entry.startPage - 1,
      });
    }
    applyPdfOutlines(merged, outlineEntries);
  }

  const bytes = await merged.save();
  return { bytes, totalPages: actualTotal, tocEntries };
}

async function renderIndicesToBytes(
  src: PDFDocument,
  indices: number[],
): Promise<Uint8Array> {
  const chunkDoc = await PDFDocument.create();
  const copied = await chunkDoc.copyPages(src, indices);
  for (const page of copied) {
    chunkDoc.addPage(page);
  }
  return chunkDoc.save();
}

/**
 * Split a PDF sequentially into contiguous sub-PDFs whose serialized byte size stays
 * within `maxMb * 1024 * 1024`, isolating single pages that exceed the limit alone.
 */
export async function splitPdfByMaxBytes(
  buffer: ArrayBuffer,
  maxMb: number,
): Promise<LpseSplitResult> {
  const limitBytes = maxMb * BYTES_PER_MIB;
  const src = await PDFDocument.load(buffer);
  const totalPages = src.getPageCount();
  const chunks: LpseSplitChunk[] = [];
  const oversizedPages: number[] = [];

  let currentIndices: number[] = [];
  let lastGoodBytes: Uint8Array | null = null;

  for (let i = 0; i < totalPages; i++) {
    const candidateIndices = [...currentIndices, i];
    const candidateBytes = await renderIndicesToBytes(src, candidateIndices);

    if (candidateBytes.byteLength <= limitBytes) {
      currentIndices = candidateIndices;
      lastGoodBytes = candidateBytes;
      continue;
    }

    if (currentIndices.length === 0) {
      oversizedPages.push(i + 1);
      chunks.push({
        startPage: i + 1,
        endPage: i + 1,
        bytes: candidateBytes,
        oversizedSinglePage: true,
      });
      continue;
    }

    if (lastGoodBytes) {
      chunks.push({
        startPage: (currentIndices[0] ?? 0) + 1,
        endPage: (currentIndices[currentIndices.length - 1] ?? 0) + 1,
        bytes: lastGoodBytes,
        oversizedSinglePage: false,
      });
    }

    const singleBytes = await renderIndicesToBytes(src, [i]);
    if (singleBytes.byteLength > limitBytes) {
      oversizedPages.push(i + 1);
      chunks.push({
        startPage: i + 1,
        endPage: i + 1,
        bytes: singleBytes,
        oversizedSinglePage: true,
      });
      currentIndices = [];
      lastGoodBytes = null;
    } else {
      currentIndices = [i];
      lastGoodBytes = singleBytes;
    }
  }

  if (currentIndices.length > 0 && lastGoodBytes) {
    chunks.push({
      startPage: (currentIndices[0] ?? 0) + 1,
      endPage: (currentIndices[currentIndices.length - 1] ?? 0) + 1,
      bytes: lastGoodBytes,
      oversizedSinglePage: false,
    });
  }

  return { chunks, oversizedPages };
}

/**
 * Filter normalized page text items falling inside a normalized region and join them
 * in reading order (top-to-bottom lines, left-to-right within each line).
 */
export function extractRegionText(
  items: ReadonlyArray<NormalizedTextItem>,
  region: TitleBlockRegion,
): string {
  const maxX = region.nx + region.nw;
  const maxY = region.ny + region.nh;

  const inside = items.filter((item) => {
    const cx = item.x + item.w / 2;
    const cy = item.y + item.h / 2;
    return cx >= region.nx && cx <= maxX && cy >= region.ny && cy <= maxY;
  });

  if (inside.length === 0) {
    return "";
  }

  const sorted = [...inside].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: NormalizedTextItem[][] = [];

  for (const item of sorted) {
    const lastLine = lines[lines.length - 1];
    const anchor = lastLine?.[0];
    if (
      lastLine &&
      anchor &&
      Math.abs(item.y - anchor.y) <= Math.max(item.h, anchor.h) * 0.65
    ) {
      lastLine.push(item);
    } else {
      lines.push([item]);
    }
  }

  return lines
    .map((line) =>
      line
        .sort((a, b) => a.x - b.x)
        .map((item) => item.str.trim())
        .filter(Boolean)
        .join(" "),
    )
    .filter(Boolean)
    .join("\n");
}

/**
 * Create a map of ZIP filename -> 1-page PDF bytes for scanned Title Block entries,
 * deduplicating colliding filenames cleanly.
 */
export async function buildTitleBlockZipEntries(
  buffer: ArrayBuffer,
  entries: ReadonlyArray<TitleBlockEntry>,
): Promise<Record<string, Uint8Array>> {
  const src = await PDFDocument.load(buffer);
  const totalPages = src.getPageCount();
  const zipEntries: Record<string, Uint8Array> = {};

  for (const entry of entries) {
    const pageIndex = entry.page - 1;
    if (pageIndex < 0 || pageIndex >= totalPages) {
      continue;
    }
    const singleDoc = await PDFDocument.create();
    const [copied] = await singleDoc.copyPages(src, [pageIndex]);
    if (!copied) {
      continue;
    }
    singleDoc.addPage(copied);
    const bytes = await singleDoc.save();

    let filename = buildDrawingFilename(entry);
    if (filename in zipEntries) {
      const stem = filename.replace(/\.pdf$/i, "");
      filename = `${stem}_hal${entry.page}.pdf`;
    }
    zipEntries[filename] = bytes;
  }

  return zipEntries;
}
