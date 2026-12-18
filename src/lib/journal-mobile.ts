import { PDFDocument } from "pdf-lib";
import { z } from "zod";

export const TARGET_DEVICE_WIDTH_PT = {
  phone: 320,
  ereader: 380,
  tablet: 460,
} as const;

export const journalMobileConfigSchema = z.object({
  columns: z.union([z.literal(2), z.literal(3)]),
  firstPageHeaderPercent: z.number().min(0).max(45),
  headerMarginPercent: z.number().min(0).max(15),
  footerMarginPercent: z.number().min(0).max(15),
  sideMarginPercent: z.number().min(0).max(12),
  gutterOverlapPercent: z.number().min(0).max(5),
  verticalSlicesPerColumn: z.union([z.literal(1), z.literal(2)]),
  targetDevice: z.enum(["phone", "ereader", "tablet"]),
  paddingPt: z.number().min(4).max(24),
});

export type JournalMobileConfig = z.infer<typeof journalMobileConfigSchema>;

export const DEFAULT_JOURNAL_MOBILE_CONFIG: JournalMobileConfig = {
  columns: 2,
  firstPageHeaderPercent: 22,
  headerMarginPercent: 5,
  footerMarginPercent: 5,
  sideMarginPercent: 4,
  gutterOverlapPercent: 1.5,
  verticalSlicesPerColumn: 2,
  targetDevice: "phone",
  paddingPt: 10,
};

export interface JournalMobilePreset {
  id: string;
  label: string;
  description: string;
  config: JournalMobileConfig;
}

export const JOURNAL_MOBILE_PRESETS: ReadonlyArray<JournalMobilePreset> = [
  {
    id: "ieee-springer",
    label: "Jurnal IEEE / Springer (2 Kolom)",
    description:
      "Header judul lebar di Hal 1, margin ketat, 2 potongan per kolom.",
    config: {
      columns: 2,
      firstPageHeaderPercent: 24,
      headerMarginPercent: 6,
      footerMarginPercent: 6,
      sideMarginPercent: 5,
      gutterOverlapPercent: 1.5,
      verticalSlicesPerColumn: 2,
      targetDevice: "phone",
      paddingPt: 10,
    },
  },
  {
    id: "sinta-kampus",
    label: "Jurnal Sinta / Kampus (2 Kolom)",
    description: "Margin seimbang untuk jurnal nasional, nyaman dibaca di HP.",
    config: {
      columns: 2,
      firstPageHeaderPercent: 20,
      headerMarginPercent: 5,
      footerMarginPercent: 5,
      sideMarginPercent: 4,
      gutterOverlapPercent: 1.5,
      verticalSlicesPerColumn: 2,
      targetDevice: "phone",
      paddingPt: 10,
    },
  },
  {
    id: "buletin-3col",
    label: "Buletin 3 Kolom",
    description: "Potong 3 kolom rapat secara berurutan dari kiri ke kanan.",
    config: {
      columns: 3,
      firstPageHeaderPercent: 18,
      headerMarginPercent: 4,
      footerMarginPercent: 4,
      sideMarginPercent: 3,
      gutterOverlapPercent: 1.2,
      verticalSlicesPerColumn: 2,
      targetDevice: "phone",
      paddingPt: 8,
    },
  },
];

export interface JournalSliceRegion {
  left: number;
  bottom: number;
  right: number;
  top: number;
  label: string;
  kind: "header" | "column";
  columnIndex?: number;
  verticalIndex?: number;
}

