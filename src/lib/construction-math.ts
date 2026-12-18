import { mmToPt } from "./pdf-math";

export interface NormPoint {
  nx: number;
  ny: number;
}

export type TakeoffUnitKind = "length" | "area" | "count";

export interface TakeoffUnitItem {
  id: string;
  page: number;
  kind: TakeoffUnitKind;
  label: string;
  pieceMark: string;
  lengthMm?: number;
  areaSqM?: number;
  thicknessMm?: number;
  volumeM3?: number;
  weightTons?: number;
  count?: number;
  category?: string;
}

export interface EngineeringStampPreset {
  id: string;
  label: string;
  colorHex: string;
}

export interface PosterTileRect {
  row: number;
  col: number;
  label: string;
  drawX: number;
  drawY: number;
  drawWidth: number;
  drawHeight: number;
}

export interface PosterTilingPlan {
  cols: number;
  rows: number;
  tileWidthPt: number;
  tileHeightPt: number;
  overlapPt: number;
  tiles: PosterTileRect[];
}

export const POSTER_PAPER_SIZES_MM = {
  A3: { width: 297, height: 420 },
  A4: { width: 210, height: 297 },
  Letter: { width: 215.9, height: 279.4 },
} as const;

export const ENGINEERING_STAMPS: readonly EngineeringStampPreset[] = [
  { id: "approved", label: "APPROVED", colorHex: "#15803d" },
  { id: "approved-noted", label: "APPROVED AS NOTED", colorHex: "#b45309" },
  { id: "revise", label: "REVISE & RESUBMIT", colorHex: "#b91c1c" },
  { id: "ifc", label: "FOR CONSTRUCTION", colorHex: "#2b5f5e" },
  { id: "as-built", label: "AS-BUILT", colorHex: "#1d4ed8" },
  { id: "superseded", label: "SUPERSEDED / VOID", colorHex: "#475569" },
] as const;

function assertPositiveFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${label} must be a positive finite number`);
  }
}

function assertNonNegativeFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${label} must be a non-negative finite number`);
  }
}

function segmentLengthPt(
  p1: NormPoint,
  p2: NormPoint,
  pageWidthPt: number,
  pageHeightPt: number,
): number {
  const dxPt = (p2.nx - p1.nx) * pageWidthPt;
  const dyPt = (p2.ny - p1.ny) * pageHeightPt;
  return Math.hypot(dxPt, dyPt);
}

export function calibratePtPerMm(
  p1: NormPoint,
  p2: NormPoint,
  pageWidthPt: number,
  pageHeightPt: number,
  knownLengthMm: number,
): number {
  assertPositiveFinite(pageWidthPt, "pageWidthPt");
  assertPositiveFinite(pageHeightPt, "pageHeightPt");
  assertPositiveFinite(knownLengthMm, "knownLengthMm");

  const distancePt = segmentLengthPt(p1, p2, pageWidthPt, pageHeightPt);
  if (!Number.isFinite(distancePt) || distancePt < 1e-6) {
    throw new Error("Calibration points must be distinct");
  }

  return distancePt / knownLengthMm;
}

export function calibratePtPerMmByRatio(scaleDenominator: number): number {
  assertPositiveFinite(scaleDenominator, "scaleDenominator");
  return mmToPt(1) / scaleDenominator;
}

export function measureSegmentMm(
  p1: NormPoint,
  p2: NormPoint,
  pageWidthPt: number,
  pageHeightPt: number,
  ptPerMm: number,
): number {
  assertPositiveFinite(pageWidthPt, "pageWidthPt");
  assertPositiveFinite(pageHeightPt, "pageHeightPt");
  assertPositiveFinite(ptPerMm, "ptPerMm");

  const distancePt = segmentLengthPt(p1, p2, pageWidthPt, pageHeightPt);
  return distancePt / ptPerMm;
}

export function measurePolylineMm(
  points: ReadonlyArray<NormPoint>,
  pageWidthPt: number,
  pageHeightPt: number,
  ptPerMm: number,
): number {
  assertPositiveFinite(pageWidthPt, "pageWidthPt");
  assertPositiveFinite(pageHeightPt, "pageHeightPt");
  assertPositiveFinite(ptPerMm, "ptPerMm");

  if (points.length < 2) {
    return 0;
  }

  let totalMm = 0;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    if (prev && curr) {
      totalMm += measureSegmentMm(
        prev,
        curr,
        pageWidthPt,
        pageHeightPt,
        ptPerMm,
      );
    }
  }
  return totalMm;
}

