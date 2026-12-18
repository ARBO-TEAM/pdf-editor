import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  type RGB,
  rgb,
  StandardFonts,
} from "pdf-lib";
import { z } from "zod";

export const CHEAT_SHEET_COLUMNS = [2, 3] as const;
export type CheatSheetColumns = (typeof CHEAT_SHEET_COLUMNS)[number];

export const CHEAT_SHEET_PAPER_SIZES = ["A4", "Letter"] as const;
export type CheatSheetPaperSize = (typeof CHEAT_SHEET_PAPER_SIZES)[number];

export const CHEAT_SHEET_ORIENTATIONS = ["portrait", "landscape"] as const;
export type CheatSheetOrientation = (typeof CHEAT_SHEET_ORIENTATIONS)[number];

export const CHEAT_SHEET_ACCENT_THEMES = [
  "indigo",
  "emerald",
  "slate",
  "amber",
] as const;
export type CheatSheetAccentTheme = (typeof CHEAT_SHEET_ACCENT_THEMES)[number];

export const CHEAT_SHEET_MAX_PAGES = [1, 2, 4] as const;
export type CheatSheetMaxPages = (typeof CHEAT_SHEET_MAX_PAGES)[number];

export const cheatSheetConfigSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Judul ringkasan wajib diisi.")
    .max(120, "Judul maksimal 120 karakter."),
  course: z.string().trim().max(100, "Nama mata kuliah maksimal 100 karakter."),
  columns: z.union([z.literal(2), z.literal(3)]),
  fontSizePt: z
    .number("Ukuran font harus berupa angka.")
    .finite("Ukuran font harus berupa angka.")
    .min(6, "Ukuran font minimal 6 pt.")
    .max(11, "Ukuran font maksimal 11 pt."),
  paperSize: z.enum(CHEAT_SHEET_PAPER_SIZES),
  orientation: z.enum(CHEAT_SHEET_ORIENTATIONS),
  accentTheme: z.enum(CHEAT_SHEET_ACCENT_THEMES),
  showBorders: z.boolean(),
  maxPages: z.union([z.literal(1), z.literal(2), z.literal(4)]),
});

export type CheatSheetConfig = z.infer<typeof cheatSheetConfigSchema>;

export const cheatSheetSectionSchema = z.object({
  id: z.string().min(1),
  heading: z
    .string()
    .trim()
    .min(1, "Judul bagian wajib diisi.")
    .max(100, "Judul bagian maksimal 100 karakter."),
  items: z.array(z.string()),
});

export interface CheatSheetSection {
  id: string;
  heading: string;
  items: string[];
}

export interface CheatSheetBuildResult {
  bytes: Uint8Array;
  pageCount: number;
  itemCount: number;
  overflowItems: number;
}

export const DEFAULT_CHEAT_SHEET_CONFIG: CheatSheetConfig = {
  title: "Ringkasan Ujian Kalkulus & Mekanika Teknik",
  course: "MA1101 / MS1202 - Persiapan UTS & UAS",
  columns: 2,
  fontSizePt: 8,
  paperSize: "A4",
  orientation: "portrait",
  accentTheme: "indigo",
  showBorders: true,
  maxPages: 1,
};