export function computeJournalSliceRegions(
  pageWidthPt: number,
  pageHeightPt: number,
  pageIndex: number,
  config: JournalMobileConfig,
): JournalSliceRegion[] {
  if (!Number.isFinite(pageWidthPt) || pageWidthPt <= 0) {
    throw new Error(`Invalid page width: ${pageWidthPt}`);
  }
  if (!Number.isFinite(pageHeightPt) || pageHeightPt <= 0) {
    throw new Error(`Invalid page height: ${pageHeightPt}`);
  }
  if (!Number.isInteger(pageIndex) || pageIndex < 0) {
    throw new Error(`Invalid page index: ${pageIndex}`);
  }

  const parsed = journalMobileConfigSchema.parse(config);

  const contentLeft = pageWidthPt * (parsed.sideMarginPercent / 100);
  const contentRight = pageWidthPt * (1 - parsed.sideMarginPercent / 100);
  const contentBottom = pageHeightPt * (parsed.footerMarginPercent / 100);
  const contentTop = pageHeightPt * (1 - parsed.headerMarginPercent / 100);

  const contentWidth = contentRight - contentLeft;
  const contentHeight = contentTop - contentBottom;
  if (contentWidth <= 0 || contentHeight <= 0) {
    throw new Error("Configured margins leave no usable page area");
  }

  const regions: JournalSliceRegion[] = [];
  let columnsTop = contentTop;

  if (pageIndex === 0 && parsed.firstPageHeaderPercent > 0) {
    const headerHeight = contentHeight * (parsed.firstPageHeaderPercent / 100);
    const headerBottom = contentTop - headerHeight;
    regions.push({
      left: contentLeft,
      bottom: headerBottom,
      right: contentRight,
      top: contentTop,
      label: "Judul & Abstrak",
      kind: "header",
    });
    columnsTop = headerBottom;
  }

  const columnsHeight = columnsTop - contentBottom;
  const colWidth = contentWidth / parsed.columns;
  const overlapX = contentWidth * (parsed.gutterOverlapPercent / 100);
  const overlapY = columnsHeight * (parsed.gutterOverlapPercent / 100);

  for (let col = 0; col < parsed.columns; col++) {
    const baseLeft = contentLeft + col * colWidth;
    const baseRight = contentLeft + (col + 1) * colWidth;
    const left =
      col === 0 ? contentLeft : Math.max(contentLeft, baseLeft - overlapX / 2);
    const right =
      col === parsed.columns - 1
        ? contentRight
        : Math.min(contentRight, baseRight + overlapX / 2);

    if (parsed.verticalSlicesPerColumn === 1) {
      regions.push({
        left,
        bottom: contentBottom,
        right,
        top: columnsTop,
        label: `Kolom ${col + 1}`,
        kind: "column",
        columnIndex: col,
        verticalIndex: 0,
      });
    } else {
      const midY = contentBottom + columnsHeight / 2;
      regions.push({
        left,
        bottom: Math.max(contentBottom, midY - overlapY / 2),
        right,
        top: columnsTop,
        label: `Kolom ${col + 1} (Atas)`,
        kind: "column",
        columnIndex: col,
        verticalIndex: 0,
      });
      regions.push({
        left,
        bottom: contentBottom,
        right,
        top: Math.min(columnsTop, midY + overlapY / 2),
        label: `Kolom ${col + 1} (Bawah)`,
        kind: "column",
        columnIndex: col,
        verticalIndex: 1,
      });
    }
  }

  return regions;
}

export function estimateJournalMobilePages(
  sourcePages: number,
  config: JournalMobileConfig,
): number {
  if (sourcePages <= 0) {
    return 0;
  }
  const perRegularPage = config.columns * config.verticalSlicesPerColumn;
  const firstPageExtra = config.firstPageHeaderPercent > 0 ? 1 : 0;
  return sourcePages * perRegularPage + firstPageExtra;
}

export async function buildJournalMobilePdf(
  buffer: ArrayBuffer,
  config: JournalMobileConfig,
): Promise<{ bytes: Uint8Array; sourcePages: number; outputPages: number }> {
  const parsed = journalMobileConfigSchema.parse(config);
  const srcDoc = await PDFDocument.load(buffer);
  const outDoc = await PDFDocument.create();

  const targetWidthPt = TARGET_DEVICE_WIDTH_PT[parsed.targetDevice];
  const padding = parsed.paddingPt;
  const innerWidth = targetWidthPt - padding * 2;
  const srcPages = srcDoc.getPages();

  for (let pageIndex = 0; pageIndex < srcPages.length; pageIndex++) {
    const srcPage = srcPages[pageIndex];
    if (!srcPage) {
      continue;
    }

    const mediaBox = srcPage.getMediaBox();
    const hasContents = Boolean(srcPage.node.Contents());
    const regions = computeJournalSliceRegions(
      mediaBox.width,
      mediaBox.height,
      pageIndex,
      parsed,
    );

    for (const region of regions) {
      const sliceW = Math.max(1, region.right - region.left);
      const sliceH = Math.max(1, region.top - region.bottom);
      const drawW = innerWidth;
      const drawH = (sliceH / sliceW) * drawW;
      const outPageH = drawH + padding * 2;
      const outPage = outDoc.addPage([targetWidthPt, outPageH]);

      if (!hasContents) {
        continue;
      }

      const embedded = await outDoc.embedPage(srcPage, {
        left: mediaBox.x + region.left,
        bottom: mediaBox.y + region.bottom,
        right: mediaBox.x + region.right,
        top: mediaBox.y + region.top,
      });

      outPage.drawPage(embedded, {
        x: padding,
        y: padding,
        width: drawW,
        height: drawH,
      });
    }
  }

  const bytes = await outDoc.save();
  return {
    bytes,
    sourcePages: srcPages.length,
    outputPages: outDoc.getPageCount(),
  };
}
