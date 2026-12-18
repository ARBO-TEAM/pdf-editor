import { cmyk, PDFDocument, type PDFPage, rgb } from "pdf-lib";
import { z } from "zod";
import { computeScaleAndPlacement, mmToPt, PAPER_SIZES_MM } from "./pdf-math";

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export const BOOKLET_PAPER_SIZES_MM = {
  A4: PAPER_SIZES_MM.A4,
  A3: { width: 297, height: 420 },
  F4: PAPER_SIZES_MM.F4,
  Letter: PAPER_SIZES_MM.Letter,
} as const;

export type BookletPaperPreset = keyof typeof BOOKLET_PAPER_SIZES_MM;

export interface BookletSpread {
  sheetNumber: number;
  side: "front" | "back";
  leftPage: number | null;
  rightPage: number | null;
}

export const bookletConfigSchema = z.object({
  paperPreset: z.enum(["A4", "A3", "F4", "Letter"]),
  binding: z.enum(["left", "right"]),
  marginMm: z.number().min(0).max(25),
  gutterMm: z.number().min(0).max(25),
  drawFoldLine: z.boolean(),
});

export type BookletConfig = z.infer<typeof bookletConfigSchema>;

export interface BookletBuildResult {
  bytes: Uint8Array;
  sheetCount: number;
  outputPages: number;
  blankPagesAdded: number;
}

export const bleedConfigSchema = z.object({
  bleedMm: z.number().min(0).max(20),
  markOffsetMm: z.number().min(1).max(10),
  markLengthMm: z.number().min(3).max(15),
  addCropMarks: z.boolean(),
  addRegistrationMarks: z.boolean(),
  addColorBars: z.boolean(),
  bgFillHex: z.string().regex(HEX_COLOR_RE, "Warna harus berupa hex 6 digit"),
});

export type BleedConfig = z.infer<typeof bleedConfigSchema>;

export interface BleedGeometry {
  outW: number;
  outH: number;
  trimX: number;
  trimY: number;
  trimW: number;
  trimH: number;
  bleedX: number;
  bleedY: number;
  bleedW: number;
  bleedH: number;
}

export interface BleedBuildResult {
  bytes: Uint8Array;
  pageCount: number;
}

export function computeBookletSpreads(
  totalPages: number,
  binding: "left" | "right" = "left",
): BookletSpread[] {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new Error("Total halaman harus berupa bilangan bulat positif");
  }

  const padded = Math.ceil(totalPages / 4) * 4;
  const sheets = padded / 4;
  const toPage = (pageNum: number): number | null =>
    pageNum <= totalPages ? pageNum : null;

  const spreads: BookletSpread[] = [];

  for (let s = 0; s < sheets; s++) {
    const sheetNumber = s + 1;

    const frontLeft = toPage(padded - 2 * s);
    const frontRight = toPage(1 + 2 * s);
    const backLeft = toPage(2 + 2 * s);
    const backRight = toPage(padded - 1 - 2 * s);

    if (binding === "right") {
      spreads.push(
        {
          sheetNumber,
          side: "front",
          leftPage: frontRight,
          rightPage: frontLeft,
        },
        {
          sheetNumber,
          side: "back",
          leftPage: backRight,
          rightPage: backLeft,
        },
      );
    } else {
      spreads.push(
        {
          sheetNumber,
          side: "front",
          leftPage: frontLeft,
          rightPage: frontRight,
        },
        {
          sheetNumber,
          side: "back",
          leftPage: backLeft,
          rightPage: backRight,
        },
      );
    }
  }

  return spreads;
}

export async function buildBookletPdf(
  buffer: ArrayBuffer,
  config: BookletConfig,
): Promise<BookletBuildResult> {
  const parsed = bookletConfigSchema.parse(config);
  const srcDoc = await PDFDocument.load(buffer);
  const totalPages = srcDoc.getPageCount();
  if (totalPages < 1) {
    throw new Error("Dokumen PDF tidak memiliki halaman");
  }

  const spreads = computeBookletSpreads(totalPages, parsed.binding);
  const sheetCount = spreads.length / 2;
  const paddedPages = spreads.length * 2;
  const blankPagesAdded = paddedPages - totalPages;

  const paper = BOOKLET_PAPER_SIZES_MM[parsed.paperPreset];
  const sheetW = mmToPt(Math.max(paper.width, paper.height));
  const sheetH = mmToPt(Math.min(paper.width, paper.height));
  const marginPt = mmToPt(parsed.marginMm);
  const gutterPt = mmToPt(parsed.gutterMm);

  const halfW = sheetW / 2 - marginPt - gutterPt / 2;
  const halfH = sheetH - marginPt * 2;
  if (halfW <= 0 || halfH <= 0) {
    throw new Error(
      "Margin dan gutter terlalu besar untuk ukuran kertas yang dipilih",
    );
  }

  const outDoc = await PDFDocument.create();
  const embeddedPages = await outDoc.embedPages(srcDoc.getPages());
  const rightSlotX = sheetW / 2 + gutterPt / 2;

  for (const spread of spreads) {
    const sheet = outDoc.addPage([sheetW, sheetH]);

    if (spread.leftPage !== null) {
      const leftEmbedded = embeddedPages[spread.leftPage - 1];
      if (leftEmbedded) {
        const placement = computeScaleAndPlacement(
          leftEmbedded.width,
          leftEmbedded.height,
          halfW,
          halfH,
          "fit",
        );
        sheet.drawPage(leftEmbedded, {
          x: marginPt + placement.x,
          y: marginPt + placement.y,
          width: placement.width,
          height: placement.height,
        });
      }
    }

    if (spread.rightPage !== null) {
      const rightEmbedded = embeddedPages[spread.rightPage - 1];
      if (rightEmbedded) {
        const placement = computeScaleAndPlacement(
          rightEmbedded.width,
          rightEmbedded.height,
          halfW,
          halfH,
          "fit",
        );
        sheet.drawPage(rightEmbedded, {
          x: rightSlotX + placement.x,
          y: marginPt + placement.y,
          width: placement.width,
          height: placement.height,
        });
      }
    }

    if (parsed.drawFoldLine) {
      sheet.drawLine({
        start: { x: sheetW / 2, y: 0 },
        end: { x: sheetW / 2, y: sheetH },
        thickness: 0.5,
        color: rgb(0.55, 0.55, 0.55),
        dashArray: [4, 4],
      });
    }
  }

  const bytes = await outDoc.save();
  return {
    bytes,
    sheetCount,
    outputPages: spreads.length,
    blankPagesAdded,
  };
}

