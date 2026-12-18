import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Contrast,
  Download,
  FileSearch,
  FileText,
  Loader2,
  Printer,
  Trash2,
} from "lucide-react";
import { PDFDocument } from "pdf-lib";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import type { ActiveDocument } from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import { formatOutputFilename } from "../lib/pdf-math";
import {
  extractEmbeddedImages,
  loadPdfDocument,
  renderPageToCanvas,
} from "../lib/pdf-worker";
import {
  applyGrayscaleToRgba,
  estimateImageDpi,
  evaluateDpiStatus,
  formatDpiReportCsv,
  type ImageDpiReportRow,
  type PrintCheckConfig,
  printCheckConfigSchema,
} from "../lib/print-media";

interface LoadedPdfState {
  name: string;
  buffer: ArrayBuffer;
  pageCount: number;
  pageSizes: Array<{ width: number; height: number }>;
  sizeBytes: number;
}

interface ScannedImageItem {
  id: string;
  page: number;
  imageIndex: number;
  pixelWidth: number;
  pixelHeight: number;
  estimatedDpi: number;
  dataUrl: string;
}

const DEFAULT_PRINT_CHECK_CONFIG: PrintCheckConfig = {
  mode: "grayscale",
  renderDpi: 200,
  minDpiThreshold: 300,
};

function downloadTextFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function canvasToImageBytes(
  canvas: HTMLCanvasElement,
  mimeType: "image/jpeg" | "image/png",
  quality?: number,
): Promise<Uint8Array> {
  return new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error("Gagal mengonversi halaman menjadi gambar."));
          return;
        }
        resolve(new Uint8Array(await blob.arrayBuffer()));
      },
      mimeType,
      quality,
    );
  });
}

