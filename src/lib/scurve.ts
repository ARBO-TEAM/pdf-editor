import { z } from "zod";

export const MAX_DURATION_WEEKS = 156;
export const WEIGHT_TOTAL_TOLERANCE = 0.01;
export const DEVIATION_TOLERANCE = 1;

export type ScurveStatus = "Terlambat" | "Sesuai" | "Lebih Cepat";

export interface WorkItem {
  id: string;
  name: string;
  weight: number;
  startWeek: number;
  endWeek: number;
}

export interface PlannedCurve {
  weekly: number[];
  cumulative: number[];
}

export interface DeviationResult {
  deviation: (number | null)[];
  status: (ScurveStatus | null)[];
}

export interface ScurveRow {
  week: number;
  weekly: number;
  planned: number;
  actual: number | null;
  deviation: number | null;
  status: ScurveStatus | null;
}

// ---------- Schemas ----------

export const projectSchema = z.object({
  projectName: z.string().trim().min(1, "Nama proyek wajib diisi."),
  packageName: z.string().trim().min(1, "Nama paket wajib diisi."),
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal mulai wajib diisi.")
    .refine((v) => !Number.isNaN(Date.parse(v)), "Tanggal mulai tidak valid."),
  durationWeeks: z
    .number({ error: "Durasi harus berupa angka." })
    .int("Durasi harus bilangan bulat.")
    .min(1, "Durasi minimal 1 minggu.")
    .max(MAX_DURATION_WEEKS, `Durasi maksimal ${MAX_DURATION_WEEKS} minggu.`),
  contractValue: z
    .string()
    .refine(
      (v) => v.trim() === "" || /^\d+([.,]\d+)?$/.test(v.trim()),
      "Nilai kontrak harus berupa angka positif (Rp).",
    ),
});
export type ProjectSettings = z.infer<typeof projectSchema>;

export const workItemSchema = z
  .object({
    id: z.string(),
    name: z.string().trim().min(1, "Uraian wajib diisi."),
    weight: z
      .number({ error: "Bobot harus berupa angka." })
      .gt(0, "Bobot harus lebih dari 0.")
      .max(100, "Bobot maksimal 100%."),
    startWeek: z
      .number({ error: "Minggu mulai harus berupa angka." })
      .int("Minggu mulai harus bilangan bulat.")
      .min(1, "Minggu mulai minimal 1."),
    endWeek: z
      .number({ error: "Minggu selesai harus berupa angka." })
      .int("Minggu selesai harus bilangan bulat.")
      .min(1, "Minggu selesai minimal 1."),
  })
  .refine((v) => !(v.endWeek < v.startWeek), {
    message: "Minggu selesai harus ≥ minggu mulai.",
    path: ["endWeek"],
  });

export const actualValueSchema = z
  .number({ error: "Isi angka 0-100." })
  .min(0, "Realisasi minimal 0%.")
  .max(100, "Realisasi maksimal 100%.");

const nullableNumber = z
  .number()
  .nullable()
  .transform((v) => v ?? Number.NaN);

export const scurveDraftSchema = z.object({
  project: z.object({
    projectName: z.string(),
    packageName: z.string(),
    startDate: z.string(),
    durationWeeks: nullableNumber,
    contractValue: z.string(),
  }),
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      weight: nullableNumber,
      startWeek: nullableNumber,
      endWeek: nullableNumber,
    }),
  ),
  actual: z.array(z.string()),
  reportWeek: nullableNumber,
});
export type ScurveDraft = z.infer<typeof scurveDraftSchema>;

// ---------- Core math ----------

function round(value: number, digits = 6): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

/**
 * Spreads each item's weight evenly across [startWeek, endWeek], clamped to
 * 1..durationWeeks. Items whose range is empty after clamping are ignored.
 */
export function computePlannedCurve(
  items: readonly Pick<WorkItem, "weight" | "startWeek" | "endWeek">[],
  durationWeeks: number,
): PlannedCurve {
  const n = Number.isFinite(durationWeeks)
    ? Math.max(0, Math.floor(durationWeeks))
    : 0;
  const weekly = new Array<number>(n).fill(0);
  for (const item of items) {
    if (!Number.isFinite(item.weight) || item.weight <= 0) continue;
    const start = Math.max(1, Math.floor(item.startWeek));
    const end = Math.min(n, Math.floor(item.endWeek));
    if (!(start <= end)) continue;
    const share = item.weight / (end - start + 1);
    for (let w = start; w <= end; w++) {
      weekly[w - 1] = (weekly[w - 1] ?? 0) + share;
    }
  }
  const cumulative: number[] = [];
  let sum = 0;
  for (const w of weekly) {
    sum += w;
    cumulative.push(round(sum));
  }
  return { weekly: weekly.map((w) => round(w)), cumulative };
}

