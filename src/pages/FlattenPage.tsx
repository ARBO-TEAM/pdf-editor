import { AlertCircle, Layers, Loader2 } from "lucide-react";
import { PDFDocument } from "pdf-lib";
import { useState } from "react";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import type { ActiveDocument } from "../context/ActiveDocumentContext";
import { loadPdfDocument, renderPageToPngBytes } from "../lib/pdf-worker";

export function FlattenPage() {
  const [sourceDoc, setSourceDoc] = useState<{
    name: string;
    buffer: ArrayBuffer;
  } | null>(null);
  const [rasterizeAll, setRasterizeAll] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [flattenedInfo, setFlattenedInfo] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      setSourceDoc({ name: file.name, buffer });
      setOutputBytes(null);
      setFlattenedInfo(null);
      setErrorMsg(null);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Gagal membaca file PDF.";
      setErrorMsg(msg);
      toast.error(msg);
    }
  };

  const handleUseActiveDoc = (doc: ActiveDocument) => {
    setSourceDoc({ name: doc.name, buffer: doc.buffer });
    setOutputBytes(null);
    setFlattenedInfo(null);
    setErrorMsg(null);
  };

  const handleFlatten = async () => {
    if (!sourceDoc) return;

    setIsProcessing(true);
    setProgress(0);
    setErrorMsg(null);
    setOutputBytes(null);
    setFlattenedInfo(null);

    try {
      const srcPdf = await PDFDocument.load(sourceDoc.buffer.slice(0));
      const numPages = srcPdf.getPageCount();

      if (!rasterizeAll) {
        const form = srcPdf.getForm();
        const fieldCount = form.getFields().length;
        if (fieldCount > 0) {
          form.flatten();
        }
        const saved = await srcPdf.save();
        setOutputBytes(saved);
        const infoMsg =
          fieldCount > 0
            ? `${fieldCount} kolom formulir AcroForm berhasil diratakan menjadi konten statis.`
            : "Dokumen disimpan ulang sebagai PDF statis (tidak ada kolom AcroForm aktif).";
        setFlattenedInfo(infoMsg);
        toast.success(infoMsg);
      } else {
        const pdfProxy = await loadPdfDocument(sourceDoc.buffer);
        const outPdf = await PDFDocument.create();

        try {
          for (let pageNum = 1; pageNum <= pdfProxy.numPages; pageNum++) {
            const pngBytes = await renderPageToPngBytes(pdfProxy, pageNum, 2.0);
            const embedded = await outPdf.embedPng(pngBytes);
            const origPage = srcPdf.getPage(pageNum - 1);
            const { width, height } = origPage.getSize();
            const newPage = outPdf.addPage([width, height]);
            newPage.drawImage(embedded, { x: 0, y: 0, width, height });
            setProgress(Math.round((pageNum / numPages) * 100));
          }
        } finally {
          await pdfProxy.cleanup();
        }

        const saved = await outPdf.save();
        setOutputBytes(saved);
        const infoMsg = `Seluruh ${numPages} halaman berhasil dirasterisasi menjadi gambar statis (2x DPI).`;
        setFlattenedInfo(infoMsg);
        toast.success(infoMsg);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Gagal meratakan dokumen PDF.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <Layers className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Ratakan PDF (Flatten)
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Satukan kolom formulir AcroForm agar tidak dapat diubah lagi, atau
              rasterisasi seluruh anotasi kompleks menjadi halaman statis siap
              cetak.
            </p>
          </div>
        </div>
      </div>

      {!sourceDoc ? (
        <PdfDropzone
          onFilesSelected={handleFilesSelected}
          onUseActiveDoc={handleUseActiveDoc}
          label="Pilih atau seret file PDF yang ingin diratakan"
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
                setFlattenedInfo(null);
                setErrorMsg(null);
              }}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              Ganti File
            </button>
          </div>

          <div className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3 text-sm text-slate-200 hover:border-slate-700">
              <input
                type="checkbox"
                checked={rasterizeAll}
                onChange={(e) => setRasterizeAll(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-900 text-indigo-500 focus:ring-indigo-500"
              />
              <div>
                <span className="block font-medium">
                  Rasterisasi semua halaman (untuk anotasi &amp; stempel
                  kompleks)
                </span>
                <span className="block text-xs text-slate-400">
                  Secara default hanya kolom AcroForm yang diratakan agar teks
                  vektor tetap tajam. Aktifkan opsi ini untuk membekukan seluruh
                  komentar, tanda tangan, dan layer.
                </span>
              </div>
            </label>

            {isProcessing && rasterizeAll && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Merasterisasi halaman...</span>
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
              disabled={isProcessing}
              onClick={handleFlatten}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Meratakan...</span>
                </>
              ) : (
                <>
                  <Layers className="h-4 w-4" />
                  <span>Ratakan PDF</span>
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

          {flattenedInfo && (
            <p className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-2.5 text-xs font-medium text-indigo-200">
              {flattenedInfo}
            </p>
          )}

          {outputBytes && (
            <OutputRelayBar
              outputBytes={outputBytes}
              sourceName={sourceDoc.name}
              defaultSuffix="flattened"
              currentTool="/flatten"
            />
          )}
        </div>
      )}
    </div>
  );
}
