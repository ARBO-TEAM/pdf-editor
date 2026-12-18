import { PDFDocument, type PDFFont, rgb, StandardFonts } from "pdf-lib";
import { z } from "zod";

export const bookSplitConfigSchema = z.object({
  splitSpreads: z.boolean(),
  readingOrder: z.enum(["ltr", "rtl"]),
  splitRatioPercent: z
    .number("Garis belah harus berupa angka.")
    .finite("Garis belah harus berupa angka.")
    .min(35, "Garis belah minimal 35%.")
    .max(65, "Garis belah maksimal 65%."),
  skipPortraitPages: z.boolean(),
  removeBlankPages: z.boolean(),
  blankThresholdPercent: z
    .number("Ambang tinta kosong harus berupa angka.")
    .finite("Ambang tinta kosong harus berupa angka.")
    .min(0.1, "Ambang tinta minimal 0.1%.")
    .max(5, "Ambang tinta maksimal 5%."),
});

export type BookSplitConfig = z.infer<typeof bookSplitConfigSchema>;

export const DEFAULT_BOOK_SPLIT_CONFIG: BookSplitConfig = {
  splitSpreads: true,
  readingOrder: "ltr",
  splitRatioPercent: 50,
  skipPortraitPages: true,
  removeBlankPages: true,
  blankThresholdPercent: 0.4,
};

export interface SpreadHalfBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BookSplitResult {
  bytes: Uint8Array;
  outputPages: number;
  removedBlankCount: number;
  splitCount: number;
}

export function computeInkCoveragePercent(
  rgba: Uint8ClampedArray,
  whiteCutoff = 240,
): number {
  const pixelCount = Math.floor(rgba.length / 4);
  if (pixelCount <= 0) {
    return 0;
  }

  let inkPixels = 0;
  for (let i = 0; i < pixelCount; i++) {
    const offset = i * 4;
    const r = rgba[offset] ?? 255;
    const g = rgba[offset + 1] ?? 255;
    const b = rgba[offset + 2] ?? 255;
    const a = rgba[offset + 3] ?? 255;
    const alpha = a / 255;
    const rawLum = 0.299 * r + 0.587 * g + 0.114 * b;
    const luminance = rawLum * alpha + 255 * (1 - alpha);
    if (luminance < whiteCutoff) {
      inkPixels += 1;
    }
  }

  return (inkPixels / pixelCount) * 100;
}

export function isBlankPageByCoverage(
  inkCoveragePercent: number,
  thresholdPercent: number,
): boolean {
  return inkCoveragePercent < thresholdPercent;
}

export function computeSpreadHalves(
  widthPt: number,
  heightPt: number,
  splitRatioPercent: number,
  readingOrder: "ltr" | "rtl",
): [SpreadHalfBox, SpreadHalfBox] {
  const splitX = (widthPt * splitRatioPercent) / 100;
  const leftHalf: SpreadHalfBox = {
    x: 0,
    y: 0,
    width: splitX,
    height: heightPt,
  };
  const rightHalf: SpreadHalfBox = {
    x: splitX,
    y: 0,
    width: widthPt - splitX,
    height: heightPt,
  };
  return readingOrder === "rtl" ? [rightHalf, leftHalf] : [leftHalf, rightHalf];
}

export function isLandscapeSpread(widthPt: number, heightPt: number): boolean {
  return widthPt > heightPt * 1.05;
}

