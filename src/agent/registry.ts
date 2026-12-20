import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { degrees, PDFDocument, rgb, StandardFonts } from "pdf-lib";
import * as pdfjsLegacy from "pdfjs-dist/legacy/build/pdf.mjs";
import { z } from "zod";
import { buildSkripsiPdf, skripsiConfigSchema } from "../lib/academic-layout";
import {
  advisorChecklistMetaSchema,
  buildAdvisorChecklistCsv,
  buildAdvisorChecklistPdf,
  DEFAULT_ADVISOR_CHECKLIST_META,
  extractAdvisorNotesFromPdf,
} from "../lib/advisor-notes";
import {
  buildCheatSheetPdf,
  cheatSheetConfigSchema,
  cheatSheetSectionSchema,
  cloneSampleCheatSheetSections,
  DEFAULT_CHEAT_SHEET_CONFIG,
  extractCheatSheetSectionsFromText,
} from "../lib/cheat-sheet";
import {
  buildBibliographyBibtex,
  buildBibliographyRis,
  extractBibliographyEntries,
  extractDois,
  extractIsbns,
  formatApa7,
  formatBibtex,
  formatIeee,
  formatRis,
  parsePrimaryCitation,
} from "../lib/citation-extractor";
import {
  buildExamPackPdfs,
  buildExamZipBundle,
  cloneSampleExamQuestions,
  DEFAULT_EXAM_CONFIG,
  examConfigSchema,
  examQuestionSchema,
} from "../lib/exam-sheet";
import {
  buildPdfFromImages,
  DEFAULT_IMAGE_TO_PDF_CONFIG,
  type ImageToPdfInput,
  PAPER_DIMENSIONS_MM,
} from "../lib/image-to-pdf";
import {
  evaluateTenderAuditRow,
  formatTenderAuditCsv,
  type TenderAuditReportRow,
} from "../lib/indonesian-standards";
import {
  buildJournalMarkdown,
  buildJournalTableCsv,
  DEFAULT_JOURNAL_EXTRACT_CONFIG,
  detectJournalSections,
  extractNumericTablesFromText,
  journalExtractConfigSchema,
} from "../lib/journal-extract";
import {
  buildJournalMobilePdf,
  DEFAULT_JOURNAL_MOBILE_CONFIG,
  journalMobileConfigSchema,
} from "../lib/journal-mobile";
import {
  computeScaleAndPlacement,
  mmToPt,
  parseHeaderFooterTemplate,
  parsePageRanges,
  ptToMm,
} from "../lib/pdf-math";
import { applyPdfOutlines } from "../lib/pdf-outlines";
import {
  bleedConfigSchema,
  bookletConfigSchema,
  buildBleedPdf,
  buildBookletPdf,
} from "../lib/print-layout";
import {
  generateSamplePdfBytes,
  SAMPLE_PDF_CATALOG,
  type SamplePdfId,
} from "../lib/sample-pdfs";
import {
  cropSchema,
  headerFooterSchema,
  metadataSchema,
  pageNumberSchema,
  watermarkSchema,
} from "../lib/schemas";
import {
  runBrowserColorMode,
  runBrowserCompressTarget,
  runBrowserPdfToImages,
} from "./browser-bridge";
import { AGENT_COMMAND_CATALOG, type AgentCommandMeta } from "./catalog";

export interface AgentCommandDef<TSchema extends z.ZodType = z.ZodType> {
  meta: AgentCommandMeta;
  inputSchema: TSchema;
  execute: (params: z.output<TSchema>) => Promise<Record<string, unknown>>;
}

function getMeta(name: string): AgentCommandMeta {
  const found = AGENT_COMMAND_CATALOG.find((item) => item.name === name);
  if (!found) {
    throw new Error(`Missing catalog entry for command "${name}"`);
  }
  return found;
}

function defineCommand<TSchema extends z.ZodType>(
  name: string,
  inputSchema: TSchema,
  execute: (params: z.output<TSchema>) => Promise<Record<string, unknown>>,
): AgentCommandDef<TSchema> {
  return {
    meta: getMeta(name),
    inputSchema,
    execute,
  };
}