export function PrintCheckPage() {
  const { confirm } = useConfirm();
  const { values, isValid, setField } = useZodForm(
    printCheckConfigSchema,
    DEFAULT_PRINT_CHECK_CONFIG,
  );

  const [doc, setDoc] = useState<LoadedPdfState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isScanningDpi, setIsScanningDpi] = useState(false);
  const [dpiScanDone, setDpiScanDone] = useState(false);
  const [scannedImages, setScannedImages] = useState<ScannedImageItem[]>([]);
  const [dpiError, setDpiError] = useState<string | null>(null);

  const [isConverting, setIsConverting] = useState(false);
  const [convertProgress, setConvertProgress] = useState(0);
  const [convertError, setConvertError] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);

  const loadPdfFile = async (name: string, rawBuffer: ArrayBuffer) => {
    setLoadError(null);
    setDpiError(null);
    setConvertError(null);
    setDpiScanDone(false);
    setScannedImages([]);
    setOutputBytes(null);
    setConvertProgress(0);

    try {
      const safeBuffer = rawBuffer.slice(0);
      const pdfDoc = await PDFDocument.load(safeBuffer.slice(0), {
        ignoreEncryption: true,
      });
      const pageSizes = pdfDoc.getPages().map((page) => {
        const { width, height } = page.getSize();
        return { width, height };
      });
      setDoc({
        name,
        buffer: safeBuffer,
        pageCount: pageSizes.length,
        pageSizes,
        sizeBytes: safeBuffer.byteLength,
      });
      toast.success(`Berhasil memuat "${name}" (${pageSizes.length} halaman).`);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Gagal membaca file PDF. Pastikan file tidak rusak.";
      setLoadError(msg);
      toast.error(msg);
    }
  };

  const handleClearDoc = async () => {
    if (!doc) return;
    const ok = await confirm({
      title: "Ganti dokumen PDF?",
      description: `Hapus "${doc.name}" dari lembar kerja Grayscale & Cek DPI beserta hasil pemeriksaan saat ini?`,
      confirmLabel: "Hapus",
      tone: "danger",
    });
    if (!ok) return;
    setDoc(null);
    setDpiScanDone(false);
    setScannedImages([]);
    setOutputBytes(null);
    setDpiError(null);
    setConvertError(null);
    toast.info("Dokumen dibersihkan.");
  };

  const handleRunDpiCheck = async () => {
    if (!doc) return;
    setIsScanningDpi(true);
    setDpiError(null);
    setDpiScanDone(false);
    setScannedImages([]);

    try {
      const embedded = await extractEmbeddedImages(doc.buffer.slice(0));
      const perPageCount = new Map<number, number>();
      const items: ScannedImageItem[] = embedded.map((img) => {
        const nextIdx = (perPageCount.get(img.page) ?? 0) + 1;
        perPageCount.set(img.page, nextIdx);
        const pageSize = doc.pageSizes[img.page - 1] ?? {
          width: 595.28,
          height: 841.89,
        };
        const estimatedDpi = estimateImageDpi(
          img.width,
          img.height,
          pageSize.width,
          pageSize.height,
        );
        return {
          id: img.id,
          page: img.page,
          imageIndex: nextIdx,
          pixelWidth: img.width,
          pixelHeight: img.height,
          estimatedDpi,
          dataUrl: img.dataUrl,
        };
      });

      setScannedImages(items);
      setDpiScanDone(true);

      if (items.length === 0) {
        toast.success(
          "PDF berbasis vektor penuh — tidak ada gambar raster berisiko pecah.",
        );
      } else {
        const lowCount = items.filter(
          (item) =>
            evaluateDpiStatus(item.estimatedDpi, values.minDpiThreshold) ===
            "peringatan",
        ).length;
        if (lowCount > 0) {
          toast.warning(
            `${items.length} gambar diperiksa: ${lowCount} gambar di bawah ${values.minDpiThreshold} DPI.`,
          );
        } else {
          toast.success(
            `Semua ${items.length} gambar memenuhi standar >= ${values.minDpiThreshold} DPI.`,
          );
        }
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Gagal memeriksa resolusi gambar pada PDF.";
      setDpiError(msg);
      toast.error(msg);
    } finally {
      setIsScanningDpi(false);
    }
  };

  const reportRows = useMemo<
    Array<ImageDpiReportRow & { id: string; dataUrl: string }>
  >(
    () =>
      scannedImages.map((item) => ({
        id: item.id,
        dataUrl: item.dataUrl,
        page: item.page,
        imageIndex: item.imageIndex,
        pixelWidth: item.pixelWidth,
        pixelHeight: item.pixelHeight,
        estimatedDpi: item.estimatedDpi,
        status: evaluateDpiStatus(item.estimatedDpi, values.minDpiThreshold),
      })),
    [scannedImages, values.minDpiThreshold],
  );

  const summary = useMemo(() => {
    const readyCount = reportRows.filter(
      (row) => row.status === "siap-cetak",
    ).length;
    const lowCount = reportRows.length - readyCount;
    return {
      totalPages: doc?.pageCount ?? 0,
      totalImages: reportRows.length,
      readyCount,
      lowCount,
    };
  }, [doc?.pageCount, reportRows]);

  const handleDownloadCsv = () => {
    if (!doc || !dpiScanDone) return;
    const csv = formatDpiReportCsv(reportRows, values.minDpiThreshold);
    const filename = formatOutputFilename(doc.name, "laporan-dpi", "csv");
    downloadTextFile(csv, filename, "text/csv;charset=utf-8");
    toast.success(`Laporan DPI diunduh: ${filename}`);
  };

  const handleConvertGrayscale = async () => {
    if (!doc || !isValid) return;
    setIsConverting(true);
    setConvertError(null);
    setOutputBytes(null);
    setConvertProgress(0);

    try {
      const proxy = await loadPdfDocument(doc.buffer.slice(0));
      const outPdf = await PDFDocument.create();
      const scale = values.renderDpi / 72;
      const usePng = values.mode === "high-contrast-bw";

      try {
        for (let pageNum = 1; pageNum <= proxy.numPages; pageNum++) {
          const canvas = document.createElement("canvas");
          await renderPageToCanvas(proxy, pageNum, canvas, scale);
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            throw new Error("Kanvas 2D tidak tersedia di browser ini.");
          }

          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          applyGrayscaleToRgba(imageData.data, values.mode, 165);
          ctx.putImageData(imageData, 0, 0);

          const bytes = usePng
            ? await canvasToImageBytes(canvas, "image/png")
            : await canvasToImageBytes(canvas, "image/jpeg", 0.9);
          const embedded = usePng
            ? await outPdf.embedPng(bytes)
            : await outPdf.embedJpg(bytes);

          const origSize = doc.pageSizes[pageNum - 1] ?? {
            width: canvas.width / scale,
            height: canvas.height / scale,
          };
          const outPage = outPdf.addPage([origSize.width, origSize.height]);
          outPage.drawImage(embedded, {
            x: 0,
            y: 0,
            width: origSize.width,
            height: origSize.height,
          });

          setConvertProgress(Math.round((pageNum / proxy.numPages) * 100));
        }
      } finally {
        await proxy.cleanup();
      }

      const saved = await outPdf.save();
      setOutputBytes(saved);
      toast.success(
        `Berhasil mengonversi ${doc.pageCount} halaman ke ${
          values.mode === "high-contrast-bw"
            ? "Hitam Putih Kontras Tinggi"
            : "Grayscale"
        } (${values.renderDpi} DPI).`,
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Gagal mengonversi PDF ke grayscale.";
      setConvertError(msg);
      toast.error(msg);
    } finally {
      setIsConverting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <Printer className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Grayscale &amp; Cek Resolusi DPI
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Periksa kesiapan resolusi gambar tertanam (preflight 300 DPI)
              sebelum naik cetak, atau konversi dokumen ke grayscale hemat tinta
              dan hitam putih kontras tinggi.
            </p>
          </div>
        </div>
      </div>

      {!doc ? (
        <PdfDropzone
          onFilesSelected={async (files) => {
            const file = files[0];
            if (!file) return;
            await loadPdfFile(file.name, await file.arrayBuffer());
          }}
          onUseActiveDoc={async (activeDoc: ActiveDocument) => {
            await loadPdfFile(activeDoc.name, activeDoc.buffer);
          }}
          label="Pilih atau seret file PDF untuk pemeriksaan DPI & konversi grayscale"
          sampleId="print-dpi-check"
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
              <FileText className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-100">
                {doc.name}
              </p>
              <p className="text-xs text-slate-400">
                {doc.pageCount} halaman &middot;{" "}
                {Math.max(1, Math.round(doc.sizeBytes / 1024)).toLocaleString(
                  "id-ID",
                )}{" "}
                KB
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleClearDoc()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-rose-500/40 hover:text-rose-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Ganti File</span>
          </button>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{loadError}</span>
        </div>
      )}

      {doc && (
        <div className="space-y-6">
          <section
            aria-label="Cek Resolusi Gambar (Preflight DPI)"
            className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-indigo-400">
                  <FileSearch className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">
                    1. Cek Resolusi Gambar (Preflight DPI)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Memindai gambar tertanam di setiap halaman untuk mendeteksi
                    gambar beresolusi rendah yang berpotensi pecah saat dicetak.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-300">
                  Ambang Minimum:
                </span>
                {([300, 150] as const).map((threshold) => (
                  <button
                    key={threshold}
                    type="button"
                    onClick={() => setField("minDpiThreshold", threshold)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      values.minDpiThreshold === threshold
                        ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                        : "border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    {threshold} DPI
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={isScanningDpi}
                onClick={() => void handleRunDpiCheck()}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-600 disabled:opacity-50 sm:text-sm"
              >
                {isScanningDpi ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Memeriksa Resolusi...</span>
                  </>
                ) : (
                  <>
                    <FileSearch className="h-4 w-4" />
                    <span>Periksa Resolusi Gambar</span>
                  </>
                )}
              </button>

              {dpiScanDone && (
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-100 transition-colors hover:border-indigo-500/50 hover:bg-slate-700 sm:text-sm"
                >
                  <Download className="h-4 w-4" />
                  <span>Unduh Laporan DPI (.csv)</span>
                </button>
              )}
            </div>

            {dpiError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{dpiError}</span>
              </div>
            )}

            {dpiScanDone && (
              <div className="space-y-4 pt-1">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                    <p className="text-[11px] font-medium text-slate-400">
                      Total Halaman
                    </p>
                    <p className="mt-1 font-mono text-lg font-semibold text-slate-100">
                      {summary.totalPages}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                    <p className="text-[11px] font-medium text-slate-400">
                      Total Gambar
                    </p>
                    <p className="mt-1 font-mono text-lg font-semibold text-slate-100">
                      {summary.totalImages}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--c-ok-ink)]/25 bg-[var(--c-ok-bg)] p-3">
                    <p className="text-[11px] font-medium text-[var(--c-ok-ink)]">
                      Siap Cetak
                    </p>
                    <p className="mt-1 font-mono text-lg font-semibold text-[var(--c-ok-ink)]">
                      {summary.readyCount}
                    </p>
                  </div>
                  <div
                    className={`rounded-xl border p-3 ${
                      summary.lowCount > 0
                        ? "border-[var(--c-err-ink)]/30 bg-[var(--c-err-bg)]"
                        : "border-slate-800 bg-slate-950/70"
                    }`}
                  >
                    <p
                      className={`text-[11px] font-medium ${
                        summary.lowCount > 0
                          ? "text-[var(--c-err-ink)]"
                          : "text-slate-400"
                      }`}
                    >
                      Resolusi Rendah
                    </p>
                    <p
                      className={`mt-1 font-mono text-lg font-semibold ${
                        summary.lowCount > 0
                          ? "text-[var(--c-err-ink)]"
                          : "text-slate-100"
                      }`}
                    >
                      {summary.lowCount}
                    </p>
                  </div>
                </div>

                {reportRows.length === 0 ? (
                  <div className="flex items-center gap-3 rounded-xl border border-[var(--c-ok-ink)]/30 bg-[var(--c-ok-bg)] px-4 py-3.5 text-sm font-medium text-[var(--c-ok-ink)]">
                    <CheckCircle2 className="h-5 w-5 shrink-0" />
                    <span>
                      PDF berbasis vektor penuh (tajam di semua ukuran cetak).
                    </span>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-800">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="border-b border-slate-800 bg-slate-950/80 text-slate-400">
                        <tr>
                          <th className="px-3 py-2.5 font-medium">Pratinjau</th>
                          <th className="px-3 py-2.5 font-medium">Halaman</th>
                          <th className="px-3 py-2.5 font-medium">
                            Dimensi Piksel
                          </th>
                          <th className="px-3 py-2.5 font-medium">
                            Estimasi DPI
                          </th>
                          <th className="px-3 py-2.5 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800 bg-slate-900/40">
                        {reportRows.map((row) => (
                          <tr key={row.id}>
                            <td className="px-3 py-2">
                              <img
                                src={row.dataUrl}
                                alt={`Halaman ${row.page} gambar ${row.imageIndex}`}
                                className="h-10 w-10 rounded-lg border border-slate-800 bg-slate-950 object-contain"
                              />
                            </td>
                            <td className="px-3 py-2 font-medium text-slate-200">
                              Hal {row.page} &middot; #{row.imageIndex}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-300">
                              {row.pixelWidth} &times; {row.pixelHeight} px
                            </td>
                            <td className="px-3 py-2 font-mono font-semibold text-slate-100">
                              {row.estimatedDpi} DPI
                            </td>
                            <td className="px-3 py-2">
                              {row.status === "siap-cetak" ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--c-ok-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--c-ok-ink)]">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>
                                    Siap Cetak &gt;= {values.minDpiThreshold}{" "}
                                    DPI
                                  </span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--c-err-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--c-err-ink)]">
                                  <AlertTriangle className="h-3.5 w-3.5" />
                                  <span>Resolusi Rendah</span>
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </section>

          <section
            aria-label="Konversi ke Grayscale atau Hitam Putih"
            className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5"
          >
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-indigo-400">
                <Contrast className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  2. Konversi ke Grayscale / Hitam Putih
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Render ulang setiap halaman menjadi abu-abu hemat tinta atau
                  hitam putih kontras tinggi dengan ukuran halaman asli tetap
                  terjaga.
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  {
                    value: "grayscale",
                    title: "Grayscale Murni (Hemat Tinta)",
                    desc: "Gradasi abu-abu halus untuk foto, grafik, dan cetak kantor hemat warna.",
                  },
                  {
                    value: "high-contrast-bw",
                    title: "Hitam Putih Kontras Tinggi",
                    desc: "Teks dan garis sangat tajam dengan ambang kontras untuk fotokopi & scan.",
                  },
                ] as const
              ).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setField("mode", option.value)}
                  className={`rounded-xl border p-3.5 text-left transition-colors ${
                    values.mode === option.value
                      ? "border-indigo-500 bg-indigo-500/15"
                      : "border-slate-700 bg-slate-950/60 hover:bg-slate-800/70"
                  }`}
                >
                  <p className="text-xs font-semibold text-slate-100 sm:text-sm">
                    {option.title}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">{option.desc}</p>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-medium text-slate-300">
                Resolusi Render:
              </span>
              {([150, 200, 300] as const).map((dpi) => (
                <button
                  key={dpi}
                  type="button"
                  onClick={() => setField("renderDpi", dpi)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    values.renderDpi === dpi
                      ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                      : "border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  {dpi} DPI
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={isConverting || !isValid}
              onClick={() => void handleConvertGrayscale()}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-600 disabled:opacity-50 sm:text-sm"
            >
              {isConverting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Mengonversi... ({convertProgress}%)</span>
                </>
              ) : (
                <>
                  <Contrast className="h-4 w-4" />
                  <span>Konversi ke Grayscale PDF</span>
                </>
              )}
            </button>

            {isConverting && (
              <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>Merender &amp; mengonversi warna halaman...</span>
                  <span className="font-mono">{convertProgress}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-indigo-500 transition-all"
                    style={{ width: `${convertProgress}%` }}
                  />
                </div>
              </div>
            )}

            {convertError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{convertError}</span>
              </div>
            )}

            {outputBytes && (
              <OutputRelayBar
                outputBytes={outputBytes}
                sourceName={doc.name}
                defaultSuffix="grayscale"
                pageCount={doc.pageCount}
                currentTool="/print-check"
              />
            )}
          </section>
        </div>
      )}
    </div>
  );
}