export const SAMPLE_CHEAT_SHEET_SECTIONS: readonly CheatSheetSection[] = [
  {
    id: "sample-turunan",
    heading: "Turunan & Aturan Diferensial",
    items: [
      "Aturan Pangkat: d/dx (x^n) = n * x^(n-1)",
      "Aturan Perkalian: (u * v)' = u'v + uv'",
      "Aturan Pembagian: (u / v)' = (u'v - uv') / v^2",
      "Aturan Rantai: dy/dx = (dy/du) * (du/dx)",
      "Trigonometri: d/dx(sin x) = cos x; d/dx(cos x) = -sin x; d/dx(tan x) = sec^2(x)",
      "Eksponen & Log: d/dx(e^x) = e^x; d/dx(ln x) = 1/x",
      "Titik Stasioner: f'(x) = 0; cek f''(x) > 0 (minimum lokal), f''(x) < 0 (maksimum lokal)",
    ],
  },
  {
    id: "sample-integral",
    heading: "Integral Tak Tentu & Tentu",
    items: [
      "Integral Pangkat: int x^n dx = x^(n+1)/(n+1) + C (n != -1)",
      "Integral Logaritma: int (1/x) dx = ln|x| + C",
      "Integral Eksponen: int e^(ax) dx = (1/a) e^(ax) + C",
      "Integral Parsial: int u dv = u*v - int v du (pilih u: LIATE)",
      "Substitusi: int f(g(x))*g'(x) dx = int f(u) du dengan u = g(x)",
      "Teorema Dasar Kalkulus: int_a^b f(x) dx = F(b) - F(a)",
      "Luas Daerah: L = int_a^b [f_atas(x) - f_bawah(x)] dx",
    ],
  },
  {
    id: "sample-tegangan",
    heading: "Tegangan, Regangan & Elastisitas",
    items: [
      "Tegangan Normal: sigma = F / A (Satuan: Pa = N/m^2, MPa = N/mm^2)",
      "Regangan Normal: eps = delta_L / L0 (tanpa satuan)",
      "Hukum Hooke: sigma = E * eps; delta_L = (F * L) / (A * E)",
      "Tegangan Geser Rata-rata: tau = V / A",
      "Rasio Poisson: nu = -eps_lateral / eps_aksial (baja ~ 0.30)",
      "Hubungan E dan G: G = E / (2 * (1 + nu))",
      "Faktor Keamanan: SF = sigma_leleh / sigma_izin >= 1.5",
      "Regangan Termal: eps_T = alpha * delta_T (bebas berdeformasi: sigma = 0)",
    ],
  },
  {
    id: "sample-inersia",
    heading: "Momen Inersia & Lentur Balok",
    items: [
      "Persegi Panjang (sumbu pusat): I_x = (b * h^3) / 12",
      "Lingkaran Pejal (sumbu pusat): I = (pi * d^4) / 64; J = (pi * d^4) / 32",
      "Teorema Sumbu Sejajar: I = I_c + A * d^2",
      "Tegangan Lentur Balok: sigma_max = (M * c) / I = M / S",
      "Tegangan Geser Balok: tau = (V * Q) / (I * t)",
      "Torsi Poros Lingkaran: tau_max = (T * r) / J; sudut puntir theta = (T * L) / (J * G)",
      "Lendutan Balok Sederhana (beban terpusat P di tengah): delta_max = (P * L^3) / (48 * E * I)",
      "Lendutan Balok Sederhana (beban merata q): delta_max = (5 * q * L^4) / (384 * E * I)",
    ],
  },
];

let sectionSeq = 0;

export function newCheatSheetSectionId(): string {
  sectionSeq += 1;
  return `cs-sec-${Date.now().toString(36)}-${sectionSeq}`;
}

export function cloneSampleCheatSheetSections(): CheatSheetSection[] {
  return SAMPLE_CHEAT_SHEET_SECTIONS.map((sec) => ({
    id: newCheatSheetSectionId(),
    heading: sec.heading,
    items: [...sec.items],
  }));
}