export function measurePolygonAreaSqM(
  points: ReadonlyArray<NormPoint>,
  pageWidthPt: number,
  pageHeightPt: number,
  ptPerMm: number,
): number {
  assertPositiveFinite(pageWidthPt, "pageWidthPt");
  assertPositiveFinite(pageHeightPt, "pageHeightPt");
  assertPositiveFinite(ptPerMm, "ptPerMm");

  if (points.length < 3) {
    return 0;
  }

  let doubleAreaMm2 = 0;
  for (let i = 0; i < points.length; i++) {
    const current = points[i];
    const next = points[(i + 1) % points.length];
    if (!current || !next) continue;

    const x1 = (current.nx * pageWidthPt) / ptPerMm;
    const y1 = (current.ny * pageHeightPt) / ptPerMm;
    const x2 = (next.nx * pageWidthPt) / ptPerMm;
    const y2 = (next.ny * pageHeightPt) / ptPerMm;
    doubleAreaMm2 += x1 * y2 - x2 * y1;
  }

  const areaMm2 = Math.abs(doubleAreaMm2) / 2;
  return areaMm2 / 1_000_000;
}

export function computeConcreteVolumeM3(
  areaSqM: number,
  thicknessMm: number,
): number {
  assertNonNegativeFinite(areaSqM, "areaSqM");
  assertNonNegativeFinite(thicknessMm, "thicknessMm");
  return areaSqM * (thicknessMm / 1000);
}

export function computePrecastWeightTons(
  volumeM3: number,
  densityTonPerM3 = 2.4,
): number {
  assertNonNegativeFinite(volumeM3, "volumeM3");
  assertNonNegativeFinite(densityTonPerM3, "densityTonPerM3");
  return volumeM3 * densityTonPerM3;
}

export function resolvePosterTileSizePt(
  paperWidthPt: number,
  paperHeightPt: number,
  srcWidthPt: number,
  srcHeightPt: number,
  orientation: "auto" | "portrait" | "landscape",
): { widthPt: number; heightPt: number } {
  assertPositiveFinite(paperWidthPt, "paperWidthPt");
  assertPositiveFinite(paperHeightPt, "paperHeightPt");
  assertPositiveFinite(srcWidthPt, "srcWidthPt");
  assertPositiveFinite(srcHeightPt, "srcHeightPt");

  const shortSide = Math.min(paperWidthPt, paperHeightPt);
  const longSide = Math.max(paperWidthPt, paperHeightPt);
  const isLandscape =
    orientation === "landscape" ||
    (orientation === "auto" && srcWidthPt > srcHeightPt);

  return isLandscape
    ? { widthPt: longSide, heightPt: shortSide }
    : { widthPt: shortSide, heightPt: longSide };
}

export function computePosterTilingPlan(params: {
  srcWidthPt: number;
  srcHeightPt: number;
  tileWidthPt: number;
  tileHeightPt: number;
  overlapPt: number;
  scalePercent?: number;
}): PosterTilingPlan {
  const {
    srcWidthPt,
    srcHeightPt,
    tileWidthPt,
    tileHeightPt,
    overlapPt,
    scalePercent = 100,
  } = params;

  assertPositiveFinite(srcWidthPt, "srcWidthPt");
  assertPositiveFinite(srcHeightPt, "srcHeightPt");
  assertPositiveFinite(tileWidthPt, "tileWidthPt");
  assertPositiveFinite(tileHeightPt, "tileHeightPt");
  assertPositiveFinite(scalePercent, "scalePercent");
  assertNonNegativeFinite(overlapPt, "overlapPt");

  const maxOverlapPt = Math.min(tileWidthPt, tileHeightPt) * 0.5;
  if (overlapPt >= maxOverlapPt) {
    throw new Error(
      "overlapPt must be less than half of the shorter tile side",
    );
  }

  const scaleFactor = scalePercent / 100;
  const scaledW = srcWidthPt * scaleFactor;
  const scaledH = srcHeightPt * scaleFactor;
  const stepX = tileWidthPt - overlapPt;
  const stepY = tileHeightPt - overlapPt;

  const cols =
    scaledW <= tileWidthPt + 1
      ? 1
      : 1 + Math.ceil((scaledW - tileWidthPt - 1) / stepX);
  const rows =
    scaledH <= tileHeightPt + 1
      ? 1
      : 1 + Math.ceil((scaledH - tileHeightPt - 1) / stepY);

  const tiles: PosterTileRect[] = [];
  for (let row = 0; row < rows; row++) {
    const cropTop = row * stepY;
    const rawDrawY = tileHeightPt - (scaledH - cropTop);
    const drawY = rawDrawY === 0 ? 0 : rawDrawY;
    for (let col = 0; col < cols; col++) {
      const cropLeft = col * stepX;
      tiles.push({
        row,
        col,
        label: `R${row + 1}-C${col + 1}`,
        drawX: cropLeft === 0 ? 0 : -cropLeft,
        drawY,
        drawWidth: scaledW,
        drawHeight: scaledH,
      });
    }
  }

  return {
    cols,
    rows,
    tileWidthPt,
    tileHeightPt,
    overlapPt,
    tiles,
  };
}

