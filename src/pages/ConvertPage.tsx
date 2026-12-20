import { zipSync } from "fflate";
import { AlertCircle, Archive, Download, Loader2, Repeat } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ImageToPdfPanel } from "../components/ImageToPdfPanel";
import { PdfDropzone } from "../components/PdfDropzone";
import type { ActiveDocument } from "../context/ActiveDocumentContext";
import { formatOutputFilename } from "../lib/pdf-math";
import {
  type ExtractedImage,
  extractEmbeddedImages,
  loadPdfDocument,
  renderPageToCanvas,
} from "../lib/pdf-worker";

type ConvertTab = "pdf-to-image" | "image-to-pdf" | "extract-images";

interface RenderedPageImage {
  page: number;
  width: number;
  height: number;
  dataUrl: string;
  bytes: Uint8Array;
}

function downloadBlob(bytes: Uint8Array, filename: string, mimeType: string) {
  const blob = new Blob([new Uint8Array(bytes)], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function ConvertPage() {
  const [activeTab, setActiveTab] = useState<ConvertTab>("pdf-to-image");

  const [pdfToImgDoc, setPdfToImgDoc] = useState<{
    name: string;
    buffer: ArrayBuffer;
  } | null>(null);
  const [imgFormat, setImgFormat] = useState<"png" | "jpeg">("png");
  const [imgScale, setImgScale] = useState<1.5 | 2.0>(1.5);
  const [isRenderingPages, setIsRenderingPages] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [renderedImages, setRenderedImages] = useState<RenderedPageImage[]>([]);
  const [pdfToImgError, setPdfToImgError] = useState<string | null>(null);

  const [extractDoc, setExtractDoc] = useState<{
    name: string;
    buffer: ArrayBuffer;
  } | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractedImages, setExtractedImages] = useState<ExtractedImage[]>([]);
  const [extractDone, setExtractDone] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);

  const handleRenderPdfToImages = async (name: string, buffer: ArrayBuffer) => {
    setPdfToImgDoc({ name, buffer });
    setRenderedImages([]);
    setPdfToImgError(null);
    setIsRenderingPages(true);
    setRenderProgress(0);

    try {
      const proxy = await loadPdfDocument(buffer);
      const list: RenderedPageImage[] = [];
      const mime = imgFormat === "png" ? "image/png" : "image/jpeg";

      try {
        for (let pageNum = 1; pageNum <= proxy.numPages; pageNum++) {
          const canvas = document.createElement("canvas");
          const { width, height } = await renderPageToCanvas(
            proxy,
            pageNum,
            canvas,
            imgScale,
          );
          const blob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob(
              (result) => {
                if (result) resolve(result);
                else
                  reject(
                    new Error("Gagal mengonversi halaman menjadi gambar."),
                  );
              },
              mime,
              0.92,
            );
          });
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const dataUrl = canvas.toDataURL(mime, 0.92);
          list.push({ page: pageNum, width, height, dataUrl, bytes });
          setRenderProgress(Math.round((pageNum / proxy.numPages) * 100));
        }
      } finally {
        await proxy.cleanup();
      }

      setRenderedImages(list);
      toast.success(
        `${list.length} halaman berhasil diekspor ke ${imgFormat.toUpperCase()}.`,
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Gagal merender halaman PDF.";
      setPdfToImgError(msg);
      toast.error(msg);
    } finally {
      setIsRenderingPages(false);
    }
  };

  const handleDownloadAllRenderedZip = () => {
    if (!pdfToImgDoc || renderedImages.length === 0) return;
    try {
      const files: Record<string, Uint8Array> = {};
      const ext = imgFormat === "png" ? "png" : "jpg";
      for (const item of renderedImages) {
        const entryName = formatOutputFilename(
          pdfToImgDoc.name,
          `hal-${item.page}`,
          ext,
        );
        files[entryName] = item.bytes;
      }
      const zipped = zipSync(files);
      const zipName = formatOutputFilename(pdfToImgDoc.name, "images", "zip");
      downloadBlob(zipped, zipName, "application/zip");
      toast.success(
        `Berhasil mengunduh ${zipName} (${renderedImages.length} gambar).`,
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal membuat arsip ZIP gambar.",
      );
    }
  };

  const handleExtractEmbedded = async (name: string, buffer: ArrayBuffer) => {
    setExtractDoc({ name, buffer });
    setExtractedImages([]);
    setExtractDone(false);
    setExtractError(null);
    setIsExtracting(true);

    try {
      const images = await extractEmbeddedImages(buffer);
      setExtractedImages(images);
      setExtractDone(true);
      if (images.length > 0) {
        toast.success(`${images.length} gambar tertanam berhasil diekstrak.`);
      } else {
        toast.info(
          "Tidak ada gambar tertanam yang ditemukan pada dokumen PDF ini.",
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Gagal mengekstrak gambar tertanam.";
      setExtractError(msg);
      toast.error(msg);
    } finally {
      setIsExtracting(false);
    }
  };

  const handleDownloadAllExtractedZip = () => {
    if (!extractDoc || extractedImages.length === 0) return;
    try {
      const files: Record<string, Uint8Array> = {};
      for (const img of extractedImages) {
        files[`${img.id}.png`] = img.bytes;
      }
      const zipped = zipSync(files);
      const zipName = formatOutputFilename(
        extractDoc.name,
        "embedded-images",
        "zip",
      );
      downloadBlob(zipped, zipName, "application/zip");
      toast.success(
        `Berhasil mengunduh ${zipName} (${extractedImages.length} gambar tertanam).`,
      );
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Gagal membuat arsip ZIP gambar tertanam.",
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <Repeat className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Konversi PDF &amp; Gambar
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Ekspor halaman PDF ke PNG/JPEG, gabungkan gambar menjadi PDF, atau
              ekstrak gambar tertanam dari dalam dokumen PDF.
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-1.5">
        {(
          [
            { id: "pdf-to-image", label: "PDF ke Gambar" },
            { id: "image-to-pdf", label: "Gambar ke PDF" },
            { id: "extract-images", label: "Ekstrak Gambar Tertanam" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`flex-1 rounded-xl px-4 py-2 text-xs font-semibold transition-colors sm:text-sm ${
              activeTab === tab.id
                ? "bg-indigo-500 text-white"
                : "text-slate-300 hover:bg-slate-800 hover:text-slate-100"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "pdf-to-image" && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-300">
                Format:
              </span>
              {(["png", "jpeg"] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setImgFormat(fmt)}
                  className={`rounded-lg border px-3 py-1 text-xs font-semibold uppercase ${
                    imgFormat === fmt
                      ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                      : "border-slate-700 bg-slate-950 text-slate-300"
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-300">
                Resolusi:
              </span>
              {([1.5, 2.0] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setImgScale(sc)}
                  className={`rounded-lg border px-3 py-1 text-xs font-semibold ${
                    imgScale === sc
                      ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                      : "border-slate-700 bg-slate-950 text-slate-300"
                  }`}
                >
                  {sc}x
                </button>
              ))}
            </div>
          </div>

          <PdfDropzone
            onFilesSelected={async (files) => {
              const file = files[0];
              if (!file) return;
              await handleRenderPdfToImages(
                file.name,
                await file.arrayBuffer(),
              );
            }}
            onUseActiveDoc={async (doc: ActiveDocument) => {
              await handleRenderPdfToImages(doc.name, doc.buffer);
            }}
            label="Pilih atau seret file PDF untuk diekspor menjadi gambar"
          />

          {isRenderingPages && (
            <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-900/80 p-4">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                  Merender halaman PDF...
                </span>
                <span>{renderProgress}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-indigo-500 transition-all"
                  style={{ width: `${renderProgress}%` }}
                />
              </div>
            </div>
          )}

          {pdfToImgError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{pdfToImgError}</span>
            </div>
          )}

          {renderedImages.length > 0 && pdfToImgDoc && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm font-semibold text-slate-200">
                  {renderedImages.length} halaman berhasil dirender
                </p>
                <button
                  type="button"
                  onClick={handleDownloadAllRenderedZip}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-600"
                >
                  <Archive className="h-4 w-4" />
                  <span>Unduh Semua (ZIP)</span>
                </button>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {renderedImages.map((item) => {
                  const ext = imgFormat === "png" ? "png" : "jpg";
                  const mime = imgFormat === "png" ? "image/png" : "image/jpeg";
                  const filename = formatOutputFilename(
                    pdfToImgDoc.name,
                    `hal-${item.page}`,
                    ext,
                  );
                  return (
                    <div
                      key={item.page}
                      className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-3"
                    >
                      <img
                        src={item.dataUrl}
                        alt={`Halaman ${item.page}`}
                        className="h-48 w-full rounded-xl bg-slate-950 object-contain"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-slate-100">
                            Halaman {item.page}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {item.width} x {item.height} px
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            downloadBlob(item.bytes, filename, mime);
                            toast.success(`Berhasil mengunduh ${filename}`);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Unduh</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === "image-to-pdf" && (
        <ImageToPdfPanel currentTool="/convert" />
      )}

      {activeTab === "extract-images" && (
        <div className="space-y-6">
          <PdfDropzone
            onFilesSelected={async (files) => {
              const file = files[0];
              if (!file) return;
              await handleExtractEmbedded(file.name, await file.arrayBuffer());
            }}
            onUseActiveDoc={async (doc: ActiveDocument) => {
              await handleExtractEmbedded(doc.name, doc.buffer);
            }}
            label="Pilih atau seret file PDF untuk mengekstrak gambar tertanam"
          />

          {isExtracting && (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-sm text-slate-300">
              <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
              <span>Memindai gambar tertanam di dalam PDF...</span>
            </div>
          )}

          {extractError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{extractError}</span>
            </div>
          )}

          {extractDone && !isExtracting && extractedImages.length === 0 && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-center text-sm text-slate-400">
              Tidak ada gambar tertanam yang ditemukan pada dokumen PDF ini.
            </div>
          )}

          {extractedImages.length > 0 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm font-semibold text-slate-200">
                  {extractedImages.length} gambar tertanam ditemukan
                </p>
                <button
                  type="button"
                  onClick={handleDownloadAllExtractedZip}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-600"
                >
                  <Archive className="h-4 w-4" />
                  <span>Unduh Semua (ZIP)</span>
                </button>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {extractedImages.map((img) => (
                  <div
                    key={img.id}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-3"
                  >
                    <img
                      src={img.dataUrl}
                      alt={`Gambar ${img.id}`}
                      className="h-44 w-full rounded-xl bg-slate-950 object-contain"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-slate-100">
                          Halaman {img.page}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {img.width} x {img.height}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          downloadBlob(img.bytes, `${img.id}.png`, "image/png");
                          toast.success(`Berhasil mengunduh ${img.id}.png`);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Unduh</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