async function readBytes(filePath: string): Promise<Uint8Array> {
  const buf = await readFile(path.resolve(filePath));
  return new Uint8Array(buf);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function writeBytes(
  filePath: string,
  bytes: Uint8Array | string,
): Promise<string> {
  const resolved = path.resolve(filePath);
  await mkdir(path.dirname(resolved), { recursive: true });
  await writeFile(resolved, bytes);
  return resolved;
}

function hexToRgb01(hex: string) {
  const clean = hex.replace("#", "");
  const r = Number.parseInt(clean.slice(0, 2), 16) || 0;
  const g = Number.parseInt(clean.slice(2, 4), 16) || 0;
  const b = Number.parseInt(clean.slice(4, 6), 16) || 0;
  return rgb(r / 255, g / 255, b / 255);
}

function sanitizePdfText(raw: string): string {
  return raw
    .replaceAll("\u2013", "-")
    .replaceAll("\u2014", "-")
    .replaceAll("\u2018", "'")
    .replaceAll("\u2019", "'")
    .replaceAll("\u201C", '"')
    .replaceAll("\u201D", '"')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .trim();
}

async function extractTextPagesWithPdfjs(
  bytes: Uint8Array,
  pageRange?: string,
): Promise<{
  pageCount: number;
  pages: Array<{ page: number; text: string }>;
}> {
  const task = pdfjsLegacy.getDocument({
    data: new Uint8Array(bytes),
    verbosity: 0,
  });
  const doc = await task.promise;
  try {
    const pageCount = doc.numPages;
    const targetPages = pageRange
      ? parsePageRanges(pageRange, pageCount)
      : Array.from({ length: pageCount }, (_, i) => i + 1);

    const pages: Array<{ page: number; text: string }> = [];
    for (const pageNum of targetPages) {
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();
      const chunks: string[] = [];
      for (const item of content.items) {
        if ("str" in item) {
          chunks.push(item.hasEOL ? `${item.str}\n` : `${item.str} `);
        }
      }
      pages.push({ page: pageNum, text: chunks.join("").trim() });
    }
    return { pageCount, pages };
  } finally {
    await doc.cleanup();
    await task.destroy();
  }
}

function readPngDimensions(bytes: Uint8Array): {
  width: number;
  height: number;
} {
  if (
    bytes.length < 24 ||
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    throw new Error("Invalid PNG file signature.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (width <= 0 || height <= 0) {
    throw new Error("Invalid PNG dimensions.");
  }
  return { width, height };
}

function readJpegDimensions(bytes: Uint8Array): {
  width: number;
  height: number;
} {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error("Invalid JPEG file signature.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 8 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1] ?? 0;
    if (
      marker === 0xd8 ||
      marker === 0xd9 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      offset += 2;
      continue;
    }
    if (offset + 4 >= bytes.length) break;
    const segmentLength = view.getUint16(offset + 2, false);
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && offset + 9 < bytes.length) {
      const height = view.getUint16(offset + 5, false);
      const width = view.getUint16(offset + 7, false);
      if (width > 0 && height > 0) {
        return { width, height };
      }
      break;
    }
    if (segmentLength < 2) break;
    offset += 2 + segmentLength;
  }
  throw new Error("Could not read JPEG dimensions.");
}

function readImageInput(
  filePath: string,
  bytes: Uint8Array,
  rotation: 0 | 90 | 180 | 270,
): ImageToPdfInput {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") {
    const { width, height } = readPngDimensions(bytes);
    return {
      name: path.basename(filePath),
      type: "image/png",
      bytes,
      width,
      height,
      rotation,
    };
  }
  if (ext === ".jpg" || ext === ".jpeg") {
    const { width, height } = readJpegDimensions(bytes);
    return {
      name: path.basename(filePath),
      type: "image/jpeg",
      bytes,
      width,
      height,
      rotation,
    };
  }
  throw new Error(
    `Unsupported image format "${ext || filePath}". Only PNG and JPEG are supported in Bun mode.`,
  );
}

const SAMPLE_PDF_IDS = Object.keys(SAMPLE_PDF_CATALOG) as [
  SamplePdfId,
  ...SamplePdfId[],
];

const pdfInfoCommand = defineCommand(
  "pdf_info",
  z.object({
    input: z.string().min(1),
  }),
  async ({ input }) => {
    const absInput = path.resolve(input);
    const bytes = await readBytes(absInput);
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const isEncrypted = doc.isEncrypted;
    let formFieldCount = 0;
    let hasForm = false;
    if (!isEncrypted) {
      try {
        const fields = doc.getForm().getFields();
        formFieldCount = fields.length;
        hasForm = fields.length > 0;
      } catch {
        hasForm = false;
      }
    }

    const pages = doc.getPages().map((page, index) => {
      const { width, height } = page.getSize();
      return {
        page: index + 1,
        widthPt: Math.round(width * 100) / 100,
        heightPt: Math.round(height * 100) / 100,
        widthMm: Math.round(ptToMm(width) * 10) / 10,
        heightMm: Math.round(ptToMm(height) * 10) / 10,
        rotation: page.getRotation().angle,
      };
    });

    return {
      file: absInput,
      bytes: bytes.byteLength,
      pageCount: doc.getPageCount(),
      isEncrypted,
      hasForm,
      formFieldCount,
      metadata: {
        title: doc.getTitle() ?? "",
        author: doc.getAuthor() ?? "",
        subject: doc.getSubject() ?? "",
        keywords: doc.getKeywords() ?? "",
        creator: doc.getCreator() ?? "",
        producer: doc.getProducer() ?? "",
      },
      pages,
    };
  },
);

const extractTextCommand = defineCommand(
  "extract_text",
  z.object({
    input: z.string().min(1),
    pages: z.string().min(1).optional(),
    output: z.string().min(1).optional(),
  }),
  async ({ input, pages, output }) => {
    const bytes = await readBytes(input);
    const extracted = await extractTextPagesWithPdfjs(bytes, pages);
    const fullText = extracted.pages
      .map((item) => `--- Page ${item.page} ---\n${item.text}`)
      .join("\n\n");
    const outputPath = output ? await writeBytes(output, fullText) : undefined;
    return {
      pageCount: extracted.pageCount,
      extractedPages: extracted.pages,
      fullText,
      ...(outputPath ? { outputPath } : {}),
    };
  },
);

const samplePdfCommand = defineCommand(
  "sample_pdf",
  z.object({
    id: z.enum(SAMPLE_PDF_IDS),
    output: z.string().min(1),
  }),
  async ({ id, output }) => {
    const bytes = await generateSamplePdfBytes(id);
    const outputPath = await writeBytes(output, bytes);
    return {
      id,
      outputPath,
      bytes: bytes.byteLength,
      label: SAMPLE_PDF_CATALOG[id].label,
    };
  },
);

const mergeCommand = defineCommand(
  "merge",
  z.object({
    inputs: z.array(z.string().min(1)).min(1),
    output: z.string().min(1),
    outlines: z
      .array(
        z.object({
          title: z.string().min(1),
          pageIndex: z.number().int().min(0),
        }),
      )
      .optional(),
    autoOutlines: z.boolean().optional(),
  }),
  async ({ inputs, output, outlines, autoOutlines }) => {
    const outDoc = await PDFDocument.create();
    const collectedOutlines: Array<{ title: string; pageIndex: number }> = [];

    for (const filePath of inputs) {
      const startPageIndex = outDoc.getPageCount();
      const srcBytes = await readBytes(filePath);
      const srcDoc = await PDFDocument.load(srcBytes);
      const copied = await outDoc.copyPages(srcDoc, srcDoc.getPageIndices());
      for (const page of copied) {
        outDoc.addPage(page);
      }
      if (autoOutlines) {
        collectedOutlines.push({
          title: path.basename(filePath, path.extname(filePath)),
          pageIndex: startPageIndex,
        });
      }
    }

    const outlineEntries = outlines ?? (autoOutlines ? collectedOutlines : []);
    if (outlineEntries.length > 0) {
      applyPdfOutlines(outDoc, outlineEntries);
    }

    const saved = await outDoc.save();
    const outputPath = await writeBytes(output, saved);
    return {
      outputPath,
      inputCount: inputs.length,
      pageCount: outDoc.getPageCount(),
      bytes: saved.byteLength,
      outlineCount: outlineEntries.length,
    };
  },
);

