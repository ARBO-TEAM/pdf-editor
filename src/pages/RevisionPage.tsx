import { Download, FileText, Loader2, ScanSearch, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import { useZodForm } from "../hooks/useZodForm";
import { parseTitleBlockText } from "../lib/indonesian-standards";
import { formatOutputFilename } from "../lib/pdf-math";
import { extractPageTextItems, loadPdfDocument } from "../lib/pdf-worker";
import {
  buildRegisterPdf,
  buildRevisionRegister,
  diffRegisters,
  formatRegisterDiffCsv,
  formatRevisionRegisterCsv,
  groupStatus,
  type RegisterRow,
} from "../lib/revision-register";
import { generateSampleRevisionSet } from "../lib/sample-pdfs";
import { titleBlockRegionSchema } from "../lib/schemas";
import { extractRegionText, type TitleBlockRegion } from "../lib/tender-pack";

type Mode = "register" | "compare";
type Slot = "main" | "old" | "new";
type EditableField = "drawingNo" | "revision" | "pieceMark" | "title";

interface LoadedFile {
  name: string;
  buffer: ArrayBuffer;
}

const PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  region: TitleBlockRegion;
}> = [
  {
    id: "bottom-right",
    label: "Kanan Bawah",
    region: { nx: 0.55, ny: 0.72, nw: 0.45, nh: 0.28 },
  },
  {
    id: "bottom-full",
    label: "Bawah Penuh",
    region: { nx: 0, ny: 0.78, nw: 1, nh: 0.22 },
  },
  {
    id: "right-full",
    label: "Kanan Penuh",
    region: { nx: 0.72, ny: 0, nw: 0.28, nh: 1 },
  },
];

const SLOT_LABEL: Record<Slot, string> = {
  main: "Paket Gambar",
  old: "Paket Lama",
  new: "Paket Baru",
};

const inputCls =
  "w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none";