export async function buildBookSplitPdf(
  buffer: ArrayBuffer,
  config: BookSplitConfig,
  blankPageNumbers: ReadonlySet<number>,
): Promise<BookSplitResult> {
  const parsedConfig = bookSplitConfigSchema.parse(config);
  const srcDoc = await PDFDocument.load(buffer);
  const outDoc = await PDFDocument.create();
  const totalPages = srcDoc.getPageCount();

  let removedBlankCount = 0;
  let splitCount = 0;

  for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
    const pageNumber = pageIndex + 1;
    if (parsedConfig.removeBlankPages && blankPageNumbers.has(pageNumber)) {
      removedBlankCount += 1;
      continue;
    }

    const srcPage = srcDoc.getPage(pageIndex);
    const { width, height } = srcPage.getSize();
    const shouldSplit =
      parsedConfig.splitSpreads &&
      (!parsedConfig.skipPortraitPages || isLandscapeSpread(width, height));

    if (shouldSplit) {
      const halves = computeSpreadHalves(
        width,
        height,
        parsedConfig.splitRatioPercent,
        parsedConfig.readingOrder,
      );
      const hasContents = Boolean(srcPage.node.Contents());
      const embedded = hasContents ? await outDoc.embedPage(srcPage) : null;

      for (const half of halves) {
        const outPage = outDoc.addPage([half.width, half.height]);
        if (embedded) {
          outPage.drawPage(embedded, {
            x: -half.x,
            y: -half.y,
            width,
            height,
          });
        }
      }
      splitCount += 1;
    } else {
      const [copied] = await outDoc.copyPages(srcDoc, [pageIndex]);
      if (copied) {
        outDoc.addPage(copied);
      }
    }
  }

  const bytes = await outDoc.save();
  return {
    bytes,
    outputPages: outDoc.getPageCount(),
    removedBlankCount,
    splitCount,
  };
}

export interface FlashcardItem {
  id: string;
  front: string;
  back: string;
  tag: string;
  sourcePage?: number;
}

export const flashcardItemSchema = z.object({
  front: z
    .string()
    .trim()
    .min(1, "Bagian depan kartu wajib diisi.")
    .max(300, "Maksimal 300 karakter."),
  back: z
    .string()
    .trim()
    .min(1, "Bagian belakang kartu wajib diisi.")
    .max(600, "Maksimal 600 karakter."),
  tag: z.string().trim().max(40, "Tag maksimal 40 karakter."),
});

export const flashcardDraftSchema = z.object({
  title: z.string().max(120),
  defaultTag: z.string().max(40),
  cards: z.array(
    z.object({
      id: z.string(),
      front: z.string(),
      back: z.string(),
      tag: z.string(),
      sourcePage: z.number().int().positive().optional(),
    }),
  ),
});

export type FlashcardDraft = z.infer<typeof flashcardDraftSchema>;

export const FLASHCARD_DRAFT_KEY = "pdf-studio-flashcards-draft";

const MAX_AUTO_FLASHCARDS = 60;
const QA_QUESTION_RE =
  /^(?:Q|Question|Pertanyaan|Tanya|Soal)\s*(?:\d+\s*)?[:.)-]\s*(.+)$/i;
const QA_ANSWER_RE = /^(?:A|Answer|Jawaban|Jawab)\s*(?:\d+\s*)?[:.)-]\s*(.+)$/i;
const INLINE_QA_RE =
  /^(?:Q|Question|Pertanyaan|Tanya)\s*(?:\d+\s*)?[:.)-]\s*(.+?)\s+(?:A|Answer|Jawaban|Jawab)\s*[:.)-]\s*(.+)$/i;
const COLON_DEF_RE = /^([^:]{3,80}):\s+(.+)$/;
const ADALAH_DEF_RE = /^(.{3,80}?)\s+(?:adalah|merupakan)\s+(.{10,400})$/i;
const SKIP_TERM_PREFIX_RE =
  /^(?:https?|ftp|mailto|gambar|tabel|bab|halaman|hal\.?|lampiran|figure|table|page|chapter|q|a|question|answer|pertanyaan|jawaban|catatan|contoh)\b/i;
const SKIP_ADALAH_SUBJECT_RE =
  /^(?:ini|itu|hal ini|hal tersebut|yang|berikut|berikut ini|mereka|dia|ia|kami|kita|anda|saya)$/i;

let cardSeq = 0;

export function newFlashcardId(): string {
  cardSeq += 1;
  return `fc-${Date.now().toString(36)}-${cardSeq}`;
}

function cleanLine(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .replace(/^[\u2022\u25CF\u25E6\u2023\-*]+\s*/, "")
    .replace(/^(?:\d+[.)]|[a-zA-Z][.)])\s+/, "")
    .trim();
}

function normalizeFrontKey(front: string): string {
  return front
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[?:.,!]+$/, "")
    .trim();
}

function isValidDefinitionTerm(term: string): boolean {
  if (term.length < 3 || term.length > 80) {
    return false;
  }
  if (!/[a-zA-Z]/.test(term)) {
    return false;
  }
  if (term.split(/\s+/).length > 10) {
    return false;
  }
  if (SKIP_TERM_PREFIX_RE.test(term)) {
    return false;
  }
  return true;
}

