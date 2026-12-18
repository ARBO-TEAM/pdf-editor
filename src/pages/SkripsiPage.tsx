import {
  AlertCircle,
  BookOpen,
  Check,
  FileUp,
  Loader2,
  Ruler,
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
  buildSkripsiPdf,
  resolveSkripsiPageLabel,
  SKRIPSI_MARGIN_PRESETS,
  type SkripsiConfig,
  skripsiConfigSchema,
} from "../lib/academic-layout";

const PAPER_OPTIONS = [
  { value: "A4", label: "A4 (210 × 297 mm)" },
  { value: "B5", label: "B5 (176 × 250 mm)" },
] as const;

const ROMAN_POSITIONS = [
  { value: "bottom-center", label: "Bawah Tengah" },
  { value: "bottom-right", label: "Bawah Kanan" },
] as const;

const ARABIC_POSITIONS = [
  { value: "top-right", label: "Atas Kanan" },
  { value: "bottom-center", label: "Bawah Tengah" },
  { value: "bottom-right", label: "Bawah Kanan" },
] as const;

const DEFAULT_CONFIG: SkripsiConfig = {
  paperPreset: "A4",
  topCm: 4,
  leftCm: 4,
  bottomCm: 3,
  rightCm: 3,
  skipCoverPage: true,
  romanStartPage: 1,
  bab1StartPage: 4,
  romanPosition: "bottom-center",
  arabicPosition: "top-right",
  fontSize: 11,
  drawMarginGuide: false,
};

interface LoadedSkripsiDoc {
  name: string;
  buffer: ArrayBuffer;
  pageCount: number;
}

