import { AlertCircle, Loader2, ScanText } from "lucide-react";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { useState } from "react";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import type { ActiveDocument } from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import {
  preprocessScanPng,
  type ScanPreprocessMode,
} from "../lib/image-preprocess";
import { runOcrOnImages } from "../lib/ocr-lazy";
import { extractTablesToCsv } from "../lib/ocr-table";
import { loadPdfDocument, renderPageToPngBytes } from "../lib/pdf-worker";
import { ocrSchema } from "../lib/schemas";

interface OcrFormValues extends Record<string, unknown> {
  languages: Array<"eng" | "ind">;
  outputMode: "txt" | "md" | "csv" | "pdf";
  preprocess: ScanPreprocessMode;
}

function sanitizeForWinAnsi(input: string): string {
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ");
}

function formatStageLabel(stage: string, page?: number): string {
  const pageSuffix = page !== undefined ? ` (Halaman ${page})` : "";
  if (stage === "loading-ocr" || stage.includes("loading")) {
    return `Memuat model Indra OCR (ONNX)...${pageSuffix}`;
  }
  if (stage.includes("initializing")) {
    return `Menyiapkan worker Indra OCR...${pageSuffix}`;
  }
  if (stage.includes("recognizing")) {
    return `Mengenali teks${pageSuffix}...`;
  }
  if (stage === "rendering") {
    return `Merender halaman ke gambar${pageSuffix}...`;
  }
  return `Memproses${pageSuffix}...`;
}