function isValidExplanation(explanation: string): boolean {
  return explanation.length >= 10 && explanation.length <= 400;
}

function capitalizeFirst(value: string): string {
  if (!value) {
    return value;
  }
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function extractFlashcardsFromPages(
  pages: ReadonlyArray<{ page: number; text: string }>,
  defaultTag = "",
): FlashcardItem[] {
  const cleanTag = defaultTag.trim().slice(0, 40);
  const cards: FlashcardItem[] = [];
  const seenFronts = new Set<string>();

  const pushCard = (frontRaw: string, backRaw: string, sourcePage: number) => {
    if (cards.length >= MAX_AUTO_FLASHCARDS) {
      return;
    }
    const front = frontRaw.trim().slice(0, 300);
    const back = backRaw.trim().slice(0, 600);
    if (!front || !back) {
      return;
    }
    const key = normalizeFrontKey(front);
    if (!key || seenFronts.has(key)) {
      return;
    }
    seenFronts.add(key);
    cards.push({
      id: newFlashcardId(),
      front,
      back,
      tag: cleanTag,
      sourcePage,
    });
  };

  for (const pageEntry of pages) {
    if (cards.length >= MAX_AUTO_FLASHCARDS) {
      break;
    }

    const rawLines = pageEntry.text
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter(Boolean);

    for (let i = 0; i < rawLines.length; i++) {
      if (cards.length >= MAX_AUTO_FLASHCARDS) {
        break;
      }

      const rawLine = rawLines[i];
      if (!rawLine) {
        continue;
      }

      const inlineQa = INLINE_QA_RE.exec(rawLine);
      if (inlineQa?.[1] && inlineQa[2]) {
        const question = inlineQa[1].trim();
        const answer = inlineQa[2].trim();
        if (question.length >= 3 && answer.length >= 2) {
          pushCard(question, answer, pageEntry.page);
          continue;
        }
      }

      const qaQuestion = QA_QUESTION_RE.exec(rawLine);
      if (qaQuestion?.[1]) {
        const nextLine = rawLines[i + 1];
        const qaAnswer = nextLine ? QA_ANSWER_RE.exec(nextLine) : null;
        if (qaAnswer?.[1]) {
          const question = qaQuestion[1].trim();
          const answer = qaAnswer[1].trim();
          if (question.length >= 3 && answer.length >= 2) {
            pushCard(question, answer, pageEntry.page);
            i += 1;
            continue;
          }
        }
      }

      const line = cleanLine(rawLine);
      if (!line) {
        continue;
      }

      const colonMatch = COLON_DEF_RE.exec(line);
      if (colonMatch?.[1] && colonMatch[2]) {
        const term = colonMatch[1].trim();
        const explanation = colonMatch[2].trim();
        if (
          !/^https?:\/\//i.test(line) &&
          !/^\d{1,2}:\d{2}/.test(line) &&
          isValidDefinitionTerm(term) &&
          isValidExplanation(explanation)
        ) {
          pushCard(term, explanation, pageEntry.page);
          continue;
        }
      }

      const sentences = line
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter(Boolean);

      for (const sentence of sentences) {
        if (cards.length >= MAX_AUTO_FLASHCARDS) {
          break;
        }
        const adalahMatch = ADALAH_DEF_RE.exec(sentence);
        if (!adalahMatch?.[1] || !adalahMatch[2]) {
          continue;
        }
        const term = adalahMatch[1]
          .trim()
          .replace(/^[("\u201C]+|[)"\u201D]+$/g, "");
        const explanation = capitalizeFirst(adalahMatch[2].trim());
        if (
          !SKIP_ADALAH_SUBJECT_RE.test(term) &&
          !/[.!?]/.test(term) &&
          isValidDefinitionTerm(term) &&
          isValidExplanation(explanation)
        ) {
          pushCard(term, explanation, pageEntry.page);
        }
      }
    }
  }

  return cards;
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export function formatFlashcardsAnkiCsv(
  cards: ReadonlyArray<FlashcardItem>,
): string {
  const rows: string[][] = [
    ["Front", "Back", "Tags"],
    ...cards.map((card) => [
      card.front.trim(),
      card.back.trim(),
      card.tag.trim(),
    ]),
  ];
  return rows.map((row) => row.map(csvCell).join(",")).join("\n");
}

function toWinAnsi(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
}

function wrapTextWinAnsi(
  rawText: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
): string[] {
  const clean = toWinAnsi(rawText).replace(/\r\n?/g, "\n");
  const paragraphs = clean.split("\n");
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      continue;
    }
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) {
        lines.push(current);
      }
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        current = word;
        continue;
      }
      let chunk = "";
      for (const ch of word) {
        const nextChunk = chunk + ch;
        if (chunk && font.widthOfTextAtSize(nextChunk, size) > maxWidth) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk = nextChunk;
        }
      }
      current = chunk;
    }
    if (current) {
      lines.push(current);
    }
  }

  return lines.length > 0 ? lines : [""];
}

