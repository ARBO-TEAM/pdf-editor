import { PDFDocument, type PDFFont, rgb, StandardFonts } from "pdf-lib";
import { z } from "zod";
import { computeScaleAndPlacement, mmToPt } from "./pdf-math";

export const ACADEMIC_PAPER_SIZES_MM = {
  A4: { width: 210, height: 297 },
  B5: { width: 176, height: 250 },
} as const;

export const SKRIPSI_MARGIN_PRESETS = [
  {
    id: "skripsi",
    label: "Standar Skripsi 4-4-3-3 cm",
    topCm: 4,
    leftCm: 4,
    bottomCm: 3,
    rightCm: 3,
  },
  {
    id: "makalah",
    label: "Makalah 3-3-3-3 cm",
    topCm: 3,
    leftCm: 3,
    bottomCm: 3,
    rightCm: 3,
  },
  {
    id: "jurnal",
    label: "Jurnal 2.5 cm",
    topCm: 2.5,
    leftCm: 2.5,
    bottomCm: 2.5,
    rightCm: 2.5,
  },
] as const;

const ROMAN_NUMERALS: ReadonlyArray<readonly [number, string]> = [
  [1000, "M"],
  [900, "CM"],
  [500, "D"],
  [400, "CD"],
  [100, "C"],
  [90, "XC"],
  [50, "L"],
  [40, "XL"],
  [10, "X"],
  [9, "IX"],
  [5, "V"],
  [4, "IV"],
  [1, "I"],
];

export function toRoman(num: number, lowercase = true): string {
  if (!Number.isInteger(num) || num < 1 || num > 3999) {
    throw new Error(
      `Roman numeral input must be an integer between 1 and 3999 (got ${num})`,
    );
  }

  let remaining = num;
  let result = "";
  for (const [value, symbol] of ROMAN_NUMERALS) {
    while (remaining >= value) {
      result += symbol;
      remaining -= value;
    }
  }

  return lowercase ? result.toLowerCase() : result;
}

export const skripsiConfigSchema = z.object({
  paperPreset: z.enum(["A4", "B5"]),
  topCm: z.number().min(0.5).max(8),
  leftCm: z.number().min(0.5).max(8),
  bottomCm: z.number().min(0.5).max(8),
  rightCm: z.number().min(0.5).max(8),
  skipCoverPage: z.boolean(),
  romanStartPage: z.number().int().min(1).max(500),
  bab1StartPage: z.number().int().min(1).max(500),
  romanPosition: z.enum(["bottom-center", "bottom-right"]),
  arabicPosition: z.enum(["top-right", "bottom-center", "bottom-right"]),
  fontSize: z.number().min(8).max(18),
  drawMarginGuide: z.boolean(),
});

export type SkripsiConfig = z.infer<typeof skripsiConfigSchema>;

export interface SkripsiPageLabel {
  text: string;
  section: "skip" | "roman" | "arabic";
}

export function resolveSkripsiPageLabel(
  pageNumber: number,
  config: Pick<
    SkripsiConfig,
    "skipCoverPage" | "romanStartPage" | "bab1StartPage"
  >,
): SkripsiPageLabel {
  if (!Number.isInteger(pageNumber) || pageNumber < 1) {
    throw new Error(
      `Page number must be a positive integer (got ${pageNumber})`,
    );
  }

  if (config.skipCoverPage && pageNumber === 1) {
    return { text: "", section: "skip" };
  }

  if (pageNumber >= config.bab1StartPage) {
    const arabicIndex = pageNumber - config.bab1StartPage + 1;
    return { text: String(arabicIndex), section: "arabic" };
  }

  if (pageNumber < config.romanStartPage) {
    return { text: "", section: "skip" };
  }

  const romanIndex = pageNumber - config.romanStartPage + 1;
  return { text: toRoman(romanIndex, true), section: "roman" };
}

function resolvePageNumberCoords(
  position: "top-right" | "bottom-center" | "bottom-right",
  textWidth: number,
  fontSize: number,
  sheetW: number,
  sheetH: number,
  margins: { topPt: number; leftPt: number; bottomPt: number; rightPt: number },
): { x: number; y: number } {
  const safeW = sheetW - margins.leftPt - margins.rightPt;
  const x =
    position === "bottom-center"
      ? margins.leftPt + (safeW - textWidth) / 2
      : sheetW - margins.rightPt - textWidth;

  const y =
    position === "top-right"
      ? Math.min(
          sheetH - fontSize - 14,
          sheetH - margins.topPt + (margins.topPt - fontSize) / 2,
        )
      : Math.max(14, (margins.bottomPt - fontSize) / 2);

  return { x, y };
}

