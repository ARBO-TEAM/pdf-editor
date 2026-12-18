import { Download, FileText, LineChart, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { useZodForm } from "../hooks/useZodForm";
import {
  actualPoints,
  type ChartBox,
  chartPoint,
  buildRows,
  computePlannedCurve,
  formatScurveCsv,
  GRID_LEVELS,
  isWeightTotalValid,
  normalizeWeights,
  parseActualInput,
  plannedPoints,
  projectSchema,
  type ProjectSettings,
  type ScurveRow,
  scurveDraftSchema,
  summaryLine,
  totalWeight,
  currentWeek,
  validateActual,
  validateItems,
  type WorkItem,
  weekLabelTicks,
} from "../lib/scurve";
import { buildScurvePdf } from "../lib/scurve-pdf";

const DRAFT_KEY = "pdf-studio-scurve-draft";

let itemSeq = 0;
function newItem(partial: Partial<WorkItem> = {}, duration = 12): WorkItem {
  itemSeq += 1;
  return {
    id: `sc-${Date.now().toString(36)}-${itemSeq}`,
    name: "",
    weight: 0,
    startWeek: 1,
    endWeek: Math.max(1, duration),
    ...partial,
  };
}

function today(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

interface DraftState {
  project: ProjectSettings;
  items: WorkItem[];
  actual: string[];
  reportWeek: number;
}

function defaultDraft(): DraftState {
  return {
    project: {
      projectName: "",
      packageName: "",
      startDate: today(),
      durationWeeks: 12,
      contractValue: "",
    },
    items: [newItem({ name: "Pekerjaan Persiapan", weight: 100 })],
    actual: [],
    reportWeek: 0,
  };
}

function loadDraft(): DraftState {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return defaultDraft();
    const parsed = scurveDraftSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return defaultDraft();
    return parsed.data;
  } catch {
    return defaultDraft();
  }
}

const inputCls =
  "w-full rounded-lg border bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none";
const border = (bad: boolean) => (bad ? "border-rose-500" : "border-slate-700");
const btnPrimary =
  "inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50";
const btnSecondary =
  "inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-700";

function numValue(n: number): string | number {
  return Number.isNaN(n) ? "" : n;
}

function ScurveChart({
  rows,
  durationWeeks,
}: {
  rows: ScurveRow[];
  durationWeeks: number;
}) {
  const W = 800;
  const H = 360;
  const box: ChartBox = { x: 50, y: 20, width: W - 70, height: H - 80 };
  const pts = (p: { x: number; y: number }[]) =>
    p.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(" ");
  const planned = plannedPoints(
    rows.map((r) => r.planned),
    durationWeeks,
    box,
  );
  const actual = actualPoints(
    rows.map((r) => r.actual),
    durationWeeks,
    box,
  );
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Grafik Kurva-S rencana dan realisasi"
      className="w-full rounded-xl border border-slate-800 bg-slate-950"
    >
      {GRID_LEVELS.map((level) => {
        const a = chartPoint(0, level, durationWeeks, box);
        const b = chartPoint(durationWeeks, level, durationWeeks, box);
        return (
          <g key={level}>
            <line
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={level === 0 ? "#94a3b8" : "#334155"}
              strokeWidth={level === 0 ? 1 : 0.5}
            />
            <text
              x={a.x - 6}
              y={a.y + 3}
              textAnchor="end"
              fontSize="10"
              fill="#94a3b8"
            >
              {level}%
            </text>
          </g>
        );
      })}
      <line
        x1={box.x}
        y1={box.y}
        x2={box.x}
        y2={box.y + box.height}
        stroke="#94a3b8"
      />
      {weekLabelTicks(durationWeeks).map((w) => {
        const p = chartPoint(w, 0, durationWeeks, box);
        return (
          <text
            key={w}
            x={p.x}
            y={p.y + 14}
            textAnchor="middle"
            fontSize="9"
            fill="#94a3b8"
          >
            {w}
          </text>
        );
      })}
      <text
        x={box.x + box.width / 2}
        y={box.y + box.height + 30}
        textAnchor="middle"
        fontSize="10"
        fill="#94a3b8"
      >
        Minggu ke-
      </text>
      <polyline
        points={pts(planned)}
        fill="none"
        stroke="#818cf8"
        strokeWidth="2.5"
      />
      {actual.length > 0 && (
        <polyline
          points={pts(actual)}
          fill="none"
          stroke="#fb923c"
          strokeWidth="2.5"
        />
      )}
      <g fontSize="11" fill="#e2e8f0">
        <line
          x1={box.x}
          y1={H - 12}
          x2={box.x + 24}
          y2={H - 12}
          stroke="#818cf8"
          strokeWidth="2.5"
        />
        <text x={box.x + 30} y={H - 8}>
          Rencana
        </text>
        <line
          x1={box.x + 110}
          y1={H - 12}
          x2={box.x + 134}
          y2={H - 12}
          stroke="#fb923c"
          strokeWidth="2.5"
        />
        <text x={box.x + 140} y={H - 8}>
          Realisasi
        </text>
      </g>
    </svg>
  );
}

