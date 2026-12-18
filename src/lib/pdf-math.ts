export const PAPER_SIZES_MM = {
  A4: { width: 210, height: 297 },
  F4: { width: 215, height: 330 },
  Letter: { width: 215.9, height: 279.4 },
} as const;

export function mmToPt(mm: number): number {
  return (mm * 72) / 25.4;
}

export function ptToMm(pt: number): number {
  return (pt * 25.4) / 72;
}

export function computeScaleAndPlacement(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  mode: "fit" | "fill",
): { scale: number; width: number; height: number; x: number; y: number } {
  if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) {
    throw new Error("Source and destination dimensions must be positive");
  }

  const ratioW = dstW / srcW;
  const ratioH = dstH / srcH;
  const scale =
    mode === "fit" ? Math.min(ratioW, ratioH) : Math.max(ratioW, ratioH);
  const width = srcW * scale;
  const height = srcH * scale;
  const x = (dstW - width) / 2;
  const y = (dstH - height) / 2;

  return { scale, width, height, x, y };
}

export function computeNupLayout(
  pagesPerSheet: 2 | 4 | 6,
  sheetW: number,
  sheetH: number,
  marginPt: number,
): {
  cols: number;
  rows: number;
  cells: Array<{ x: number; y: number; width: number; height: number }>;
} {
  const isLandscape = sheetW >= sheetH;
  let cols: number;
  let rows: number;

  if (pagesPerSheet === 2) {
    cols = isLandscape ? 2 : 1;
    rows = isLandscape ? 1 : 2;
  } else if (pagesPerSheet === 4) {
    cols = 2;
    rows = 2;
  } else {
    cols = isLandscape ? 3 : 2;
    rows = isLandscape ? 2 : 3;
  }

  const usableW = Math.max(0, sheetW - marginPt * 2);
  const usableH = Math.max(0, sheetH - marginPt * 2);
  const cellW = usableW / cols;
  const cellH = usableH / rows;
  const cells: Array<{ x: number; y: number; width: number; height: number }> =
    [];

  // PDF coordinate origin is bottom-left, so row 0 starts near the top edge.
  for (let r = 0; r < rows; r++) {
    const y = sheetH - marginPt - (r + 1) * cellH;
    for (let c = 0; c < cols; c++) {
      const x = marginPt + c * cellW;
      cells.push({ x, y, width: cellW, height: cellH });
    }
  }

  return { cols, rows, cells };
}

export function parseHeaderFooterTemplate(
  template: string,
  vars: { page: number; total: number; date: string; filename: string },
): string {
  return template
    .replaceAll("{page}", String(vars.page))
    .replaceAll("{total}", String(vars.total))
    .replaceAll("{date}", vars.date)
    .replaceAll("{filename}", vars.filename);
}

export function parsePageRanges(
  rangeStr: string,
  totalPages: number,
): number[] {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new Error("Total pages must be a positive integer");
  }

  const trimmed = rangeStr.trim();
  if (!trimmed) {
    throw new Error("Page range cannot be empty");
  }

  const pages = new Set<number>();
  const parts = trimmed.split(",");

  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part) {
      throw new Error(`Invalid empty range segment in "${rangeStr}"`);
    }

    const match = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!match || match[1] === undefined) {
      throw new Error(`Invalid page range syntax: "${part}"`);
    }

    const start = Number(match[1]);
    const end = match[2] !== undefined ? Number(match[2]) : start;

    if (start < 1 || end > totalPages || start > end) {
      throw new Error(
        `Page range "${part}" is out of bounds (1-${totalPages})`,
      );
    }

    for (let p = start; p <= end; p++) {
      pages.add(p);
    }
  }

  return Array.from(pages).sort((a, b) => a - b);
}

export function formatOutputFilename(
  originalName: string,
  suffix: string,
  ext = "pdf",
): string {
  const withoutExt = originalName.replace(/\.[^./\\]+$/, "");
  const cleanBase = withoutExt
    .replace(/[\\/:*?"<>|]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "");

  const cleanSuffix = suffix.replace(/[\\/:*?"<>|]+/g, "_").trim();

  const cleanExt =
    ext
      .replace(/^\.+/, "")
      .replace(/[\\/:*?"<>|]+/g, "")
      .trim() || "pdf";

  const base = cleanBase || "document";
  return cleanSuffix
    ? `${base}_${cleanSuffix}.${cleanExt}`
    : `${base}.${cleanExt}`;
}