export function OcrPage() {
  const [sourceDoc, setSourceDoc] = useState<{
    name: string;
    buffer: ArrayBuffer;
  } | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageLabel, setStageLabel] = useState("");
  const [recognizedText, setRecognizedText] = useState<string | null>(null);
  const [recognizedMarkdown, setRecognizedMarkdown] = useState<string | null>(
    null,
  );
  const [recognizedCsv, setRecognizedCsv] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);
  const [outputExt, setOutputExt] = useState<"txt" | "md" | "csv" | "pdf">(
    "pdf",
  );

  const { values, fieldErrors, isValid, setField } = useZodForm<OcrFormValues>(
    ocrSchema,
    {
      languages: ["ind", "eng"],
      outputMode: "pdf",
      preprocess: "none",
    },
  );

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setSourceDoc({ name: file.name, buffer });
    setOutputBytes(null);
    setRecognizedText(null);
    setRecognizedMarkdown(null);
    setRecognizedCsv(null);
    setErrorMsg(null);
  };

  const handleUseActiveDoc = (doc: ActiveDocument) => {
    setSourceDoc({ name: doc.name, buffer: doc.buffer });
    setOutputBytes(null);
    setRecognizedText(null);
    setRecognizedMarkdown(null);
    setRecognizedCsv(null);
    setErrorMsg(null);
  };

  const toggleLanguage = (lang: "eng" | "ind") => {
    const exists = values.languages.includes(lang);
    const next = exists
      ? values.languages.filter((item) => item !== lang)
      : [...values.languages, lang];
    setField("languages", next);
  };

  const handleRunOcr = async () => {
    if (!sourceDoc || !isValid) return;

    setIsProcessing(true);
    setProgress(0);
    setStageLabel("Memulai proses OCR...");
    setErrorMsg(null);
    setOutputBytes(null);
    setRecognizedText(null);
    setRecognizedMarkdown(null);
    setRecognizedCsv(null);

    try {
      const pdfProxy = await loadPdfDocument(sourceDoc.buffer);
      const renderedImages: Array<{ page: number; bytes: Uint8Array }> = [];

      try {
        for (let pageNum = 1; pageNum <= pdfProxy.numPages; pageNum++) {
          setStageLabel(formatStageLabel("rendering", pageNum));
          setProgress(Math.round((pageNum / pdfProxy.numPages) * 20));
          const rawBytes = await renderPageToPngBytes(pdfProxy, pageNum, 1.5);
          const bytes = await preprocessScanPng(rawBytes, values.preprocess);
          renderedImages.push({ page: pageNum, bytes });
        }
      } finally {
        await pdfProxy.cleanup();
      }

      const ocrResult = await runOcrOnImages(
        renderedImages,
        values.languages,
        ({ stage, progress: ocrProgress, page }) => {
          setStageLabel(formatStageLabel(stage, page));
          setProgress(20 + Math.round(ocrProgress * 75));
        },
      );

      setRecognizedText(ocrResult.fullText);
      setRecognizedMarkdown(ocrResult.fullMarkdown);

      if (values.outputMode === "txt") {
        const encoded = new TextEncoder().encode(ocrResult.fullText);
        setOutputExt("txt");
        setOutputBytes(encoded);
      } else if (values.outputMode === "md") {
        const encoded = new TextEncoder().encode(ocrResult.fullMarkdown);
        setOutputExt("md");
        setOutputBytes(encoded);
      } else if (values.outputMode === "csv") {
        const csv = extractTablesToCsv(ocrResult.fullMarkdown);
        if (!csv.trim()) {
          setErrorMsg(
            "Tidak ada tabel yang terdeteksi pada dokumen ini. Coba mode Markdown atau Teks.",
          );
        } else {
          setRecognizedCsv(csv);
          const encoded = new TextEncoder().encode(csv);
          setOutputExt("csv");
          setOutputBytes(encoded);
        }
      } else {
        setStageLabel("Menyisipkan lapisan teks tersembunyi ke PDF...");
        const pdfDoc = await PDFDocument.load(sourceDoc.buffer.slice(0));
        const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

        for (const pageResult of ocrResult.pages) {
          const pdfPage = pdfDoc.getPage(pageResult.page - 1);
          const { height } = pdfPage.getSize();
          const lines = pageResult.text
            .split(/\r?\n/)
            .map((line) => sanitizeForWinAnsi(line.trim()))
            .filter((line) => line.length > 0);

          let y = height - 24;
          for (const line of lines) {
            if (y < 12) break;
            pdfPage.drawText(line, {
              x: 24,
              y,
              size: 10,
              font,
              color: rgb(0, 0, 0),
              opacity: 0,
            });
            y -= 12;
          }
        }

        const saved = await pdfDoc.save();
        setOutputExt("pdf");
        setOutputBytes(saved);
      }

      setProgress(100);
      setStageLabel("OCR selesai");
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal menjalankan OCR pada dokumen PDF.",
      );
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <ScanText className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              OCR Lokal (Indra OCR)
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Ekstrak teks dari PDF hasil pindaian secara lokal di browser
              menggunakan ppu-indra-ocr (ONNX Runtime). Hasil dapat diunduh
              sebagai teks biasa (.txt) atau PDF dengan lapisan teks yang dapat
              dicari.
            </p>
          </div>
        </div>
      </div>

      {!sourceDoc ? (
        <PdfDropzone
          onFilesSelected={handleFilesSelected}
          onUseActiveDoc={handleUseActiveDoc}
          label="Pilih atau seret file PDF pindaian untuk diproses OCR"
        />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 px-4 py-3">
            <p className="truncate text-sm font-semibold text-slate-100">
              {sourceDoc.name}
            </p>
            <button
              type="button"
              onClick={() => {
                setSourceDoc(null);
                setOutputBytes(null);
                setRecognizedText(null);
                setRecognizedMarkdown(null);
                setRecognizedCsv(null);
                setErrorMsg(null);
              }}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              Ganti File
            </button>
          </div>

          <div className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <div>
              <p className="mb-2 text-xs font-medium text-slate-300">
                Bahasa Pengenalan Teks
              </p>
              <div className="flex flex-wrap gap-3">
                {(
                  [
                    { code: "ind", label: "Bahasa Indonesia (ind)" },
                    { code: "eng", label: "English (eng)" },
                  ] as const
                ).map(({ code, label }) => (
                  <label
                    key={code}
                    className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-2.5 text-sm text-slate-200 hover:border-slate-700"
                  >
                    <input
                      type="checkbox"
                      checked={values.languages.includes(code)}
                      onChange={() => toggleLanguage(code)}
                      className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-indigo-500 focus:ring-indigo-500"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              {fieldErrors.languages && (
                <p role="alert" className="mt-1.5 text-xs text-rose-400">
                  {fieldErrors.languages}
                </p>
              )}
            </div>

            <div>
              <p className="mb-2 text-xs font-medium text-slate-300">
                Pra-pemrosesan Scan
              </p>
              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-950 p-1">
                {(
                  [
                    { mode: "none", label: "Asli" },
                    { mode: "contrast", label: "Tingkatkan Kontras" },
                    { mode: "bw", label: "Hitam-Putih Tegas" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.mode}
                    type="button"
                    onClick={() => setField("preprocess", opt.mode)}
                    className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                      values.preprocess === opt.mode
                        ? "bg-indigo-500 text-white"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-medium text-slate-300">
                Format Output
              </p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {(
                  [
                    {
                      mode: "pdf",
                      title: "PDF Dapat Dicari (.pdf)",
                      desc: "Menambahkan lapisan teks tersembunyi (opacity 0) di atas PDF asli.",
                    },
                    {
                      mode: "txt",
                      title: "File Teks (.txt)",
                      desc: "Mengunduh seluruh teks hasil OCR sebagai dokumen teks polos.",
                    },
                    {
                      mode: "md",
                      title: "Markdown Terstruktur (.md)",
                      desc: "Mengekspor heading, daftar, dan tabel terdeteksi oleh Indra OCR sebagai file Markdown.",
                    },
                    {
                      mode: "csv",
                      title: "Tabel ke Spreadsheet (.csv)",
                      desc: "Mengekstrak tabel terdeteksi ke format CSV siap buka di Excel atau Sheets.",
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.mode}
                    type="button"
                    onClick={() => setField("outputMode", opt.mode)}
                    className={`rounded-xl border p-3.5 text-left transition-colors ${
                      values.outputMode === opt.mode
                        ? "border-indigo-500 bg-indigo-500/15 text-indigo-200"
                        : "border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700"
                    }`}
                  >
                    <span className="block text-sm font-semibold">
                      {opt.title}
                    </span>
                    <span className="mt-0.5 block text-xs text-slate-400">
                      {opt.desc}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {isProcessing && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-slate-300">
                  <span>{stageLabel}</span>
                  <span>{progress}%</span>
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
              onClick={handleRunOcr}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Memproses OCR...</span>
                </>
              ) : (
                <>
                  <ScanText className="h-4 w-4" />
                  <span>Jalankan OCR</span>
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

          {(() => {
            const previewContent =
              values.outputMode === "csv"
                ? recognizedCsv
                : values.outputMode === "md"
                  ? recognizedMarkdown
                  : recognizedText;
            if (previewContent === null) return null;
            const previewTitle =
              values.outputMode === "csv"
                ? "Pratinjau CSV Tabel Hasil OCR"
                : values.outputMode === "md"
                  ? "Pratinjau Markdown Hasil OCR"
                  : "Pratinjau Teks Hasil OCR";
            return (
              <div className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                <p className="text-xs font-semibold text-slate-300">
                  {previewTitle}
                </p>
                <textarea
                  readOnly
                  rows={6}
                  value={previewContent || "(Tidak ada teks yang terdeteksi)"}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-200 focus:outline-none"
                />
              </div>
            );
          })()}

          {outputBytes && (
            <OutputRelayBar
              outputBytes={outputBytes}
              sourceName={sourceDoc.name}
              defaultSuffix="ocr"
              ext={outputExt}
              mimeType={
                outputExt === "md"
                  ? "text/markdown;charset=utf-8"
                  : outputExt === "csv"
                    ? "text/csv;charset=utf-8"
                    : undefined
              }
              currentTool="/ocr"
            />
          )}
        </div>
      )}
    </div>
  );
}