const splitCommand = defineCommand(
  "split",
  z.object({
    input: z.string().min(1),
    pages: z.string().min(1),
    output: z.string().min(1),
  }),
  async ({ input, pages, output }) => {
    const srcBytes = await readBytes(input);
    const srcDoc = await PDFDocument.load(srcBytes);
    const selected = parsePageRanges(pages, srcDoc.getPageCount());
    const outDoc = await PDFDocument.create();
    const copied = await outDoc.copyPages(
      srcDoc,
      selected.map((p) => p - 1),
    );
    for (const page of copied) {
      outDoc.addPage(page);
    }
    const saved = await outDoc.save();
    const outputPath = await writeBytes(output, saved);
    return {
      outputPath,
      pages: selected,
      pageCount: outDoc.getPageCount(),
      bytes: saved.byteLength,
    };
  },
);

const organizeCommand = defineCommand(
  "organize",
  z.object({
    input: z.string().min(1),
    order: z.array(z.number().int().min(1)).min(1),
    rotations: z.record(z.string(), z.number().int()).optional(),
    output: z.string().min(1),
  }),
  async ({ input, order, rotations, output }) => {
    const srcBytes = await readBytes(input);
    const srcDoc = await PDFDocument.load(srcBytes);
    const totalPages = srcDoc.getPageCount();
    for (const pageNum of order) {
      if (pageNum < 1 || pageNum > totalPages) {
        throw new Error(`Page ${pageNum} is out of bounds (1-${totalPages}).`);
      }
    }

    const outDoc = await PDFDocument.create();
    const copied = await outDoc.copyPages(
      srcDoc,
      order.map((p) => p - 1),
    );
    for (let i = 0; i < copied.length; i++) {
      const page = copied[i];
      const srcPageNum = order[i];
      if (!page || srcPageNum === undefined) continue;
      const delta = rotations?.[String(srcPageNum)];
      if (delta !== undefined && delta !== 0) {
        const current = page.getRotation().angle;
        page.setRotation(degrees((current + delta) % 360));
      }
      outDoc.addPage(page);
    }

    const saved = await outDoc.save();
    const outputPath = await writeBytes(output, saved);
    return {
      outputPath,
      order,
      pageCount: outDoc.getPageCount(),
      bytes: saved.byteLength,
    };
  },
);

const cropCommand = defineCommand(
  "crop",
  cropSchema.extend({
    input: z.string().min(1),
    output: z.string().min(1),
    topMm: z.number().min(0).max(200).default(0),
    rightMm: z.number().min(0).max(200).default(0),
    bottomMm: z.number().min(0).max(200).default(0),
    leftMm: z.number().min(0).max(200).default(0),
  }),
  async ({ input, output, topMm, rightMm, bottomMm, leftMm }) => {
    const srcBytes = await readBytes(input);
    const doc = await PDFDocument.load(srcBytes);
    const topPt = mmToPt(topMm);
    const rightPt = mmToPt(rightMm);
    const bottomPt = mmToPt(bottomMm);
    const leftPt = mmToPt(leftMm);

    for (const page of doc.getPages()) {
      const mediaBox = page.getMediaBox();
      const newWidth = mediaBox.width - leftPt - rightPt;
      const newHeight = mediaBox.height - topPt - bottomPt;
      if (newWidth <= 1 || newHeight <= 1) {
        throw new Error("Crop margins exceed page dimensions.");
      }
      page.setCropBox(
        mediaBox.x + leftPt,
        mediaBox.y + bottomPt,
        newWidth,
        newHeight,
      );
    }

    const saved = await doc.save();
    const outputPath = await writeBytes(output, saved);
    return {
      outputPath,
      pageCount: doc.getPageCount(),
      bytes: saved.byteLength,
    };
  },
);

const resizeCommand = defineCommand(
  "resize",
  z.object({
    input: z.string().min(1),
    output: z.string().min(1),
    paperSize: z.enum(["A4", "F4", "Letter", "A3", "A5"]).default("A4"),
    orientation: z.enum(["portrait", "landscape"]).default("portrait"),
    mode: z.enum(["fit", "fill"]).default("fit"),
  }),
  async ({ input, output, paperSize, orientation, mode }) => {
    const srcBytes = await readBytes(input);
    const srcDoc = await PDFDocument.load(srcBytes);
    const [baseWmm, baseHmm] = PAPER_DIMENSIONS_MM[paperSize];
    const targetW = mmToPt(orientation === "landscape" ? baseHmm : baseWmm);
    const targetH = mmToPt(orientation === "landscape" ? baseWmm : baseHmm);

    const outDoc = await PDFDocument.create();
    const embeddedPages = await outDoc.embedPages(srcDoc.getPages());
    for (const embedded of embeddedPages) {
      const page = outDoc.addPage([targetW, targetH]);
      const placement = computeScaleAndPlacement(
        embedded.width,
        embedded.height,
        targetW,
        targetH,
        mode,
      );
      page.drawPage(embedded, {
        x: placement.x,
        y: placement.y,
        width: placement.width,
        height: placement.height,
      });
    }

    const saved = await outDoc.save();
    const outputPath = await writeBytes(output, saved);
    return {
      outputPath,
      paperSize,
      orientation,
      pageCount: outDoc.getPageCount(),
      bytes: saved.byteLength,
    };
  },
);