export function deviationStatus(deviation: number): ScurveStatus {
  if (deviation < -DEVIATION_TOLERANCE) return "Terlambat";
  if (deviation > DEVIATION_TOLERANCE) return "Lebih Cepat";
  return "Sesuai";
}

/** Deviation = actual - planned (cumulative). Null actuals yield null. */
export function computeDeviation(
  planned: readonly number[],
  actual: readonly (number | null | undefined)[],
): DeviationResult {
  const deviation: (number | null)[] = [];
  const status: (ScurveStatus | null)[] = [];
  planned.forEach((p, i) => {
    const a = actual[i];
    if (a === null || a === undefined || !Number.isFinite(a)) {
      deviation.push(null);
      status.push(null);
      return;
    }
    const d = round(a - p);
    deviation.push(d);
    status.push(deviationStatus(d));
  });
  return { deviation, status };
}

/** Scales weights so they total exactly 100 (2 decimals). Zero total → equal split. */
export function normalizeWeights<T extends { weight: number }>(
  items: readonly T[],
): T[] {
  if (items.length === 0) return [];
  const clean = items.map((i) =>
    Number.isFinite(i.weight) && i.weight > 0 ? i.weight : 0,
  );
  const total = clean.reduce((a, b) => a + b, 0);
  const raw = clean.map((w) =>
    total > 0 ? (w / total) * 100 : 100 / items.length,
  );
  const cents = raw.map((w) => Math.round(w * 100));
  const diff = 10000 - cents.reduce((a, b) => a + b, 0);
  let target = 0;
  raw.forEach((w, i) => {
    if (w > (raw[target] ?? 0)) target = i;
  });
  cents[target] = (cents[target] ?? 0) + diff;
  return items.map((item, i) => ({ ...item, weight: (cents[i] ?? 0) / 100 }));
}

export function totalWeight(items: readonly { weight: number }[]): number {
  return round(
    items.reduce((s, i) => s + (Number.isFinite(i.weight) ? i.weight : 0), 0),
    4,
  );
}

export function isWeightTotalValid(total: number): boolean {
  return Math.abs(total - 100) <= WEIGHT_TOTAL_TOLERANCE;
}

// ---------- Validation ----------

/** Returns messages per item id (only ids with problems). */
export function validateItems(
  items: readonly WorkItem[],
  durationWeeks: number,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const item of items) {
    const msgs: string[] = [];
    const parsed = workItemSchema.safeParse(item);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (!msgs.includes(issue.message)) msgs.push(issue.message);
      }
    }
    if (Number.isFinite(durationWeeks)) {
      if (item.startWeek > durationWeeks) {
        msgs.push(`Minggu mulai melebihi durasi (${durationWeeks}).`);
      }
      if (item.endWeek > durationWeeks) {
        msgs.push(`Minggu selesai melebihi durasi (${durationWeeks}).`);
      }
    }
    if (msgs.length > 0) out[item.id] = msgs;
  }
  return out;
}

/** Parses an input string: "" → null, comma decimal allowed, invalid → NaN. */
export function parseActualInput(raw: string): number | null {
  const t = raw.trim().replace(",", ".");
  if (t === "") return null;
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : Number.NaN;
}

/** Per-week error message (or null). Must be 0-100 and non-decreasing. */
export function validateActual(
  values: readonly (number | null)[],
): (string | null)[] {
  let last = 0;
  return values.map((v) => {
    if (v === null) return null;
    const parsed = actualValueSchema.safeParse(v);
    if (!parsed.success) {
      return parsed.error.issues[0]?.message ?? "Nilai tidak valid.";
    }
    if (v < last) {
      return `Realisasi tidak boleh turun (minggu sebelumnya ${last}%).`;
    }
    last = v;
    return null;
  });
}

