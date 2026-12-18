import { FileUp, Loader2, Ruler, Scissors } from "lucide-react";
import { PDFDocument } from "pdf-lib";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import { useZodForm } from "../hooks/useZodForm";
import { mmToPt, ptToMm } from "../lib/pdf-math";
import {
  bleedConfigSchema,
  buildBleedPdf,
  computeBleedGeometry,
  resolveMarkMarginMm,
} from "../lib/print-layout";

interface LoadedBleedDoc {
  name: string;
  buffer: ArrayBuffer;
  pageCount: number;
  firstPageSizePt: { width: number; height: number } | null;
}

const BLEED_PRESETS = [
  {
    id: "brochure",
    label: "3 mm Standar Brosur",
    hint: "Bleed 3 mm · Offset 3 mm · Garis 7 mm",
    bleedMm: 3,
    markOffsetMm: 3,
    markLengthMm: 7,
  },
  {
    id: "magazine",
    label: "5 mm Majalah / Poster",
    hint: "Bleed 5 mm · Offset 3 mm · Garis 8 mm",
    bleedMm: 5,
    markOffsetMm: 3,
    markLengthMm: 8,
  },
] as const;

function formatMm(mm: number): string {
  const rounded = Math.round(mm * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function BleedPage() {
  const [doc, setDoc] = useState<LoadedBleedDoc | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [output, setOutput] = useState<{
    bytes: Uint8Array;
    pageCount: number;
  } | null>(null);

  const form = useZodForm(bleedConfigSchema, {
    bleedMm: 3,
    markOffsetMm: 3,
    markLengthMm: 7,
    addCropMarks: true,
    addRegistrationMarks: true,
    addColorBars: false,
    bgFillHex: "#ffffff",
  });

  const dimensionPreview = useMemo(() => {
    if (!doc?.firstPageSizePt || !form.isValid) {
      return null;
    }
    const { width, height } = doc.firstPageSizePt;
    if (width <= 0 || height <= 0) {
      return null;
    }
    const bleedPt = mmToPt(form.values.bleedMm);
    const markMarginPt = mmToPt(resolveMarkMarginMm(form.values));
    const geo = computeBleedGeometry(width, height, bleedPt, markMarginPt);
    return {
      trimW: ptToMm(geo.trimW),
      trimH: ptToMm(geo.trimH),
      bleedW: ptToMm(geo.bleedW),
      bleedH: ptToMm(geo.bleedH),
      outW: ptToMm(geo.outW),
      outH: ptToMm(geo.outH),
    };
  }, [doc, form.isValid, form.values]);

  const loadFromBuffer = async (name: string, buffer: ArrayBuffer) => {
    setIsLoading(true);
    setErrorMsg(null);
    setOutput(null);
    try {
      const pdf = await PDFDocument.load(buffer);
      const pageCount = pdf.getPageCount();
      if (pageCount < 1) {
        throw new Error("Dokumen PDF tidak memiliki halaman.");
      }
      const firstSize = pdf.getPages()[0]?.getSize();
      setDoc({
        name,
        buffer,
        pageCount,
        firstPageSizePt: firstSize
          ? { width: firstSize.width, height: firstSize.height }
          : null,
      });
      toast.success(`"${name}" dimuat (${pageCount} halaman).`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memuat file PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleApplyBleed = async () => {
    if (!doc || !form.isValid) {
      return;
    }
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const result = await buildBleedPdf(doc.buffer, form.values);
      setOutput(result);
      toast.success(
        `Bleed & garis potong berhasil diterapkan pada ${result.pageCount} halaman.`,
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal menambahkan bleed dan garis potong.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsProcessing(false);
    }
  };

  const colorPickerValue = /^#[0-9a-fA-F]{6}$/.test(form.values.bgFillHex)
    ? form.values.bgFillHex
    : "#ffffff";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold text-slate-100">
          Bleed & Garis Potong Cetak
        </h2>
        <p className="text-sm text-slate-400">
          Tambahkan area bleed, garis potong sudut (crop marks), tanda
          registrasi, dan bar kalibrasi warna skala 1:1 untuk percetakan.
        </p>
      </div>

      {!doc ? (
        <PdfDropzone
          allowActiveDoc={true}
          sampleId="bleed-poster"
          onFilesSelected={async (files) => {
            const file = files[0];
            if (file) {
              await loadFromBuffer(file.name, await file.arrayBuffer());
            }
          }}
          onUseActiveDoc={(active) => {
            void loadFromBuffer(active.name, active.buffer);
          }}
        />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/80 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-100">
                {doc.name}
              </p>
              <p className="text-xs text-slate-400">
                {doc.pageCount} halaman
                {doc.firstPageSizePt
                  ? ` · Trim awal ${formatMm(ptToMm(doc.firstPageSizePt.width))} × ${formatMm(ptToMm(doc.firstPageSizePt.height))} mm`
                  : ""}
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

          <div className="space-y-5 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-300">
                Preset Cepat Bleed
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {BLEED_PRESETS.map((preset) => {
                  const active =
                    form.values.bleedMm === preset.bleedMm &&
                    form.values.markOffsetMm === preset.markOffsetMm &&
                    form.values.markLengthMm === preset.markLengthMm;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        form.setValues((prev) => ({
                          ...prev,
                          bleedMm: preset.bleedMm,
                          markOffsetMm: preset.markOffsetMm,
                          markLengthMm: preset.markLengthMm,
                        }));
                        setOutput(null);
                      }}
                      className={`rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                        active
                          ? "border-indigo-500 bg-indigo-500/15 text-indigo-200"
                          : "border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <span className="block text-xs font-semibold">
                        {preset.label}
                      </span>
                      <span className="block text-[11px] text-slate-400">
                        {preset.hint}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="bleed-mm"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Lebar Bleed (mm)
                </label>
                <input
                  id="bleed-mm"
                  type="number"
                  min={0}
                  max={20}
                  step={0.5}
                  value={
                    Number.isNaN(form.values.bleedMm) ? "" : form.values.bleedMm
                  }
                  onChange={(e) => {
                    const num =
                      e.target.value === ""
                        ? Number.NaN
                        : Number(e.target.value);
                    form.setField("bleedMm", num);
                    setOutput(null);
                  }}
                  aria-invalid={Boolean(form.fieldErrors.bleedMm)}
                  className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                    form.fieldErrors.bleedMm
                      ? "border-rose-500"
                      : "border-slate-700 focus:border-indigo-500"
                  }`}
                />
                {form.fieldErrors.bleedMm && (
                  <p role="alert" className="mt-1 text-xs text-rose-400">
                    {form.fieldErrors.bleedMm}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="bleed-mark-offset"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Offset Garis Potong (mm)
                </label>
                <input
                  id="bleed-mark-offset"
                  type="number"
                  min={1}
                  max={10}
                  step={0.5}
                  value={
                    Number.isNaN(form.values.markOffsetMm)
                      ? ""
                      : form.values.markOffsetMm
                  }
                  onChange={(e) => {
                    const num =
                      e.target.value === ""
                        ? Number.NaN
                        : Number(e.target.value);
                    form.setField("markOffsetMm", num);
                    setOutput(null);
                  }}
                  aria-invalid={Boolean(form.fieldErrors.markOffsetMm)}
                  className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                    form.fieldErrors.markOffsetMm
                      ? "border-rose-500"
                      : "border-slate-700 focus:border-indigo-500"
                  }`}
                />
                {form.fieldErrors.markOffsetMm && (
                  <p role="alert" className="mt-1 text-xs text-rose-400">
                    {form.fieldErrors.markOffsetMm}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="bleed-mark-length"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Panjang Garis Potong (mm)
                </label>
                <input
                  id="bleed-mark-length"
                  type="number"
                  min={3}
                  max={15}
                  step={0.5}
                  value={
                    Number.isNaN(form.values.markLengthMm)
                      ? ""
                      : form.values.markLengthMm
                  }
                  onChange={(e) => {
                    const num =
                      e.target.value === ""
                        ? Number.NaN
                        : Number(e.target.value);
                    form.setField("markLengthMm", num);
                    setOutput(null);
                  }}
                  aria-invalid={Boolean(form.fieldErrors.markLengthMm)}
                  className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                    form.fieldErrors.markLengthMm
                      ? "border-rose-500"
                      : "border-slate-700 focus:border-indigo-500"
                  }`}
                />
                {form.fieldErrors.markLengthMm && (
                  <p role="alert" className="mt-1 text-xs text-rose-400">
                    {form.fieldErrors.markLengthMm}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-300">
                Tanda Cetak (Prepress Marks)
              </span>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-sm text-slate-200 hover:border-slate-700">
                  <input
                    type="checkbox"
                    checked={form.values.addCropMarks}
                    onChange={(e) => {
                      form.setField("addCropMarks", e.target.checked);
                      setOutput(null);
                    }}
                    className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-indigo-500"
                  />
                  <span>Garis Potong Sudut (Crop Marks)</span>
                </label>

                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-sm text-slate-200 hover:border-slate-700">
                  <input
                    type="checkbox"
                    checked={form.values.addRegistrationMarks}
                    onChange={(e) => {
                      form.setField("addRegistrationMarks", e.target.checked);
                      setOutput(null);
                    }}
                    className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-indigo-500"
                  />
                  <span>Tanda Registrasi (Registration)</span>
                </label>

                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-sm text-slate-200 hover:border-slate-700">
                  <input
                    type="checkbox"
                    checked={form.values.addColorBars}
                    onChange={(e) => {
                      form.setField("addColorBars", e.target.checked);
                      setOutput(null);
                    }}
                    className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-indigo-500"
                  />
                  <span>Bar Kalibrasi Warna</span>
                </label>
              </div>
            </div>

            <div className="max-w-xs space-y-1">
              <label
                htmlFor="bleed-bg-hex"
                className="block text-xs font-medium text-slate-300"
              >
                Warna Latar Area Bleed
              </label>
              <div className="flex items-center gap-2.5">
                <input
                  type="color"
                  aria-label="Pilih warna latar bleed"
                  value={colorPickerValue}
                  onChange={(e) => {
                    form.setField("bgFillHex", e.target.value);
                    setOutput(null);
                  }}
                  className="h-10 w-12 shrink-0 cursor-pointer rounded-xl border border-slate-700 bg-slate-950 p-1"
                />
                <input
                  id="bleed-bg-hex"
                  type="text"
                  value={form.values.bgFillHex}
                  onChange={(e) => {
                    form.setField("bgFillHex", e.target.value);
                    setOutput(null);
                  }}
                  placeholder="#ffffff"
                  aria-invalid={Boolean(form.fieldErrors.bgFillHex)}
                  className={`w-full rounded-xl border bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 focus:outline-none ${
                    form.fieldErrors.bgFillHex
                      ? "border-rose-500"
                      : "border-slate-700 focus:border-indigo-500"
                  }`}
                />
              </div>
              {form.fieldErrors.bgFillHex && (
                <p role="alert" className="mt-1 text-xs text-rose-400">
                  {form.fieldErrors.bgFillHex}
                </p>
              )}
            </div>

            {dimensionPreview && (
              <div className="flex items-start gap-2.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-xs text-indigo-200">
                <Ruler className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-0.5">
                  <p className="font-semibold">
                    Ukuran Trim: {formatMm(dimensionPreview.trimW)} ×{" "}
                    {formatMm(dimensionPreview.trimH)} mm → Ukuran Cetak Akhir:{" "}
                    {formatMm(dimensionPreview.outW)} ×{" "}
                    {formatMm(dimensionPreview.outH)} mm
                  </p>
                  <p className="text-slate-300">
                    Area Bleed: {formatMm(dimensionPreview.bleedW)} ×{" "}
                    {formatMm(dimensionPreview.bleedH)} mm · Artwork tetap skala
                    1:1 di tengah TrimBox.
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleApplyBleed()}
              disabled={!form.isValid || isProcessing}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isProcessing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Scissors className="h-4 w-4" />
              )}
              <span>
                {isProcessing
                  ? "Memproses..."
                  : "Tambahkan Bleed & Garis Potong"}
              </span>
            </button>
          </div>
        </div>
      )}

      {isLoading && (
        <div className="flex items-center gap-2 text-sm text-indigo-300">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Memuat dokumen PDF...</span>
        </div>
      )}

      {errorMsg && (
        <p
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          {errorMsg}
        </p>
      )}

      {output && doc && (
        <OutputRelayBar
          outputBytes={output.bytes}
          sourceName={doc.name}
          defaultSuffix="bleed-crop"
          pageCount={output.pageCount}
          currentTool="/bleed"
        />
      )}
    </div>
  );
}