const watermarkCommand = defineCommand(
  "watermark",
  watermarkSchema.extend({
    input: z.string().min(1),
    output: z.string().min(1),
    opacity: z.number().min(0.05).max(1).default(0.25),
    fontSize: z.number().min(12).max(144).default(48),
    rotation: z.number().min(-180).max(180).default(45),
    colorHex: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .default("#991b1b"),
  }),
  async ({ input, output, text, opacity, fontSize, rotation, colorHex }) => {
    const srcBytes = await readBytes(input);
    const doc = await PDFDocument.load(srcBytes);
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    const color = hexToRgb01(colorHex);
    const safeText = sanitizePdfText(text) || text;
    const rad = (rotation * Math.PI) / 180;

    for (const page of doc.getPages()) {
      const { width, height } = page.getSize();
      const textWidth = font.widthOfTextAtSize(safeText, fontSize);
      const x =
        width / 2 -
        (textWidth / 2) * Math.cos(rad) +
        (fontSize / 2) * Math.sin(rad);
      const y =
        height / 2 -
        (textWidth / 2) * Math.sin(rad) -
        (fontSize / 2) * Math.cos(rad);
      page.drawText(safeText, {
        x,
        y,
        size: fontSize,
        font,
        color,
        opacity,
        rotate: degrees(rotation),
      });
    }

    const saved = await doc.save();
    const outputPath = await writeBytes(output, saved);
    return {
      outputPath,
      text: safeText,
      pageCount: doc.getPageCount(),
      bytes: saved.byteLength,
    };
  },
);

const headerFooterCommand = defineCommand(
  "header_footer",
  headerFooterSchema.extend({
    input: z.string().min(1),
    output: z.string().min(1),
    topLeft: z.string().max(120).default(""),
    topCenter: z.string().max(120).default(""),
    topRight: z.string().max(120).default(""),
    bottomLeft: z.string().max(120).default(""),
    bottomCenter: z.string().max(120).default(""),
    bottomRight: z.string().max(120).default(""),
    fontSize: z.number().min(6).max(36).default(9),
    marginPt: z.number().min(8).max(100).default(24),
    colorHex: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .default("#334155"),
  }),
  async (params) => {
    const srcBytes = await readBytes(params.input);
    const doc = await PDFDocument.load(srcBytes);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const color = hexToRgb01(params.colorHex);
    const pages = doc.getPages();
    const total = pages.length;
    const filename = path.basename(params.input);
    const date = new Date().toISOString().slice(0, 10);

    for (let i = 0; i < total; i++) {
      const page = pages[i];
      if (!page) continue;
      const { width, height } = page.getSize();
      const vars = { page: i + 1, total, date, filename };
      const topY = height - params.marginPt;
      const bottomY = params.marginPt - params.fontSize * 0.2;

      const drawZone = (
        template: string,
        align: "left" | "center" | "right",
        y: number,
      ) => {
        if (!template.trim()) return;
        const text = sanitizePdfText(parseHeaderFooterTemplate(template, vars));
        if (!text) return;
        const textW = font.widthOfTextAtSize(text, params.fontSize);
        const x =
          align === "left"
            ? params.marginPt
            : align === "center"
              ? (width - textW) / 2
              : width - params.marginPt - textW;
        page.drawText(text, {
          x,
          y,
          size: params.fontSize,
          font,
          color,
        });
      };

      drawZone(params.topLeft, "left", topY);
      drawZone(params.topCenter, "center", topY);
      drawZone(params.topRight, "right", topY);
      drawZone(params.bottomLeft, "left", bottomY);
      drawZone(params.bottomCenter, "center", bottomY);
      drawZone(params.bottomRight, "right", bottomY);
    }

    const saved = await doc.save();
    const outputPath = await writeBytes(params.output, saved);
    return {
      outputPath,
      pageCount: total,
      bytes: saved.byteLength,
    };
  },
);

const pageNumbersCommand = defineCommand(
  "page_numbers",
  pageNumberSchema.extend({
    input: z.string().min(1),
    output: z.string().min(1),
    position: z
      .enum([
        "bottom-center",
        "bottom-right",
        "bottom-left",
        "top-center",
        "top-right",
        "top-left",
      ])
      .default("bottom-center"),
    format: z.enum(["number", "page-of-total", "dash"]).default("number"),
    startFrom: z.number().int().min(1).max(9999).default(1),
    fontSize: z.number().min(6).max(36).default(10),
    marginPt: z.number().min(8).max(100).default(24),
  }),
  async ({
    input,
    output,
    position,
    format,
    startFrom,
    fontSize,
    marginPt,
  }) => {
    const srcBytes = await readBytes(input);
    const doc = await PDFDocument.load(srcBytes);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const pages = doc.getPages();
    const total = pages.length;

    for (let i = 0; i < total; i++) {
      const page = pages[i];
      if (!page) continue;
      const { width, height } = page.getSize();
      const pageNum = startFrom + i;
      const label =
        format === "page-of-total"
          ? `${pageNum} / ${startFrom + total - 1}`
          : format === "dash"
            ? `- ${pageNum} -`
            : String(pageNum);
      const textW = font.widthOfTextAtSize(label, fontSize);
      const isTop = position.startsWith("top-");
      const x = position.endsWith("-left")
        ? marginPt
        : position.endsWith("-center")
          ? (width - textW) / 2
          : width - marginPt - textW;
      const y = isTop ? height - marginPt : marginPt;

      page.drawText(label, {
        x,
        y,
        size: fontSize,
        font,
        color: rgb(0.15, 0.18, 0.24),
      });
    }

    const saved = await doc.save();
    const outputPath = await writeBytes(output, saved);
    return {
      outputPath,
      pageCount: total,
      bytes: saved.byteLength,
    };
  },
);

