import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Contrast,
  Eye,
  FileUp,
  Loader2,
  Moon,
  Sparkles,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import {
  type ActiveDocument,
  useActiveDocument,
} from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import {
  buildColorModePdf,
  COLOR_MODE_OPTIONS,
  DEFAULT_PDF_COLOR_MODE_CONFIG,
  detectDarkBackground,
  type PdfColorModeConfig,
  pdfColorModeSchema,
  type RenderedColorPage,
  transformRgbaForColorMode,
} from "../lib/pdf-color-mode";
import { loadPdfDocument, renderPageToCanvas } from "../lib/pdf-worker";

interface LoadedColorDoc {
  name: string;
  buffer: ArrayBuffer;
  pageCount: number;
}

interface PreviewMeta {
  isDark: boolean;
  avgLuminance: number;
  skippedByPreserve: boolean;
}

async function canvasToPngBytes(
  canvas: HTMLCanvasElement,
): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) {
        resolve(result);
      } else {
        reject(new Error("Gagal mengonversi kanvas ke PNG."));
      }
    }, "image/png");
  });
  return new Uint8Array(await blob.arrayBuffer());
}

export function PdfColorModePage() {
  const { activeDoc, setActiveDocument } = useActiveDocument();

  const [doc, setDoc] = useState<LoadedColorDoc | null>(null);
  const [previewPage, setPreviewPage] = useState(1);
  const [isRenderingPreview, setIsRenderingPreview] = useState(false);
  const [previewMeta, setPreviewMeta] = useState<PreviewMeta | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [output, setOutput] = useState<{
    bytes: Uint8Array;
    pageCount: number;
  } | null>(null);

  const pdfProxyRef = useRef<PDFDocumentProxy | null>(null);
  const beforeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const afterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const originalPreviewImageRef = useRef<ImageData | null>(null);
  const [previewVersion, setPreviewVersion] = useState(0);

  const dpiId = useId();
  const contrastId = useId();
  const grayscaleId = useId();
  const preserveLightId = useId();

  const { values, fieldErrors, isValid, setField } =
    useZodForm<PdfColorModeConfig>(
      pdfColorModeSchema,
      DEFAULT_PDF_COLOR_MODE_CONFIG,
    );

  useEffect(() => {
    return () => {
      const proxy = pdfProxyRef.current;
      pdfProxyRef.current = null;
      if (proxy) {
        void proxy.cleanup();
      }
    };
  }, []);

  useEffect(() => {
    if (!doc) {
      originalPreviewImageRef.current = null;
      setPreviewMeta(null);
      return;
    }

    let cancelled = false;
    setIsRenderingPreview(true);

    const renderPreviewSource = async () => {
      try {
        const proxy = pdfProxyRef.current;
        const beforeCanvas = beforeCanvasRef.current;
        if (!proxy || !beforeCanvas) {
          return;
        }
        const safePage = Math.min(Math.max(1, previewPage), doc.pageCount);
        const page = await proxy.getPage(safePage);
        const baseViewport = page.getViewport({ scale: 1 });
        const previewScale = Math.min(
          1.3,
          460 / Math.max(1, baseViewport.width),
        );

        await renderPageToCanvas(proxy, safePage, beforeCanvas, previewScale);
        if (cancelled) {
          return;
        }
        const ctx = beforeCanvas.getContext("2d", {
          willReadFrequently: true,
        });
        if (!ctx) {
          return;
        }
        originalPreviewImageRef.current = ctx.getImageData(
          0,
          0,
          beforeCanvas.width,
          beforeCanvas.height,
        );
        setPreviewVersion((v) => v + 1);
      } catch (err) {
        if (!cancelled) {
          const message =
            err instanceof Error
              ? err.message
              : "Gagal merender pratinjau halaman.";
          setErrorMsg(message);
        }
      } finally {
        if (!cancelled) {
          setIsRenderingPreview(false);
        }
      }
    };

    void renderPreviewSource();
    return () => {
      cancelled = true;
    };
  }, [doc, previewPage]);

  useEffect(() => {
    const sourceImage = originalPreviewImageRef.current;
    const afterCanvas = afterCanvasRef.current;
    if (!sourceImage || !afterCanvas) {
      return;
    }

    afterCanvas.width = sourceImage.width;
    afterCanvas.height = sourceImage.height;
    const ctx = afterCanvas.getContext("2d");
    if (!ctx) {
      return;
    }

    const detected = detectDarkBackground(sourceImage.data);
    const shouldSkip =
      values.mode === "slide-dark-to-light" &&
      values.preserveLightPages &&
      !detected.isDark;

    setPreviewMeta({
      isDark: detected.isDark,
      avgLuminance: Math.round(detected.avgLuminance),
      skippedByPreserve: shouldSkip,
    });

    if (shouldSkip) {
      ctx.putImageData(sourceImage, 0, 0);
      return;
    }

    const safeContrast = Number.isFinite(values.contrast)
      ? Math.min(150, Math.max(80, values.contrast))
      : 105;

    const transformed = transformRgbaForColorMode(
      sourceImage.data,
      values.mode,
      {
        contrast: safeContrast,
        grayscale: values.grayscale,
      },
    );
    const outCopy = new Uint8ClampedArray(transformed.length);
    outCopy.set(transformed);
    ctx.putImageData(
      new ImageData(outCopy, sourceImage.width, sourceImage.height),
      0,
      0,
    );
  }, [
    previewVersion,
    values.mode,
    values.contrast,
    values.grayscale,
    values.preserveLightPages,
  ]);

  const loadFromBuffer = async (name: string, buffer: ArrayBuffer) => {
    setErrorMsg(null);
    setOutput(null);
    setProgress(null);

    try {
      const prevProxy = pdfProxyRef.current;
      pdfProxyRef.current = null;
      if (prevProxy) {
        await prevProxy.cleanup();
      }

      const proxy = await loadPdfDocument(buffer);
      pdfProxyRef.current = proxy;
      setPreviewPage(1);
      setDoc({ name, buffer, pageCount: proxy.numPages });
      toast.success(`"${name}" dimuat (${proxy.numPages} halaman).`);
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
    setActiveDocument({ name: file.name, buffer, lastTool: "/invert-pdf" });
    await loadFromBuffer(file.name, buffer);
  };

  const handleUseActiveDoc = (active: ActiveDocument) => {
    void loadFromBuffer(active.name, active.buffer);
  };

  const handleResetDoc = () => {
    const prevProxy = pdfProxyRef.current;
    pdfProxyRef.current = null;
    if (prevProxy) {
      void prevProxy.cleanup();
    }
    setDoc(null);
    setOutput(null);
    setProgress(null);
    setErrorMsg(null);
    setPreviewMeta(null);
  };

  const handleConvertAll = async () => {
    if (!doc || !isValid) {
      return;
    }

    setIsProcessing(true);
    setErrorMsg(null);
    setOutput(null);
    setProgress({ current: 0, total: doc.pageCount });

    const proxy = await loadPdfDocument(doc.buffer);
    const workCanvas = document.createElement("canvas");
    const renderedPages: RenderedColorPage[] = [];
    let skippedCount = 0;

    try {
      const scale = values.dpi / 72;

      for (let pageNum = 1; pageNum <= proxy.numPages; pageNum++) {
        const page = await proxy.getPage(pageNum);
        const baseViewport = page.getViewport({ scale: 1 });
        await renderPageToCanvas(proxy, pageNum, workCanvas, scale);

        const ctx = workCanvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          throw new Error("Konteks kanvas 2D tidak tersedia.");
        }

        const imgData = ctx.getImageData(
          0,
          0,
          workCanvas.width,
          workCanvas.height,
        );
        const shouldSkip =
          values.mode === "slide-dark-to-light" &&
          values.preserveLightPages &&
          !detectDarkBackground(imgData.data).isDark;

        if (shouldSkip) {
          skippedCount += 1;
        } else {
          const transformed = transformRgbaForColorMode(
            imgData.data,
            values.mode,
            {
              contrast: values.contrast,
              grayscale: values.grayscale,
            },
          );
          const outCopy = new Uint8ClampedArray(transformed.length);
          outCopy.set(transformed);
          ctx.putImageData(
            new ImageData(outCopy, workCanvas.width, workCanvas.height),
            0,
            0,
          );
        }

        const pngBytes = await canvasToPngBytes(workCanvas);
        renderedPages.push({
          pngBytes,
          widthPt: baseViewport.width,
          heightPt: baseViewport.height,
        });
        setProgress({ current: pageNum, total: proxy.numPages });
      }

      const result = await buildColorModePdf(renderedPages);
      setOutput(result);

      const skipNote =
        skippedCount > 0
          ? ` (${skippedCount} halaman terang dipertahankan)`
          : "";
      toast.success(
        `Berhasil memproses ${result.pageCount} halaman${skipNote}.`,
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal mengonversi warna halaman PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      await proxy.cleanup();
      setIsProcessing(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Mode Baca Malam & Balik Slide Gelap
        </h1>
        <p className="text-sm text-slate-400">
          Ubah PDF putih menjadi tema baca malam/sepia yang nyaman di mata, atau
          balik slide kuliah berlatar hitam menjadi kertas putih hemat tinta.
        </p>
      </header>

      {!doc ? (
        <PdfDropzone
          allowActiveDoc={Boolean(activeDoc)}
          onFilesSelected={handleFilesSelected}
          onUseActiveDoc={handleUseActiveDoc}
          sampleId="dark-slide"
          sampleGuide="Coba contoh slide presentasi kuliah berlatar gelap untuk menguji fitur balik warna hemat tinta."
          label="Unggah PDF jurnal, diktat, atau slide kuliah"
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
            onClick={handleResetDoc}
            disabled={isProcessing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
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

      <section className="space-y-5 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 uppercase">
            <Moon className="h-4 w-4 text-indigo-400" />
            <span>Pilih Mode Warna</span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {COLOR_MODE_OPTIONS.map((option) => {
              const active = values.mode === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => {
                    setField("mode", option.id);
                    setOutput(null);
                  }}
                  className={`flex items-start gap-3.5 rounded-xl border p-3.5 text-left transition-colors ${
                    active
                      ? "border-indigo-500 bg-indigo-500/15"
                      : "border-slate-800 bg-slate-950/70 hover:border-slate-700"
                  }`}
                >
                  <div
                    aria-hidden="true"
                    className="flex h-14 w-12 shrink-0 flex-col justify-between rounded-lg border border-slate-700/60 p-2 shadow-sm"
                    style={{ backgroundColor: option.bgHex }}
                  >
                    <span
                      className="h-1.5 w-6 rounded-full"
                      style={{ backgroundColor: option.accentHex }}
                    />
                    <div className="space-y-1">
                      <span
                        className="block h-1 w-full rounded-full opacity-90"
                        style={{ backgroundColor: option.inkHex }}
                      />
                      <span
                        className="block h-1 w-4/5 rounded-full opacity-75"
                        style={{ backgroundColor: option.inkHex }}
                      />
                      <span
                        className="block h-1 w-3/5 rounded-full opacity-60"
                        style={{ backgroundColor: option.inkHex }}
                      />
                    </div>
                  </div>

                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-semibold text-slate-100">
                      {option.title}
                    </p>
                    <p className="font-mono text-[11px] text-slate-400">
                      {option.subtitle}
                    </p>
                    <p className="text-xs leading-relaxed text-slate-400">
                      {option.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-4 border-t border-slate-800 pt-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 uppercase">
            <Contrast className="h-4 w-4 text-indigo-400" />
            <span>Pengaturan Kualitas & Kontras</span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor={dpiId}
                  className="text-xs font-medium text-slate-300"
                >
                  Resolusi Render (DPI)
                </label>
                <span className="font-mono text-xs font-semibold text-indigo-300">
                  {Number.isNaN(values.dpi) ? "-" : `${values.dpi} DPI`}
                </span>
              </div>
              <input
                id={dpiId}
                type="range"
                min={100}
                max={220}
                step={10}
                value={Number.isNaN(values.dpi) ? 150 : values.dpi}
                onChange={(e) => {
                  setField("dpi", Number(e.target.value));
                  setOutput(null);
                }}
                className="w-full accent-indigo-500"
              />
              <p className="text-[11px] text-slate-400">
                150 DPI ideal untuk baca layar; 200–220 DPI lebih tajam untuk
                cetak.
              </p>
              {fieldErrors.dpi && (
                <p role="alert" className="text-xs text-rose-400">
                  {fieldErrors.dpi}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor={contrastId}
                  className="text-xs font-medium text-slate-300"
                >
                  Kontras Teks
                </label>
                <span className="font-mono text-xs font-semibold text-indigo-300">
                  {Number.isNaN(values.contrast) ? "-" : `${values.contrast}%`}
                </span>
              </div>
              <input
                id={contrastId}
                type="range"
                min={80}
                max={150}
                step={5}
                value={Number.isNaN(values.contrast) ? 105 : values.contrast}
                onChange={(e) => {
                  setField("contrast", Number(e.target.value));
                  setOutput(null);
                }}
                className="w-full accent-indigo-500"
              />
              <p className="text-[11px] text-slate-400">
                Naikkan kontras bila teks hasil scan terasa pucat.
              </p>
              {fieldErrors.contrast && (
                <p role="alert" className="text-xs text-rose-400">
                  {fieldErrors.contrast}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <label
              htmlFor={grayscaleId}
              className="flex items-center gap-2.5 text-sm text-slate-200"
            >
              <input
                id={grayscaleId}
                type="checkbox"
                checked={values.grayscale}
                onChange={(e) => {
                  setField("grayscale", e.target.checked);
                  setOutput(null);
                }}
                className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
              />
              <span>
                Konversi ke skala abu-abu (ideal untuk cetak hitam-putih hemat
                tinta)
              </span>
            </label>

            {values.mode === "slide-dark-to-light" && (
              <label
                htmlFor={preserveLightId}
                className="flex items-center gap-2.5 text-sm text-slate-200"
              >
                <input
                  id={preserveLightId}
                  type="checkbox"
                  checked={values.preserveLightPages}
                  onChange={(e) => {
                    setField("preserveLightPages", e.target.checked);
                    setOutput(null);
                  }}
                  className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
                />
                <span>
                  Pertahankan halaman yang sudah berlatar terang (hanya balik
                  halaman gelap)
                </span>
              </label>
            )}
          </div>
        </div>
      </section>

      {doc && (
        <section className="space-y-4 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-indigo-400" />
              <h2 className="text-sm font-semibold text-slate-100">
                Pratinjau Langsung (Sebelum vs Sesudah)
              </h2>
              {previewMeta && (
                <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                  {previewMeta.isDark
                    ? `Latar gelap (lum ${previewMeta.avgLuminance})`
                    : `Latar terang (lum ${previewMeta.avgLuminance})`}
                  {previewMeta.skippedByPreserve ? " • Dipertahankan" : ""}
                </span>
              )}
            </div>

            {doc.pageCount > 1 && (
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
                <button
                  type="button"
                  onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                  disabled={previewPage <= 1 || isRenderingPreview}
                  aria-label="Halaman pratinjau sebelumnya"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="px-2 text-xs font-medium text-slate-300">
                  Hal {previewPage} / {doc.pageCount}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPreviewPage((p) => Math.min(doc.pageCount, p + 1))
                  }
                  disabled={previewPage >= doc.pageCount || isRenderingPreview}
                  aria-label="Halaman pratinjau berikutnya"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <p className="text-xs font-semibold text-slate-400 uppercase">
                Sebelum (Asli)
              </p>
              <div className="flex min-h-[220px] items-center justify-center overflow-hidden rounded-lg border border-slate-800 bg-slate-900/60 p-2">
                <canvas
                  ref={beforeCanvasRef}
                  className="max-h-[420px] max-w-full rounded shadow"
                />
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-indigo-500/30 bg-slate-950/70 p-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-indigo-300 uppercase">
                  Sesudah ({values.mode})
                </p>
                {isRenderingPreview && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                )}
              </div>
              <div className="flex min-h-[220px] items-center justify-center overflow-hidden rounded-lg border border-slate-800 bg-slate-900/60 p-2">
                <canvas
                  ref={afterCanvasRef}
                  className="max-h-[420px] max-w-full rounded shadow"
                />
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-1">
            {isProcessing && progress && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>
                    Memproses halaman {progress.current} dari {progress.total}
                    ...
                  </span>
                  <span className="font-mono">
                    {Math.round((progress.current / progress.total) * 100)}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-indigo-500 transition-all"
                    style={{
                      width: `${Math.round((progress.current / progress.total) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleConvertAll()}
              disabled={!doc || !isValid || isProcessing}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
            >
              {isProcessing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              <span>
                {isProcessing
                  ? "Mengonversi Semua Halaman..."
                  : `Konversi Semua Halaman (${doc.pageCount} Hal.)`}
              </span>
            </button>
          </div>
        </section>
      )}

      {output && doc && (
        <OutputRelayBar
          outputBytes={output.bytes}
          sourceName={doc.name}
          defaultSuffix={values.mode}
          pageCount={output.pageCount}
          currentTool="/invert-pdf"
        />
      )}
    </div>
  );
}