function downloadCsv(csv: string, filename: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function RevisionPage() {
  const { confirm } = useConfirm();
  const [mode, setMode] = useState<Mode>("register");
  const [files, setFiles] = useState<Record<Slot, LoadedFile[]>>({
    main: [],
    old: [],
    new: [],
  });
  const [rows, setRows] = useState<Record<Slot, RegisterRow[]>>({
    main: [],
    old: [],
    new: [],
  });
  const [isScanning, setIsScanning] = useState(false);
  const [isBuildingPdf, setIsBuildingPdf] = useState(false);
  const [filter, setFilter] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [output, setOutput] = useState<Uint8Array | null>(null);

  const regionForm = useZodForm(titleBlockRegionSchema, {
    nx: 0.55,
    ny: 0.72,
    nw: 0.45,
    nh: 0.28,
  });

  const activeSlot: Slot = mode === "register" ? "main" : "new";
  const activeRows = rows[activeSlot];
  const groups = useMemo(() => buildRevisionRegister(activeRows), [activeRows]);
  const diff = useMemo(
    () => diffRegisters(rows.old, rows.new),
    [rows.old, rows.new],
  );
  const hasDiffData = rows.old.length > 0 && rows.new.length > 0;

  const normalizedFilter = filter.trim().toLowerCase();
  const visibleGroups = useMemo(
    () =>
      normalizedFilter === ""
        ? groups
        : groups.filter((g) =>
            [g.drawingNo, g.pieceMark, g.title, g.latest.row.file]
              .join(" ")
              .toLowerCase()
              .includes(normalizedFilter),
          ),
    [groups, normalizedFilter],
  );

  const totalRevisions = groups.reduce((n, g) => n + g.entries.length, 0);
  const multiRevision = groups.filter((g) => g.entries.length > 1).length;

  const activePresetId = PRESETS.find(
    (p) =>
      p.region.nx === regionForm.values.nx &&
      p.region.ny === regionForm.values.ny &&
      p.region.nw === regionForm.values.nw &&
      p.region.nh === regionForm.values.nh,
  )?.id;

  const slots: Slot[] = mode === "register" ? ["main"] : ["old", "new"];
  const hasFiles = slots.some((s) => files[s].length > 0);

  const addFiles = async (slot: Slot, picked: File[]) => {
    try {
      const loaded = await Promise.all(
        picked.map(async (f) => ({
          name: f.name,
          buffer: await f.arrayBuffer(),
        })),
      );
      setFiles((prev) => ({ ...prev, [slot]: [...prev[slot], ...loaded] }));
      setOutput(null);
      toast.success(
        `${loaded.length} file ditambahkan ke ${SLOT_LABEL[slot]}.`,
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal membaca file PDF.";
      setErrorMsg(message);
      toast.error(message);
    }
  };

  const removeFile = (slot: Slot, index: number) => {
    setFiles((prev) => ({
      ...prev,
      [slot]: prev[slot].filter((_, i) => i !== index),
    }));
  };

  const scanSlot = async (slot: Slot): Promise<RegisterRow[]> => {
    const result: RegisterRow[] = [];
    for (const file of files[slot]) {
      const proxy = await loadPdfDocument(file.buffer.slice(0));
      try {
        for (let pageNum = 1; pageNum <= proxy.numPages; pageNum++) {
          const items = await extractPageTextItems(proxy, pageNum);
          const text = extractRegionText(items, regionForm.values);
          const entry = parseTitleBlockText(text, pageNum);
          result.push({
            file: file.name,
            page: pageNum,
            drawingNo: entry.drawingNo,
            revision: entry.revision,
            pieceMark: entry.pieceMark,
            title: entry.title,
          });
        }
      } finally {
        await proxy.cleanup();
      }
    }
    return result;
  };

  const handleScan = async () => {
    if (!regionForm.isValid || !hasFiles) {
      return;
    }
    setIsScanning(true);
    setErrorMsg(null);
    setOutput(null);
    try {
      const next: Record<Slot, RegisterRow[]> = { ...rows };
      for (const slot of slots) {
        next[slot] = await scanSlot(slot);
      }
      setRows(next);
      const scanned = slots.reduce((n, s) => n + next[s].length, 0);
      const unique = buildRevisionRegister(next[activeSlot]).length;
      toast.success(
        `Pemindaian selesai: ${scanned} lembar, ${unique} gambar unik.`,
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memindai kop gambar.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsScanning(false);
    }
  };

  const handleClear = async () => {
    const ok = await confirm({
      title: "Bersihkan semua file?",
      description: "File yang dimuat dan hasil pemindaian akan dihapus.",
      confirmLabel: "Bersihkan",
      tone: "danger",
    });
    if (!ok) {
      return;
    }
    setFiles({ main: [], old: [], new: [] });
    setRows({ main: [], old: [], new: [] });
    setOutput(null);
    setErrorMsg(null);
    setFilter("");
  };

  const updateRow = (
    slot: Slot,
    rowIndex: number,
    field: EditableField,
    value: string,
  ) => {
    setOutput(null);
    setRows((prev) => ({
      ...prev,
      [slot]: prev[slot].map((r, i) =>
        i === rowIndex ? { ...r, [field]: value } : r,
      ),
    }));
  };

  const baseName = files[activeSlot][0]?.name ?? "register.pdf";

  const handleRegisterCsv = () => {
    if (groups.length === 0) {
      return;
    }
    downloadCsv(
      formatRevisionRegisterCsv(groups),
      formatOutputFilename(baseName, "register-gambar", "csv"),
    );
    toast.success("Register gambar (.csv) berhasil diunduh.");
  };

  const handleDiffCsv = () => {
    if (!hasDiffData) {
      return;
    }
    downloadCsv(
      formatRegisterDiffCsv(diff),
      formatOutputFilename(baseName, "perubahan-gambar", "csv"),
    );
    toast.success("Daftar perubahan (.csv) berhasil diunduh.");
  };

  const handleBuildPdf = async () => {
    if (groups.length === 0) {
      return;
    }
    setIsBuildingPdf(true);
    setErrorMsg(null);
    try {
      const bytes = await buildRegisterPdf(groups, {
        projectLine: "Register Gambar",
        date: new Date().toISOString().slice(0, 10),
      });
      setOutput(bytes);
      toast.success(`PDF register dibuat (${groups.length} gambar).`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal membuat PDF register.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsBuildingPdf(false);
    }
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    setOutput(null);
    setErrorMsg(null);
    setFilter("");
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold text-slate-100">
          Tracker Revisi Gambar
        </h2>
        <p className="text-sm text-slate-400">
          Baca kop gambar dari banyak PDF shop drawing, lacak revisi terbaru,
          dan bandingkan dua paket gambar.
        </p>
      </div>

      <div className="flex gap-2">
        {(
          [
            ["register", "Register Revisi"],
            ["compare", "Bandingkan Dua Paket"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => switchMode(id)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === id
                ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div
        className={`grid gap-4 ${mode === "compare" ? "md:grid-cols-2" : ""}`}
      >
        {slots.map((slot) => (
          <div key={slot} className="space-y-2">
            <h3 className="text-sm font-medium text-slate-200">
              {SLOT_LABEL[slot]}
            </h3>
            <PdfDropzone
              multiple
              allowActiveDoc={false}
              label={`Unggah PDF ${SLOT_LABEL[slot]}`}
              onFilesSelected={(picked) => void addFiles(slot, picked)}
              onLoadCustomSample={generateSampleRevisionSet}
              sampleLabel="Muat Contoh 3 Gambar Revisi"
              sampleGuide="Unggah beberapa gambar teknik PDF ber-kop gambar untuk memindai daftar revisi otomatis."
            />
            {files[slot].length > 0 && (
              <ul className="space-y-1">
                {files[slot].map((f, i) => (
                  <li
                    key={`${f.name}-${i}`}
                    className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-300"
                  >
                    <span className="truncate">{f.name}</span>
                    <button
                      type="button"
                      onClick={() => removeFile(slot, i)}
                      className="ml-2 text-slate-500 hover:text-rose-400"
                      aria-label={`Hapus ${f.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-4">
        <p className="text-sm font-medium text-slate-200">Area Kop Gambar</p>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => regionForm.setValues(preset.region)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                activePresetId === preset.id
                  ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                  : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600"
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(
            [
              { key: "nx", label: "Posisi X (nx)" },
              { key: "ny", label: "Posisi Y (ny)" },
              { key: "nw", label: "Lebar (nw)" },
              { key: "nh", label: "Tinggi (nh)" },
            ] as const
          ).map(({ key, label }) => {
            const err = regionForm.fieldErrors[key];
            const raw = regionForm.values[key];
            return (
              <div key={key}>
                <label
                  htmlFor={`rev-${key}`}
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  {label}
                </label>
                <input
                  id={`rev-${key}`}
                  type="number"
                  min={0}
                  max={1}
                  step={0.01}
                  value={Number.isNaN(raw) ? "" : raw}
                  onChange={(e) =>
                    regionForm.setField(
                      key,
                      e.target.value === ""
                        ? Number.NaN
                        : Number(e.target.value),
                    )
                  }
                  aria-invalid={Boolean(err)}
                  className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                    err
                      ? "border-rose-500 focus:border-rose-400"
                      : "border-slate-700 focus:border-indigo-500"
                  }`}
                />
                {err && (
                  <p role="alert" className="mt-1 text-xs text-rose-400">
                    {err}
                  </p>
                )}
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleScan()}
            disabled={!regionForm.isValid || !hasFiles || isScanning}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isScanning ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ScanSearch className="h-4 w-4" />
            )}
            {isScanning ? "Memindai..." : "Pindai Kop Gambar"}
          </button>
          {hasFiles && (
            <button
              type="button"
              onClick={() => void handleClear()}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:border-rose-500 hover:text-rose-300"
            >
              <Trash2 className="h-4 w-4" />
              Bersihkan
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <p role="alert" className="text-sm text-rose-400">
          {errorMsg}
        </p>
      )}

      {mode === "compare" && hasDiffData && (
        <div className="grid gap-4 md:grid-cols-3">
          <DiffList
            title="Gambar Baru"
            tone="text-emerald-300"
            items={diff.added.map(
              (r) => `${r.drawingNo} (${r.revision || "-"})`,
            )}
          />
          <DiffList
            title="Gambar Dihapus"
            tone="text-rose-300"
            items={diff.removed.map(
              (r) => `${r.drawingNo} (${r.revision || "-"})`,
            )}
          />
          <DiffList
            title="Revisi Berubah"
            tone="text-amber-300"
            items={diff.changed.map(
              (c) => `${c.drawingNo}: ${c.oldRev || "-"} → ${c.newRev || "-"}`,
            )}
          />
          <p className="text-xs text-slate-400 md:col-span-3">
            {diff.unchanged} gambar tidak berubah.
          </p>
        </div>
      )}

      {activeRows.length > 0 && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            {[
              ["Jumlah Gambar", groups.length],
              ["Jumlah Revisi", totalRevisions],
              ["Gambar >1 Revisi", multiRevision],
            ].map(([label, value]) => (
              <div
                key={label}
                className="rounded-xl border border-slate-800 bg-slate-900 p-3"
              >
                <p className="text-xs text-slate-400">{label}</p>
                <p className="text-2xl font-semibold text-slate-100">{value}</p>
              </div>
            ))}
          </div>

          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter kode, piece mark, judul, atau file..."
            aria-label="Filter register"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
          />

          <div className="overflow-x-auto rounded-2xl border border-slate-800">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="bg-slate-900 text-slate-400">
                <tr>
                  <th className="px-3 py-2">Kode Gambar</th>
                  <th className="px-3 py-2">Revisi</th>
                  <th className="px-3 py-2">Piece Mark</th>
                  <th className="px-3 py-2">Judul</th>
                  <th className="px-3 py-2">File / Hal</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {visibleGroups.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-3 py-4 text-center text-slate-500"
                    >
                      Tidak ada gambar yang cocok.
                    </td>
                  </tr>
                )}
                {visibleGroups.map((g) =>
                  [...g.entries].reverse().map((e) => (
                    <tr
                      key={`${g.drawingNo}-${e.rowIndex}`}
                      className={`border-t border-slate-800 ${
                        e.isLatest ? "bg-slate-900/60" : "opacity-60"
                      }`}
                    >
                      {(
                        ["drawingNo", "revision", "pieceMark", "title"] as const
                      ).map((field) => (
                        <td key={field} className="px-2 py-1.5">
                          <input
                            value={e.row[field]}
                            onChange={(ev) =>
                              updateRow(
                                activeSlot,
                                e.rowIndex,
                                field,
                                ev.target.value,
                              )
                            }
                            aria-label={`${field} ${g.drawingNo}`}
                            className={inputCls}
                          />
                        </td>
                      ))}
                      <td className="px-3 py-1.5 text-slate-400">
                        {e.row.file} · {e.row.page}
                      </td>
                      <td className="px-3 py-1.5">
                        {e.isLatest ? (
                          <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-emerald-300">
                            Terbaru
                          </span>
                        ) : (
                          <span className="text-slate-500">Superseded</span>
                        )}
                        {e.isLatest && groupStatus(g) === "Direvisi" && (
                          <span className="ml-1 text-slate-500">
                            ({g.entries.length} rev)
                          </span>
                        )}
                      </td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleRegisterCsv}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm text-slate-200 hover:border-indigo-500"
            >
              <Download className="h-4 w-4" />
              Unduh Register (.csv)
            </button>
            {mode === "compare" && (
              <button
                type="button"
                onClick={handleDiffCsv}
                disabled={!hasDiffData}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm text-slate-200 hover:border-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                Unduh Perubahan (.csv)
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleBuildPdf()}
              disabled={isBuildingPdf}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isBuildingPdf ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileText className="h-4 w-4" />
              )}
              Buat PDF Register Gambar
            </button>
          </div>
        </div>
      )}

      {output && (
        <OutputRelayBar
          outputBytes={output}
          sourceName={baseName}
          defaultSuffix="register-gambar"
          currentTool="/revisi"
        />
      )}
    </div>
  );
}

function DiffList({
  title,
  tone,
  items,
}: {
  title: string;
  tone: string;
  items: string[];
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-3">
      <p className={`mb-2 text-sm font-medium ${tone}`}>
        {title} ({items.length})
      </p>
      {items.length === 0 ? (
        <p className="text-xs text-slate-500">Tidak ada.</p>
      ) : (
        <ul className="max-h-48 space-y-1 overflow-y-auto text-xs text-slate-300">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