const metadataCommand = defineCommand(
  "metadata",
  metadataSchema.partial().extend({
    input: z.string().min(1),
    output: z.string().min(1).optional(),
    clear: z.boolean().optional(),
  }),
  async ({
    input,
    output,
    clear,
    title,
    author,
    subject,
    keywords,
    creator,
    producer,
  }) => {
    const srcBytes = await readBytes(input);
    const doc = await PDFDocument.load(srcBytes);

    if (clear) {
      doc.setTitle("");
      doc.setAuthor("");
      doc.setSubject("");
      doc.setKeywords([]);
      doc.setCreator("");
      doc.setProducer("");
    }
    if (title !== undefined) doc.setTitle(title);
    if (author !== undefined) doc.setAuthor(author);
    if (subject !== undefined) doc.setSubject(subject);
    if (keywords !== undefined) {
      const list = keywords
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean);
      doc.setKeywords(list);
    }
    if (creator !== undefined) doc.setCreator(creator);
    if (producer !== undefined) doc.setProducer(producer);

    const hasMutation =
      Boolean(clear) ||
      title !== undefined ||
      author !== undefined ||
      subject !== undefined ||
      keywords !== undefined ||
      creator !== undefined ||
      producer !== undefined;

    let outputPath: string | undefined;
    if (output) {
      const saved = await doc.save();
      outputPath = await writeBytes(output, saved);
    } else if (hasMutation) {
      throw new Error(
        "Provide output path when updating or clearing metadata.",
      );
    }

    return {
      metadata: {
        title: doc.getTitle() ?? "",
        author: doc.getAuthor() ?? "",
        subject: doc.getSubject() ?? "",
        keywords: doc.getKeywords() ?? "",
        creator: doc.getCreator() ?? "",
        producer: doc.getProducer() ?? "",
      },
      ...(outputPath ? { outputPath } : {}),
    };
  },
);

const flattenCommand = defineCommand(
  "flatten",
  z.object({
    input: z.string().min(1),
    output: z.string().min(1),
  }),
  async ({ input, output }) => {
    const srcBytes = await readBytes(input);
    const doc = await PDFDocument.load(srcBytes);
    const form = doc.getForm();
    const fieldCount = form.getFields().length;
    if (fieldCount > 0) {
      form.flatten();
    }
    const saved = await doc.save();
    const outputPath = await writeBytes(output, saved);
    return {
      outputPath,
      fieldCount,
      pageCount: doc.getPageCount(),
      bytes: saved.byteLength,
    };
  },
);

const imageToPdfCommand = defineCommand(
  "image_to_pdf",
  z.object({
    inputs: z.array(z.string().min(1)).min(1),
    output: z.string().min(1),
    paperSize: z
      .enum(["original", "A4", "F4", "Letter", "A3", "A5"])
      .default("A4"),
    orientation: z.enum(["auto", "portrait", "landscape"]).default("auto"),
    marginMm: z.number().min(0).max(40).default(10),
    fitMode: z.enum(["contain", "cover"]).default("contain"),
    rotation: z
      .union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)])
      .default(0),
  }),
  async ({
    inputs,
    output,
    paperSize,
    orientation,
    marginMm,
    fitMode,
    rotation,
  }) => {
    const items: ImageToPdfInput[] = [];
    for (const filePath of inputs) {
      const bytes = await readBytes(filePath);
      items.push(readImageInput(filePath, bytes, rotation));
    }

    const result = await buildPdfFromImages(items, {
      ...DEFAULT_IMAGE_TO_PDF_CONFIG,
      paperSize,
      orientation,
      marginMm,
      fitMode,
    });
    const outputPath = await writeBytes(output, result.bytes);
    return {
      outputPath,
      pageCount: result.pageCount,
      bytes: result.bytes.byteLength,
    };
  },
);

const compressLosslessCommand = defineCommand(
  "compress_lossless",
  z.object({
    input: z.string().min(1),
    output: z.string().min(1),
  }),
  async ({ input, output }) => {
    const srcBytes = await readBytes(input);
    const beforeBytes = srcBytes.byteLength;
    const doc = await PDFDocument.load(srcBytes);
    const compressed = await doc.save({
      useObjectStreams: true,
      addDefaultPage: false,
    });
    const outputPath = await writeBytes(output, compressed);
    const afterBytes = compressed.byteLength;
    const savedBytes = beforeBytes - afterBytes;
    const savingsPercent =
      beforeBytes > 0 ? Math.round((savedBytes / beforeBytes) * 1000) / 10 : 0;

    return {
      outputPath,
      beforeBytes,
      afterBytes,
      savedBytes,
      savingsPercent,
    };
  },
);

const compressTargetCommand = defineCommand(
  "compress_target",
  z.object({
    input: z.string().min(1),
    output: z.string().min(1),
    mode: z.enum(["target", "raster"]).default("target"),
    targetMb: z.number().min(0.1).max(100).default(1),
    allowGrayscaleFallback: z.boolean().optional(),
    rasterDpi: z.number().min(60).max(220).optional(),
    rasterQuality: z.number().min(25).max(95).optional(),
    grayscale: z.boolean().optional(),
  }),
  async (params) => {
    return runBrowserCompressTarget({
      inputPath: params.input,
      outputPath: params.output,
      mode: params.mode,
      targetMb: params.targetMb,
      allowGrayscaleFallback: params.allowGrayscaleFallback,
      rasterDpi: params.rasterDpi,
      rasterQuality: params.rasterQuality,
      grayscale: params.grayscale,
    });
  },
);

const colorModeCommand = defineCommand(
  "color_mode",
  z.object({
    input: z.string().min(1),
    output: z.string().min(1),
    mode: z.enum([
      "dark-night",
      "dark-sepia",
      "light-sepia",
      "slide-dark-to-light",
    ]),
    dpi: z.number().int().min(100).max(220).optional(),
    contrast: z.number().int().min(80).max(150).optional(),
    grayscale: z.boolean().optional(),
    preserveLightPages: z.boolean().optional(),
  }),
  async (params) => {
    return runBrowserColorMode({
      inputPath: params.input,
      outputPath: params.output,
      mode: params.mode,
      dpi: params.dpi,
      contrast: params.contrast,
      grayscale: params.grayscale,
      preserveLightPages: params.preserveLightPages,
    });
  },
);

