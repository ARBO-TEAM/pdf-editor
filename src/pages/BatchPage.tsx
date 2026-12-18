import {
  CheckCircle2,
  Layers,
  Loader2,
  Play,
  Trash2,
  XCircle,
} from "lucide-react";
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import { zipSync, strToU8 } from "fflate";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import { useZodForm } from "../hooks/useZodForm";
import {
  checkLpseSizeCompliance,
  formatFileSizeMb,
} from "../lib/indonesian-standards";
import { parseHeaderFooterTemplate } from "../lib/pdf-math";
import { compressPdfWithQpdf, encryptPdf } from "../lib/qpdf-lazy";
import { batchPipelineSchema } from "../lib/schemas";

type Status = "waiting" | "running" | "done" | "failed";

interface BatchItem {
  id: string;
  name: string;
  buffer: ArrayBuffer;
  status: Status;
  error?: string;
  afterBytes?: number;
}

const QPDF_LEVEL_MAP = { low: 3, medium: 6, high: 9 } as const;
const STATUS_LABEL: Record<Status, string> = {
  waiting: "Menunggu",
  running: "Memproses",
  done: "Selesai",
  failed: "Gagal",
};

let batchSeq = 0;

type PipelineValues = {
  enableCompress: boolean;
  compressLevel: "low" | "medium" | "high";
  enableWatermark: boolean;
  watermarkText: string;
  enableHeaderFooter: boolean;
  headerRight: string;
  enableFlatten: boolean;
  enableProtect: boolean;
  userPassword: string;
};

const PRESETS_KEY = "pdf-studio-batch-presets";

const presetNameSchema = z
  .string()
  .trim()
  .min(1, "Nama preset wajib diisi.")
  .max(40, "Nama preset maksimal 40 karakter.");

const storedPresetsSchema = z.array(
  z.object({ name: presetNameSchema, values: batchPipelineSchema }),
);

type PipelinePreset = z.infer<typeof storedPresetsSchema>[number];
type BatchFormValues = PipelinePreset["values"];

const BASE_VALUES: BatchFormValues = {
  enableCompress: false,
  compressLevel: "medium",
  limitMb: 10,
  enableWatermark: false,
  watermarkText: "",
  enableHeaderFooter: false,
  headerRight: "{filename} - Hal {page}/{total}",
  enableFlatten: false,
  enableProtect: false,
  userPassword: "",
};

const BUILTIN_PRESETS: PipelinePreset[] = [
  {
    name: "Paket Lelang Standar",
    values: {
      ...BASE_VALUES,
      enableCompress: true,
      compressLevel: "medium",
      limitMb: 10,
      enableWatermark: true,
      watermarkText: "DOKUMEN PENAWARAN",
      enableHeaderFooter: true,
      headerRight: "{filename} - Hal {page} dari {total}",
    },
  },
  {
    name: "Arsip QC",
    values: {
      ...BASE_VALUES,
      enableFlatten: true,
      enableCompress: true,
      compressLevel: "low",
      limitMb: 20,
    },
  },
];

function readSavedPresets(): PipelinePreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_KEY);
    if (!raw) return [];
    const parsed = storedPresetsSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return [];
    return parsed.data.map((p) => ({
      ...p,
      values: { ...p.values, userPassword: "" },
    }));
  } catch {
    return [];
  }
}

