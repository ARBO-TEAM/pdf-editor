import {
  AlertCircle,
  Columns2,
  FileUp,
  Loader2,
  Scissors,
  Smartphone,
  SlidersHorizontal,
} from "lucide-react";
import { PDFDocument } from "pdf-lib";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import {
  type ActiveDocument,
  useActiveDocument,
} from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import {
  buildJournalMobilePdf,
  computeJournalSliceRegions,
  DEFAULT_JOURNAL_MOBILE_CONFIG,
  estimateJournalMobilePages,
  JOURNAL_MOBILE_PRESETS,
  type JournalMobileConfig,
  journalMobileConfigSchema,
  type JournalSliceRegion,
  TARGET_DEVICE_WIDTH_PT,
} from "../lib/journal-mobile";

const DEVICE_OPTIONS = [
  {
    value: "phone",
    label: "Layar HP",
    widthLabel: `${TARGET_DEVICE_WIDTH_PT.phone} pt`,
  },
  {
    value: "ereader",
    label: "E-Reader",
    widthLabel: `${TARGET_DEVICE_WIDTH_PT.ereader} pt`,
  },
  {
    value: "tablet",
    label: "Tablet",
    widthLabel: `${TARGET_DEVICE_WIDTH_PT.tablet} pt`,
  },
] as const;

const COLUMN_OPTIONS = [
  { value: 2 as const, label: "2 Kolom" },
  { value: 3 as const, label: "3 Kolom" },
] as const;

const VERTICAL_SLICE_OPTIONS = [
  { value: 1 as const, label: "1 Potongan (Kolom Penuh)" },
  { value: 2 as const, label: "2 Potongan (Atas & Bawah)" },
] as const;

interface LoadedJournalDoc {
  name: string;
  buffer: ArrayBuffer;
  pageCount: number;
}

const SCHEMATIC_W = 140;
const SCHEMATIC_H = 198;

function clampSafeConfig(config: JournalMobileConfig): JournalMobileConfig {
  const parsed = journalMobileConfigSchema.safeParse(config);
  if (parsed.success) {
    return parsed.data;
  }
  return {
    columns: config.columns === 3 ? 3 : 2,
    firstPageHeaderPercent: Number.isFinite(config.firstPageHeaderPercent)
      ? Math.min(45, Math.max(0, config.firstPageHeaderPercent))
      : DEFAULT_JOURNAL_MOBILE_CONFIG.firstPageHeaderPercent,
    headerMarginPercent: Number.isFinite(config.headerMarginPercent)
      ? Math.min(15, Math.max(0, config.headerMarginPercent))
      : DEFAULT_JOURNAL_MOBILE_CONFIG.headerMarginPercent,
    footerMarginPercent: Number.isFinite(config.footerMarginPercent)
      ? Math.min(15, Math.max(0, config.footerMarginPercent))
      : DEFAULT_JOURNAL_MOBILE_CONFIG.footerMarginPercent,
    sideMarginPercent: Number.isFinite(config.sideMarginPercent)
      ? Math.min(12, Math.max(0, config.sideMarginPercent))
      : DEFAULT_JOURNAL_MOBILE_CONFIG.sideMarginPercent,
    gutterOverlapPercent: Number.isFinite(config.gutterOverlapPercent)
      ? Math.min(5, Math.max(0, config.gutterOverlapPercent))
      : DEFAULT_JOURNAL_MOBILE_CONFIG.gutterOverlapPercent,
    verticalSlicesPerColumn: config.verticalSlicesPerColumn === 1 ? 1 : 2,
    targetDevice:
      config.targetDevice === "ereader" || config.targetDevice === "tablet"
        ? config.targetDevice
        : "phone",
    paddingPt: Number.isFinite(config.paddingPt)
      ? Math.min(24, Math.max(4, config.paddingPt))
      : DEFAULT_JOURNAL_MOBILE_CONFIG.paddingPt,
  };
}