const pdfToImagesCommand = defineCommand(
  "pdf_to_images",
  z.object({
    input: z.string().min(1),
    output: z.string().min(1),
    format: z.enum(["png", "jpeg"]).default("png"),
    scale: z.union([z.literal(1.5), z.literal(2.0)]).default(1.5),
  }),
  async ({ input, output, format, scale }) => {
    return runBrowserPdfToImages({
      inputPath: input,
      outputPath: output,
      format,
      scale,
    });
  },
);

const bookletCommand = defineCommand(
  "booklet",
  bookletConfigSchema.extend({
    input: z.string().min(1),
    output: z.string().min(1),
    paperPreset: z.enum(["A4", "A3", "F4", "Letter"]).default("A4"),
    binding: z.enum(["left", "right"]).default("left"),
    marginMm: z.number().min(0).max(25).default(8),
    gutterMm: z.number().min(0).max(25).default(6),
    drawFoldLine: z.boolean().default(true),
  }),
  async ({
    input,
    output,
    paperPreset,
    binding,
    marginMm,
    gutterMm,
    drawFoldLine,
  }) => {
    const srcBytes = await readBytes(input);
    const result = await buildBookletPdf(toArrayBuffer(srcBytes), {
      paperPreset,
      binding,
      marginMm,
      gutterMm,
      drawFoldLine,
    });
    const outputPath = await writeBytes(output, result.bytes);
    return {
      outputPath,
      sheetCount: result.sheetCount,
      outputPages: result.outputPages,
      blankPagesAdded: result.blankPagesAdded,
      bytes: result.bytes.byteLength,
    };
  },
);

const bleedCommand = defineCommand(
  "bleed",
  bleedConfigSchema.extend({
    input: z.string().min(1),
    output: z.string().min(1),
    bleedMm: z.number().min(0).max(20).default(3),
    markOffsetMm: z.number().min(1).max(10).default(2),
    markLengthMm: z.number().min(3).max(15).default(5),
    addCropMarks: z.boolean().default(true),
    addRegistrationMarks: z.boolean().default(true),
    addColorBars: z.boolean().default(false),
    bgFillHex: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .default("#ffffff"),
  }),
  async (params) => {
    const srcBytes = await readBytes(params.input);
    const result = await buildBleedPdf(toArrayBuffer(srcBytes), {
      bleedMm: params.bleedMm,
      markOffsetMm: params.markOffsetMm,
      markLengthMm: params.markLengthMm,
      addCropMarks: params.addCropMarks,
      addRegistrationMarks: params.addRegistrationMarks,
      addColorBars: params.addColorBars,
      bgFillHex: params.bgFillHex,
    });
    const outputPath = await writeBytes(params.output, result.bytes);
    return {
      outputPath,
      pageCount: result.pageCount,
      bytes: result.bytes.byteLength,
    };
  },
);

const skripsiCommand = defineCommand(
  "skripsi",
  skripsiConfigSchema.extend({
    input: z.string().min(1),
    output: z.string().min(1),
    paperPreset: z.enum(["A4", "B5"]).default("A4"),
    topCm: z.number().min(0.5).max(8).default(4),
    leftCm: z.number().min(0.5).max(8).default(4),
    bottomCm: z.number().min(0.5).max(8).default(3),
    rightCm: z.number().min(0.5).max(8).default(3),
    skipCoverPage: z.boolean().default(true),
    romanStartPage: z.number().int().min(1).max(500).default(2),
    bab1StartPage: z.number().int().min(1).max(500).default(4),
    romanPosition: z
      .enum(["bottom-center", "bottom-right"])
      .default("bottom-center"),
    arabicPosition: z
      .enum(["top-right", "bottom-center", "bottom-right"])
      .default("top-right"),
    fontSize: z.number().min(8).max(18).default(11),
    drawMarginGuide: z.boolean().default(false),
  }),
  async (params) => {
    const srcBytes = await readBytes(params.input);
    const result = await buildSkripsiPdf(toArrayBuffer(srcBytes), {
      paperPreset: params.paperPreset,
      topCm: params.topCm,
      leftCm: params.leftCm,
      bottomCm: params.bottomCm,
      rightCm: params.rightCm,
      skipCoverPage: params.skipCoverPage,
      romanStartPage: params.romanStartPage,
      bab1StartPage: params.bab1StartPage,
      romanPosition: params.romanPosition,
      arabicPosition: params.arabicPosition,
      fontSize: params.fontSize,
      drawMarginGuide: params.drawMarginGuide,
    });
    const outputPath = await writeBytes(params.output, result.bytes);
    return {
      outputPath,
      pageCount: result.pageCount,
      bytes: result.bytes.byteLength,
    };
  },
);

const advisorNotesCommand = defineCommand(
  "advisor_notes",
  z.object({
    input: z.string().min(1),
    outputJson: z.string().min(1).optional(),
    outputCsv: z.string().min(1).optional(),
    outputPdf: z.string().min(1).optional(),
    meta: advisorChecklistMetaSchema.partial().optional(),
  }),
  async ({ input, outputJson, outputCsv, outputPdf, meta }) => {
    const srcBytes = await readBytes(input);
    const notes = await extractAdvisorNotesFromPdf(srcBytes);

    let jsonPath: string | undefined;
    if (outputJson) {
      jsonPath = await writeBytes(outputJson, JSON.stringify(notes, null, 2));
    }

    let csvPath: string | undefined;
    if (outputCsv) {
      const csv = buildAdvisorChecklistCsv(notes);
      csvPath = await writeBytes(outputCsv, csv);
    }

    let pdfPath: string | undefined;
    if (outputPdf) {
      const checklistMeta = {
        ...DEFAULT_ADVISOR_CHECKLIST_META,
        ...meta,
      };
      const pdfResult = await buildAdvisorChecklistPdf(notes, checklistMeta);
      pdfPath = await writeBytes(outputPdf, pdfResult.bytes);
    }

    return {
      count: notes.length,
      notes,
      ...(jsonPath ? { outputJson: jsonPath } : {}),
      ...(csvPath ? { outputCsv: csvPath } : {}),
      ...(pdfPath ? { outputPdf: pdfPath } : {}),
    };
  },
);