export function resolveMarkMarginMm(
  config: Pick<
    BleedConfig,
    | "markOffsetMm"
    | "markLengthMm"
    | "addCropMarks"
    | "addRegistrationMarks"
    | "addColorBars"
  >,
): number {
  const hasAnyMark =
    config.addCropMarks || config.addRegistrationMarks || config.addColorBars;
  return hasAnyMark ? config.markOffsetMm + config.markLengthMm : 0;
}

export function computeBleedGeometry(
  srcW: number,
  srcH: number,
  bleedPt: number,
  markMarginPt: number,
): BleedGeometry {
  if (
    !Number.isFinite(srcW) ||
    srcW <= 0 ||
    !Number.isFinite(srcH) ||
    srcH <= 0
  ) {
    throw new Error("Dimensi sumber harus berupa angka positif");
  }
  if (!Number.isFinite(bleedPt) || bleedPt < 0) {
    throw new Error("Bleed harus berupa angka non-negatif");
  }
  if (!Number.isFinite(markMarginPt) || markMarginPt < 0) {
    throw new Error("Margin tanda cetak harus berupa angka non-negatif");
  }

  const bleedW = srcW + bleedPt * 2;
  const bleedH = srcH + bleedPt * 2;
  const outW = bleedW + markMarginPt * 2;
  const outH = bleedH + markMarginPt * 2;

  return {
    outW,
    outH,
    trimX: markMarginPt + bleedPt,
    trimY: markMarginPt + bleedPt,
    trimW: srcW,
    trimH: srcH,
    bleedX: markMarginPt,
    bleedY: markMarginPt,
    bleedW,
    bleedH,
  };
}

function parseHexToRgb(hex: string) {
  const r = Number.parseInt(hex.slice(1, 3), 16) / 255;
  const g = Number.parseInt(hex.slice(3, 5), 16) / 255;
  const b = Number.parseInt(hex.slice(5, 7), 16) / 255;
  return rgb(r, g, b);
}

function drawCropMarks(
  page: PDFPage,
  geo: BleedGeometry,
  markOffsetPt: number,
  markLengthPt: number,
): void {
  const markColor = rgb(0, 0, 0);
  const thickness = 0.5;
  const trimRight = geo.trimX + geo.trimW;
  const trimTop = geo.trimY + geo.trimH;
  const bleedRight = geo.bleedX + geo.bleedW;
  const bleedTop = geo.bleedY + geo.bleedH;

  const leftStart = geo.bleedX - markOffsetPt;
  const leftEnd = leftStart - markLengthPt;
  const rightStart = bleedRight + markOffsetPt;
  const rightEnd = rightStart + markLengthPt;
  const bottomStart = geo.bleedY - markOffsetPt;
  const bottomEnd = bottomStart - markLengthPt;
  const topStart = bleedTop + markOffsetPt;
  const topEnd = topStart + markLengthPt;

  const lines: Array<{
    start: { x: number; y: number };
    end: { x: number; y: number };
  }> = [
    {
      start: { x: leftStart, y: geo.trimY },
      end: { x: leftEnd, y: geo.trimY },
    },
    {
      start: { x: geo.trimX, y: bottomStart },
      end: { x: geo.trimX, y: bottomEnd },
    },
    {
      start: { x: rightStart, y: geo.trimY },
      end: { x: rightEnd, y: geo.trimY },
    },
    {
      start: { x: trimRight, y: bottomStart },
      end: { x: trimRight, y: bottomEnd },
    },
    { start: { x: leftStart, y: trimTop }, end: { x: leftEnd, y: trimTop } },
    { start: { x: geo.trimX, y: topStart }, end: { x: geo.trimX, y: topEnd } },
    { start: { x: rightStart, y: trimTop }, end: { x: rightEnd, y: trimTop } },
    { start: { x: trimRight, y: topStart }, end: { x: trimRight, y: topEnd } },
  ];

  for (const line of lines) {
    page.drawLine({
      start: line.start,
      end: line.end,
      thickness,
      color: markColor,
    });
  }
}