export async function buildSkripsiPdf(
  buffer: ArrayBuffer,
  config: SkripsiConfig,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const parsed = skripsiConfigSchema.parse(config);
  const paper = ACADEMIC_PAPER_SIZES_MM[parsed.paperPreset];
  const sheetW = mmToPt(paper.width);
  const sheetH = mmToPt(paper.height);

  const margins = {
    topPt: mmToPt(parsed.topCm * 10),
    leftPt: mmToPt(parsed.leftCm * 10),
    bottomPt: mmToPt(parsed.bottomCm * 10),
    rightPt: mmToPt(parsed.rightCm * 10),
  };

  const safeW = sheetW - margins.leftPt - margins.rightPt;
  const safeH = sheetH - margins.topPt - margins.bottomPt;
  if (safeW <= 0 || safeH <= 0) {
    throw new Error("Margins exceed the selected paper dimensions");
  }

  const srcDoc = await PDFDocument.load(buffer);
  const outDoc = await PDFDocument.create();
  const font = await outDoc.embedFont(StandardFonts.TimesRoman);
  const embeddedPages = await outDoc.embedPages(srcDoc.getPages());

  for (let i = 0; i < embeddedPages.length; i++) {
    const embedded = embeddedPages[i];
    if (!embedded) {
      continue;
    }

    const page = outDoc.addPage([sheetW, sheetH]);
    const placement = computeScaleAndPlacement(
      embedded.width,
      embedded.height,
      safeW,
      safeH,
      "fit",
    );

    page.drawPage(embedded, {
      x: margins.leftPt + placement.x,
      y: margins.bottomPt + placement.y,
      width: placement.width,
      height: placement.height,
    });

    if (parsed.drawMarginGuide) {
      page.drawRectangle({
        x: margins.leftPt,
        y: margins.bottomPt,
        width: safeW,
        height: safeH,
        borderColor: rgb(0.55, 0.62, 0.72),
        borderWidth: 0.6,
        borderOpacity: 0.65,
        borderDashArray: [4, 3],
      });
    }

    const label = resolveSkripsiPageLabel(i + 1, parsed);
    if (label.section !== "skip" && label.text) {
      const position =
        label.section === "roman"
          ? parsed.romanPosition
          : parsed.arabicPosition;
      const textWidth = font.widthOfTextAtSize(label.text, parsed.fontSize);
      const { x, y } = resolvePageNumberCoords(
        position,
        textWidth,
        parsed.fontSize,
        sheetW,
        sheetH,
        margins,
      );

      page.drawText(label.text, {
        x,
        y,
        size: parsed.fontSize,
        font,
        color: rgb(0.1, 0.1, 0.1),
      });
    }
  }

  const bytes = await outDoc.save();
  return { bytes, pageCount: outDoc.getPageCount() };
}

export const handoutConfigSchema = z.object({
  slidesPerPage: z.union([z.literal(2), z.literal(3), z.literal(4)]),
  layoutStyle: z.enum(["side-notes", "cornell"]),
  headerTitle: z.string().max(100),
  courseDate: z.string().max(40),
  lineSpacingMm: z.number().min(5).max(14),
  showSlideNumber: z.boolean(),
});

export type HandoutConfig = z.infer<typeof handoutConfigSchema>;

export interface BoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HandoutRow {
  slideBox: BoxRect;
  notesBox: BoxRect;
}

export function computeHandoutRows(
  slidesPerPage: 2 | 3 | 4,
  sheetW: number,
  sheetH: number,
  marginPt: number,
  headerPt: number,
  bottomSummaryPt = 0,
): HandoutRow[] {
  const usableW = sheetW - marginPt * 2;
  const topEdge = sheetH - marginPt - headerPt;
  const bottomEdge = marginPt + bottomSummaryPt;
  const usableH = topEdge - bottomEdge;

  if (usableW <= 0 || usableH <= 0) {
    throw new Error("Usable handout area must have positive dimensions");
  }

  const colGap = Math.min(14, usableW * 0.04);
  const slideW = (usableW - colGap) * 0.5;
  const notesW = usableW - colGap - slideW;
  const slideX = marginPt;
  const notesX = marginPt + slideW + colGap;

  const preferredRowGap = slidesPerPage === 4 ? 10 : 12;
  const maxRowGap =
    slidesPerPage > 1 ? (usableH * 0.3) / (slidesPerPage - 1) : 0;
  const rowGap = Math.min(preferredRowGap, maxRowGap);
  const rowH = (usableH - rowGap * (slidesPerPage - 1)) / slidesPerPage;

  const rows: HandoutRow[] = [];
  for (let r = 0; r < slidesPerPage; r++) {
    const y = topEdge - (r + 1) * rowH - r * rowGap;
    rows.push({
      slideBox: { x: slideX, y, width: slideW, height: rowH },
      notesBox: { x: notesX, y, width: notesW, height: rowH },
    });
  }

  return rows;
}