const journalMobileCommand = defineCommand(
  "journal_mobile",
  journalMobileConfigSchema.partial().extend({
    input: z.string().min(1),
    output: z.string().min(1),
  }),
  async ({ input, output, ...overrides }) => {
    const srcBytes = await readBytes(input);
    const config = journalMobileConfigSchema.parse({
      ...DEFAULT_JOURNAL_MOBILE_CONFIG,
      ...overrides,
    });
    const result = await buildJournalMobilePdf(toArrayBuffer(srcBytes), config);
    const outputPath = await writeBytes(output, result.bytes);
    return {
      outputPath,
      sourcePages: result.sourcePages,
      outputPages: result.outputPages,
      bytes: result.bytes.byteLength,
    };
  },
);

const journalExtractCommand = defineCommand(
  "journal_extract",
  journalExtractConfigSchema.partial().extend({
    input: z.string().min(1),
    output: z.string().min(1).optional(),
    outputCsvDir: z.string().min(1).optional(),
  }),
  async ({ input, output, outputCsvDir, ...overrides }) => {
    const srcBytes = await readBytes(input);
    const config = journalExtractConfigSchema.parse({
      ...DEFAULT_JOURNAL_EXTRACT_CONFIG,
      ...overrides,
    });
    const extracted = await extractTextPagesWithPdfjs(srcBytes);
    const pagesText = extracted.pages.map((p) => p.text);
    const sections = detectJournalSections(pagesText, config);
    const tables = extractNumericTablesFromText(pagesText);
    const markdown = buildJournalMarkdown(
      path.basename(input),
      sections,
      tables,
      config,
    );

    const outputPath = output ? await writeBytes(output, markdown) : undefined;
    const csvPaths: string[] = [];
    if (outputCsvDir && tables.length > 0) {
      const dir = path.resolve(outputCsvDir);
      await mkdir(dir, { recursive: true });
      for (const table of tables) {
        const csvPath = path.join(dir, `${table.id}.csv`);
        await writeBytes(csvPath, buildJournalTableCsv(table));
        csvPaths.push(csvPath);
      }
    }

    return {
      pageCount: extracted.pageCount,
      sectionCount: sections.length,
      tableCount: tables.length,
      sections,
      tables,
      markdown,
      ...(outputPath ? { outputPath } : {}),
      ...(csvPaths.length > 0 ? { csvPaths } : {}),
    };
  },
);

const citationCommand = defineCommand(
  "citation",
  z.object({
    input: z.string().min(1),
    output: z.string().min(1).optional(),
  }),
  async ({ input, output }) => {
    const srcBytes = await readBytes(input);
    const extracted = await extractTextPagesWithPdfjs(srcBytes);
    const pagesText = extracted.pages.map((p) => p.text);
    const fullText = pagesText.join("\n\n");

    const dois = extractDois(fullText);
    const isbns = extractIsbns(fullText);
    const primary = parsePrimaryCitation(pagesText, path.basename(input));
    const bibliography = extractBibliographyEntries(pagesText);
    const apa7 = formatApa7(primary);
    const ieee = formatIeee(primary);
    const bibtex = formatBibtex(primary);
    const ris = formatRis(primary);

    const payload = {
      dois,
      isbns,
      primary,
      apa7,
      ieee,
      bibtex,
      ris,
      bibliographyCount: bibliography.length,
      bibliography,
    };

    let outputPath: string | undefined;
    if (output) {
      const ext = path.extname(output).toLowerCase();
      const content =
        ext === ".bib"
          ? [bibtex, buildBibliographyBibtex(bibliography)]
              .filter(Boolean)
              .join("\n\n")
          : ext === ".ris"
            ? [ris, buildBibliographyRis(bibliography)]
                .filter(Boolean)
                .join("\n\n")
            : JSON.stringify(payload, null, 2);
      outputPath = await writeBytes(output, content);
    }

    return {
      ...payload,
      ...(outputPath ? { outputPath } : {}),
    };
  },
);

const cheatSheetCommand = defineCommand(
  "cheat_sheet",
  cheatSheetConfigSchema.partial().extend({
    input: z.string().min(1).optional(),
    sections: z.array(cheatSheetSectionSchema).optional(),
    output: z.string().min(1),
  }),
  async ({ input, sections, output, ...overrides }) => {
    let resolvedSections = sections;
    if (!resolvedSections && input) {
      const srcBytes = await readBytes(input);
      const extracted = await extractTextPagesWithPdfjs(srcBytes);
      resolvedSections = extractCheatSheetSectionsFromText(
        extracted.pages.map((p) => p.text),
      );
    }
    if (!resolvedSections || resolvedSections.length === 0) {
      resolvedSections = cloneSampleCheatSheetSections();
    }

    const config = cheatSheetConfigSchema.parse({
      ...DEFAULT_CHEAT_SHEET_CONFIG,
      ...overrides,
    });
    const result = await buildCheatSheetPdf(resolvedSections, config);
    const outputPath = await writeBytes(output, result.bytes);
    return {
      outputPath,
      pageCount: result.pageCount,
      itemCount: result.itemCount,
      overflowItems: result.overflowItems,
      bytes: result.bytes.byteLength,
    };
  },
);