export function SkripsiPage() {
  const { activeDoc, setActiveDocument } = useActiveDocument();
  const [doc, setDoc] = useState<LoadedSkripsiDoc | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [output, setOutput] = useState<{
    bytes: Uint8Array;
    pageCount: number;
  } | null>(null);

  const topId = useId();
  const leftId = useId();
  const bottomId = useId();
  const rightId = useId();
  const skipCoverId = useId();
  const romanStartId = useId();
  const bab1StartId = useId();
  const fontSizeId = useId();
  const marginGuideId = useId();

  const { values, fieldErrors, isValid, setField, setValues } = useZodForm(
    skripsiConfigSchema,
    DEFAULT_CONFIG,
  );

  const activePresetId = useMemo(() => {
    const matched = SKRIPSI_MARGIN_PRESETS.find(
      (preset) =>
        preset.topCm === values.topCm &&
        preset.leftCm === values.leftCm &&
        preset.bottomCm === values.bottomCm &&
        preset.rightCm === values.rightCm,
    );
    return matched?.id ?? null;
  }, [values.topCm, values.leftCm, values.bottomCm, values.rightCm]);

  const previewPills = useMemo(() => {
    const count = doc ? Math.min(8, Math.max(1, doc.pageCount)) : 8;
    const romanStart = Number.isInteger(values.romanStartPage)
      ? Math.max(1, values.romanStartPage)
      : 1;
    const bab1Start = Number.isInteger(values.bab1StartPage)
      ? Math.max(1, values.bab1StartPage)
      : 4;

    return Array.from({ length: count }, (_, idx) => {
      const pageNumber = idx + 1;
      const resolved = resolveSkripsiPageLabel(pageNumber, {
        skipCoverPage: values.skipCoverPage,
        romanStartPage: romanStart,
        bab1StartPage: bab1Start,
      });

      let displayValue: string;
      if (resolved.section === "skip") {
        displayValue =
          pageNumber === 1 && values.skipCoverPage
            ? "Sampul (kosong)"
            : "Kosong";
      } else {
        displayValue = resolved.text;
      }

      return {
        pageNumber,
        section: resolved.section,
        displayValue,
      };
    });
  }, [doc, values.skipCoverPage, values.romanStartPage, values.bab1StartPage]);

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
    setActiveDocument({ name: file.name, buffer, lastTool: "/skripsi" });
    await loadFromBuffer(file.name, buffer);
  };

  const handleUseActiveDoc = (active: ActiveDocument) => {
    void loadFromBuffer(active.name, active.buffer);
  };

  const handleNumberChange = (
    field:
      | "topCm"
      | "leftCm"
      | "bottomCm"
      | "rightCm"
      | "romanStartPage"
      | "bab1StartPage"
      | "fontSize",
    raw: string,
  ) => {
    const parsed = raw === "" ? Number.NaN : Number(raw);
    setField(field, parsed);
    setOutput(null);
  };

  const handleApply = async () => {
    if (!doc || !isValid) {
      return;
    }
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const result = await buildSkripsiPdf(doc.buffer, values);
      setOutput(result);
      toast.success(
        `Format skripsi berhasil diterapkan ke ${result.pageCount} halaman.`,
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal menerapkan format skripsi.";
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
          Pengatur Margin & Nomor Skripsi
        </h1>
        <p className="text-sm text-slate-400">
          Sesuaikan margin standar 4-4-3-3 cm di kertas A4/B5 dengan penomoran
          Romawi untuk halaman awal dan Arab mulai Bab 1.
        </p>
      </header>

      {!doc ? (
        <PdfDropzone
          allowActiveDoc={Boolean(activeDoc)}
          onFilesSelected={handleFilesSelected}
          onUseActiveDoc={handleUseActiveDoc}
          label="Unggah naskah PDF skripsi atau makalah"
          sampleId="skripsi-draft"
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/80 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-100">
              {doc.name}
            </p>
            <p className="text-xs text-slate-400">{doc.pageCount} halaman</p>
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
            <Ruler className="h-4 w-4 text-indigo-400" />
            <span>Preset Margin & Ukuran Kertas</span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {SKRIPSI_MARGIN_PRESETS.map((preset) => {
              const active = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setValues((prev) => ({
                      ...prev,
                      topCm: preset.topCm,
                      leftCm: preset.leftCm,
                      bottomCm: preset.bottomCm,
                      rightCm: preset.rightCm,
                    }));
                    setOutput(null);
                  }}
                  className={`rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors ${
                    active
                      ? "border-indigo-500 bg-indigo-500/15 text-indigo-200"
                      : "border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            {PAPER_OPTIONS.map((paper) => {
              const active = values.paperPreset === paper.value;
              return (
                <button
                  key={paper.value}
                  type="button"
                  onClick={() => {
                    setField("paperPreset", paper.value);
                    setOutput(null);
                  }}
                  className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                    active
                      ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                      : "border-slate-700 bg-slate-800/70 text-slate-300 hover:border-slate-600"
                  }`}
                >
                  {paper.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {(
            [
              { id: topId, field: "topCm", label: "Margin Atas (cm)" },
              { id: leftId, field: "leftCm", label: "Margin Kiri (cm)" },
              { id: bottomId, field: "bottomCm", label: "Margin Bawah (cm)" },
              { id: rightId, field: "rightCm", label: "Margin Kanan (cm)" },
            ] as const
          ).map(({ id, field, label }) => (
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
                min={0.5}
                max={8}
                step={0.5}
                value={Number.isNaN(values[field]) ? "" : values[field]}
                onChange={(e) => handleNumberChange(field, e.target.value)}
                aria-invalid={Boolean(fieldErrors[field])}
                className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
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

        <div className="space-y-4 border-t border-slate-800 pt-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 uppercase">
            <BookOpen className="h-4 w-4 text-indigo-400" />
            <span>Penomoran Halaman Romawi & Arab</span>
          </div>

          <label
            htmlFor={skipCoverId}
            className="flex items-center gap-2.5 text-sm text-slate-200"
          >
            <input
              id={skipCoverId}
              type="checkbox"
              checked={values.skipCoverPage}
              onChange={(e) => {
                setField("skipCoverPage", e.target.checked);
                setOutput(null);
              }}
              className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
            />
            <span>Lewati penomoran halaman sampul (Hal 1)</span>
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1">
              <label
                htmlFor={romanStartId}
                className="block text-xs font-medium text-slate-300"
              >
                Hitung Romawi mulai halaman ke-
              </label>
              <input
                id={romanStartId}
                type="number"
                min={1}
                max={500}
                step={1}
                value={
                  Number.isNaN(values.romanStartPage)
                    ? ""
                    : values.romanStartPage
                }
                onChange={(e) =>
                  handleNumberChange("romanStartPage", e.target.value)
                }
                aria-invalid={Boolean(fieldErrors.romanStartPage)}
                className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                  fieldErrors.romanStartPage
                    ? "border-rose-500"
                    : "border-slate-700 focus:border-indigo-500"
                }`}
              />
              <p className="text-[11px] leading-relaxed text-slate-400">
                Isi 1 bila sampul tetap dihitung sebagai{" "}
                <span className="font-mono text-slate-200">i</span> (Hal 2 jadi{" "}
                <span className="font-mono text-slate-200">ii</span>), atau isi
                2 bila Hal 2 mulai dari{" "}
                <span className="font-mono text-slate-200">i</span>.
              </p>
              {fieldErrors.romanStartPage && (
                <p role="alert" className="text-xs text-rose-400">
                  {fieldErrors.romanStartPage}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <label
                htmlFor={bab1StartId}
                className="block text-xs font-medium text-slate-300"
              >
                Mulai Bab 1 di halaman ke-
              </label>
              <input
                id={bab1StartId}
                type="number"
                min={1}
                max={500}
                step={1}
                value={
                  Number.isNaN(values.bab1StartPage) ? "" : values.bab1StartPage
                }
                onChange={(e) =>
                  handleNumberChange("bab1StartPage", e.target.value)
                }
                aria-invalid={Boolean(fieldErrors.bab1StartPage)}
                className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                  fieldErrors.bab1StartPage
                    ? "border-rose-500"
                    : "border-slate-700 focus:border-indigo-500"
                }`}
              />
              <p className="text-[11px] leading-relaxed text-slate-400">
                Nomor otomatis direset ke angka Arab{" "}
                <span className="font-mono text-slate-200">1</span> di halaman
                ini.
              </p>
              {fieldErrors.bab1StartPage && (
                <p role="alert" className="text-xs text-rose-400">
                  {fieldErrors.bab1StartPage}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <label
                htmlFor={fontSizeId}
                className="block text-xs font-medium text-slate-300"
              >
                Ukuran Font (pt)
              </label>
              <input
                id={fontSizeId}
                type="number"
                min={8}
                max={18}
                step={1}
                value={Number.isNaN(values.fontSize) ? "" : values.fontSize}
                onChange={(e) => handleNumberChange("fontSize", e.target.value)}
                aria-invalid={Boolean(fieldErrors.fontSize)}
                className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                  fieldErrors.fontSize
                    ? "border-rose-500"
                    : "border-slate-700 focus:border-indigo-500"
                }`}
              />
              <p className="text-[11px] leading-relaxed text-slate-400">
                Menggunakan Times New Roman (standar 10–12 pt).
              </p>
              {fieldErrors.fontSize && (
                <p role="alert" className="text-xs text-rose-400">
                  {fieldErrors.fontSize}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-300">
                Posisi Nomor Romawi (Halaman Awal)
              </span>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
                {ROMAN_POSITIONS.map((pos) => (
                  <button
                    key={pos.value}
                    type="button"
                    onClick={() => {
                      setField("romanPosition", pos.value);
                      setOutput(null);
                    }}
                    className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
                      values.romanPosition === pos.value
                        ? "bg-indigo-500 text-white"
                        : "text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-300">
                Posisi Nomor Arab (Bab 1 dst.)
              </span>
              <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
                {ARABIC_POSITIONS.map((pos) => (
                  <button
                    key={pos.value}
                    type="button"
                    onClick={() => {
                      setField("arabicPosition", pos.value);
                      setOutput(null);
                    }}
                    className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
                      values.arabicPosition === pos.value
                        ? "bg-indigo-500 text-white"
                        : "text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label
            htmlFor={marginGuideId}
            className="flex items-center gap-2.5 text-sm text-slate-200"
          >
            <input
              id={marginGuideId}
              type="checkbox"
              checked={values.drawMarginGuide}
              onChange={(e) => {
                setField("drawMarginGuide", e.target.checked);
                setOutput(null);
              }}
              className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
            />
            <span>
              Tampilkan garis bantu margin (bingkai putus-putus verifikasi
              cetak)
            </span>
          </label>
        </div>

        <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
          <p className="text-xs font-semibold text-slate-300 uppercase">
            Pratinjau Penomoran ({previewPills.length} Halaman Pertama)
          </p>
          <div className="flex flex-wrap gap-2">
            {previewPills.map((pill) => {
              const badgeTone =
                pill.section === "skip"
                  ? "border-slate-700 bg-slate-900 text-slate-400"
                  : pill.section === "roman"
                    ? "border-indigo-500/40 bg-indigo-500/15 text-indigo-200"
                    : "border-emerald-500/40 bg-emerald-500/15 text-emerald-300";
              return (
                <span
                  key={pill.pageNumber}
                  className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium ${badgeTone}`}
                >
                  <span>Hal {pill.pageNumber}:</span>
                  <span className="font-semibold">{pill.displayValue}</span>
                </span>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleApply()}
          disabled={!doc || !isValid || isProcessing}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
        >
          {isProcessing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Check className="h-4 w-4" />
          )}
          <span>
            {isProcessing ? "Memproses Skripsi..." : "Terapkan Format Skripsi"}
          </span>
        </button>
      </div>

      {output && doc && (
        <OutputRelayBar
          outputBytes={output.bytes}
          sourceName={doc.name}
          defaultSuffix="skripsi"
          pageCount={output.pageCount}
          currentTool="/skripsi"
        />
      )}
    </div>
  );
}