async function runPipeline(
  name: string,
  source: ArrayBuffer,
  v: PipelineValues,
): Promise<Uint8Array> {
  let bytes: Uint8Array = new Uint8Array(source.slice(0));
  const toBuf = (b: Uint8Array) => b.slice().buffer as ArrayBuffer;

  if (v.enableFlatten || v.enableWatermark || v.enableHeaderFooter) {
    const pdf = await PDFDocument.load(toBuf(bytes));
    if (v.enableFlatten) {
      const form = pdf.getForm();
      if (form.getFields().length > 0) form.flatten();
    }
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const pages = pdf.getPages();
    if (v.enableWatermark && v.watermarkText.trim()) {
      const text = v.watermarkText.trim();
      const size = 56;
      const rotation = 45;
      const rad = (rotation * Math.PI) / 180;
      const tw = font.widthOfTextAtSize(text, size);
      const dx = tw / 2;
      const dy = size / 4;
      for (const page of pages) {
        const { width, height } = page.getSize();
        const cx = width / 2;
        const cy = height / 2;
        page.drawText(text, {
          x: cx - (dx * Math.cos(rad) - dy * Math.sin(rad)),
          y: cy - (dx * Math.sin(rad) + dy * Math.cos(rad)),
          size,
          font,
          color: rgb(0.3, 0.33, 0.38),
          opacity: 0.22,
          rotate: degrees(rotation),
        });
      }
    }
    if (v.enableHeaderFooter && v.headerRight.trim()) {
      const date = new Date().toLocaleDateString("id-ID");
      const total = pages.length;
      pages.forEach((page, i) => {
        const text = parseHeaderFooterTemplate(v.headerRight, {
          page: i + 1,
          total,
          date,
          filename: name,
        }).trim();
        if (!text) return;
        const size = 10;
        const { width, height } = page.getSize();
        page.drawText(text, {
          x: width - 36 - font.widthOfTextAtSize(text, size),
          y: height - 36 - size,
          size,
          font,
          color: rgb(0.2, 0.25, 0.33),
        });
      });
    }
    bytes = await pdf.save();
  }

  if (v.enableCompress) {
    bytes = await compressPdfWithQpdf(
      toBuf(bytes),
      QPDF_LEVEL_MAP[v.compressLevel],
    );
  }

  if (v.enableProtect) {
    bytes = await encryptPdf(toBuf(bytes), {
      userPassword: v.userPassword,
      bits: 256,
      allow: { print: true, extract: true, modify: false, annotate: false },
    });
  }
  return bytes;
}

function uniqueName(name: string, used: Set<string>): string {
  const base = name.replace(/\.pdf$/i, "");
  let candidate = `${base}_proses.pdf`;
  let n = 2;
  while (used.has(candidate)) {
    candidate = `${base}_proses_${n}.pdf`;
    n += 1;
  }
  used.add(candidate);
  return candidate;
}