const examSheetCommand = defineCommand(
  "exam_sheet",
  examConfigSchema.partial().extend({
    questions: z.array(examQuestionSchema).optional(),
    output: z.string().min(1),
    outputDir: z.string().min(1).optional(),
  }),
  async ({ questions, output, outputDir, ...overrides }) => {
    const resolvedQuestions =
      questions && questions.length > 0
        ? questions
        : cloneSampleExamQuestions();
    const config = examConfigSchema.parse({
      ...DEFAULT_EXAM_CONFIG,
      ...overrides,
    });

    const pack = await buildExamPackPdfs(resolvedQuestions, config);
    const zipBytes = buildExamZipBundle(pack, config.examTitle);
    const outputPath = await writeBytes(output, zipBytes);

    const filesWritten: string[] = [outputPath];
    if (outputDir) {
      const dir = path.resolve(outputDir);
      await mkdir(dir, { recursive: true });
      const aPath = path.join(dir, "paket-a.pdf");
      const keyPath = path.join(dir, "kunci-jawaban.pdf");
      await writeBytes(aPath, pack.paketABytes);
      await writeBytes(keyPath, pack.answerKeyBytes);
      filesWritten.push(aPath, keyPath);
      if (pack.paketBBytes) {
        const bPath = path.join(dir, "paket-b.pdf");
        await writeBytes(bPath, pack.paketBBytes);
        filesWritten.push(bPath);
      }
    }

    return {
      outputPath,
      filesWritten,
      paketAPageCount: pack.paketAPageCount,
      paketBPageCount: pack.paketBPageCount ?? 0,
      answerKeyPageCount: pack.answerKeyPageCount,
      bytes: zipBytes.byteLength,
    };
  },
);

const auditLpseCommand = defineCommand(
  "audit_lpse",
  z.object({
    input: z.string().min(1).optional(),
    inputs: z.array(z.string().min(1)).optional(),
    limitMb: z.union([z.literal(10), z.literal(20)]).default(10),
    outputCsv: z.string().min(1).optional(),
  }),
  async ({ input, inputs, limitMb, outputCsv }) => {
    const fileList = [...(inputs ?? []), ...(input ? [input] : [])];
    if (fileList.length === 0) {
      throw new Error("Provide at least one PDF path via input or inputs.");
    }

    const rows: TenderAuditReportRow[] = [];
    for (const filePath of fileList) {
      const absPath = path.resolve(filePath);
      const bytes = await readBytes(absPath);
      let pageCount = 0;
      let isEncrypted = false;
      let hasAuthorOrCreator = false;
      let sampleTextChars = 0;
      let maxPageWidthMm: number | undefined;
      let maxPageHeightMm: number | undefined;

      try {
        const doc = await PDFDocument.load(bytes);
        pageCount = doc.getPageCount();
        hasAuthorOrCreator = Boolean(
          doc.getAuthor()?.trim() || doc.getCreator()?.trim(),
        );
        for (const page of doc.getPages()) {
          const { width, height } = page.getSize();
          const wMm = ptToMm(width);
          const hMm = ptToMm(height);
          maxPageWidthMm = Math.max(maxPageWidthMm ?? 0, wMm);
          maxPageHeightMm = Math.max(maxPageHeightMm ?? 0, hMm);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : "";
        if (msg.includes("encrypt")) {
          isEncrypted = true;
        } else {
          const fallbackDoc = await PDFDocument.load(bytes, {
            ignoreEncryption: true,
          });
          isEncrypted = fallbackDoc.isEncrypted;
          pageCount = fallbackDoc.getPageCount();
        }
      }

      if (!isEncrypted && pageCount > 0) {
        try {
          const extracted = await extractTextPagesWithPdfjs(bytes, "1");
          sampleTextChars = extracted.pages[0]?.text.length ?? 0;
        } catch {
          sampleTextChars = 0;
        }
      }

      rows.push(
        evaluateTenderAuditRow(
          {
            name: path.basename(absPath),
            bytes: bytes.byteLength,
            pageCount,
            isEncrypted,
            hasAuthorOrCreator,
            sampleTextChars,
            maxPageWidthMm,
            maxPageHeightMm,
          },
          limitMb,
        ),
      );
    }

    let csvPath: string | undefined;
    if (outputCsv) {
      csvPath = await writeBytes(
        outputCsv,
        formatTenderAuditCsv(rows, limitMb),
      );
    }

    return {
      limitMb,
      totalFiles: rows.length,
      readyCount: rows.filter((r) => r.status === "siap").length,
      attentionCount: rows.filter((r) => r.status === "perhatian").length,
      rows,
      ...(csvPath ? { outputCsv: csvPath } : {}),
    };
  },
);

const ALL_COMMANDS: readonly AgentCommandDef[] = [
  pdfInfoCommand,
  extractTextCommand,
  samplePdfCommand,
  mergeCommand,
  splitCommand,
  organizeCommand,
  cropCommand,
  resizeCommand,
  watermarkCommand,
  headerFooterCommand,
  pageNumbersCommand,
  metadataCommand,
  flattenCommand,
  imageToPdfCommand,
  compressLosslessCommand,
  compressTargetCommand,
  colorModeCommand,
  pdfToImagesCommand,
  bookletCommand,
  bleedCommand,
  skripsiCommand,
  advisorNotesCommand,
  journalMobileCommand,
  journalExtractCommand,
  citationCommand,
  cheatSheetCommand,
  examSheetCommand,
  auditLpseCommand,
];

export const AGENT_COMMAND_REGISTRY: ReadonlyMap<string, AgentCommandDef> =
  new Map(ALL_COMMANDS.map((cmd) => [cmd.meta.name, cmd]));

export function listAgentCommands(): readonly AgentCommandDef[] {
  return ALL_COMMANDS;
}

export function getAgentCommand(name: string): AgentCommandDef | undefined {
  return AGENT_COMMAND_REGISTRY.get(name);
}

export async function executeAgentCommand(
  name: string,
  rawParams: unknown,
): Promise<Record<string, unknown>> {
  const command = getAgentCommand(name);
  if (!command) {
    throw new Error(
      `Unknown command "${name}". Run --list to inspect available commands.`,
    );
  }
  const parsed = command.inputSchema.parse(rawParams ?? {});
  return command.execute(parsed);
}