function fitLinesToBox(
  text: string,
  font: PDFFont,
  maxWidth: number,
  maxHeight: number,
  preferredSizes: readonly number[],
): { lines: string[]; size: number; lineHeight: number } {
  for (const size of preferredSizes) {
    const lineHeight = size * 1.32;
    const lines = wrapTextWinAnsi(text, font, size, maxWidth);
    if (lines.length * lineHeight <= maxHeight) {
      return { lines, size, lineHeight };
    }
  }

  const minSize = preferredSizes[preferredSizes.length - 1] ?? 8.5;
  const lineHeight = minSize * 1.3;
  const maxLines = Math.max(1, Math.floor(maxHeight / lineHeight));
  const lines = wrapTextWinAnsi(text, font, minSize, maxWidth);
  if (lines.length <= maxLines) {
    return { lines, size: minSize, lineHeight };
  }

  const clipped = lines.slice(0, maxLines);
  const lastIdx = clipped.length - 1;
  let lastLine = clipped[lastIdx] ?? "";
  while (
    lastLine.length > 1 &&
    font.widthOfTextAtSize(`${lastLine}...`, minSize) > maxWidth
  ) {
    lastLine = lastLine.slice(0, -1).trimEnd();
  }
  clipped[lastIdx] = `${lastLine}...`;
  return { lines: clipped, size: minSize, lineHeight };
}

export function computeDuplexBackSlot(
  indexInSheet: number,
  cols = 2,
): { row: number; col: number } {
  const row = Math.floor(indexInSheet / cols);
  const frontCol = indexInSheet % cols;
  return { row, col: cols - 1 - frontCol };
}

const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;
const CARDS_PER_SHEET = 8;
const GRID_COLS = 2;
const GRID_ROWS = 4;