function sanitizePdfText(raw: string): string {
  return raw
    .replaceAll("\u2013", "-")
    .replaceAll("\u2014", "-")
    .replaceAll("\u2018", "'")
    .replaceAll("\u2019", "'")
    .replaceAll("\u201C", '"')
    .replaceAll("\u201D", '"')
    .replace(/[^\x20-\xFF]/g, " ")
    .trim();
}

function drawRuledLines(
  page: ReturnType<PDFDocument["addPage"]>,
  xStart: number,
  xEnd: number,
  topY: number,
  bottomY: number,
  spacingPt: number,
): void {
  const lineColor = rgb(0.76, 0.8, 0.85);
  for (let y = topY - spacingPt; y >= bottomY + 3; y -= spacingPt) {
    page.drawLine({
      start: { x: xStart, y },
      end: { x: xEnd, y },
      thickness: 0.5,
      color: lineColor,
    });
  }
}

function drawFitText(
  page: ReturnType<PDFDocument["addPage"]>,
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
  x: number,
  y: number,
  color = rgb(0.15, 0.18, 0.24),
): void {
  let candidate = sanitizePdfText(text);
  if (!candidate) {
    return;
  }
  while (
    candidate.length > 3 &&
    font.widthOfTextAtSize(candidate, fontSize) > maxWidth
  ) {
    candidate = `${candidate.slice(0, -4)}...`;
  }
  page.drawText(candidate, { x, y, size: fontSize, font, color });
}

