import {
  AlertCircle,
  AlertTriangle,
  ArrowDownRight,
  CheckCircle2,
  FileArchive,
  Gauge,
  ImageDown,
  Loader2,
  Scissors,
  ShieldCheck,
  Target,
} from "lucide-react";
import { PDFDocument } from "pdf-lib";
import { useState } from "react";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import {
  type ActiveDocument,
  useActiveDocument,
} from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import {
  checkLpseSizeCompliance,
  formatFileSizeMb,
} from "../lib/indonesian-standards";
import {
  type AutoTargetAttempt,
  type CompressionProfile,
  type CompressMode,
  compressPageConfigSchema,
  compressPdfRasterized,
  DEFAULT_COMPRESS_PAGE_CONFIG,
  formatTargetMbLabel,
  getTargetProfiles,
  mbToBytes,
  runTargetCompressionSearch,
  TARGET_SIZE_PRESETS_MB,
} from "../lib/pdf-compress";
import { compressPdfWithQpdf } from "../lib/qpdf-lazy";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const QPDF_LEVEL_MAP = {
  low: 3,
  medium: 6,
  high: 9,
} as const;

const RASTER_DPI_PRESETS = [72, 96, 120, 150] as const;

const MODE_OPTIONS: ReadonlyArray<{
  id: CompressMode;
  label: string;
  desc: string;
  icon: typeof ShieldCheck;
}> = [
  {
    id: "lossless",
    label: "Lossless",
    desc: "QPDF / pdf-lib · teks vektor tetap tajam",
    icon: ShieldCheck,
  },
  {
    id: "raster",
    label: "Kuat (Scan & Gambar)",
    desc: "Turunkan DPI & kualitas JPEG · jauh lebih kecil",
    icon: ImageDown,
  },
  {
    id: "target",
    label: "Target Ukuran",
    desc: "Otomatis cari pengaturan terbaik di bawah 500 KB, 1 MB, 2 MB, dst.",
    icon: Target,
  },
];

interface TargetSearchSummary {
  metTarget: boolean;
  usedBaseline: boolean;
  appliedProfile: CompressionProfile | null;
  baselineBytes: number;
  baselineLabel: string;
  targetMb: number;
  attempts: AutoTargetAttempt[];
}