function drawRegistrationMarks(
  page: PDFPage,
  geo: BleedGeometry,
  markOffsetPt: number,
  markLengthPt: number,
): void {
  const markColor = rgb(0, 0, 0);
  const thickness = 0.45;
  const radius = Math.min(4, markLengthPt * 0.28);
  const arm = Math.min(7, markLengthPt * 0.46);
  const centerOffset = markOffsetPt + markLengthPt / 2;

  const centers = [
    { x: geo.outW / 2, y: geo.bleedY + geo.bleedH + centerOffset },
    { x: geo.outW / 2, y: geo.bleedY - centerOffset },
    { x: geo.bleedX - centerOffset, y: geo.outH / 2 },
    { x: geo.bleedX + geo.bleedW + centerOffset, y: geo.outH / 2 },
  ];

  for (const center of centers) {
    page.drawCircle({
      x: center.x,
      y: center.y,
      size: radius,
      borderColor: markColor,
      borderWidth: thickness,
    });
    page.drawLine({
      start: { x: center.x - arm, y: center.y },
      end: { x: center.x + arm, y: center.y },
      thickness,
      color: markColor,
    });
    page.drawLine({
      start: { x: center.x, y: center.y - arm },
      end: { x: center.x, y: center.y + arm },
      thickness,
      color: markColor,
    });
  }
}

function drawColorBars(
  page: PDFPage,
  geo: BleedGeometry,
  markOffsetPt: number,
  markLengthPt: number,
): void {
  const swatches = [
    cmyk(1, 0, 0, 0),
    cmyk(0, 1, 0, 0),
    cmyk(0, 0, 1, 0),
    cmyk(0, 0, 0, 1),
    rgb(0.25, 0.25, 0.25),
    rgb(0.5, 0.5, 0.5),
    rgb(0.75, 0.75, 0.75),
    rgb(0.9, 0.9, 0.9),
  ];

  const barH = Math.min(8, Math.max(3, markLengthPt * 0.65));
  const swatchW = Math.min(10, Math.max(4, barH * 1.15));
  const barY =
    geo.bleedY + geo.bleedH + markOffsetPt + (markLengthPt - barH) / 2;
  const maxX = geo.outW / 2 - 14;
  let cursorX = geo.trimX + 4;

  for (const fillColor of swatches) {
    if (cursorX + swatchW > maxX) {
      break;
    }
    page.drawRectangle({
      x: cursorX,
      y: barY,
      width: swatchW,
      height: barH,
      color: fillColor,
      borderColor: rgb(0.55, 0.55, 0.55),
      borderWidth: 0.25,
    });
    cursorX += swatchW;
  }
}

export async function buildBleedPdf(
  buffer: ArrayBuffer,
  config: BleedConfig,
): Promise<BleedBuildResult> {
  const parsed = bleedConfigSchema.parse(config);
  const srcDoc = await PDFDocument.load(buffer);
  const srcPages = srcDoc.getPages();
  if (srcPages.length < 1) {
    throw new Error("Dokumen PDF tidak memiliki halaman");
  }

  const bleedPt = mmToPt(parsed.bleedMm);
  const markOffsetPt = mmToPt(parsed.markOffsetMm);
  const markLengthPt = mmToPt(parsed.markLengthMm);
  const markMarginPt = mmToPt(resolveMarkMarginMm(parsed));
  const bgColor = parseHexToRgb(parsed.bgFillHex);

  const outDoc = await PDFDocument.create();
  const embeddedPages = await outDoc.embedPages(srcPages);

  for (const embedded of embeddedPages) {
    const geo = computeBleedGeometry(
      embedded.width,
      embedded.height,
      bleedPt,
      markMarginPt,
    );
    const page = outDoc.addPage([geo.outW, geo.outH]);

    page.drawRectangle({
      x: geo.bleedX,
      y: geo.bleedY,
      width: geo.bleedW,
      height: geo.bleedH,
      color: bgColor,
    });

    page.drawPage(embedded, {
      x: geo.trimX,
      y: geo.trimY,
      width: geo.trimW,
      height: geo.trimH,
    });

    page.setBleedBox(geo.bleedX, geo.bleedY, geo.bleedW, geo.bleedH);
    page.setTrimBox(geo.trimX, geo.trimY, geo.trimW, geo.trimH);

    if (parsed.addCropMarks) {
      drawCropMarks(page, geo, markOffsetPt, markLengthPt);
    }
    if (parsed.addRegistrationMarks) {
      drawRegistrationMarks(page, geo, markOffsetPt, markLengthPt);
    }
    if (parsed.addColorBars) {
      drawColorBars(page, geo, markOffsetPt, markLengthPt);
    }
  }

  const bytes = await outDoc.save();
  return {
    bytes,
    pageCount: embeddedPages.length,
  };
}