export async function buildHandoutPdf(
  buffer: ArrayBuffer,
  config: HandoutConfig,
): Promise<{ bytes: Uint8Array; outputPages: number; slideCount: number }> {
  const parsed = handoutConfigSchema.parse(config);
  const sheetW = mmToPt(ACADEMIC_PAPER_SIZES_MM.A4.width);
  const sheetH = mmToPt(ACADEMIC_PAPER_SIZES_MM.A4.height);
  const marginPt = mmToPt(14);
  const headerPt = mmToPt(13);
  const summaryBoxH = parsed.layoutStyle === "cornell" ? mmToPt(28) : 0;
  const summaryGap = parsed.layoutStyle === "cornell" ? mmToPt(4) : 0;
  const bottomSummaryPt = summaryBoxH + summaryGap;
  const lineSpacingPt = mmToPt(parsed.lineSpacingMm);

  const rows = computeHandoutRows(
    parsed.slidesPerPage,
    sheetW,
    sheetH,
    marginPt,
    headerPt,
    bottomSummaryPt,
  );

  const srcDoc = await PDFDocument.load(buffer);
  const outDoc = await PDFDocument.create();
  const fontRegular = await outDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await outDoc.embedFont(StandardFonts.HelveticaBold);
  const embeddedPages = await outDoc.embedPages(srcDoc.getPages());

  const slideCount = embeddedPages.length;
  const totalSheets = Math.ceil(slideCount / parsed.slidesPerPage);
  const cleanTitle =
    sanitizePdfText(parsed.headerTitle) ||
    (parsed.layoutStyle === "cornell"
      ? "Catatan Kuliah (Cornell)"
      : "Lembar Catatan Kuliah");
  const cleanDate = sanitizePdfText(parsed.courseDate);

  for (let sheetIdx = 0; sheetIdx < totalSheets; sheetIdx++) {
    const sheet = outDoc.addPage([sheetW, sheetH]);
    const headerBaselineY = sheetH - marginPt - 12;
    const headerRuleY = sheetH - marginPt - headerPt + 6;
    const usableW = sheetW - marginPt * 2;

    const rightMeta = cleanDate
      ? `${cleanDate}  |  Hal. ${sheetIdx + 1}/${totalSheets}`
      : `Hal. ${sheetIdx + 1}/${totalSheets}`;
    const rightMetaW = fontRegular.widthOfTextAtSize(rightMeta, 8.5);
    const titleMaxW = Math.max(80, usableW - rightMetaW - 14);

    drawFitText(
      sheet,
      cleanTitle,
      fontBold,
      11,
      titleMaxW,
      marginPt,
      headerBaselineY,
      rgb(0.12, 0.16, 0.22),
    );
    sheet.drawText(rightMeta, {
      x: sheetW - marginPt - rightMetaW,
      y: headerBaselineY,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.4, 0.45, 0.52),
    });
    sheet.drawLine({
      start: { x: marginPt, y: headerRuleY },
      end: { x: sheetW - marginPt, y: headerRuleY },
      thickness: 0.75,
      color: rgb(0.75, 0.79, 0.84),
    });

    const startSlideIdx = sheetIdx * parsed.slidesPerPage;
    for (let slotIdx = 0; slotIdx < parsed.slidesPerPage; slotIdx++) {
      const slideIdx = startSlideIdx + slotIdx;
      const embedded = embeddedPages[slideIdx];
      const row = rows[slotIdx];
      if (!embedded || !row) {
        continue;
      }

      const { slideBox, notesBox } = row;
      sheet.drawRectangle({
        x: slideBox.x,
        y: slideBox.y,
        width: slideBox.width,
        height: slideBox.height,
        color: rgb(1, 1, 1),
        borderColor: rgb(0.78, 0.82, 0.87),
        borderWidth: 0.75,
      });

      const pad = 4;
      const footerReserve = parsed.showSlideNumber ? 12 : 0;
      const innerW = Math.max(1, slideBox.width - pad * 2);
      const innerH = Math.max(1, slideBox.height - pad * 2 - footerReserve);
      const placement = computeScaleAndPlacement(
        embedded.width,
        embedded.height,
        innerW,
        innerH,
        "fit",
      );

      sheet.drawPage(embedded, {
        x: slideBox.x + pad + placement.x,
        y: slideBox.y + pad + footerReserve + placement.y,
        width: placement.width,
        height: placement.height,
      });

      if (parsed.showSlideNumber) {
        sheet.drawText(`Slide ${slideIdx + 1}`, {
          x: slideBox.x + pad + 2,
          y: slideBox.y + 4,
          size: 7.5,
          font: fontRegular,
          color: rgb(0.42, 0.47, 0.54),
        });
      }

      if (parsed.layoutStyle === "cornell") {
        const cueW = Math.max(54, notesBox.width * 0.3);
        const dividerX = notesBox.x + cueW;
        const labelY = notesBox.y + notesBox.height - 11;

        sheet.drawRectangle({
          x: notesBox.x,
          y: notesBox.y,
          width: notesBox.width,
          height: notesBox.height,
          borderColor: rgb(0.82, 0.85, 0.89),
          borderWidth: 0.6,
        });
        sheet.drawLine({
          start: { x: dividerX, y: notesBox.y },
          end: { x: dividerX, y: notesBox.y + notesBox.height },
          thickness: 0.6,
          color: rgb(0.75, 0.79, 0.85),
        });
        sheet.drawText("Kata Kunci", {
          x: notesBox.x + 5,
          y: labelY,
          size: 7.5,
          font: fontBold,
          color: rgb(0.42, 0.47, 0.54),
        });
        sheet.drawText("Catatan", {
          x: dividerX + 6,
          y: labelY,
          size: 7.5,
          font: fontBold,
          color: rgb(0.42, 0.47, 0.54),
        });

        drawRuledLines(
          sheet,
          dividerX + 6,
          notesBox.x + notesBox.width - 5,
          labelY - 3,
          notesBox.y + 4,
          lineSpacingPt,
        );
      } else {
        const labelY = notesBox.y + notesBox.height - 10;
        sheet.drawText("Catatan", {
          x: notesBox.x,
          y: labelY,
          size: 7.5,
          font: fontBold,
          color: rgb(0.42, 0.47, 0.54),
        });
        drawRuledLines(
          sheet,
          notesBox.x,
          notesBox.x + notesBox.width,
          labelY - 2,
          notesBox.y + 3,
          lineSpacingPt,
        );
      }
    }

    if (parsed.layoutStyle === "cornell" && summaryBoxH > 0) {
      const summaryX = marginPt;
      const summaryY = marginPt;
      const summaryW = usableW;
      const labelY = summaryY + summaryBoxH - 12;

      sheet.drawRectangle({
        x: summaryX,
        y: summaryY,
        width: summaryW,
        height: summaryBoxH,
        borderColor: rgb(0.74, 0.78, 0.84),
        borderWidth: 0.75,
      });
      sheet.drawText("Ringkasan / Kesimpulan", {
        x: summaryX + 7,
        y: labelY,
        size: 8,
        font: fontBold,
        color: rgb(0.32, 0.37, 0.44),
      });
      drawRuledLines(
        sheet,
        summaryX + 7,
        summaryX + summaryW - 7,
        labelY - 3,
        summaryY + 4,
        lineSpacingPt,
      );
    }
  }

  const bytes = await outDoc.save();
  return {
    bytes,
    outputPages: outDoc.getPageCount(),
    slideCount,
  };
}
