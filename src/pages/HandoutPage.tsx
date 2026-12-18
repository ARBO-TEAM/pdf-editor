import {
  AlertCircle,
  BookMarked,
  Check,
  FileUp,
  LayoutList,
  Loader2,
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
  buildHandoutPdf,
  type HandoutConfig,
  handoutConfigSchema,
} from "../lib/academic-layout";

const SLIDE_COUNTS = [2, 3, 4] as const;

const LAYOUT_STYLES = [
  {
    value: "side-notes",
    label: "Catatan Samping",
    description: "Slide di kiri dan baris catatan sejajar di kanan.",
  },
  {
    value: "cornell",
    label: "Gaya Cornell",
    description: "Kolom kata kunci, catatan bergaris, dan ringkasan bawah.",
  },
] as const;

const DEFAULT_CONFIG: HandoutConfig = {
  slidesPerPage: 3,
  layoutStyle: "side-notes",
  headerTitle: "",
  courseDate: "",
  lineSpacingMm: 8,
  showSlideNumber: true,
};

interface LoadedHandoutDoc {
  name: string;
  buffer: ArrayBuffer;
  slideCount: number;
}

export function HandoutPage() {
  const { activeDoc, setActiveDocument } = useActiveDocument();
  const [doc, setDoc] = useState<LoadedHandoutDoc | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [output, setOutput] = useState<{
    bytes: Uint8Array;
    outputPages: number;
    slideCount: number;
  } | null>(null);

  const headerTitleId = useId();
  const courseDateId = useId();
  const lineSpacingId = useId();
  const showSlideNumberId = useId();

  const { values, fieldErrors, isValid, setField } = useZodForm(
    handoutConfigSchema,
    DEFAULT_CONFIG,
  );

  const sheetPreview = useMemo(() => {
    const slides = doc ? doc.slideCount : 12;
    const sheets = Math.ceil(slides / values.slidesPerPage);
    return {
      isExample: !doc,
      slides,
      sheets,
    };
  }, [doc, values.slidesPerPage]);

  const loadFromBuffer = async (name: string, buffer: ArrayBuffer) => {
    setErrorMsg(null);
    setOutput(null);
    try {
      const pdf = await PDFDocument.load(buffer);
      const slideCount = pdf.getPageCount();
      setDoc({ name, buffer, slideCount });
      if (!values.headerTitle.trim()) {
        const cleaned = name.replace(/\.pdf$/i, "").slice(0, 100);
        setField("headerTitle", cleaned);
      }
      toast.success(`"${name}" berhasil dimuat (${slideCount} slide).`);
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
    setActiveDocument({ name: file.name, buffer, lastTool: "/handout" });
    await loadFromBuffer(file.name, buffer);
  };

  const handleUseActiveDoc = (active: ActiveDocument) => {
    void loadFromBuffer(active.name, active.buffer);
  };

  const handleApply = async () => {
    if (!doc || !isValid) {
      return;
    }
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const result = await buildHandoutPdf(doc.buffer, values);
      setOutput(result);
      toast.success(
        `Lembar catatan selesai dibuat: ${result.slideCount} slide menjadi ${result.outputPages} halaman A4.`,
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal membuat lembar catatan PDF.";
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
          Slide Kuliah ke Lembar Catatan
        </h1>
        <p className="text-sm text-slate-400">
          Susun slide presentasi PDF ke lembar A4 dengan baris catatan samping
          atau tata letak Cornell siap cetak.
        </p>
      </header>

      {!doc ? (
        <PdfDropzone
          allowActiveDoc={Boolean(activeDoc)}
          onFilesSelected={handleFilesSelected}
          onUseActiveDoc={handleUseActiveDoc}
          label="Unggah PDF slide kuliah atau materi presentasi"
          sampleId="handout-slides"
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/80 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-100">
              {doc.name}
            </p>
            <p className="text-xs text-slate-400">{doc.slideCount} slide</p>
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

      <div className="grid gap-6 md:grid-cols-[1.25fr_0.75fr]">
        <section className="space-y-5 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-300 uppercase">
              Slide per Halaman A4
            </span>
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-800 bg-slate-950 p-1">
              {SLIDE_COUNTS.map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => {
                    setField("slidesPerPage", count);
                    setOutput(null);
                  }}
                  className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                    values.slidesPerPage === count
                      ? "bg-indigo-500 text-white"
                      : "text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  {count} Slide
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-300 uppercase">
              Gaya Tata Letak Catatan
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {LAYOUT_STYLES.map((style) => {
                const active = values.layoutStyle === style.value;
                return (
                  <button
                    key={style.value}
                    type="button"
                    onClick={() => {
                      setField("layoutStyle", style.value);
                      setOutput(null);
                    }}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      active
                        ? "border-indigo-500 bg-indigo-500/15 text-indigo-200"
                        : "border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                    }`}
                  >
                    <p className="text-xs font-semibold">{style.label}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {style.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor={headerTitleId}
                className="block text-xs font-medium text-slate-300"
              >
                Mata Kuliah / Judul
              </label>
              <input
                id={headerTitleId}
                type="text"
                maxLength={100}
                placeholder="Misal: Struktur Data - Pertemuan 4"
                value={values.headerTitle}
                onChange={(e) => {
                  setField("headerTitle", e.target.value);
                  setOutput(null);
                }}
                aria-invalid={Boolean(fieldErrors.headerTitle)}
                className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none ${
                  fieldErrors.headerTitle
                    ? "border-rose-500"
                    : "border-slate-700 focus:border-indigo-500"
                }`}
              />
              {fieldErrors.headerTitle && (
                <p role="alert" className="text-xs text-rose-400">
                  {fieldErrors.headerTitle}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <label
                htmlFor={courseDateId}
                className="block text-xs font-medium text-slate-300"
              >
                Tanggal / Pertemuan
              </label>
              <input
                id={courseDateId}
                type="text"
                maxLength={40}
                placeholder="Misal: 18 Des 2026"
                value={values.courseDate}
                onChange={(e) => {
                  setField("courseDate", e.target.value);
                  setOutput(null);
                }}
                aria-invalid={Boolean(fieldErrors.courseDate)}
                className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none ${
                  fieldErrors.courseDate
                    ? "border-rose-500"
                    : "border-slate-700 focus:border-indigo-500"
                }`}
              />
              {fieldErrors.courseDate && (
                <p role="alert" className="text-xs text-rose-400">
                  {fieldErrors.courseDate}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor={lineSpacingId}
                className="font-medium text-slate-300"
              >
                Jarak Baris Catatan
              </label>
              <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono font-semibold text-indigo-200">
                {values.lineSpacingMm} mm
              </span>
            </div>
            <input
              id={lineSpacingId}
              type="range"
              min={5}
              max={14}
              step={1}
              value={values.lineSpacingMm}
              onChange={(e) => {
                setField("lineSpacingMm", Number(e.target.value));
                setOutput(null);
              }}
              className="w-full accent-indigo-500"
            />
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>5 mm (rapat)</span>
              <span>8 mm (standar)</span>
              <span>14 mm (lega)</span>
            </div>
          </div>

          <label
            htmlFor={showSlideNumberId}
            className="flex items-center gap-2.5 text-sm text-slate-200"
          >
            <input
              id={showSlideNumberId}
              type="checkbox"
              checked={values.showSlideNumber}
              onChange={(e) => {
                setField("showSlideNumber", e.target.checked);
                setOutput(null);
              }}
              className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
            />
            <span>Tampilkan label nomor slide di setiap kotak</span>
          </label>

          <button
            type="button"
            onClick={() => void handleApply()}
            disabled={!doc || !isValid || isProcessing}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isProcessing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Check className="h-4 w-4" />
            )}
            <span>
              {isProcessing
                ? "Menyusun Lembar Catatan..."
                : "Buat Lembar Catatan PDF"}
            </span>
          </button>
        </section>

        <section className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 uppercase">
              <LayoutList className="h-4 w-4 text-indigo-400" />
              <span>Pratinjau Lembar A4</span>
            </div>

            <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-center">
              <p className="text-sm font-semibold text-indigo-200">
                {sheetPreview.slides} slide → {sheetPreview.sheets} halaman A4
                catatan
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {sheetPreview.isExample
                  ? "Simulasi contoh (unggah PDF untuk hitungan aktual)"
                  : `${values.slidesPerPage} slide/halaman · ${values.layoutStyle === "cornell" ? "Gaya Cornell" : "Catatan Samping"}`}
              </p>
            </div>

            <div className="mx-auto flex aspect-[210/297] w-full max-w-[200px] flex-col gap-1.5 rounded-lg border border-slate-700 bg-slate-950 p-2.5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-1">
                <span className="h-1.5 w-16 rounded-full bg-slate-600" />
                <span className="h-1 w-8 rounded-full bg-slate-700" />
              </div>

              <div className="flex flex-1 flex-col gap-1.5">
                {Array.from({ length: values.slidesPerPage }, (_, idx) => (
                  <div key={idx} className="grid flex-1 grid-cols-2 gap-1.5">
                    <div className="flex flex-col justify-between rounded border border-slate-700 bg-slate-900/80 p-1">
                      <span className="h-1 w-8 rounded-full bg-indigo-400/50" />
                      {values.showSlideNumber && (
                        <span className="text-[7px] text-slate-500">
                          Slide {idx + 1}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col justify-evenly rounded border border-slate-800/90 px-1 py-0.5">
                      {Array.from({ length: 4 }, (_, lineIdx) => (
                        <span
                          key={lineIdx}
                          className="h-px w-full bg-slate-700/80"
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {values.layoutStyle === "cornell" && (
                <div className="space-y-1 rounded border border-indigo-500/40 bg-indigo-500/5 p-1.5">
                  <span className="block text-[7px] font-medium text-indigo-300">
                    Ringkasan
                  </span>
                  <span className="block h-px w-full bg-slate-700" />
                  <span className="block h-px w-full bg-slate-700" />
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
            <BookMarked className="h-4 w-4 shrink-0 text-slate-500" />
            <span>
              {doc
                ? `Siap dicetak A4 portrait (${values.lineSpacingMm} mm antar baris).`
                : "Unggah slide PDF untuk mulai menyusun catatan."}
            </span>
          </div>
        </section>
      </div>

      {output && doc && (
        <OutputRelayBar
          outputBytes={output.bytes}
          sourceName={doc.name}
          defaultSuffix="catatan-kuliah"
          pageCount={output.outputPages}
          currentTool="/handout"
        />
      )}
    </div>
  );
}