export function generateRevisionCloudPoints(
  nx: number,
  ny: number,
  nw: number,
  nh: number,
  targetBumpNorm?: number,
): NormPoint[] {
  if (
    !Number.isFinite(nx) ||
    !Number.isFinite(ny) ||
    !Number.isFinite(nw) ||
    !Number.isFinite(nh) ||
    nw <= 0 ||
    nh <= 0
  ) {
    return [];
  }

  const perimeter = 2 * (nw + nh);
  const bumpSize =
    targetBumpNorm !== undefined &&
    Number.isFinite(targetBumpNorm) &&
    targetBumpNorm > 0
      ? targetBumpNorm
      : perimeter / 28;

  const edges: Array<{
    startX: number;
    startY: number;
    dx: number;
    dy: number;
    length: number;
    bumpCount: number;
  }> = [
    { startX: nx, startY: ny, dx: nw, dy: 0, length: nw, bumpCount: 0 },
    { startX: nx + nw, startY: ny, dx: 0, dy: nh, length: nh, bumpCount: 0 },
    {
      startX: nx + nw,
      startY: ny + nh,
      dx: -nw,
      dy: 0,
      length: nw,
      bumpCount: 0,
    },
    { startX: nx, startY: ny + nh, dx: 0, dy: -nh, length: nh, bumpCount: 0 },
  ];

  let totalBumps = 0;
  for (const edge of edges) {
    edge.bumpCount = Math.max(
      2,
      Math.min(35, Math.round(edge.length / bumpSize)),
    );
    totalBumps += edge.bumpCount;
  }

  const samplesPerBump = totalBumps <= 35 ? 4 : 3;
  const points: NormPoint[] = [{ nx, ny }];

  for (const edge of edges) {
    const ux = edge.dx / edge.length;
    const uy = edge.dy / edge.length;
    // Clockwise perimeter in top-left origin: outward normal is (uy, -ux).
    const outX = uy;
    const outY = -ux;
    const bumpRadius = (edge.length / edge.bumpCount) * 0.35;

    for (let b = 0; b < edge.bumpCount; b++) {
      for (let s = 1; s <= samplesPerBump; s++) {
        const localT = s / samplesPerBump;
        const edgeFrac = (b + localT) / edge.bumpCount;
        const arch = s === samplesPerBump ? 0 : Math.sin(localT * Math.PI);
        const bulge = arch * bumpRadius;

        points.push({
          nx: edge.startX + edge.dx * edgeFrac + outX * bulge,
          ny: edge.startY + edge.dy * edgeFrac + outY * bulge,
        });
      }
    }
  }

  return points;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function formatThicknessCell(thicknessMm: number | undefined): string {
  if (thicknessMm === undefined || !Number.isFinite(thicknessMm)) return "";
  return Number.isInteger(thicknessMm)
    ? String(thicknessMm)
    : thicknessMm.toFixed(2);
}

export function formatTakeoffCsv(
  items: ReadonlyArray<TakeoffUnitItem>,
  sourceName: string,
): string {
  const headers = [
    "No",
    "Dokumen",
    "Halaman",
    "Tipe",
    "Piece Mark / Label",
    "Panjang (m)",
    "Luas (m2)",
    "Tebal (mm)",
    "Volume Beton (m3)",
    "Estimasi Berat (ton)",
    "Jumlah Unit",
    "Kategori RAB",
  ];

  let totalLengthM = 0;
  let totalAreaSqM = 0;
  let totalVolumeM3 = 0;
  let totalWeightTons = 0;
  let totalCount = 0;

  const rows: string[][] = [headers];

  items.forEach((item, index) => {
    const lengthM =
      item.lengthMm !== undefined && Number.isFinite(item.lengthMm)
        ? item.lengthMm / 1000
        : undefined;
    const areaSqM =
      item.areaSqM !== undefined && Number.isFinite(item.areaSqM)
        ? item.areaSqM
        : undefined;
    const volumeM3 =
      item.volumeM3 !== undefined && Number.isFinite(item.volumeM3)
        ? item.volumeM3
        : undefined;
    const weightTons =
      item.weightTons !== undefined && Number.isFinite(item.weightTons)
        ? item.weightTons
        : undefined;
    const count =
      item.count !== undefined && Number.isFinite(item.count)
        ? item.count
        : undefined;

    if (lengthM !== undefined) totalLengthM += lengthM;
    if (areaSqM !== undefined) totalAreaSqM += areaSqM;
    if (volumeM3 !== undefined) totalVolumeM3 += volumeM3;
    if (weightTons !== undefined) totalWeightTons += weightTons;
    if (count !== undefined) totalCount += count;

    const markLabel =
      item.pieceMark && item.label && item.pieceMark !== item.label
        ? `${item.pieceMark} - ${item.label}`
        : item.pieceMark || item.label;

    rows.push([
      String(index + 1),
      sourceName,
      String(item.page),
      item.kind,
      markLabel,
      lengthM !== undefined ? lengthM.toFixed(3) : "",
      areaSqM !== undefined ? areaSqM.toFixed(3) : "",
      formatThicknessCell(item.thicknessMm),
      volumeM3 !== undefined ? volumeM3.toFixed(3) : "",
      weightTons !== undefined ? weightTons.toFixed(3) : "",
      count !== undefined ? String(count) : "",
      item.category ?? "",
    ]);
  });

  rows.push([
    "TOTAL",
    "",
    "",
    "",
    "",
    totalLengthM.toFixed(3),
    totalAreaSqM.toFixed(3),
    "",
    totalVolumeM3.toFixed(3),
    totalWeightTons.toFixed(3),
    String(totalCount),
    "",
  ]);

  return rows.map((row) => row.map(escapeCsvCell).join(",")).join("\n");
}

export const TAKEOFF_RAB_CATEGORIES = [
  "Umum",
  "Pondasi",
  "Panel Dinding Precast",
  "Kolom & Balok",
  "Slab & Topping",
  "Grouting & Joint",
] as const;

export interface TakeoffCategorySummary {
  category: string;
  items: number;
  lengthM: number;
  areaSqM: number;
  volumeM3: number;
  weightTons: number;
  count: number;
}

export function summarizeTakeoffByCategory(
  items: ReadonlyArray<TakeoffUnitItem>,
): TakeoffCategorySummary[] {
  const map = new Map<string, TakeoffCategorySummary>();
  for (const item of items) {
    const category = item.category?.trim() || "Umum";
    let row = map.get(category);
    if (!row) {
      row = {
        category,
        items: 0,
        lengthM: 0,
        areaSqM: 0,
        volumeM3: 0,
        weightTons: 0,
        count: 0,
      };
      map.set(category, row);
    }
    row.items += 1;
    row.lengthM += Number.isFinite(item.lengthMm)
      ? (item.lengthMm ?? 0) / 1000
      : 0;
    row.areaSqM += Number.isFinite(item.areaSqM) ? (item.areaSqM ?? 0) : 0;
    row.volumeM3 += Number.isFinite(item.volumeM3) ? (item.volumeM3 ?? 0) : 0;
    row.weightTons += Number.isFinite(item.weightTons)
      ? (item.weightTons ?? 0)
      : 0;
    row.count += Number.isFinite(item.count) ? (item.count ?? 0) : 0;
  }
  return Array.from(map.values()).sort((a, b) =>
    a.category.localeCompare(b.category, "id"),
  );
}