export function toWinAnsiSafe(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u2264/g, "<=")
    .replace(/\u2265/g, ">=")
    .replace(/\u2260/g, "!=")
    .replace(/\u2248/g, "~=")
    .replace(/\u00B1/g, "+/-")
    .replace(/\u00D7/g, "x")
    .replace(/\u00F7/g, "/")
    .replace(/[\u00B7\u2022\u25CF]/g, "*")
    .replace(/\u2192/g, "->")
    .replace(/\u2190/g, "<-")
    .replace(/\u2194/g, "<->")
    .replace(/\u03C0/gi, "pi")
    .replace(/\u03C3/g, "sigma")
    .replace(/\u03B5/g, "eps")
    .replace(/\u03C4/g, "tau")
    .replace(/\u0394/g, "delta")
    .replace(/\u03A3/g, "sum")
    .replace(/\u222B/g, "int")
    .replace(/\u221A/g, "sqrt")
    .replace(/\u221E/g, "inf")
    .replace(/\u00B2/g, "^2")
    .replace(/\u00B3/g, "^3")
    .replace(/\u00B0/g, " deg")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function wrapTextToWidth(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
): string[] {
  const safeWidth = Math.max(maxWidth, size * 1.5);
  const cleaned = toWinAnsiSafe(text);
  if (!cleaned) {
    return [];
  }

  const lines: string[] = [];
  let line = "";
  for (const word of cleaned.split(" ")) {
    if (!word) continue;
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= safeWidth) {
      line = candidate;
      continue;
    }
    if (line) {
      lines.push(line);
    }
    let rest = word;
    while (font.widthOfTextAtSize(rest, size) > safeWidth && rest.length > 1) {
      let cut = rest.length - 1;
      while (
        cut > 1 &&
        font.widthOfTextAtSize(rest.slice(0, cut), size) > safeWidth
      ) {
        cut -= 1;
      }
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    line = rest;
  }
  if (line) {
    lines.push(line);
  }
  return lines;
}

const SKIP_NOISE_RE =
  /^(?:halaman|hal\.?|page|p\.?)\s*\d+(?:\s*(?:\/|dari|of)\s*\d+)?$/i;
const CHAPTER_HEADING_RE =
  /^(?:bab|bagian|topik|materi|modul|chapter|section)\s+[0-9ivxlcdm]+[\s.:/-]*(.*)$/i;
const NUMBERED_HEADING_RE =
  /^(?:\d+(?:\.\d+){0,2})[.)]?\s+([A-Z\u00C0-\u00DD].{2,64})$/;
const BULLET_LINE_RE = /^[\u2022\u25CF\u25E6\u25AA\u2023\-*]+\s+(.+)$/;
const NUMBERED_ITEM_RE = /^(?:\d+[.)]|[a-zA-Z][.)])\s+(.+)$/;
const DEFINITION_LINE_RE = /^([^:]{2,55}):\s+(.{4,260})$/;
const ADALAH_LINE_RE = /^(.{3,55}?)\s+(?:adalah|merupakan)\s+(.{8,240})$/i;
const FORMULA_LINE_RE = /^.{1,100}=\s*.{1,120}$/;

function isHeadingCandidate(line: string): boolean {
  if (line.length < 3 || line.length > 72) return false;
  if (line.includes("=") || line.endsWith(".") || line.endsWith(","))
    return false;
  if (CHAPTER_HEADING_RE.test(line)) return true;
  if (NUMBERED_HEADING_RE.test(line) && !line.includes(":")) return true;
  const letters = line.replace(/[^A-Za-z]/g, "");
  if (
    letters.length >= 4 &&
    letters === letters.toUpperCase() &&
    line.split(" ").length <= 8
  ) {
    return true;
  }
  return false;
}

function cleanHeading(line: string): string {
  return line
    .replace(/^(?:\d+(?:\.\d+){0,2})[.)]?\s+/, "")
    .replace(/[:-]+$/, "")
    .trim()
    .slice(0, 96);
}