/** Current project week (0 before start), clamped to duration. */
export function currentWeek(
  startDate: string,
  today: Date,
  durationWeeks: number,
): number {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  if (Number.isNaN(start) || !(durationWeeks >= 1)) return 0;
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const week = Math.floor((now - start) / (7 * 86_400_000)) + 1;
  return Math.min(Math.max(week, 0), durationWeeks);
}

// ---------- Rows / CSV ----------

export function buildRows(
  planned: PlannedCurve,
  actual: readonly (number | null)[],
): ScurveRow[] {
  const { deviation, status } = computeDeviation(planned.cumulative, actual);
  return planned.cumulative.map((cum, i) => ({
    week: i + 1,
    weekly: planned.weekly[i] ?? 0,
    planned: cum,
    actual: actual[i] ?? null,
    deviation: deviation[i] ?? null,
    status: status[i] ?? null,
  }));
}

export function latestDeviation(rows: readonly ScurveRow[]): ScurveRow | null {
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (r && r.actual !== null) return r;
  }
  return null;
}

export function formatPct(value: number | null, digits = 2): string {
  return value === null ? "" : value.toFixed(digits);
}

export function summaryLine(rows: readonly ScurveRow[]): string {
  const r = latestDeviation(rows);
  if (!r || r.deviation === null) return "Belum ada data realisasi.";
  const sign = r.deviation > 0 ? "+" : "";
  return `Minggu ke-${r.week}: rencana ${r.planned.toFixed(2)}%, realisasi ${(r.actual ?? 0).toFixed(2)}%, deviasi ${sign}${r.deviation.toFixed(2)}% (${r.status}).`;
}

function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export const CSV_HEADER = [
  "Minggu",
  "Rencana Mingguan %",
  "Rencana Kumulatif %",
  "Realisasi Kumulatif %",
  "Deviasi %",
  "Status",
] as const;

/** RFC-4180: CRLF line endings, quoted when needed. */
export function formatScurveCsv(rows: readonly ScurveRow[]): string {
  const lines = [CSV_HEADER.map(csvField).join(",")];
  for (const r of rows) {
    lines.push(
      [
        String(r.week),
        formatPct(r.weekly),
        formatPct(r.planned),
        formatPct(r.actual),
        formatPct(r.deviation),
        r.status ?? "",
      ]
        .map(csvField)
        .join(","),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}

// ---------- Chart geometry (shared by SVG and PDF) ----------

export interface ChartBox {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface ChartPoint {
  x: number;
  y: number;
}

export const GRID_LEVELS = [0, 25, 50, 75, 100] as const;

/** Top-down coordinates inside box. Week 0 is the origin; value 0..100. */
export function chartPoint(
  week: number,
  value: number,
  durationWeeks: number,
  box: ChartBox,
): ChartPoint {
  const v = Math.min(100, Math.max(0, value));
  return {
    x: box.x + (week / Math.max(1, durationWeeks)) * box.width,
    y: box.y + box.height - (v / 100) * box.height,
  };
}

export function plannedPoints(
  cumulative: readonly number[],
  durationWeeks: number,
  box: ChartBox,
): ChartPoint[] {
  return [0, ...cumulative].map((v, w) => chartPoint(w, v, durationWeeks, box));
}

export function actualPoints(
  actual: readonly (number | null)[],
  durationWeeks: number,
  box: ChartBox,
): ChartPoint[] {
  const pts = [chartPoint(0, 0, durationWeeks, box)];
  actual.forEach((v, i) => {
    if (v !== null && Number.isFinite(v)) {
      pts.push(chartPoint(i + 1, v, durationWeeks, box));
    }
  });
  return pts.length > 1 ? pts : [];
}

/** Week labels to show on the x-axis, thinned to at most ~maxLabels. */
export function weekLabelTicks(
  durationWeeks: number,
  maxLabels = 20,
): number[] {
  const step = Math.max(1, Math.ceil(durationWeeks / maxLabels));
  const ticks: number[] = [];
  for (let w = step; w <= durationWeeks; w += step) ticks.push(w);
  if (ticks[ticks.length - 1] !== durationWeeks && durationWeeks > 0) {
    if (
      ticks.length > 0 &&
      durationWeeks - (ticks[ticks.length - 1] ?? 0) < step
    ) {
      ticks.pop();
    }
    ticks.push(durationWeeks);
  }
  return ticks;
}