export async function buildFlashcardPdf(
  cards: ReadonlyArray<FlashcardItem>,
  title: string,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  if (cards.length === 0) {
    throw new Error("Tambahkan minimal 1 kartu flashcard sebelum membuat PDF.");
  }

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const marginX = 30;
  const marginTop = 44;
  const marginBottom = 26;
  const gridW = A4_WIDTH_PT - marginX * 2;
  const gridH = A4_HEIGHT_PT - marginTop - marginBottom;
  const cellW = gridW / GRID_COLS;
  const cellH = gridH / GRID_ROWS;
  const padX = 14;
  const padY = 12;

  const ink = rgb(0.11, 0.13, 0.16);
  const muted = rgb(0.42, 0.46, 0.52);
  const frontAccent = rgb(0.17, 0.37, 0.37);
  const backAccent = rgb(0.24, 0.33, 0.48);
  const cutColor = rgb(0.68, 0.72, 0.76);
  const cleanTitle = toWinAnsi(title.trim() || "Flashcard Belajar");
  const totalSheets = Math.ceil(cards.length / CARDS_PER_SHEET);

  const drawCutGrid = (page: ReturnType<PDFDocument["addPage"]>) => {
    const gridBottom = marginBottom;
    const gridTop = A4_HEIGHT_PT - marginTop;
    for (let c = 0; c <= GRID_COLS; c++) {
      const x = marginX + c * cellW;
      page.drawLine({
        start: { x, y: gridBottom },
        end: { x, y: gridTop },
        thickness: 0.6,
        color: cutColor,
        dashArray: [4, 4],
      });
    }
    for (let r = 0; r <= GRID_ROWS; r++) {
      const y = gridBottom + r * cellH;
      page.drawLine({
        start: { x: marginX, y },
        end: { x: A4_WIDTH_PT - marginX, y },
        thickness: 0.6,
        color: cutColor,
        dashArray: [4, 4],
      });
    }
  };

  const drawCardContent = (
    page: ReturnType<PDFDocument["addPage"]>,
    card: FlashcardItem,
    cardNumber: number,
    row: number,
    col: number,
    side: "front" | "back",
  ) => {
    const cellX = marginX + col * cellW;
    const cellY = A4_HEIGHT_PT - marginTop - (row + 1) * cellH;
    const accent = side === "front" ? frontAccent : backAccent;
    const headerLabel =
      side === "front" ? "PERTANYAAN / ISTILAH" : "JAWABAN / DEFINISI";

    page.drawText(headerLabel, {
      x: cellX + padX,
      y: cellY + cellH - padY - 8,
      size: 7.5,
      font: bold,
      color: accent,
    });

    const metaRight = toWinAnsi(
      card.tag.trim()
        ? `#${cardNumber} | ${card.tag.trim()}`
        : `#${cardNumber}`,
    );
    const metaW = font.widthOfTextAtSize(metaRight, 7.5);
    page.drawText(metaRight, {
      x: cellX + cellW - padX - metaW,
      y: cellY + cellH - padY - 8,
      size: 7.5,
      font,
      color: muted,
    });

    page.drawLine({
      start: { x: cellX + padX, y: cellY + cellH - padY - 14 },
      end: { x: cellX + cellW - padX, y: cellY + cellH - padY - 14 },
      thickness: 0.4,
      color: cutColor,
    });

    const bodyFont = side === "front" ? bold : font;
    const bodyText = side === "front" ? card.front : card.back;
    const bodyMaxW = cellW - padX * 2;
    const footerReserve = card.sourcePage ? 16 : 6;
    const bodyMaxH = cellH - padY * 2 - 24 - footerReserve;
    const sizes = side === "front" ? [11.5, 10.5, 9.5, 8.5] : [10, 9.2, 8.5, 8];
    const fitted = fitLinesToBox(bodyText, bodyFont, bodyMaxW, bodyMaxH, sizes);

    let textY = cellY + cellH - padY - 28;
    for (const line of fitted.lines) {
      page.drawText(line, {
        x: cellX + padX,
        y: textY,
        size: fitted.size,
        font: bodyFont,
        color: ink,
      });
      textY -= fitted.lineHeight;
    }

    if (card.sourcePage) {
      page.drawText(`Hal. ${card.sourcePage}`, {
        x: cellX + padX,
        y: cellY + 8,
        size: 7,
        font,
        color: muted,
      });
    }
  };

  for (let sheetIdx = 0; sheetIdx < totalSheets; sheetIdx++) {
    const startIdx = sheetIdx * CARDS_PER_SHEET;
    const chunk = cards.slice(startIdx, startIdx + CARDS_PER_SHEET);
    const sheetNo = sheetIdx + 1;

    const frontPage = doc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
    frontPage.drawText(
      `${cleanTitle} - Depan (Lembar ${sheetNo}/${totalSheets})`,
      {
        x: marginX,
        y: A4_HEIGHT_PT - 26,
        size: 9.5,
        font: bold,
        color: ink,
      },
    );
    drawCutGrid(frontPage);
    chunk.forEach((card, idx) => {
      const row = Math.floor(idx / GRID_COLS);
      const col = idx % GRID_COLS;
      drawCardContent(frontPage, card, startIdx + idx + 1, row, col, "front");
    });

    const backPage = doc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
    backPage.drawText(
      `${cleanTitle} - Belakang / Duplex Mirror (Lembar ${sheetNo}/${totalSheets})`,
      {
        x: marginX,
        y: A4_HEIGHT_PT - 26,
        size: 9.5,
        font: bold,
        color: ink,
      },
    );
    drawCutGrid(backPage);
    chunk.forEach((card, idx) => {
      const slot = computeDuplexBackSlot(idx, GRID_COLS);
      drawCardContent(
        backPage,
        card,
        startIdx + idx + 1,
        slot.row,
        slot.col,
        "back",
      );
    });
  }

  const bytes = await doc.save();
  return { bytes, pageCount: doc.getPageCount() };
}