export function extractCheatSheetSectionsFromText(
  pagesText: readonly string[],
): CheatSheetSection[] {
  const sections: CheatSheetSection[] = [];
  const seenItems = new Set<string>();
  const fallbackPool: Array<{ heading: string; text: string }> = [];

  let currentHeading = "Ringkasan Utama";
  let currentItems: string[] = [];

  const flushSection = () => {
    if (currentItems.length > 0) {
      sections.push({
        id: newCheatSheetSectionId(),
        heading: currentHeading,
        items: currentItems,
      });
      currentItems = [];
    }
  };

  const pushItem = (raw: string) => {
    const cleaned = raw.replace(/\s+/g, " ").trim().slice(0, 240);
    if (cleaned.length < 4) return;
    const key = cleaned.toLowerCase();
    if (seenItems.has(key)) return;
    seenItems.add(key);
    currentItems.push(cleaned);
  };

  for (let pageIdx = 0; pageIdx < pagesText.length; pageIdx++) {
    const rawPage = pagesText[pageIdx] ?? "";
    const lines = rawPage
      .split(/\r?\n/)
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter((line) => line.length > 0);

    for (const line of lines) {
      if (SKIP_NOISE_RE.test(line) || /^\d+$/.test(line)) {
        continue;
      }

      if (isHeadingCandidate(line)) {
        flushSection();
        currentHeading = cleanHeading(line) || `Bagian Halaman ${pageIdx + 1}`;
        continue;
      }

      const bulletMatch = BULLET_LINE_RE.exec(line);
      if (bulletMatch && bulletMatch[1]) {
        pushItem(bulletMatch[1]);
        continue;
      }

      if (FORMULA_LINE_RE.test(line) && !/^https?:\/\//i.test(line)) {
        pushItem(line);
        continue;
      }

      const defMatch = DEFINITION_LINE_RE.exec(line);
      if (defMatch && defMatch[1] && defMatch[2]) {
        const term = defMatch[1].trim();
        const def = defMatch[2].trim();
        if (!/^(?:https?|ftp|gambar|tabel|halaman|page)$/i.test(term)) {
          pushItem(`${term}: ${def}`);
          continue;
        }
      }

      const adalahMatch = ADALAH_LINE_RE.exec(line);
      if (adalahMatch && adalahMatch[1] && adalahMatch[2]) {
        const subject = adalahMatch[1].trim();
        const desc = adalahMatch[2].trim();
        pushItem(`${subject}: ${desc}`);
        continue;
      }

      const numberedMatch = NUMBERED_ITEM_RE.exec(line);
      if (numberedMatch && numberedMatch[1] && numberedMatch[1].length >= 8) {
        pushItem(numberedMatch[1]);
        continue;
      }

      if (line.length >= 24 && line.length <= 200) {
        fallbackPool.push({ heading: currentHeading, text: line });
      }
    }
  }

  flushSection();

  if (sections.length === 0 && fallbackPool.length > 0) {
    const grouped = new Map<string, string[]>();
    for (const entry of fallbackPool.slice(0, 24)) {
      const key = entry.text.toLowerCase();
      if (seenItems.has(key)) continue;
      seenItems.add(key);
      const list = grouped.get(entry.heading) ?? [];
      list.push(entry.text);
      grouped.set(entry.heading, list);
    }
    for (const [heading, items] of grouped) {
      if (items.length > 0) {
        sections.push({
          id: newCheatSheetSectionId(),
          heading,
          items,
        });
      }
    }
  }

  return sections;
}

interface AccentPalette {
  bannerBg: RGB;
  bannerText: RGB;
  sectionBg: RGB;
  sectionStripe: RGB;
  sectionText: RGB;
  border: RGB;
  bullet: RGB;
}

const ACCENT_PALETTES: Record<CheatSheetAccentTheme, AccentPalette> = {
  indigo: {
    bannerBg: rgb(0.19, 0.24, 0.56),
    bannerText: rgb(1, 1, 1),
    sectionBg: rgb(0.93, 0.94, 0.99),
    sectionStripe: rgb(0.28, 0.34, 0.78),
    sectionText: rgb(0.14, 0.18, 0.44),
    border: rgb(0.76, 0.8, 0.9),
    bullet: rgb(0.28, 0.34, 0.78),
  },
  emerald: {
    bannerBg: rgb(0.08, 0.38, 0.29),
    bannerText: rgb(1, 1, 1),
    sectionBg: rgb(0.91, 0.97, 0.94),
    sectionStripe: rgb(0.1, 0.52, 0.39),
    sectionText: rgb(0.07, 0.3, 0.22),
    border: rgb(0.73, 0.86, 0.8),
    bullet: rgb(0.1, 0.52, 0.39),
  },
  slate: {
    bannerBg: rgb(0.15, 0.19, 0.25),
    bannerText: rgb(1, 1, 1),
    sectionBg: rgb(0.94, 0.95, 0.97),
    sectionStripe: rgb(0.27, 0.33, 0.42),
    sectionText: rgb(0.13, 0.17, 0.23),
    border: rgb(0.78, 0.81, 0.86),
    bullet: rgb(0.27, 0.33, 0.42),
  },
  amber: {
    bannerBg: rgb(0.56, 0.31, 0.05),
    bannerText: rgb(1, 1, 1),
    sectionBg: rgb(0.99, 0.96, 0.89),
    sectionStripe: rgb(0.78, 0.46, 0.08),
    sectionText: rgb(0.45, 0.24, 0.04),
    border: rgb(0.9, 0.81, 0.65),
    bullet: rgb(0.78, 0.46, 0.08),
  },
};