export function CompressPage() {
  const { navigate, setActiveDocument } = useActiveDocument();
  const [sourceDoc, setSourceDoc] = useState<{
    name: string;
    buffer: ArrayBuffer;
  } | null>(null);
  const [customTargetInput, setCustomTargetInput] = useState<string>(
    String(DEFAULT_COMPRESS_PAGE_CONFIG.targetMb),
  );
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState<string>("Mengompres PDF...");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);
  const [targetSummary, setTargetSummary] =
    useState<TargetSearchSummary | null>(null);

  const { values, fieldErrors, isValid, setField } = useZodForm(
    compressPageConfigSchema,
    DEFAULT_COMPRESS_PAGE_CONFIG,
  );

  const resetResults = () => {
    setOutputBytes(null);
    setTargetSummary(null);
    setErrorMsg(null);
    setProgress(0);
    setStatusLabel("Mengompres PDF...");
  };

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      setSourceDoc({ name: file.name, buffer });
      resetResults();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Gagal membaca file PDF.";
      setErrorMsg(msg);
      toast.error(msg);
    }
  };

  const handleUseActiveDoc = (doc: ActiveDocument) => {
    setSourceDoc({ name: doc.name, buffer: doc.buffer });
    resetResults();
  };

  const handleSelectTargetPreset = (valueMb: number) => {
    setCustomTargetInput(String(valueMb));
    setField("targetMb", valueMb);
  };

  const handleCustomTargetChange = (raw: string) => {
    setCustomTargetInput(raw);
    const normalized = raw.trim().replace(",", ".");
    if (!normalized) {
      setField("targetMb", Number.NaN);
      return;
    }
    const parsed = Number(normalized);
    setField("targetMb", Number.isFinite(parsed) ? parsed : Number.NaN);
  };

  const handleCompress = async () => {
    if (!sourceDoc || !isValid) return;

    setIsProcessing(true);
    setProgress(0);
    setErrorMsg(null);
    setOutputBytes(null);
    setTargetSummary(null);

    try {
      let result: Uint8Array;
      let summary: TargetSearchSummary | null = null;
      const targetMb = values.targetMb;
      const targetLabel = formatTargetMbLabel(targetMb);
      const isLpsePreset = targetMb === 10 || targetMb === 20;

      if (values.mode === "lossless") {
        setStatusLabel(
          values.useQpdf
            ? "Mengompres stream PDF dengan QPDF WASM..."
            : "Mengoptimasi object stream dengan pdf-lib...",
        );
        if (values.useQpdf) {
          const qpdfLevel = QPDF_LEVEL_MAP[values.level];
          result = await compressPdfWithQpdf(sourceDoc.buffer, qpdfLevel, (p) =>
            setProgress(Math.round(p * 100)),
          );
        } else {
          setProgress(35);
          const pdfDoc = await PDFDocument.load(sourceDoc.buffer.slice(0));
          result = await pdfDoc.save({
            useObjectStreams: true,
            addDefaultPage: false,
          });
          setProgress(100);
        }
      } else if (values.mode === "raster") {
        setStatusLabel(
          `Merender & mengompres gambar (${values.rasterDpi} DPI · ${values.rasterQuality}%)...`,
        );
        result = await compressPdfRasterized(
          sourceDoc.buffer,
          {
            dpi: values.rasterDpi,
            quality: values.rasterQuality / 100,
            grayscale: values.grayscale,
          },
          (p) => setProgress(Math.round(p * 100)),
        );
      } else {
        setStatusLabel("Menjalankan baseline lossless QPDF...");
        const originalBytes = new Uint8Array(sourceDoc.buffer.slice(0));
        let baselineBytes: Uint8Array = originalBytes;
        let baselineLabel = "File asli (sudah paling kecil)";

        try {
          const qpdfBytes = await compressPdfWithQpdf(
            sourceDoc.buffer,
            9,
            (p) => setProgress(Math.round(p * 15)),
          );
          if (qpdfBytes.byteLength < originalBytes.byteLength) {
            baselineBytes = qpdfBytes;
            baselineLabel = "Lossless QPDF (level 9)";
          }
        } catch {
          try {
            const pdfDoc = await PDFDocument.load(sourceDoc.buffer.slice(0));
            const fallbackBytes = await pdfDoc.save({
              useObjectStreams: true,
              addDefaultPage: false,
            });
            if (fallbackBytes.byteLength < originalBytes.byteLength) {
              baselineBytes = fallbackBytes;
              baselineLabel = "Lossless pdf-lib";
            }
          } catch {
            baselineBytes = originalBytes;
          }
        }
        setProgress(18);

        const profiles = getTargetProfiles(values.allowGrayscaleFallback);
        const targetBytes = mbToBytes(targetMb);
        const search = await runTargetCompressionSearch(
          targetBytes,
          profiles,
          async (profile, index, total) => {
            setStatusLabel(
              `Mencoba ${profile.label} (${index + 1}/${total})...`,
            );
            const sliceStart = 18 + (index / total) * 80;
            const sliceSpan = 80 / total;
            return compressPdfRasterized(
              sourceDoc.buffer,
              {
                dpi: profile.dpi,
                quality: profile.quality,
                grayscale: profile.grayscale,
              },
              (p) => setProgress(Math.round(sliceStart + p * sliceSpan)),
            );
          },
          baselineBytes,
        );
        setProgress(100);
        result = search.bestBytes;
        summary = {
          metTarget: search.metTarget,
          usedBaseline: search.usedBaseline,
          appliedProfile: search.appliedProfile,
          baselineBytes: baselineBytes.byteLength,
          baselineLabel,
          targetMb,
          attempts: search.attempts,
        };
        setTargetSummary(summary);
      }

      setOutputBytes(result);

      const beforeMb = formatFileSizeMb(sourceDoc.buffer.byteLength);
      const afterMb = formatFileSizeMb(result.byteLength);
      const saved = sourceDoc.buffer.byteLength - result.byteLength;
      const pct =
        sourceDoc.buffer.byteLength > 0
          ? Math.max(
              0,
              Math.round((saved / sourceDoc.buffer.byteLength) * 1000) / 10,
            )
          : 0;
      const compliance = checkLpseSizeCompliance(result.byteLength, targetMb);

      if (summary) {
        if (summary.metTarget) {
          const winnerLabel = summary.usedBaseline
            ? summary.baselineLabel
            : (summary.appliedProfile?.label ?? "profil terbaik");
          toast.success(
            `Target ${targetLabel} tercapai (${winnerLabel}): ${beforeMb} -> ${afterMb} (hemat ${pct}%).`,
          );
        } else {
          toast.warning(
            `Belum mencapai target ${targetLabel}. Hasil terkecil: ${afterMb} (hemat ${pct}%).`,
          );
        }
      } else if (compliance.passed) {
        toast.success(
          isLpsePreset
            ? `Kompresi selesai: ${beforeMb} -> ${afterMb} (hemat ${pct}%). Lolos batas LPSE <= ${targetMb} MB.`
            : `Kompresi selesai: ${beforeMb} -> ${afterMb} (hemat ${pct}%). Lolos target <= ${targetLabel}.`,
        );
      } else {
        toast.warning(
          isLpsePreset
            ? `Kompresi selesai: ${beforeMb} -> ${afterMb} (hemat ${pct}%), masih melebihi batas LPSE ${targetMb} MB.`
            : `Kompresi selesai: ${beforeMb} -> ${afterMb} (hemat ${pct}%), masih melebihi target ${targetLabel}.`,
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Gagal mengompres dokumen PDF.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setIsProcessing(false);
    }
  };

  const originalSize = sourceDoc?.buffer.byteLength ?? 0;
  const compressedSize = outputBytes?.byteLength ?? 0;
  const savedBytes = originalSize - compressedSize;
  const reductionPct =
    originalSize > 0 ? Math.round((savedBytes / originalSize) * 1000) / 10 : 0;

  const hasValidTarget =
    !fieldErrors.targetMb &&
    Number.isFinite(values.targetMb) &&
    values.targetMb > 0;
  const targetMb = values.targetMb;
  const targetLabel = hasValidTarget ? formatTargetMbLabel(targetMb) : "";
  const isLpsePreset = targetMb === 10 || targetMb === 20;
  const compliance =
    outputBytes && hasValidTarget
      ? checkLpseSizeCompliance(compressedSize, targetMb)
      : null;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <FileArchive className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Kompres PDF
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Pilih kompresi Lossless (QPDF / pdf-lib), kompresi Kuat berbasis
              gambar, atau mode Target Ukuran otomatis (500 KB, 1 MB, 2 MB, 5
              MB, 10 MB, 20 MB, atau kustom) langsung di browser.
            </p>
          </div>
        </div>
      </div>

      {!sourceDoc ? (
        <PdfDropzone
          onFilesSelected={handleFilesSelected}
          onUseActiveDoc={handleUseActiveDoc}
          label="Pilih atau seret file PDF untuk dikompres"
        />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-100">
                {sourceDoc.name}
              </p>
              <p className="text-xs text-slate-400">
                Ukuran awal: {formatBytes(originalSize)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSourceDoc(null);
                resetResults();
              }}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              Ganti File
            </button>
          </div>

          <div className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <div>
              <p className="mb-2 text-xs font-medium text-slate-300">
                Mode Kompresi
              </p>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {MODE_OPTIONS.map((item) => {
                  const Icon = item.icon;
                  const active = values.mode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setField("mode", item.id)}
                      className={`rounded-xl border p-3.5 text-left transition-colors ${
                        active
                          ? "border-indigo-500 bg-indigo-500/15 text-indigo-100"
                          : "border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <span className="flex items-center gap-2 text-sm font-semibold">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active ? "text-indigo-400" : "text-slate-400"
                          }`}
                        />
                        <span>{item.label}</span>
                      </span>
                      <span className="mt-1 block text-xs text-slate-400">
                        {item.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {values.mode === "lossless" && (
              <div className="space-y-4">
                <div>
                  <p className="mb-2 text-xs font-medium text-slate-300">
                    Tingkat Kompresi
                  </p>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    {(
                      [
                        {
                          id: "low",
                          label: "Ringan",
                          desc: "Cepat, kompresi minimal",
                        },
                        {
                          id: "medium",
                          label: "Sedang",
                          desc: "Seimbang ukuran & kecepatan",
                        },
                        {
                          id: "high",
                          label: "Maksimal",
                          desc: "Kompresi stream tertinggi",
                        },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setField("level", item.id)}
                        className={`rounded-xl border p-3 text-left transition-colors ${
                          values.level === item.id
                            ? "border-indigo-500 bg-indigo-500/15 text-indigo-200"
                            : "border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700"
                        }`}
                      >
                        <span className="block text-sm font-semibold">
                          {item.label}
                        </span>
                        <span className="mt-0.5 block text-xs text-slate-400">
                          {item.desc}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3 text-sm text-slate-200 hover:border-slate-700">
                  <input
                    type="checkbox"
                    checked={values.useQpdf}
                    onChange={(e) => setField("useQpdf", e.target.checked)}
                    className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-indigo-500 focus:ring-indigo-500"
                  />
                  <div>
                    <span className="block font-medium">
                      Gunakan mesin QPDF WASM
                    </span>
                    <span className="block text-xs text-slate-400">
                      Matikan untuk menggunakan optimasi object stream cepat
                      dari pdf-lib.
                    </span>
                  </div>
                </label>
              </div>
            )}

            {values.mode === "raster" && (
              <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <label
                        htmlFor="compress-raster-dpi"
                        className="font-medium text-slate-300"
                      >
                        Resolusi (DPI)
                      </label>
                      <span className="font-semibold text-indigo-300">
                        {Number.isFinite(values.rasterDpi)
                          ? `${values.rasterDpi} DPI`
                          : "-"}
                      </span>
                    </div>
                    <input
                      id="compress-raster-dpi"
                      type="range"
                      min={60}
                      max={220}
                      step={2}
                      value={
                        Number.isFinite(values.rasterDpi)
                          ? values.rasterDpi
                          : 120
                      }
                      onChange={(e) =>
                        setField("rasterDpi", Number(e.target.value))
                      }
                      className="w-full accent-indigo-500"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {RASTER_DPI_PRESETS.map((dpi) => (
                        <button
                          key={dpi}
                          type="button"
                          onClick={() => setField("rasterDpi", dpi)}
                          className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                            values.rasterDpi === dpi
                              ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600"
                          }`}
                        >
                          {dpi} DPI
                        </button>
                      ))}
                    </div>
                    {fieldErrors.rasterDpi && (
                      <p className="text-xs text-rose-400">
                        {fieldErrors.rasterDpi}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <label
                        htmlFor="compress-raster-quality"
                        className="font-medium text-slate-300"
                      >
                        Kualitas JPEG
                      </label>
                      <span className="font-semibold text-indigo-300">
                        {Number.isFinite(values.rasterQuality)
                          ? `${values.rasterQuality}%`
                          : "-"}
                      </span>
                    </div>
                    <input
                      id="compress-raster-quality"
                      type="range"
                      min={25}
                      max={95}
                      step={1}
                      value={
                        Number.isFinite(values.rasterQuality)
                          ? values.rasterQuality
                          : 68
                      }
                      onChange={(e) =>
                        setField("rasterQuality", Number(e.target.value))
                      }
                      className="w-full accent-indigo-500"
                    />
                    <p className="text-[11px] text-slate-400">
                      Semakin rendah persentase, semakin kecil ukuran file
                      (rekomendasi scan: 55%–75%).
                    </p>
                    {fieldErrors.rasterQuality && (
                      <p className="text-xs text-rose-400">
                        {fieldErrors.rasterQuality}
                      </p>
                    )}
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3 text-sm text-slate-200 hover:border-slate-700">
                  <input
                    type="checkbox"
                    checked={values.grayscale}
                    onChange={(e) => setField("grayscale", e.target.checked)}
                    className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-indigo-500 focus:ring-indigo-500"
                  />
                  <span>Ubah ke Grayscale (hemat tinta & ukuran maksimal)</span>
                </label>

                <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  <span>
                    Mode ini merender halaman menjadi gambar agar ukuran turun
                    drastis. Teks tidak lagi dapat diseleksi.
                  </span>
                </div>
              </div>
            )}

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-300">
                  {values.mode === "target"
                    ? "Target Maksimal Ukuran File"
                    : "Target & Cek Batas Ukuran Unggah"}
                </p>
                {hasValidTarget && (
                  <span className="text-xs text-slate-400">
                    Batas aktif:{" "}
                    <strong className="text-slate-200">{targetLabel}</strong>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {TARGET_SIZE_PRESETS_MB.map((preset) => {
                  const active = values.targetMb === preset.value;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => handleSelectTargetPreset(preset.value)}
                      title={preset.desc}
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                        active
                          ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                          : "border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="compress-custom-target-mb"
                    className="text-xs text-slate-400"
                  >
                    Kustom (MB):
                  </label>
                  <input
                    id="compress-custom-target-mb"
                    type="number"
                    min={0.1}
                    max={100}
                    step={0.1}
                    value={customTargetInput}
                    onChange={(e) => handleCustomTargetChange(e.target.value)}
                    className={`w-28 rounded-lg border bg-slate-950 px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 ${
                      fieldErrors.targetMb
                        ? "border-rose-500/70"
                        : "border-slate-700"
                    }`}
                  />
                </div>
                <span className="text-[11px] text-slate-500">
                  Rentang 0,1 – 100 MB (contoh: 0.5 untuk 500 KB, 1.5 untuk 1,5
                  MB)
                </span>
              </div>
              {fieldErrors.targetMb && (
                <p role="alert" className="text-xs text-rose-400">
                  {fieldErrors.targetMb}
                </p>
              )}
            </div>

            {values.mode === "target" && (
              <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <label className="flex cursor-pointer items-center gap-3 text-sm text-slate-200">
                  <input
                    type="checkbox"
                    checked={values.allowGrayscaleFallback}
                    onChange={(e) =>
                      setField("allowGrayscaleFallback", e.target.checked)
                    }
                    className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-indigo-500 focus:ring-indigo-500"
                  />
                  <span>
                    Izinkan fallback Grayscale jika warna masih kebesaran
                  </span>
                </label>

                <div className="flex items-start gap-2 rounded-xl border border-indigo-500/25 bg-indigo-500/10 px-3.5 py-2.5 text-xs text-indigo-200">
                  <Gauge className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" />
                  <span>
                    Mode Target Ukuran mencoba kompresi Lossless QPDF terlebih
                    dahulu agar teks tetap tajam. Jika masih melebihi target,
                    sistem menurunkan DPI dan kualitas JPEG secara bertahap
                    hingga ukuran masuk batas.
                  </span>
                </div>
              </div>
            )}

            {isProcessing && (
              <div className="space-y-1.5">
                <div className="flex justify-between gap-3 text-xs text-slate-300">
                  <span className="truncate">{statusLabel}</span>
                  <span className="shrink-0">{progress}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-indigo-500 transition-all"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={!isValid || isProcessing}
              onClick={handleCompress}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Mengompres...</span>
                </>
              ) : (
                <>
                  <FileArchive className="h-4 w-4" />
                  <span>Kompres PDF</span>
                </>
              )}
            </button>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          {outputBytes && (
            <div className="space-y-4">
              <div className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:grid-cols-3">
                <div>
                  <p className="text-xs text-slate-400">Ukuran Awal</p>
                  <p className="mt-0.5 text-base font-semibold text-slate-100">
                    {formatBytes(originalSize)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Ukuran Akhir</p>
                  <p className="mt-0.5 text-base font-semibold text-emerald-400">
                    {formatBytes(compressedSize)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Pengurangan</p>
                  <p className="mt-0.5 flex items-center gap-1 text-base font-semibold text-indigo-300">
                    <ArrowDownRight className="h-4 w-4" />
                    <span>
                      {reductionPct > 0
                        ? `${reductionPct}% lebih kecil`
                        : "0% (sudah optimal)"}
                    </span>
                  </p>
                </div>
              </div>

              {targetSummary && (
                <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-200">
                      Riwayat Pencarian Target Otomatis (
                      {formatTargetMbLabel(targetSummary.targetMb)})
                    </p>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        targetSummary.metTarget
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-amber-500/20 text-amber-300"
                      }`}
                    >
                      {targetSummary.usedBaseline
                        ? `Terpilih: ${targetSummary.baselineLabel}`
                        : targetSummary.appliedProfile
                          ? `Terpilih: ${targetSummary.appliedProfile.label}`
                          : "Hasil terkecil"}
                    </span>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    <div
                      className={`flex items-center justify-between rounded-lg border px-3 py-2 ${
                        targetSummary.usedBaseline
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-100"
                          : "border-slate-800 bg-slate-950/60 text-slate-300"
                      }`}
                    >
                      <span>{targetSummary.baselineLabel}</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono">
                          {formatBytes(targetSummary.baselineBytes)}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            targetSummary.usedBaseline
                              ? "bg-emerald-500/25 text-emerald-200"
                              : "bg-slate-800 text-slate-400"
                          }`}
                        >
                          {targetSummary.usedBaseline
                            ? targetSummary.metTarget
                              ? "Terpilih"
                              : "Terkecil"
                            : "Melebihi"}
                        </span>
                      </div>
                    </div>

                    {targetSummary.attempts.map((attempt) => {
                      const isWinner =
                        !targetSummary.usedBaseline &&
                        targetSummary.appliedProfile?.id === attempt.profile.id;
                      return (
                        <div
                          key={attempt.profile.id}
                          className={`flex items-center justify-between rounded-lg border px-3 py-2 ${
                            isWinner
                              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-100"
                              : "border-slate-800 bg-slate-950/60 text-slate-300"
                          }`}
                        >
                          <span>{attempt.profile.label}</span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono">
                              {formatBytes(attempt.byteLength)}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                isWinner
                                  ? "bg-emerald-500/25 text-emerald-200"
                                  : attempt.metTarget
                                    ? "bg-emerald-500/15 text-emerald-300"
                                    : "bg-slate-800 text-slate-400"
                              }`}
                            >
                              {isWinner
                                ? targetSummary.metTarget
                                  ? "Terpilih"
                                  : "Terkecil"
                                : "Melebihi"}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {compliance && (
                <div
                  className={`rounded-2xl border p-4 ${
                    compliance.passed
                      ? "border-emerald-500/30 bg-emerald-500/10"
                      : "border-amber-500/30 bg-amber-500/10"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      {compliance.passed ? (
                        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                      )}
                      <div>
                        <p
                          className={`text-sm font-semibold ${
                            compliance.passed
                              ? "text-emerald-200"
                              : "text-amber-200"
                          }`}
                        >
                          {compliance.passed
                            ? isLpsePreset
                              ? `Lolos Syarat Unggah LPSE <= ${targetMb} MB`
                              : `Lolos Target Ukuran <= ${targetLabel}`
                            : isLpsePreset
                              ? `Masih melebihi batas LPSE ${targetMb} MB — coba Mode Target Otomatis atau pecah di menu Pisah`
                              : `Masih melebihi target ${targetLabel} — coba Mode Target Otomatis atau pecah di menu Pisah`}
                        </p>
                        <p className="mt-1 text-xs text-slate-300">
                          Ukuran Hasil: {formatFileSizeMb(compressedSize)} vs
                          Batas Unggah: {targetLabel}
                        </p>
                      </div>
                    </div>

                    {!compliance.passed && (
                      <div className="flex flex-wrap items-center gap-2">
                        {values.mode !== "target" && (
                          <button
                            type="button"
                            onClick={() => setField("mode", "target")}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-400/40 bg-indigo-500/20 px-3 py-2 text-xs font-semibold text-indigo-100 transition-colors hover:bg-indigo-500/30"
                          >
                            <Target className="h-3.5 w-3.5" />
                            <span>Coba Mode Target Otomatis</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setActiveDocument({
                              name: sourceDoc.name,
                              buffer: new Uint8Array(outputBytes).slice()
                                .buffer,
                              lastTool: "/compress",
                            });
                            navigate("/split");
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/20 px-3 py-2 text-xs font-semibold text-amber-100 transition-colors hover:bg-amber-500/30"
                        >
                          <Scissors className="h-3.5 w-3.5" />
                          <span>Pecah di Menu Pisah</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <OutputRelayBar
                outputBytes={outputBytes}
                sourceName={sourceDoc.name}
                defaultSuffix="compressed"
                currentTool="/compress"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