export function BatchPage() {
  const { confirm } = useConfirm();
  const [items, setItems] = useState<BatchItem[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [zipBytes, setZipBytes] = useState<Uint8Array | null>(null);

  const [savedPresets, setSavedPresets] =
    useState<PipelinePreset[]>(readSavedPresets);
  const [presetName, setPresetName] = useState("");
  const [presetError, setPresetError] = useState<string | null>(null);
  const [selectedPreset, setSelectedPreset] = useState("");

  const { values, fieldErrors, setField, setValues } = useZodForm(
    batchPipelineSchema,
    {
      enableCompress: true,
      compressLevel: "medium",
      limitMb: 10,
      enableWatermark: false,
      watermarkText: "",
      enableHeaderFooter: false,
      headerRight: "{filename} - Hal {page}/{total}",
      enableFlatten: false,
      enableProtect: false,
      userPassword: "",
    },
  );

  const findPreset = (name: string) =>
    [...BUILTIN_PRESETS, ...savedPresets].find((p) => p.name === name);
  const isBuiltin = BUILTIN_PRESETS.some((p) => p.name === selectedPreset);

  const handleSavePreset = () => {
    const parsedName = presetNameSchema.safeParse(presetName);
    if (!parsedName.success) {
      const msg = parsedName.error.issues[0]?.message ?? "Nama tidak valid.";
      setPresetError(msg);
      toast.error(msg);
      return;
    }
    const name = parsedName.data;
    if (BUILTIN_PRESETS.some((p) => p.name === name)) {
      const msg = "Nama itu dipakai preset bawaan.";
      setPresetError(msg);
      toast.error(msg);
      return;
    }
    setPresetError(null);
    const next = [
      ...savedPresets.filter((p) => p.name !== name),
      { name, values: { ...values, userPassword: "" } },
    ];
    try {
      localStorage.setItem(PRESETS_KEY, JSON.stringify(next));
    } catch {
      toast.error("Gagal menyimpan preset di peramban ini.");
      return;
    }
    setSavedPresets(next);
    setSelectedPreset(name);
    setPresetName("");
    toast.success(`Preset "${name}" disimpan.`);
  };

  const handleLoadPreset = (name: string) => {
    setSelectedPreset(name);
    const preset = findPreset(name);
    if (!preset) return;
    setValues({ ...preset.values, userPassword: "" });
    toast.success(`Preset "${name}" dimuat.`);
  };

  const handleDeletePreset = async () => {
    if (!selectedPreset || isBuiltin) return;
    const ok = await confirm({
      title: `Hapus preset "${selectedPreset}"?`,
      description: "Preset yang dihapus tidak dapat dikembalikan.",
      confirmLabel: "Hapus",
      tone: "danger",
    });
    if (!ok) return;
    const next = savedPresets.filter((p) => p.name !== selectedPreset);
    try {
      localStorage.setItem(PRESETS_KEY, JSON.stringify(next));
    } catch {
      toast.error("Gagal menghapus preset.");
      return;
    }
    setSavedPresets(next);
    toast.success(`Preset "${selectedPreset}" dihapus.`);
    setSelectedPreset("");
  };

  const handleFilesSelected = async (files: File[]) => {
    const added: BatchItem[] = [];
    for (const file of files) {
      try {
        const buffer = await file.arrayBuffer();
        batchSeq += 1;
        added.push({
          id: `batch-${batchSeq}`,
          name: file.name,
          buffer,
          status: "waiting",
        });
      } catch {
        toast.error(`Gagal membaca ${file.name}.`);
      }
    }
    setItems((prev) => [...prev, ...added]);
    setZipBytes(null);
  };

  const handleClearAll = async () => {
    const ok = await confirm({
      title: "Bersihkan semua file?",
      description: "Seluruh file dan hasil proses massal akan dihapus.",
      confirmLabel: "Bersihkan",
      tone: "danger",
    });
    if (ok) {
      setItems([]);
      setZipBytes(null);
      setProgress(0);
    }
  };

  const passwordMissing = values.enableProtect && !values.userPassword.trim();

  const handleRun = async () => {
    if (items.length === 0) return;
    if (
      !values.enableCompress &&
      !values.enableWatermark &&
      !values.enableHeaderFooter &&
      !values.enableFlatten &&
      !values.enableProtect
    ) {
      toast.error("Aktifkan minimal satu langkah proses.");
      return;
    }
    if (passwordMissing) {
      toast.error("Kata sandi wajib diisi untuk langkah Kunci.");
      return;
    }
    if (values.enableWatermark && !values.watermarkText.trim()) {
      toast.error("Teks watermark wajib diisi.");
      return;
    }

    setIsRunning(true);
    setZipBytes(null);
    setProgress(0);
    setItems((prev) =>
      prev.map((i) => ({
        ...i,
        status: "waiting",
        error: undefined,
        afterBytes: undefined,
      })),
    );

    const snapshot = items;
    const used = new Set<string>();
    const files: Record<string, Uint8Array> = {};
    let ok = 0;
    let failed = 0;

    for (const [idx, item] of snapshot.entries()) {
      setItems((prev) =>
        prev.map((p) => (p.id === item.id ? { ...p, status: "running" } : p)),
      );
      try {
        const out = await runPipeline(item.name, item.buffer, values);
        files[uniqueName(item.name, used)] = out;
        ok += 1;
        setItems((prev) =>
          prev.map((p) =>
            p.id === item.id
              ? { ...p, status: "done", afterBytes: out.byteLength }
              : p,
          ),
        );
      } catch (err) {
        failed += 1;
        const msg = err instanceof Error ? err.message : "Gagal memproses.";
        setItems((prev) =>
          prev.map((p) =>
            p.id === item.id ? { ...p, status: "failed", error: msg } : p,
          ),
        );
      }
      setProgress(Math.round(((idx + 1) / snapshot.length) * 100));
    }

    if (ok > 0) {
      files["laporan.txt"] = strToU8(
        `Proses massal: ${ok} berhasil, ${failed} gagal.\n`,
      );
      setZipBytes(zipSync(files));
    }
    setIsRunning(false);
    if (failed === 0)
      toast.success(`Proses massal selesai: ${ok} file berhasil.`);
    else if (ok > 0)
      toast.warning(`Proses massal selesai: ${ok} berhasil, ${failed} gagal.`);
    else toast.error(`Proses massal gagal: ${failed} file gagal.`);
  };

  const inputCls =
    "w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm text-slate-100 outline-none focus:border-indigo-500";
  const optCls =
    "space-y-2 rounded-xl border border-slate-800 bg-slate-900/80 p-3";

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <Layers className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Proses Massal (ZIP)
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Terapkan rangkaian langkah (ratakan, watermark, header/footer,
              kompres, kunci) ke banyak PDF sekaligus dan unduh hasilnya dalam
              satu ZIP.
            </p>
          </div>
        </div>
      </div>

      <PdfDropzone
        multiple
        allowActiveDoc={false}
        onFilesSelected={handleFilesSelected}
      />

      {items.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-slate-200">
              {items.length} file
            </p>
            <button
              type="button"
              disabled={isRunning}
              onClick={handleClearAll}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              Bersihkan semua
            </button>
          </div>
          <ul className="space-y-2">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2 text-sm"
              >
                <span className="min-w-0 flex-1 break-words font-medium text-slate-100">
                  {item.name}
                </span>
                <span className="text-xs text-slate-400">
                  {formatFileSizeMb(item.buffer.byteLength)}
                  {item.afterBytes !== undefined &&
                    ` -> ${formatFileSizeMb(item.afterBytes)}`}
                </span>
                {item.afterBytes !== undefined && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                      checkLpseSizeCompliance(item.afterBytes, values.limitMb)
                        .passed
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-amber-500/15 text-amber-300"
                    }`}
                  >
                    {checkLpseSizeCompliance(item.afterBytes, values.limitMb)
                      .passed
                      ? "Lolos LPSE"
                      : "Melebihi LPSE"}
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1 text-xs font-semibold ${
                    item.status === "done"
                      ? "text-emerald-300"
                      : item.status === "failed"
                        ? "text-rose-300"
                        : item.status === "running"
                          ? "text-indigo-300"
                          : "text-slate-400"
                  }`}
                >
                  {item.status === "running" && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {item.status === "done" && (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  {item.status === "failed" && (
                    <XCircle className="h-3.5 w-3.5" />
                  )}
                  {STATUS_LABEL[item.status]}
                </span>
                {item.error && (
                  <span className="basis-full text-xs text-rose-300">
                    {item.error}
                  </span>
                )}
                <button
                  type="button"
                  disabled={isRunning}
                  aria-label={`Hapus ${item.name}`}
                  onClick={() => {
                    setItems((prev) => prev.filter((p) => p.id !== item.id));
                    setZipBytes(null);
                  }}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-400 disabled:opacity-40"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className={optCls}>
        <p className="text-sm font-semibold text-slate-200">Preset</p>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Muat preset"
            className={`${inputCls} md:w-64`}
            value={selectedPreset}
            disabled={isRunning}
            onChange={(e) => handleLoadPreset(e.target.value)}
          >
            <option value="">Pilih preset...</option>
            <optgroup label="Bawaan">
              {BUILTIN_PRESETS.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
            </optgroup>
            {savedPresets.length > 0 && (
              <optgroup label="Tersimpan">
                {savedPresets.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <button
            type="button"
            aria-label="Hapus preset"
            disabled={isRunning || !selectedPreset || isBuiltin}
            title={isBuiltin ? "Preset bawaan tidak dapat dihapus" : undefined}
            onClick={handleDeletePreset}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-400 disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="Nama preset"
            className={`${inputCls} md:w-64`}
            value={presetName}
            maxLength={40}
            placeholder="Nama preset baru (1-40 karakter)"
            onChange={(e) => {
              setPresetName(e.target.value);
              setPresetError(null);
            }}
          />
          <button
            type="button"
            onClick={handleSavePreset}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            Simpan Preset
          </button>
        </div>
        {presetError && (
          <p role="alert" className="text-xs text-rose-300">
            {presetError}
          </p>
        )}
        <p className="text-xs text-slate-500">
          Kata sandi tidak pernah disimpan dalam preset.
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className={optCls}>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-200">
            <input
              type="checkbox"
              checked={values.enableFlatten}
              onChange={(e) => setField("enableFlatten", e.target.checked)}
            />
            Ratakan (flatten formulir)
          </label>
        </div>

        <div className={optCls}>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-200">
            <input
              type="checkbox"
              checked={values.enableWatermark}
              onChange={(e) => setField("enableWatermark", e.target.checked)}
            />
            Watermark
          </label>
          {values.enableWatermark && (
            <>
              <input
                aria-label="Teks watermark"
                className={inputCls}
                value={values.watermarkText}
                placeholder="Contoh: DOKUMEN PENAWARAN"
                onChange={(e) => setField("watermarkText", e.target.value)}
              />
              {fieldErrors.watermarkText && (
                <p role="alert" className="text-xs text-rose-300">
                  {fieldErrors.watermarkText}
                </p>
              )}
            </>
          )}
        </div>

        <div className={optCls}>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-200">
            <input
              type="checkbox"
              checked={values.enableHeaderFooter}
              onChange={(e) => setField("enableHeaderFooter", e.target.checked)}
            />
            Header/Footer (kanan atas)
          </label>
          {values.enableHeaderFooter && (
            <>
              <input
                aria-label="Teks header kanan"
                className={inputCls}
                value={values.headerRight}
                onChange={(e) => setField("headerRight", e.target.value)}
              />
              <p className="text-xs text-slate-400">
                Variabel: {"{filename} {page} {total} {date}"}
              </p>
              {fieldErrors.headerRight && (
                <p role="alert" className="text-xs text-rose-300">
                  {fieldErrors.headerRight}
                </p>
              )}
            </>
          )}
        </div>

        <div className={optCls}>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-200">
            <input
              type="checkbox"
              checked={values.enableCompress}
              onChange={(e) => setField("enableCompress", e.target.checked)}
            />
            Kompres
          </label>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Level kompresi"
              className={inputCls}
              disabled={!values.enableCompress}
              value={values.compressLevel}
              onChange={(e) =>
                setField(
                  "compressLevel",
                  e.target.value as "low" | "medium" | "high",
                )
              }
            >
              <option value="low">Rendah</option>
              <option value="medium">Sedang</option>
              <option value="high">Tinggi</option>
            </select>
            <select
              aria-label="Target LPSE"
              className={inputCls}
              value={values.limitMb}
              onChange={(e) =>
                setField("limitMb", Number(e.target.value) === 20 ? 20 : 10)
              }
            >
              <option value={10}>Target LPSE 10 MB</option>
              <option value={20}>Target LPSE 20 MB</option>
            </select>
          </div>
        </div>

        <div className={`${optCls} md:col-span-2`}>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-200">
            <input
              type="checkbox"
              checked={values.enableProtect}
              onChange={(e) => setField("enableProtect", e.target.checked)}
            />
            Kunci (kata sandi)
          </label>
          {values.enableProtect && (
            <>
              <input
                aria-label="Kata sandi"
                type="password"
                className={inputCls}
                value={values.userPassword}
                onChange={(e) => setField("userPassword", e.target.value)}
              />
              {(passwordMissing || fieldErrors.userPassword) && (
                <p role="alert" className="text-xs text-rose-300">
                  {fieldErrors.userPassword ?? "Kata sandi wajib diisi."}
                </p>
              )}
            </>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <button
          type="button"
          disabled={isRunning || items.length === 0}
          onClick={handleRun}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isRunning ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Play className="h-4 w-4" />
          )}
          {isRunning ? `Memproses... ${progress}%` : "Jalankan"}
        </button>
        {(isRunning || progress > 0) && (
          <div
            role="progressbar"
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-2 w-full overflow-hidden rounded-full bg-slate-800"
          >
            <div
              className="h-full bg-indigo-500 transition-all"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}
      </div>

      {zipBytes && items[0] && (
        <OutputRelayBar
          outputBytes={zipBytes}
          sourceName={items[0].name}
          defaultSuffix="massal"
          ext="zip"
          mimeType="application/zip"
          currentTool="/batch"
        />
      )}
    </div>
  );
}