function SliceSchematicSvg({
  title,
  regions,
  startOrder,
}: {
  title: string;
  regions: JournalSliceRegion[];
  startOrder: number;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
      <p className="text-xs font-semibold text-slate-300">{title}</p>
      <svg
        viewBox={`0 0 ${SCHEMATIC_W} ${SCHEMATIC_H}`}
        className="h-48 w-auto rounded-lg border border-slate-700 bg-slate-900 shadow-sm"
        role="img"
        aria-label={`Skema pemotongan ${title}`}
      >
        <rect
          x={0}
          y={0}
          width={SCHEMATIC_W}
          height={SCHEMATIC_H}
          fill="var(--c-surface)"
        />
        {regions.map((region, idx) => {
          const x = region.left;
          const y = SCHEMATIC_H - region.top;
          const w = Math.max(2, region.right - region.left);
          const h = Math.max(2, region.top - region.bottom);
          const isHeader = region.kind === "header";
          const fill = isHeader
            ? "color-mix(in srgb, var(--c-ok-ink) 16%, transparent)"
            : "color-mix(in srgb, var(--c-accent) 16%, transparent)";
          const stroke = isHeader ? "var(--c-ok-ink)" : "var(--c-accent-ink)";
          const orderNum = startOrder + idx;
          const cx = x + w / 2;
          const cy = y + h / 2;

          return (
            <g key={`${region.label}-${idx}`}>
              <rect
                x={x + 0.75}
                y={y + 0.75}
                width={Math.max(1, w - 1.5)}
                height={Math.max(1, h - 1.5)}
                rx={3}
                fill={fill}
                stroke={stroke}
                strokeWidth={1.1}
                strokeDasharray={isHeader ? "3 2" : undefined}
              />
              <circle
                cx={cx}
                cy={cy - (h > 28 ? 5 : 0)}
                r={8.5}
                fill={stroke}
              />
              <text
                x={cx}
                y={cy - (h > 28 ? 5 : 0) + 3}
                textAnchor="middle"
                fontSize={8.5}
                fontWeight="700"
                fill="#ffffff"
              >
                {orderNum}
              </text>
              {h > 28 && (
                <text
                  x={cx}
                  y={cy + 11}
                  textAnchor="middle"
                  fontSize={6.5}
                  fontWeight="600"
                  fill="var(--c-ink)"
                >
                  {isHeader
                    ? "Judul & Abstrak"
                    : region.label.replace("Kolom ", "Kol ")}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <p className="text-[11px] text-slate-400">
        {regions.length} halaman mobile
      </p>
    </div>
  );
}

export function JournalMobilePage() {
  const { activeDoc, setActiveDocument } = useActiveDocument();
  const [doc, setDoc] = useState<LoadedJournalDoc | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [output, setOutput] = useState<{
    bytes: Uint8Array;
    sourcePages: number;
    outputPages: number;
  } | null>(null);

  const firstHeaderId = useId();
  const headerMarginId = useId();
  const footerMarginId = useId();
  const sideMarginId = useId();
  const overlapId = useId();
  const paddingId = useId();

  const { values, fieldErrors, isValid, setField, setValues } = useZodForm(
    journalMobileConfigSchema,
    DEFAULT_JOURNAL_MOBILE_CONFIG,
  );

  const activePresetId = useMemo(() => {
    const matched = JOURNAL_MOBILE_PRESETS.find(
      (preset) =>
        preset.config.columns === values.columns &&
        preset.config.firstPageHeaderPercent ===
          values.firstPageHeaderPercent &&
        preset.config.headerMarginPercent === values.headerMarginPercent &&
        preset.config.footerMarginPercent === values.footerMarginPercent &&
        preset.config.sideMarginPercent === values.sideMarginPercent &&
        preset.config.gutterOverlapPercent === values.gutterOverlapPercent &&
        preset.config.verticalSlicesPerColumn ===
          values.verticalSlicesPerColumn &&
        preset.config.paddingPt === values.paddingPt,
    );
    return matched?.id ?? null;
  }, [values]);

  const schematicData = useMemo(() => {
    const safe = clampSafeConfig(values);
    const page1Regions = computeJournalSliceRegions(
      SCHEMATIC_W,
      SCHEMATIC_H,
      0,
      safe,
    );
    const page2Regions = computeJournalSliceRegions(
      SCHEMATIC_W,
      SCHEMATIC_H,
      1,
      safe,
    );
    return { page1Regions, page2Regions, safe };
  }, [values]);

  const estimatedPages = useMemo(() => {
    if (!doc) {
      return null;
    }
    return estimateJournalMobilePages(doc.pageCount, schematicData.safe);
  }, [doc, schematicData.safe]);

  const loadFromBuffer = async (name: string, buffer: ArrayBuffer) => {
    setErrorMsg(null);
    setOutput(null);
    try {
      const pdf = await PDFDocument.load(buffer);
      const pageCount = pdf.getPageCount();
      setDoc({ name, buffer, pageCount });
      toast.success(`"${name}" berhasil dimuat (${pageCount} halaman).`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memuat file PDF.";
      setErrorMsg(message);
      toast.error(message);
    }
  };

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) {
      return;
    }
    const buffer = await file.arrayBuffer();
    setActiveDocument({ name: file.name, buffer, lastTool: "/jurnal-mobile" });
    await loadFromBuffer(file.name, buffer);
  };

  const handleUseActiveDoc = (active: ActiveDocument) => {
    void loadFromBuffer(active.name, active.buffer);
  };

  const handleNumberChange = (
    field:
      | "firstPageHeaderPercent"
      | "headerMarginPercent"
      | "footerMarginPercent"
      | "sideMarginPercent"
      | "gutterOverlapPercent"
      | "paddingPt",
    raw: string,
  ) => {
    const parsed = raw === "" ? Number.NaN : Number(raw);
    setField(field, parsed);
    setOutput(null);
  };

  const handleConvert = async () => {
    if (!doc || !isValid) {
      return;
    }
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const result = await buildJournalMobilePdf(doc.buffer, values);
      setOutput(result);
      toast.success(
        `Jurnal berhasil dikonversi: ${result.sourcePages} hal. menjadi ${result.outputPages} halaman layar HP.`,
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal mengonversi jurnal ke format layar HP.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Konverter Jurnal Dua Kolom ke Layar HP
        </h1>
        <p className="text-sm text-slate-400">
          Potong kolom jurnal akademik menjadi halaman satu kolom berbasis
          vektor agar teks, grafik, dan rumus matematika tetap tajam dibaca di
          ponsel tanpa cubit-zoom.
        </p>
      </header>

      {!doc ? (
        <PdfDropzone
          allowActiveDoc={Boolean(activeDoc)}
          onFilesSelected={handleFilesSelected}
          onUseActiveDoc={handleUseActiveDoc}
          sampleId="two-column-journal"
          sampleGuide="Coba langsung dengan jurnal dua kolom bawaan (lengkap dengan judul, abstrak, dan referensi)."
          label="Unggah PDF jurnal 2 atau 3 kolom"
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/80 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-100">
              {doc.name}
            </p>
            <p className="text-xs text-slate-400">
              {doc.pageCount} halaman sumber
              {estimatedPages !== null &&
                ` -> estimasi ${estimatedPages} halaman mobile`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setDoc(null);
              setOutput(null);
              setErrorMsg(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Ganti PDF</span>
          </button>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="space-y-5 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 uppercase">
            <Columns2 className="h-4 w-4 text-indigo-400" />
            <span>Preset Tata Letak Jurnal</span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {JOURNAL_MOBILE_PRESETS.map((preset) => {
              const active = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setValues((prev) => ({
                      ...preset.config,
                      targetDevice: prev.targetDevice,
                    }));
                    setOutput(null);
                  }}
                  className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                    active
                      ? "border-indigo-500 bg-indigo-500/15 text-indigo-200"
                      : "border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <p className="text-xs font-semibold">{preset.label}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {preset.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 border-t border-slate-800 pt-4 lg:grid-cols-5">
          <div className="space-y-4 lg:col-span-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 uppercase">
              <SlidersHorizontal className="h-4 w-4 text-indigo-400" />
              <span>Pengaturan Kolom & Perangkat</span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-300">
                  Jumlah Kolom Jurnal
                </span>
                <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
                  {COLUMN_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setField("columns", opt.value);
                        setOutput(null);
                      }}
                      className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
                        values.columns === opt.value
                          ? "bg-indigo-500 text-white"
                          : "text-slate-300 hover:bg-slate-800"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-300">
                  Potongan Vertikal per Kolom
                </span>
                <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
                  {VERTICAL_SLICE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setField("verticalSlicesPerColumn", opt.value);
                        setOutput(null);
                      }}
                      className={`rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${
                        values.verticalSlicesPerColumn === opt.value
                          ? "bg-indigo-500 text-white"
                          : "text-slate-300 hover:bg-slate-800"
                      }`}
                    >
                      {opt.value === 1 ? "1 Penuh" : "2 (Atas/Bawah)"}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                <Smartphone className="h-3.5 w-3.5 text-indigo-400" />
                <span>Target Lebar Layar Output</span>
              </span>
              <div className="grid grid-cols-3 gap-2">
                {DEVICE_OPTIONS.map((dev) => {
                  const active = values.targetDevice === dev.value;
                  return (
                    <button
                      key={dev.value}
                      type="button"
                      onClick={() => {
                        setField("targetDevice", dev.value);
                        setOutput(null);
                      }}
                      className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                        active
                          ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                          : "border-slate-700 bg-slate-800/70 text-slate-300 hover:border-slate-600"
                      }`}
                    >
                      <p className="text-xs font-semibold">{dev.label}</p>
                      <p className="text-[11px] text-slate-400">
                        {dev.widthLabel}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor={firstHeaderId}
                  className="text-xs font-medium text-slate-300"
                >
                  Area Judul & Abstrak Lebar Penuh (Halaman 1)
                </label>
                <span className="font-mono text-xs font-semibold text-indigo-300">
                  {Number.isNaN(values.firstPageHeaderPercent)
                    ? "0"
                    : values.firstPageHeaderPercent}
                  %
                </span>
              </div>
              <input
                id={firstHeaderId}
                type="range"
                min={0}
                max={45}
                step={1}
                value={
                  Number.isNaN(values.firstPageHeaderPercent)
                    ? 0
                    : values.firstPageHeaderPercent
                }
                onChange={(e) =>
                  handleNumberChange("firstPageHeaderPercent", e.target.value)
                }
                className="w-full accent-indigo-500"
              />
              <p className="text-[11px] text-slate-400">
                Setel ke 0% jika halaman pertama langsung terbagi menjadi kolom
                tanpa blok judul lebar.
              </p>
              {fieldErrors.firstPageHeaderPercent && (
                <p role="alert" className="text-xs text-rose-400">
                  {fieldErrors.firstPageHeaderPercent}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {(
                [
                  {
                    id: headerMarginId,
                    field: "headerMarginPercent",
                    label: "Potong Header (%)",
                    min: 0,
                    max: 15,
                    step: 0.5,
                  },
                  {
                    id: footerMarginId,
                    field: "footerMarginPercent",
                    label: "Potong Footer (%)",
                    min: 0,
                    max: 15,
                    step: 0.5,
                  },
                  {
                    id: sideMarginId,
                    field: "sideMarginPercent",
                    label: "Margin Samping (%)",
                    min: 0,
                    max: 12,
                    step: 0.5,
                  },
                  {
                    id: overlapId,
                    field: "gutterOverlapPercent",
                    label: "Overlap Kolom (%)",
                    min: 0,
                    max: 5,
                    step: 0.5,
                  },
                  {
                    id: paddingId,
                    field: "paddingPt",
                    label: "Padding Layar (pt)",
                    min: 4,
                    max: 24,
                    step: 1,
                  },
                ] as const
              ).map(({ id, field, label, min, max, step }) => (
                <div key={field} className="space-y-1">
                  <label
                    htmlFor={id}
                    className="block text-xs font-medium text-slate-300"
                  >
                    {label}
                  </label>
                  <input
                    id={id}
                    type="number"
                    min={min}
                    max={max}
                    step={step}
                    value={Number.isNaN(values[field]) ? "" : values[field]}
                    onChange={(e) => handleNumberChange(field, e.target.value)}
                    aria-invalid={Boolean(fieldErrors[field])}
                    className={`w-full rounded-xl border bg-slate-950 px-3 py-1.5 text-sm text-slate-100 focus:outline-none ${
                      fieldErrors[field]
                        ? "border-rose-500"
                        : "border-slate-700 focus:border-indigo-500"
                    }`}
                  />
                  {fieldErrors[field] && (
                    <p role="alert" className="text-xs text-rose-400">
                      {fieldErrors[field]}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3 lg:col-span-2">
            <p className="text-xs font-semibold text-slate-300 uppercase">
              Skema Urutan Baca (Live)
            </p>
            <div className="grid grid-cols-2 gap-3">
              <SliceSchematicSvg
                title="Halaman 1"
                regions={schematicData.page1Regions}
                startOrder={1}
              />
              <SliceSchematicSvg
                title="Halaman 2+"
                regions={schematicData.page2Regions}
                startOrder={1}
              />
            </div>
            <p className="text-[11px] leading-relaxed text-slate-400">
              Urutan angka menunjukkan urutan halaman hasil di HP. Potongan
              mempertahankan vektor asli PDF (bukan gambar raster).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-4">
          <button
            type="button"
            onClick={() => void handleConvert()}
            disabled={!doc || !isValid || isProcessing}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
          >
            {isProcessing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Scissors className="h-4 w-4" />
            )}
            <span>
              {isProcessing
                ? "Memotong Kolom Jurnal..."
                : "Konversi ke PDF Layar HP"}
            </span>
          </button>
          {output && (
            <span className="text-xs font-medium text-emerald-400">
              Selesai: {output.sourcePages} halaman jurnal menjadi{" "}
              {output.outputPages} halaman mobile.
            </span>
          )}
        </div>
      </div>

      {output && doc && (
        <OutputRelayBar
          outputBytes={output.bytes}
          sourceName={doc.name}
          defaultSuffix="mobile"
          pageCount={output.outputPages}
          currentTool="/jurnal-mobile"
        />
      )}
    </div>
  );
}