export function SCurvePage() {
  const { confirm } = useConfirm();
  const [initial] = useState(loadDraft);
  const { values, fieldErrors, isValid, setField, reset } = useZodForm(
    projectSchema,
    initial.project,
  );
  const [items, setItems] = useState<WorkItem[]>(initial.items);
  const [actualText, setActualText] = useState<string[]>(initial.actual);
  const [reportWeek, setReportWeek] = useState<number>(initial.reportWeek);
  const [busy, setBusy] = useState(false);
  const [csvOut, setCsvOut] = useState<{
    key: string;
    bytes: Uint8Array;
  } | null>(null);
  const [pdfOut, setPdfOut] = useState<{
    key: string;
    bytes: Uint8Array;
  } | null>(null);

  const duration =
    Number.isInteger(values.durationWeeks) &&
    values.durationWeeks >= 1 &&
    values.durationWeeks <= 156
      ? values.durationWeeks
      : 0;

  // Persist draft.
  useEffect(() => {
    try {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          project: values,
          items,
          actual: actualText,
          reportWeek,
        }),
      );
    } catch {
      /* storage unavailable */
    }
  }, [values, items, actualText, reportWeek]);

  // Default report week to the current week once, if none saved.
  useEffect(() => {
    if (reportWeek === 0 && duration > 0) {
      const w = currentWeek(values.startDate, new Date(), duration);
      if (w > 0) setReportWeek(w);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const effectiveReportWeek = Math.min(
    Number.isFinite(reportWeek) ? Math.max(0, Math.floor(reportWeek)) : 0,
    duration,
  );

  const itemErrors = useMemo(
    () => validateItems(items, values.durationWeeks),
    [items, values.durationWeeks],
  );
  const total = totalWeight(items);
  const totalOk = isWeightTotalValid(total);

  const actualValues = useMemo(() => {
    const out: (number | null)[] = [];
    for (let i = 0; i < duration; i++) {
      out.push(
        i < effectiveReportWeek ? parseActualInput(actualText[i] ?? "") : null,
      );
    }
    return out;
  }, [actualText, duration, effectiveReportWeek]);
  const actualErrors = useMemo(
    () => validateActual(actualValues),
    [actualValues],
  );

  const planned = useMemo(
    () =>
      computePlannedCurve(
        items.filter((i) => !itemErrors[i.id]),
        duration,
      ),
    [items, itemErrors, duration],
  );
  const rows = useMemo(() => {
    const safeActual = actualValues.map((v, i) =>
      v !== null && !actualErrors[i] ? v : null,
    );
    return buildRows(planned, safeActual);
  }, [planned, actualValues, actualErrors]);

  const hasItemErrors = Object.keys(itemErrors).length > 0;
  const hasActualErrors = actualErrors.some(Boolean);
  const dataKey = JSON.stringify([values, items, actualValues]);

  const updateItem = (id: string, patch: Partial<WorkItem>) =>
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  const handleNormalize = () => {
    if (items.length === 0) return;
    setItems((prev) => normalizeWeights(prev));
    toast.success("Bobot dinormalisasi menjadi total 100%.");
  };

  const handleClear = async () => {
    const ok = await confirm({
      title: "Bersihkan draf Kurva-S?",
      description:
        "Pengaturan proyek, item pekerjaan, dan realisasi akan dihapus.",
      confirmLabel: "Bersihkan",
      tone: "danger",
    });
    if (!ok) return;
    const d = defaultDraft();
    reset(d.project);
    setItems(d.items);
    setActualText([]);
    setReportWeek(0);
    setCsvOut(null);
    setPdfOut(null);
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      /* ignore */
    }
    toast.info("Draf Kurva-S dibersihkan.");
  };

  const canExport = (): boolean => {
    if (!isValid) {
      toast.error("Perbaiki pengaturan proyek terlebih dahulu.");
      return false;
    }
    if (items.length === 0 || hasItemErrors) {
      toast.error("Perbaiki item pekerjaan terlebih dahulu.");
      return false;
    }
    if (hasActualErrors) {
      toast.error("Perbaiki data realisasi terlebih dahulu.");
      return false;
    }
    if (!totalOk) {
      toast.warning(`Total bobot ${total.toFixed(2)}% (bukan 100%).`);
    }
    return true;
  };

  const handleCsv = () => {
    if (!canExport()) return;
    setCsvOut({
      key: dataKey,
      bytes: new TextEncoder().encode(formatScurveCsv(rows)),
    });
    toast.success("CSV Kurva-S siap diunduh.");
  };

  const handlePdf = async () => {
    if (!canExport()) return;
    setBusy(true);
    try {
      const bytes = await buildScurvePdf({
        projectName: values.projectName,
        packageName: values.packageName,
        startDate: values.startDate,
        durationWeeks: duration,
        contractValue: values.contractValue,
        rows,
      });
      setPdfOut({ key: dataKey, bytes });
      toast.success("PDF Laporan Kurva-S berhasil dibuat.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal membuat PDF Kurva-S.",
      );
    } finally {
      setBusy(false);
    }
  };

  const sourceName = values.projectName.trim() || "kurva-s";
  const errText = (m?: string) =>
    m ? (
      <p role="alert" className="mt-1 text-xs text-rose-400">
        {m}
      </p>
    ) : null;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <LineChart className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-100">Kurva-S</h2>
            <p className="mt-1 text-sm text-slate-400">
              Susun rencana progres mingguan dari bobot pekerjaan, bandingkan
              dengan realisasi, lalu ekspor laporan PDF dan CSV.
            </p>
          </div>
        </div>
      </div>

      <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <h3 className="text-sm font-semibold text-slate-200">
          Pengaturan Proyek
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-medium text-slate-300">
            Nama proyek
            <input
              className={`${inputCls} mt-1 ${border(Boolean(fieldErrors.projectName))}`}
              value={values.projectName}
              onChange={(e) => setField("projectName", e.target.value)}
            />
            {errText(fieldErrors.projectName)}
          </label>
          <label className="text-xs font-medium text-slate-300">
            Nama paket
            <input
              className={`${inputCls} mt-1 ${border(Boolean(fieldErrors.packageName))}`}
              value={values.packageName}
              onChange={(e) => setField("packageName", e.target.value)}
            />
            {errText(fieldErrors.packageName)}
          </label>
          <label className="text-xs font-medium text-slate-300">
            Tanggal mulai
            <input
              type="date"
              className={`${inputCls} mt-1 ${border(Boolean(fieldErrors.startDate))}`}
              value={values.startDate}
              onChange={(e) => setField("startDate", e.target.value)}
            />
            {errText(fieldErrors.startDate)}
          </label>
          <label className="text-xs font-medium text-slate-300">
            Durasi (minggu, 1-156)
            <input
              type="number"
              min={1}
              max={156}
              className={`${inputCls} mt-1 ${border(Boolean(fieldErrors.durationWeeks))}`}
              value={numValue(values.durationWeeks)}
              onChange={(e) =>
                setField(
                  "durationWeeks",
                  e.target.value === "" ? Number.NaN : Number(e.target.value),
                )
              }
            />
            {errText(fieldErrors.durationWeeks)}
          </label>
          <label className="text-xs font-medium text-slate-300 sm:col-span-2">
            Nilai kontrak (Rp, opsional)
            <input
              inputMode="decimal"
              className={`${inputCls} mt-1 ${border(Boolean(fieldErrors.contractValue))}`}
              value={values.contractValue}
              onChange={(e) => setField("contractValue", e.target.value)}
            />
            {errText(fieldErrors.contractValue)}
          </label>
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-200">
            Item Pekerjaan
          </h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={btnSecondary}
              onClick={handleNormalize}
            >
              Normalisasi bobot ke 100%
            </button>
            <button
              type="button"
              className={btnSecondary}
              onClick={() => setItems((p) => [...p, newItem({}, duration)])}
            >
              <Plus className="h-4 w-4" /> Tambah item
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm text-slate-300">
            <thead className="border-b border-slate-800 text-xs text-slate-400">
              <tr>
                <th className="px-2 py-2">Uraian</th>
                <th className="px-2 py-2">Bobot (%)</th>
                <th className="px-2 py-2">Minggu mulai</th>
                <th className="px-2 py-2">Minggu selesai</th>
                <th className="px-2 py-2">
                  <span className="sr-only">Aksi</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, idx) => {
                const errs = itemErrors[item.id] ?? [];
                return (
                  <tr
                    key={item.id}
                    className="border-b border-slate-800/60 align-top"
                  >
                    <td className="px-2 py-2">
                      <input
                        aria-label={`Uraian item ${idx + 1}`}
                        className={`${inputCls} ${border(errs.length > 0)}`}
                        value={item.name}
                        onChange={(e) =>
                          updateItem(item.id, { name: e.target.value })
                        }
                      />
                      {errs.map((m) => (
                        <p
                          key={m}
                          role="alert"
                          className="mt-1 text-xs text-rose-400"
                        >
                          {m}
                        </p>
                      ))}
                    </td>
                    {(["weight", "startWeek", "endWeek"] as const).map((f) => (
                      <td key={f} className="w-32 px-2 py-2">
                        <input
                          type="number"
                          step={f === "weight" ? "0.01" : "1"}
                          aria-label={`${f === "weight" ? "Bobot" : f === "startWeek" ? "Minggu mulai" : "Minggu selesai"} item ${idx + 1}`}
                          className={`${inputCls} ${border(errs.length > 0)}`}
                          value={numValue(item[f])}
                          onChange={(e) =>
                            updateItem(item.id, {
                              [f]:
                                e.target.value === ""
                                  ? Number.NaN
                                  : Number(e.target.value),
                            })
                          }
                        />
                      </td>
                    ))}
                    <td className="px-2 py-2">
                      <button
                        type="button"
                        aria-label={`Hapus item ${idx + 1}`}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-400"
                        onClick={() =>
                          setItems((p) => p.filter((i) => i.id !== item.id))
                        }
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-slate-300">
          Total bobot:{" "}
          <span
            className={`font-semibold ${totalOk ? "text-emerald-400" : "text-amber-400"}`}
          >
            {total.toFixed(2)}%
          </span>
        </p>
        {!totalOk && (
          <p role="alert" className="text-xs text-amber-400">
            Total bobot harus 100% (saat ini {total.toFixed(2)}%). Gunakan
            "Normalisasi bobot ke 100%".
          </p>
        )}
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <h3 className="text-sm font-semibold text-slate-200">
          Realisasi Kumulatif
        </h3>
        <label className="block max-w-xs text-xs font-medium text-slate-300">
          Laporan sampai minggu ke- (0-{duration})
          <input
            type="number"
            min={0}
            max={duration}
            className={`${inputCls} mt-1 ${border(false)}`}
            value={numValue(reportWeek)}
            onChange={(e) =>
              setReportWeek(e.target.value === "" ? 0 : Number(e.target.value))
            }
          />
        </label>
        {effectiveReportWeek === 0 ? (
          <p className="text-xs text-slate-400">
            Isi minggu laporan untuk mulai memasukkan realisasi.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: effectiveReportWeek }, (_, i) => (
              <label key={i} className="text-xs font-medium text-slate-300">
                Minggu {i + 1} (%)
                <input
                  inputMode="decimal"
                  className={`${inputCls} mt-1 ${border(Boolean(actualErrors[i]))}`}
                  value={actualText[i] ?? ""}
                  onChange={(e) =>
                    setActualText((prev) => {
                      const next = [...prev];
                      while (next.length < i) next.push("");
                      next[i] = e.target.value;
                      return next;
                    })
                  }
                />
                {errText(actualErrors[i] ?? undefined)}
              </label>
            ))}
          </div>
        )}
      </section>

      {duration > 0 && (
        <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <h3 className="text-sm font-semibold text-slate-200">Grafik</h3>
          <ScurveChart rows={rows} durationWeeks={duration} />
          <p className="text-sm text-slate-300">{summaryLine(rows)}</p>
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="sticky top-0 bg-slate-900 text-slate-400">
                <tr>
                  <th className="px-2 py-1">Minggu</th>
                  <th className="px-2 py-1">Rencana %</th>
                  <th className="px-2 py-1">Rencana Kum. %</th>
                  <th className="px-2 py-1">Realisasi Kum. %</th>
                  <th className="px-2 py-1">Deviasi %</th>
                  <th className="px-2 py-1">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.week} className="border-t border-slate-800/60">
                    <td className="px-2 py-1">{r.week}</td>
                    <td className="px-2 py-1">{r.weekly.toFixed(2)}</td>
                    <td className="px-2 py-1">{r.planned.toFixed(2)}</td>
                    <td className="px-2 py-1">
                      {r.actual === null ? "-" : r.actual.toFixed(2)}
                    </td>
                    <td className="px-2 py-1">
                      {r.deviation === null ? "-" : r.deviation.toFixed(2)}
                    </td>
                    <td className="px-2 py-1">{r.status ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="flex flex-wrap gap-3">
        <button type="button" className={btnPrimary} onClick={handleCsv}>
          <Download className="h-4 w-4" /> Unduh CSV
        </button>
        <button
          type="button"
          className={btnPrimary}
          onClick={handlePdf}
          disabled={busy}
        >
          <FileText className="h-4 w-4" /> Buat PDF Laporan Kurva-S
        </button>
        <button type="button" className={btnSecondary} onClick={handleClear}>
          Bersihkan
        </button>
      </div>

      {csvOut && csvOut.key === dataKey && (
        <OutputRelayBar
          outputBytes={csvOut.bytes}
          sourceName={sourceName}
          defaultSuffix="kurva-s"
          ext="csv"
          mimeType="text/csv;charset=utf-8"
          currentTool="/kurva-s"
        />
      )}
      {pdfOut && pdfOut.key === dataKey && (
        <OutputRelayBar
          outputBytes={pdfOut.bytes}
          sourceName={sourceName}
          defaultSuffix="kurva-s"
          currentTool="/kurva-s"
        />
      )}
    </div>
  );
}