const PAPER_POINTS: Record<CheatSheetPaperSize, readonly [number, number]> = {
  A4: [595.28, 841.89],
  Letter: [612, 792],
};

const COLOR_INK = rgb(0.11, 0.13, 0.17);
const COLOR_MUTED = rgb(0.42, 0.46, 0.53);
const COLOR_RULE = rgb(0.84, 0.86, 0.9);

interface PreparedSection {
  heading: string;
  items: string[];
}

export async function buildCheatSheetPdf(
  sections: readonly CheatSheetSection[],
  config: CheatSheetConfig,
): Promise<CheatSheetBuildResult> {
  const parsed = cheatSheetConfigSchema.parse(config);
  const palette = ACCENT_PALETTES[parsed.accentTheme];

  const [baseW, baseH] = PAPER_POINTS[parsed.paperSize];
  const pageWidth = parsed.orientation === "landscape" ? baseH : baseW;
  const pageHeight = parsed.orientation === "landscape" ? baseW : baseH;

  const doc = await PDFDocument.create();
  doc.setTitle(toWinAnsiSafe(parsed.title));

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const marginX = 20;
  const marginTop = 20;
  const footerHeight = 16;
  const marginBottom = 16 + footerHeight;
  const contentWidth = pageWidth - marginX * 2;
  const colGap = 10;
  const colWidth =
    (contentWidth - colGap * (parsed.columns - 1)) / parsed.columns;

  const fontSize = parsed.fontSizePt;
  const lineHeight = fontSize * 1.28;
  const itemGap = Math.max(2, fontSize * 0.34);
  const sectionHeaderFontSize = Math.min(11.5, fontSize + 0.8);
  const sectionHeaderH = sectionHeaderFontSize + 6;
  const sectionGap = Math.max(5, fontSize * 0.7);
  const padX = parsed.showBorders ? 5 : 2;
  const bulletIndent = 7.5;
  const itemTextWidth = Math.max(40, colWidth - padX * 2 - bulletIndent);

  const prepared: PreparedSection[] = [];
  for (const sec of sections) {
    const cleanItems = sec.items
      .map((item) => toWinAnsiSafe(item))
      .filter((item) => item.length > 0);
    const cleanHead = toWinAnsiSafe(sec.heading);
    if (cleanHead || cleanItems.length > 0) {
      prepared.push({
        heading: cleanHead || "Bagian",
        items: cleanItems,
      });
    }
  }

  const totalItems = prepared.reduce((acc, s) => acc + s.items.length, 0);

  const drawColumnGuides = (
    targetPage: PDFPage,
    topY: number,
    bottomY: number,
  ) => {
    if (!parsed.showBorders) return;
    targetPage.drawRectangle({
      x: marginX,
      y: bottomY,
      width: contentWidth,
      height: topY - bottomY,
      borderColor: palette.border,
      borderWidth: 0.6,
    });
    for (let c = 1; c < parsed.columns; c++) {
      const dividerX = marginX + c * colWidth + (c - 0.5) * colGap;
      targetPage.drawLine({
        start: { x: dividerX, y: bottomY },
        end: { x: dividerX, y: topY },
        thickness: 0.5,
        color: palette.border,
      });
    }
  };

  let pageIndex = 0;
  let page = doc.addPage([pageWidth, pageHeight]);

  const titleSize = Math.min(13.5, Math.max(10, fontSize + 3.5));
  const subtitleSize = Math.max(7.5, Math.min(9.5, fontSize + 0.5));
  const bannerHeight = parsed.course
    ? titleSize + subtitleSize + 13
    : titleSize + 12;
  const bannerBottomY = pageHeight - marginTop - bannerHeight;

  page.drawRectangle({
    x: marginX,
    y: bannerBottomY,
    width: contentWidth,
    height: bannerHeight,
    color: palette.bannerBg,
  });

  const safeTitle = toWinAnsiSafe(parsed.title);
  page.drawText(safeTitle, {
    x: marginX + 8,
    y: pageHeight - marginTop - titleSize - 4,
    size: titleSize,
    font: bold,
    color: palette.bannerText,
  });

  if (parsed.course) {
    const safeCourse = toWinAnsiSafe(parsed.course);
    page.drawText(safeCourse, {
      x: marginX + 8,
      y: bannerBottomY + 4.5,
      size: subtitleSize,
      font: regular,
      color: rgb(0.92, 0.94, 0.99),
    });
  }

  const colBottomY = marginBottom + 4;
  let colTopY = bannerBottomY - 6;
  drawColumnGuides(page, colTopY, colBottomY);

  let colIndex = 0;
  let cursorY = colTopY - 4;
  let renderedItems = 0;
  let budgetExhausted = false;

  const colLeftX = () => marginX + colIndex * (colWidth + colGap);

  const advanceColumn = (): boolean => {
    if (colIndex + 1 < parsed.columns) {
      colIndex += 1;
      cursorY = colTopY - 4;
      return true;
    }
    if (pageIndex + 1 < parsed.maxPages) {
      pageIndex += 1;
      page = doc.addPage([pageWidth, pageHeight]);
      colTopY = pageHeight - marginTop;
      drawColumnGuides(page, colTopY, colBottomY);
      colIndex = 0;
      cursorY = colTopY - 4;
      return true;
    }
    budgetExhausted = true;
    return false;
  };

  const drawSectionHeader = (headingText: string) => {
    const x = colLeftX() + (parsed.showBorders ? 3 : 0);
    const w = colWidth - (parsed.showBorders ? 6 : 0);
    const headerLines = wrapTextToWidth(
      headingText,
      bold,
      sectionHeaderFontSize,
      w - 10,
    );
    const linesToDraw = headerLines.slice(0, 2);
    const boxH =
      linesToDraw.length > 1
        ? sectionHeaderH + (sectionHeaderFontSize + 1.5)
        : sectionHeaderH;

    page.drawRectangle({
      x,
      y: cursorY - boxH,
      width: w,
      height: boxH,
      color: palette.sectionBg,
      borderColor: parsed.showBorders ? palette.border : undefined,
      borderWidth: parsed.showBorders ? 0.45 : 0,
    });
    page.drawRectangle({
      x,
      y: cursorY - boxH,
      width: 2.5,
      height: boxH,
      color: palette.sectionStripe,
    });

    let textY = cursorY - sectionHeaderFontSize - 2.5;
    for (const ln of linesToDraw) {
      page.drawText(ln, {
        x: x + 6,
        y: textY,
        size: sectionHeaderFontSize,
        font: bold,
        color: palette.sectionText,
      });
      textY -= sectionHeaderFontSize + 1.5;
    }

    cursorY -= boxH + 3.5;
  };

  const estimateSectionHeaderHeight = (headingText: string): number => {
    const w = colWidth - (parsed.showBorders ? 6 : 0);
    const headerLines = wrapTextToWidth(
      headingText,
      bold,
      sectionHeaderFontSize,
      w - 10,
    );
    const boxH =
      headerLines.length > 1
        ? sectionHeaderH + (sectionHeaderFontSize + 1.5)
        : sectionHeaderH;
    return boxH + 3.5;
  };

  for (const section of prepared) {
    if (budgetExhausted) break;

    const headerHeightNeeded = estimateSectionHeaderHeight(section.heading);
    const firstItem = section.items[0];
    const firstItemLines = firstItem
      ? wrapTextToWidth(firstItem, regular, fontSize, itemTextWidth)
      : [];
    const firstItemHeight =
      firstItemLines.length > 0
        ? firstItemLines.length * lineHeight + itemGap
        : 0;

    if (cursorY - (headerHeightNeeded + firstItemHeight) < colBottomY) {
      if (!advanceColumn()) {
        break;
      }
    }

    drawSectionHeader(section.heading);

    for (const item of section.items) {
      const wrapped = wrapTextToWidth(item, regular, fontSize, itemTextWidth);
      if (wrapped.length === 0) continue;
      const neededHeight = wrapped.length * lineHeight + itemGap;

      if (cursorY - neededHeight < colBottomY) {
        if (!advanceColumn()) {
          break;
        }
        const contLabel = `${section.heading} (lanj.)`;
        const contHeight = estimateSectionHeaderHeight(contLabel);
        if (cursorY - (contHeight + neededHeight) >= colBottomY) {
          drawSectionHeader(contLabel);
        }
      }

      if (cursorY - neededHeight < colBottomY) {
        budgetExhausted = true;
        break;
      }

      const xBase = colLeftX() + padX;
      const isFormula = item.includes("=") && !item.includes(":");
      const firstLineBaseline = cursorY - fontSize;

      page.drawCircle({
        x: xBase + 2.2,
        y: firstLineBaseline + fontSize * 0.32,
        size: Math.max(1.1, fontSize * 0.16),
        color: palette.bullet,
      });

      let lineY = firstLineBaseline;
      for (let i = 0; i < wrapped.length; i++) {
        const ln = wrapped[i];
        if (!ln) continue;
        page.drawText(ln, {
          x: xBase + bulletIndent,
          y: lineY,
          size: fontSize,
          font: isFormula && i === 0 ? bold : regular,
          color: COLOR_INK,
        });
        lineY -= lineHeight;
      }

      cursorY -= neededHeight;
      renderedItems += 1;
    }

    cursorY -= sectionGap;
  }

  if (prepared.length === 0) {
    page.drawText(
      "Belum ada materi. Tambahkan bagian atau muat contoh materi ujian.",
      {
        x: marginX + 10,
        y: colTopY - 22,
        size: 9,
        font: regular,
        color: COLOR_MUTED,
      },
    );
  }

  const allPages = doc.getPages();
  const totalPages = allPages.length;
  const footerLeftText = toWinAnsiSafe(parsed.course || parsed.title);

  for (let i = 0; i < totalPages; i++) {
    const p = allPages[i];
    if (!p) continue;
    const ruleY = marginBottom - 2;
    p.drawLine({
      start: { x: marginX, y: ruleY },
      end: { x: pageWidth - marginX, y: ruleY },
      thickness: 0.5,
      color: COLOR_RULE,
    });
    const footerY = ruleY - 10;
    p.drawText(footerLeftText, {
      x: marginX,
      y: footerY,
      size: 7.5,
      font: regular,
      color: COLOR_MUTED,
    });
    const pageLabel = `Hal. ${i + 1} / ${totalPages}`;
    const labelW = regular.widthOfTextAtSize(pageLabel, 7.5);
    p.drawText(pageLabel, {
      x: pageWidth - marginX - labelW,
      y: footerY,
      size: 7.5,
      font: regular,
      color: COLOR_MUTED,
    });
  }

  const bytes = await doc.save();
  const overflowItems = Math.max(0, totalItems - renderedItems);

  return {
    bytes,
    pageCount: totalPages,
    itemCount: renderedItems,
    overflowItems,
  };
}
