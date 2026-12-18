import { FileSpreadsheet, FileText, Plus, Trash2, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { useZodForm } from "../hooks/useZodForm";
import {
  aggregateByCategory,
  buildRabPdf,
  computeTotals,
  DEFAULT_RAB_SETTINGS,
  formatRabCsv,
  formatRupiah,
  itemAmount,
  newRabItemId,
  parseTakeoffCsv,
  quantitiesToItems,
  RAB_DRAFT_KEY,
  type RabItem,
  rabDraftSchema,
  rabItemSchema,
  rabSettingsSchema,
  type TakeoffCsvRow,
  terbilang,
} from "../lib/rab";

function loadDraft() {
  try {
    const raw = localStorage.getItem(RAB_DRAFT_KEY);
    if (!raw) return null;
    const parsed = rabDraftSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function rowErrors(item: RabItem): Partial<Record<keyof RabItem, string>> {
  const result = rabItemSchema.safeParse(item);
  const errors: Partial<Record<keyof RabItem, string>> = {};
  if (result.success) return errors;
  for (const issue of result.error.issues) {
    const key = issue.path[0] as keyof RabItem;
    if (!(key in errors)) errors[key] = issue.message;
  }
  return errors;
}

const safe = (n: number) => (Number.isFinite(n) ? n : 0);

const inputCls =
  "w-full rounded-lg border bg-slate-950 px-2 py-1.5 text-sm text-slate-100 outline-none focus:border-indigo-500";
const border = (bad: boolean) => (bad ? "border-rose-500" : "border-slate-700");
const btnSecondary =
  "inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-700";
const btnPrimary =
  "inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50";

export function RabPage() {
  const { confirm } = useConfirm();
  const draft = useRef(loadDraft()).current;
  const [items, setItems] = useState<RabItem[]>(draft?.items ?? []);
  const {
    values: settings,
    fieldErrors,
    isValid: settingsValid,
    setField,
  } = useZodForm(rabSettingsSchema, draft?.settings ?? DEFAULT_RAB_SETTINGS);
  const [pdf, setPdf] = useState<Uint8Array | null>(null);
  const [csv, setCsv] = useState<Uint8Array | null>(null);
  const [busy, setBusy] = useState(false);
  const restoredToast = useRef(false);

  useEffect(() => {
    if (draft && draft.items.length > 0 && !restoredToast.current) {
      restoredToast.current = true;
      toast.info(`Draf RAB dipulihkan (${draft.items.length} baris).`);
    }
  }, [draft]);

  useEffect(() => {
    try {
      localStorage.setItem(RAB_DRAFT_KEY, JSON.stringify({ items, settings }));
    } catch {
      // storage full or unavailable; draft is best effort
    }
  }, [items, settings]);

  const errors = useMemo(() => items.map(rowErrors), [items]);
  const itemsValid = errors.every((e) => Object.keys(e).length === 0);
  const canExport = items.length > 0 && itemsValid && settingsValid;

  const totals = useMemo(
    () =>
      computeTotals(
        items.map((i) => ({ volume: safe(i.volume), harga: safe(i.harga) })),
        {
          ppnPercent: safe(settings.ppnPercent),
          overheadPercent: safe(settings.overheadPercent),
        },
      ),
    [items, settings.ppnPercent, settings.overheadPercent],
  );

  const resetOutputs = () => {
    setPdf(null);
    setCsv(null);
  };

  const patch = (id: string, change: Partial<RabItem>) => {
    setItems((prev) =>
      prev.map((i) => (i.id === id ? { ...i, ...change } : i)),
    );
    resetOutputs();
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const rows: TakeoffCsvRow[] = [];
    let ok = 0;
    for (const file of Array.from(files)) {
      try {
        const parsed = parseTakeoffCsv(await file.text());
        if (parsed.length === 0) {
          toast.error(`${file.name}: bukan CSV Takeoff atau tidak ada baris.`);
          continue;
        }
        rows.push(...parsed);
        ok += 1;
      } catch (err) {
        toast.error(
          `${file.name}: ${err instanceof Error ? err.message : "Gagal membaca file."}`,
        );
      }
    }
    if (rows.length === 0) return;
    const added = quantitiesToItems(aggregateByCategory(rows));
    setItems((prev) => [...prev, ...added]);
    resetOutputs();
    toast.success(`${rows.length} baris dari ${ok} file`);
  };

  const addRow = () => {
    setItems((prev) => [
      ...prev,
      { id: newRabItemId(), uraian: "", volume: 0, satuan: "", harga: 0 },
    ]);
    resetOutputs();
  };

  const handleClear = async () => {
    const yes = await confirm({
      title: "Bersihkan RAB?",
      description: "Semua baris, pengaturan, dan draf tersimpan akan dihapus.",
      confirmLabel: "Bersihkan",
      tone: "danger",
    });
    if (!yes) return;
    setItems([]);
    resetOutputs();
    for (const k of Object.keys(DEFAULT_RAB_SETTINGS) as Array<
      keyof typeof DEFAULT_RAB_SETTINGS
    >) {
      setField(k, DEFAULT_RAB_SETTINGS[k] as never);
    }
    localStorage.removeItem(RAB_DRAFT_KEY);
    toast.success("RAB dibersihkan.");
  };

  const handleCsv = () => {
    setCsv(new TextEncoder().encode(formatRabCsv(items, settings)));
    toast.success("CSV RAB siap diunduh.");
  };

  const handlePdf = async () => {
    setBusy(true);
    try {
      setPdf(await buildRabPdf(items, settings));
      toast.success("PDF RAB berhasil dibuat.");
    } catch (err) {
      toast.error(
        `Gagal membuat PDF: ${err instanceof Error ? err.message : "kesalahan tidak dikenal"}`,
      );
    } finally {
      setBusy(false);
    }
  };

  const sourceName = settings.projectName.trim() || "RAB";
  const numberField = (
    label: string,
    key: "ppnPercent" | "overheadPercent",
    max: number,
  ) => (
    <label className="block text-sm text-slate-300">
      {label}
      <input
        type="number"
        min={0}
        max={max}
        step="any"
        value={Number.isNaN(settings[key]) ? "" : settings[key]}
        onChange={(e) => setField(key, e.target.valueAsNumber)}
        className={`mt-1 ${inputCls} ${border(Boolean(fieldErrors[key]))}`}
      />
      {fieldErrors[key] && (
        <span role="alert" className="mt-1 block text-xs text-rose-400">
          {fieldErrors[key]}
        </span>
      )}
    </label>
  );
  const textField = (
    label: string,
    key: "projectName" | "workPackage" | "preparedBy",
  ) => (
    <label className="block text-sm text-slate-300">
      {label}
      <input
        type="text"
        value={settings[key]}
        onChange={(e) => setField(key, e.target.value)}
        className={`mt-1 ${inputCls} ${border(Boolean(fieldErrors[key]))}`}
      />
      {fieldErrors[key] && (
        <span role="alert" className="mt-1 block text-xs text-rose-400">
          {fieldErrors[key]}
        </span>
      )}
    </label>
  );

  const totalRows: Array<[string, number, boolean]> = [
    ["Subtotal", totals.subtotal, false],
    [
      `Overhead & Profit (${safe(settings.overheadPercent)}%)`,
      totals.overhead,
      false,
    ],
    ["Dasar Pengenaan", totals.dpp, false],
    [`PPN (${safe(settings.ppnPercent)}%)`, totals.ppn, false],
    ["Total", totals.total, true],
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <FileSpreadsheet className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Rekap RAB
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Unggah CSV hasil Takeoff, isi harga satuan, lalu hitung Overhead &
              Profit, PPN, dan total RAB.
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:grid-cols-2 lg:grid-cols-5">
        {textField("Nama Proyek", "projectName")}
        {textField("Paket Pekerjaan", "workPackage")}
        {textField("Disusun oleh", "preparedBy")}
        {numberField("PPN (%)", "ppnPercent", 25)}
        {numberField("Overhead & Profit (%)", "overheadPercent", 30)}
      </div>

      <div className="flex flex-wrap gap-3">
        <label className={`${btnSecondary} cursor-pointer`}>
          <Upload className="h-4 w-4" />
          Unggah CSV Takeoff
          <input
            type="file"
            accept=".csv,text/csv"
            multiple
            className="sr-only"
            onChange={(e) => {
              void handleFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <button type="button" onClick={addRow} className={btnSecondary}>
          <Plus className="h-4 w-4" />
          Tambah baris
        </button>
        <button
          type="button"
          onClick={handleClear}
          disabled={items.length === 0}
          className={`${btnSecondary} disabled:opacity-50`}
        >
          <Trash2 className="h-4 w-4" />
          Bersihkan
        </button>
      </div>

      {items.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/60">
          <table className="w-full min-w-[56rem] text-left text-sm text-slate-300">
            <thead className="border-b border-slate-800 text-xs text-slate-400">
              <tr>
                <th className="px-3 py-2">No</th>
                <th className="px-3 py-2">Uraian</th>
                <th className="px-3 py-2">Volume</th>
                <th className="px-3 py-2">Satuan</th>
                <th className="px-3 py-2">Harga Satuan (Rp)</th>
                <th className="px-3 py-2 text-right">Jumlah</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {items.map((item, idx) => {
                const err = errors[idx] ?? {};
                const cell = (key: keyof RabItem) =>
                  err[key] && (
                    <span
                      role="alert"
                      className="mt-1 block text-xs text-rose-400"
                    >
                      {err[key]}
                    </span>
                  );
                return (
                  <tr
                    key={item.id}
                    className="border-b border-slate-800/60 align-top last:border-0"
                  >
                    <td className="px-3 py-2">{idx + 1}</td>
                    <td className="px-3 py-2">
                      <input
                        aria-label={`Uraian baris ${idx + 1}`}
                        value={item.uraian}
                        onChange={(e) =>
                          patch(item.id, { uraian: e.target.value })
                        }
                        className={`${inputCls} ${border(Boolean(err.uraian))}`}
                      />
                      {cell("uraian")}
                    </td>
                    <td className="px-3 py-2">
                      <input
                        aria-label={`Volume baris ${idx + 1}`}
                        type="number"
                        min={0}
                        step="0.001"
                        value={Number.isNaN(item.volume) ? "" : item.volume}
                        onChange={(e) =>
                          patch(item.id, { volume: e.target.valueAsNumber })
                        }
                        className={`${inputCls} ${border(Boolean(err.volume))}`}
                      />
                      {cell("volume")}
                    </td>
                    <td className="px-3 py-2">
                      <input
                        aria-label={`Satuan baris ${idx + 1}`}
                        value={item.satuan}
                        onChange={(e) =>
                          patch(item.id, { satuan: e.target.value })
                        }
                        className={`${inputCls} ${border(Boolean(err.satuan))}`}
                      />
                      {cell("satuan")}
                    </td>
                    <td className="px-3 py-2">
                      <input
                        aria-label={`Harga satuan baris ${idx + 1}`}
                        type="number"
                        min={0}
                        step={1}
                        value={Number.isNaN(item.harga) ? "" : item.harga}
                        onChange={(e) =>
                          patch(item.id, { harga: e.target.valueAsNumber })
                        }
                        className={`${inputCls} ${border(Boolean(err.harga))}`}
                      />
                      {cell("harga")}
                    </td>
                    <td className="px-3 py-2 text-right font-medium text-slate-100">
                      {formatRupiah(
                        itemAmount({
                          volume: safe(item.volume),
                          harga: safe(item.harga),
                        }),
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        aria-label={`Hapus baris ${idx + 1}`}
                        onClick={() => {
                          setItems((prev) =>
                            prev.filter((p) => p.id !== item.id),
                          );
                          resetOutputs();
                        }}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-400"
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
      )}

      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
        <dl className="ml-auto max-w-md space-y-1.5 text-sm">
          {totalRows.map(([label, value, strong]) => (
            <div key={label} className="flex justify-between gap-4">
              <dt
                className={
                  strong ? "font-semibold text-slate-100" : "text-slate-400"
                }
              >
                {label}
              </dt>
              <dd
                className={
                  strong ? "font-semibold text-indigo-300" : "text-slate-200"
                }
              >
                {formatRupiah(value)}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-sm text-slate-400">
          Terbilang:{" "}
          <span className="font-medium capitalize text-slate-200">
            {terbilang(totals.total)}
          </span>
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={handleCsv}
          disabled={!canExport}
          className={btnPrimary}
        >
          <FileSpreadsheet className="h-4 w-4" />
          Unduh CSV
        </button>
        <button
          type="button"
          onClick={handlePdf}
          disabled={!canExport || busy}
          className={btnPrimary}
        >
          <FileText className="h-4 w-4" />
          Buat PDF RAB
        </button>
      </div>

      {csv && (
        <OutputRelayBar
          outputBytes={csv}
          sourceName={sourceName}
          defaultSuffix="rab"
          ext="csv"
          mimeType="text/csv;charset=utf-8"
          currentTool="/rab"
        />
      )}
      {pdf && (
        <OutputRelayBar
          outputBytes={pdf}
          sourceName={sourceName}
          defaultSuffix="rab"
          currentTool="/rab"
        />
      )}
    </div>
  );
}
