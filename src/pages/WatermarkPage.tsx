import { AlertCircle, Check, Loader2, Stamp } from "lucide-react";
import { useId, useState } from "react";
import { degrees, PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import {
  type ActiveDocument,
  useActiveDocument,
} from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import { watermarkSchema } from "../lib/schemas";

function hexToRgb01(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace("#", "");
  const r = Number.parseInt(clean.slice(0, 2), 16) || 0;
  const g = Number.parseInt(clean.slice(2, 4), 16) || 0;
  const b = Number.parseInt(clean.slice(4, 6), 16) || 0;
  return { r: r / 255, g: g / 255, b: b / 255 };
}

const WATERMARK_PRESETS: ReadonlyArray<{
  label: string;
  text: string;
  opacity: number;
  rotation: number;
  colorHex: string;
}> = [
  {
    label: "RAHASIA",
    text: "RAHASIA",
    opacity: 0.25,
    rotation: 45,
    colorHex: "#991b1b",
  },
  {
    label: "DRAFT",
    text: "DRAFT",
    opacity: 0.22,
    rotation: 45,
    colorHex: "#4a525d",
  },
  {
    label: "SALINAN SESUAI ASLI",
    text: "SALINAN SESUAI ASLI",
    opacity: 0.2,
    rotation: 35,
    colorHex: "#2b5f5e",
  },
  {
    label: "DOKUMEN INTERNAL",
    text: "DOKUMEN INTERNAL",
    opacity: 0.22,
    rotation: 45,
    colorHex: "#334155",
  },
  {
    label: "DOKUMEN PENAWARAN",
    text: "DOKUMEN PENAWARAN",
    opacity: 0.2,
    rotation: 40,
    colorHex: "#1d4ed8",
  },
  {
    label: "AS-BUILT DRAWING",
    text: "AS-BUILT DRAWING",
    opacity: 0.2,
    rotation: 35,
    colorHex: "#0f766e",
  },
];

export function WatermarkPage() {
  const { activeDoc, setActiveDocument } = useActiveDocument();
  const [docState, setDocState] = useState<{
    name: string;
    buffer: ArrayBuffer;
    pageCount: number;
  } | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);

  const textId = useId();
  const opacityId = useId();
  const fontSizeId = useId();
  const rotationId = useId();
  const colorId = useId();

  const { values, fieldErrors, isValid, setField, setValues } = useZodForm(
    watermarkSchema,
    {
      text: "RAHASIA",
      opacity: 0.25,
      fontSize: 56,
      rotation: 45,
      colorHex: "#64748b",
    },
  );

  const applyPreset = (preset: (typeof WATERMARK_PRESETS)[number]) => {
    setValues((prev) => ({
      ...prev,
      text: preset.text,
      opacity: preset.opacity,
      rotation: preset.rotation,
      colorHex: preset.colorHex,
    }));
    setOutputBytes(null);
  };

  const loadDoc = async (name: string, buffer: ArrayBuffer) => {
    setErrorMsg(null);
    setOutputBytes(null);
    try {
      const pdfDoc = await PDFDocument.load(buffer);
      const pageCount = pdfDoc.getPageCount();
      setDocState({ name, buffer, pageCount });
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
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setActiveDocument({ name: file.name, buffer, lastTool: "/watermark" });
    await loadDoc(file.name, buffer);
  };

  const handleUseActiveDoc = async (doc: ActiveDocument) => {
    await loadDoc(doc.name, doc.buffer);
  };

  const handleApply = async () => {
    if (!docState || !isValid) return;
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const pdfDoc = await PDFDocument.load(docState.buffer);
      const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      const pages = pdfDoc.getPages();
      const c = hexToRgb01(values.colorHex);
      const textColor = rgb(c.r, c.g, c.b);
      const rad = (values.rotation * Math.PI) / 180;
      const textWidth = font.widthOfTextAtSize(values.text, values.fontSize);
      const textHeight = values.fontSize * 0.72;
      const dx = textWidth / 2;
      const dy = textHeight / 2;

      for (const page of pages) {
        const { width, height } = page.getSize();
        const cx = width / 2;
        const cy = height / 2;
        const x = cx - (dx * Math.cos(rad) - dy * Math.sin(rad));
        const y = cy - (dx * Math.sin(rad) + dy * Math.cos(rad));

        page.drawText(values.text, {
          x,
          y,
          size: values.fontSize,
          font,
          color: textColor,
          opacity: values.opacity,
          rotate: degrees(values.rotation),
        });
      }

      const saved = await pdfDoc.save();
      setOutputBytes(saved);
      toast.success("Watermark berhasil diterapkan ke PDF.");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal menambahkan watermark.";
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
          Watermark
        </h1>
        <p className="text-sm text-slate-400">
          Tambahkan cap teks transparan di seluruh halaman PDF dengan sudut
          rotasi kustom.
        </p>
      </header>

      <PdfDropzone
        allowActiveDoc={Boolean(activeDoc) && !docState}
        onFilesSelected={handleFilesSelected}
        onUseActiveDoc={handleUseActiveDoc}
        label="Unggah PDF untuk diberi watermark"
      />

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-[1.1fr_0.9fr]">
        <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-300 uppercase">
              Preset Cepat
            </span>
            <div className="flex flex-wrap gap-1.5">
              {WATERMARK_PRESETS.map((preset) => {
                const isActive =
                  values.text === preset.text &&
                  values.opacity === preset.opacity &&
                  values.rotation === preset.rotation &&
                  values.colorHex.toLowerCase() === preset.colorHex;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                      isActive
                        ? "border-indigo-500 bg-indigo-500 text-white hover:bg-indigo-600"
                        : "border-slate-700 bg-slate-800 text-slate-300 hover:border-indigo-500/60 hover:bg-indigo-500/15"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor={textId}
              className="block text-xs font-medium text-slate-300"
            >
              Teks Watermark
            </label>
            <input
              id={textId}
              type="text"
              value={values.text}
              onChange={(e) => {
                setField("text", e.target.value);
                setOutputBytes(null);
              }}
              aria-invalid={Boolean(fieldErrors.text)}
              className={`w-full rounded-xl border bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:outline-none ${
                fieldErrors.text
                  ? "border-rose-500 focus:border-rose-400"
                  : "border-slate-700 focus:border-indigo-500"
              }`}
            />
            {fieldErrors.text && (
              <p role="alert" className="text-xs text-rose-400">
                {fieldErrors.text}
              </p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor={opacityId}
                className="block text-xs font-medium text-slate-300"
              >
                Opasitas ({Math.round(values.opacity * 100)}%)
              </label>
              <input
                id={opacityId}
                type="range"
                min={0.05}
                max={1}
                step={0.05}
                value={values.opacity}
                onChange={(e) => setField("opacity", Number(e.target.value))}
                className="w-full accent-indigo-500"
              />
              {fieldErrors.opacity && (
                <p role="alert" className="text-xs text-rose-400">
                  {fieldErrors.opacity}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <label
                htmlFor={fontSizeId}
                className="block text-xs font-medium text-slate-300"
              >
                Ukuran Font ({values.fontSize} pt)
              </label>
              <input
                id={fontSizeId}
                type="range"
                min={12}
                max={144}
                value={values.fontSize}
                onChange={(e) => setField("fontSize", Number(e.target.value))}
                className="w-full accent-indigo-500"
              />
              {fieldErrors.fontSize && (
                <p role="alert" className="text-xs text-rose-400">
                  {fieldErrors.fontSize}
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor={rotationId}
                className="block text-xs font-medium text-slate-300"
              >
                Rotasi ({values.rotation}°)
              </label>
              <input
                id={rotationId}
                type="range"
                min={-180}
                max={180}
                value={values.rotation}
                onChange={(e) => setField("rotation", Number(e.target.value))}
                className="w-full accent-indigo-500"
              />
              {fieldErrors.rotation && (
                <p role="alert" className="text-xs text-rose-400">
                  {fieldErrors.rotation}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <label
                htmlFor={colorId}
                className="block text-xs font-medium text-slate-300"
              >
                Warna (Hex)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={
                    /^#[0-9a-fA-F]{6}$/.test(values.colorHex)
                      ? values.colorHex
                      : "#64748b"
                  }
                  onChange={(e) => setField("colorHex", e.target.value)}
                  aria-label="Pilih warna watermark"
                  className="h-9 w-10 cursor-pointer rounded-lg border border-slate-700 bg-slate-950"
                />
                <input
                  id={colorId}
                  type="text"
                  value={values.colorHex}
                  onChange={(e) => setField("colorHex", e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              {fieldErrors.colorHex && (
                <p role="alert" className="text-xs text-rose-400">
                  {fieldErrors.colorHex}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleApply}
            disabled={!docState || !isValid || isProcessing}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isProcessing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Check className="h-4 w-4" />
            )}
            <span>Terapkan Watermark</span>
          </button>
        </section>

        <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 uppercase">
            <Stamp className="h-4 w-4 text-indigo-400" />
            <span>Pratinjau Cap</span>
          </div>
          <div className="relative flex aspect-[210/297] items-center justify-center overflow-hidden rounded-xl border border-slate-700 bg-white p-6">
            <span
              style={{
                color: values.colorHex,
                opacity: values.opacity,
                fontSize: `${Math.max(14, Math.round(values.fontSize * 0.45))}px`,
                transform: `rotate(${-values.rotation}deg)`,
              }}
              className="select-none font-bold tracking-wider whitespace-nowrap"
            >
              {values.text || "WATERMARK"}
            </span>
          </div>
        </section>
      </div>

      {outputBytes && docState && (
        <OutputRelayBar
          outputBytes={outputBytes}
          sourceName={docState.name}
          defaultSuffix="watermarked"
          pageCount={docState.pageCount}
          currentTool="/watermark"
        />
      )}
    </div>
  );
}
