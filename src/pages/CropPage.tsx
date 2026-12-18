import {
  ChevronLeft,
  ChevronRight,
  Crop,
  FileUp,
  Loader2,
  RotateCcw,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { PDFDocument } from "pdf-lib";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import { useZodForm } from "../hooks/useZodForm";
import { mmToPt, ptToMm } from "../lib/pdf-math";
import { loadPdfDocument, renderPageToCanvas } from "../lib/pdf-worker";
import { cropSchema } from "../lib/schemas";

interface LoadedCropDoc {
  name: string;
  buffer: ArrayBuffer;
  proxy: PDFDocumentProxy;
  numPages: number;
}

export function CropPage() {
  const { confirm } = useConfirm();
  const [doc, setDoc] = useState<LoadedCropDoc | null>(null);
  const [previewPage, setPreviewPage] = useState(1);
  const [pageSizeMm, setPageSizeMm] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isCropping, setIsCropping] = useState(false);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const proxyRef = useRef<PDFDocumentProxy | null>(null);

  const { values, fieldErrors, isValid, setField, reset } = useZodForm(
    cropSchema,
    {
      topMm: 0,
      rightMm: 0,
      bottomMm: 0,
      leftMm: 0,
    },
  );

  useEffect(() => {
    return () => {
      proxyRef.current?.cleanup().catch(() => {});
    };
  }, []);

  const hasNonZeroMargins =
    values.topMm !== 0 ||
    values.rightMm !== 0 ||
    values.bottomMm !== 0 ||
    values.leftMm !== 0;

  const loadFromBuffer = async (name: string, buffer: ArrayBuffer) => {
    setIsLoading(true);
    setErrorMsg(null);
    setOutputBytes(null);
    try {
      const proxy = await loadPdfDocument(buffer);
      if (proxyRef.current) {
        await proxyRef.current.cleanup();
      }
      proxyRef.current = proxy;
      setDoc({ name, buffer, proxy, numPages: proxy.numPages });
      setPreviewPage(1);
      toast.success(`"${name}" dimuat (${proxy.numPages} halaman).`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memuat file PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!doc || !canvasRef.current) {
      return;
    }
    let cancelled = false;

    const render = async () => {
      const page = await doc.proxy.getPage(previewPage);
      const viewport = page.getViewport({ scale: 1 });
      if (!cancelled) {
        setPageSizeMm({
          width: ptToMm(viewport.width),
          height: ptToMm(viewport.height),
        });
      }
      if (canvasRef.current && !cancelled) {
        await renderPageToCanvas(doc.proxy, previewPage, canvasRef.current, 1);
      }
    };

    render().catch((err) => {
      if (!cancelled) {
        const message =
          err instanceof Error ? err.message : "Gagal merender pratinjau.";
        setErrorMsg(message);
        toast.error(message);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [doc, previewPage]);

  const handleResetMargins = async () => {
    if (!hasNonZeroMargins) {
      return;
    }
    const confirmed = await confirm({
      title: "Reset nilai margin crop?",
      description:
        "Kembalikan seluruh margin atas, kanan, bawah, dan kiri ke 0 mm?",
      confirmLabel: "Reset",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }
    reset({ topMm: 0, rightMm: 0, bottomMm: 0, leftMm: 0 });
    setOutputBytes(null);
    setErrorMsg(null);
    toast.info("Margin crop direset ke 0 mm.");
  };

  const handleReplaceDoc = async () => {
    if (hasNonZeroMargins) {
      const confirmed = await confirm({
        title: "Ganti dokumen PDF?",
        description:
          "Pengaturan margin crop saat ini akan dihapus. Yakin ingin mengganti file PDF?",
        confirmLabel: "Ganti PDF",
        tone: "danger",
      });
      if (!confirmed) {
        return;
      }
    }
    setDoc(null);
    setOutputBytes(null);
    setErrorMsg(null);
  };

  const handleApplyCrop = async () => {
    if (!doc || !isValid) {
      return;
    }
    setIsCropping(true);
    setErrorMsg(null);
    try {
      const pdfDoc = await PDFDocument.load(doc.buffer);
      const topPt = mmToPt(values.topMm);
      const rightPt = mmToPt(values.rightMm);
      const bottomPt = mmToPt(values.bottomMm);
      const leftPt = mmToPt(values.leftMm);

      const pages = pdfDoc.getPages();
      for (let i = 0; i < pages.length; i++) {
        const page = pages[i];
        if (!page) {
          continue;
        }
        const media = page.getMediaBox();
        const nextWidth = media.width - leftPt - rightPt;
        const nextHeight = media.height - topPt - bottomPt;
        if (nextWidth <= 10 || nextHeight <= 10) {
          throw new Error(
            `Margin terlalu besar pada halaman ${i + 1}; sisa area crop kurang dari 10 pt.`,
          );
        }
        page.setCropBox(
          media.x + leftPt,
          media.y + bottomPt,
          nextWidth,
          nextHeight,
        );
      }

      const bytes = await pdfDoc.save();
      setOutputBytes(bytes);
      toast.success("Margin crop berhasil diterapkan.");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memotong margin halaman.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsCropping(false);
    }
  };

  const overlayPercentages = pageSizeMm
    ? {
        top: Math.min(
          90,
          Math.max(0, (values.topMm / pageSizeMm.height) * 100),
        ),
        right: Math.min(
          90,
          Math.max(0, (values.rightMm / pageSizeMm.width) * 100),
        ),
        bottom: Math.min(
          90,
          Math.max(0, (values.bottomMm / pageSizeMm.height) * 100),
        ),
        left: Math.min(
          90,
          Math.max(0, (values.leftMm / pageSizeMm.width) * 100),
        ),
      }
    : { top: 0, right: 0, bottom: 0, left: 0 };

  const marginFields: ReadonlyArray<{
    key: "topMm" | "rightMm" | "bottomMm" | "leftMm";
    label: string;
  }> = [
    { key: "topMm", label: "Margin Atas (mm)" },
    { key: "rightMm", label: "Margin Kanan (mm)" },
    { key: "bottomMm", label: "Margin Bawah (mm)" },
    { key: "leftMm", label: "Margin Kiri (mm)" },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold text-slate-100">
          Crop Margin PDF
        </h2>
        <p className="text-sm text-slate-400">
          Potong margin atas, kanan, bawah, dan kiri dalam milimeter dengan
          pratinjau langsung.
        </p>
      </div>

      {!doc ? (
        <PdfDropzone
          allowActiveDoc={true}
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
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5 lg:col-span-5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-100">
                  {doc.name}
                </p>
                <p className="text-xs text-slate-400">
                  {doc.numPages} halaman
                  {pageSizeMm
                    ? ` · ${pageSizeMm.width.toFixed(1)} × ${pageSizeMm.height.toFixed(1)} mm`
                    : ""}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {hasNonZeroMargins && (
                  <button
                    type="button"
                    onClick={() => void handleResetMargins()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleReplaceDoc()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                >
                  <FileUp className="h-3.5 w-3.5" />
                  <span>Ganti</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {marginFields.map(({ key, label }) => {
                const err = fieldErrors[key];
                const rawVal = values[key];
                return (
                  <div key={key}>
                    <label
                      htmlFor={`crop-${key}`}
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      {label}
                    </label>
                    <input
                      id={`crop-${key}`}
                      type="number"
                      min={0}
                      max={200}
                      step={0.5}
                      value={Number.isNaN(rawVal) ? "" : rawVal}
                      onChange={(e) => {
                        const num =
                          e.target.value === ""
                            ? Number.NaN
                            : Number(e.target.value);
                        setField(key, num);
                        setOutputBytes(null);
                      }}
                      aria-invalid={Boolean(err)}
                      className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                        err
                          ? "border-rose-500 focus:border-rose-400"
                          : "border-slate-700 focus:border-indigo-500"
                      }`}
                    />
                    {err && (
                      <p role="alert" className="mt-1 text-xs text-rose-400">
                        {err}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => void handleApplyCrop()}
              disabled={!isValid || isCropping}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isCropping ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Crop className="h-4 w-4" />
              )}
              <span>
                {isCropping ? "Memotong..." : "Terapkan Crop ke Semua Halaman"}
              </span>
            </button>
          </div>

          <div className="space-y-3 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5 lg:col-span-7">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-200">
                Pratinjau Area Crop
              </h3>
              <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
                <button
                  type="button"
                  aria-label="Halaman pratinjau sebelumnya"
                  onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                  disabled={previewPage <= 1}
                  className="rounded-lg p-1 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="px-2 text-xs text-slate-300">
                  {previewPage} / {doc.numPages}
                </span>
                <button
                  type="button"
                  aria-label="Halaman pratinjau berikutnya"
                  onClick={() =>
                    setPreviewPage((p) => Math.min(doc.numPages, p + 1))
                  }
                  disabled={previewPage >= doc.numPages}
                  className="rounded-lg p-1 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex max-h-[65vh] items-center justify-center overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-4">
              <div className="relative inline-block">
                <canvas
                  ref={canvasRef}
                  className="block max-w-full rounded bg-white shadow-xl"
                />
                <div
                  aria-hidden="true"
                  style={{
                    top: `${overlayPercentages.top}%`,
                    right: `${overlayPercentages.right}%`,
                    bottom: `${overlayPercentages.bottom}%`,
                    left: `${overlayPercentages.left}%`,
                  }}
                  className="pointer-events-none absolute border-2 border-dashed border-indigo-500 bg-indigo-500/5 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]"
                />
              </div>
            </div>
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

      {outputBytes && doc && (
        <OutputRelayBar
          outputBytes={outputBytes}
          sourceName={doc.name}
          defaultSuffix="cropped"
          pageCount={doc.numPages}
          currentTool="/crop"
        />
      )}
    </div>
  );
}
