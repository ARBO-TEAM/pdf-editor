import {
  AlertCircle,
  BookOpen,
  FileUp,
  Loader2,
  ScanSearch,
  Scissors,
} from "lucide-react";
import { PDFDocument } from "pdf-lib";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import { useZodForm } from "../hooks/useZodForm";
import { loadPdfDocument, renderPageToCanvas } from "../lib/pdf-worker";
import {
  bookSplitConfigSchema,
  buildBookSplitPdf,
  computeInkCoveragePercent,
  DEFAULT_BOOK_SPLIT_CONFIG,
  isBlankPageByCoverage,
  isLandscapeSpread,
} from "../lib/study-tools";

interface LoadedBookDoc {
  name: string;
  buffer: ArrayBuffer;
  totalPages: number;
  landscapeCount: number;
}

interface ScannedPageMetric {
  page: number;
  inkCoveragePercent: number;
}

interface BookSplitOutput {
  bytes: Uint8Array;
  outputPages: number;
  removedBlankCount: number;
  splitCount: number;
}

export function BookSplitPage() {
  const [doc, setDoc] = useState<LoadedBookDoc | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [scannedPages, setScannedPages] = useState<ScannedPageMetric[] | null>(
    null,
  );
  const [selectedBlankPages, setSelectedBlankPages] = useState<Set<number>>(
    () => new Set(),
  );
  const [showAllScanned, setShowAllScanned] = useState(false);
  const [output, setOutput] = useState<BookSplitOutput | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const form = useZodForm(bookSplitConfigSchema, DEFAULT_BOOK_SPLIT_CONFIG);

  const loadFromBuffer = async (name: string, buffer: ArrayBuffer) => {
    setIsLoading(true);
    setErrorMsg(null);
    setOutput(null);
    setScannedPages(null);
    setSelectedBlankPages(new Set());
    setShowAllScanned(false);
    try {
      const pdf = await PDFDocument.load(buffer);
      const totalPages = pdf.getPageCount();
      let landscapeCount = 0;
      for (let i = 0; i < totalPages; i++) {
        const { width, height } = pdf.getPage(i).getSize();
        if (isLandscapeSpread(width, height)) {
          landscapeCount += 1;
        }
      }
      setDoc({ name, buffer, totalPages, landscapeCount });
      toast.success(
        `"${name}" dimuat (${totalPages} halaman, ${landscapeCount} lanskap).`,
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memuat file PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  };

  const scanBlankPages = async (
    targetDoc: LoadedBookDoc,
    thresholdPercent: number,
  ): Promise<{ metrics: ScannedPageMetric[]; blanks: Set<number> }> => {
    setIsScanning(true);
    setScanProgress({ current: 0, total: targetDoc.totalPages });
    setErrorMsg(null);
    try {
      const proxy = await loadPdfDocument(targetDoc.buffer);
      const canvas = document.createElement("canvas");
      const metrics: ScannedPageMetric[] = [];
      const blanks = new Set<number>();

      try {
        for (let pageNum = 1; pageNum <= proxy.numPages; pageNum++) {
          const { width, height } = await renderPageToCanvas(
            proxy,
            pageNum,
            canvas,
            0.35,
          );
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          const inkCoveragePercent = ctx
            ? computeInkCoveragePercent(
                ctx.getImageData(0, 0, width, height).data,
              )
            : 0;
          metrics.push({ page: pageNum, inkCoveragePercent });
          if (isBlankPageByCoverage(inkCoveragePercent, thresholdPercent)) {
            blanks.add(pageNum);
          }
          setScanProgress({ current: pageNum, total: proxy.numPages });
        }
      } finally {
        await proxy.cleanup();
      }

      setScannedPages(metrics);
      setSelectedBlankPages(blanks);
      return { metrics, blanks };
    } finally {
      setIsScanning(false);
      setScanProgress(null);
    }
  };

  const handleScanBlankPages = async () => {
    if (!doc || !form.isValid) {
      return;
    }
    setOutput(null);
    try {
      const { blanks } = await scanBlankPages(
        doc,
        form.values.blankThresholdPercent,
      );
      toast.success(
        blanks.size > 0
          ? `Pemindaian selesai: ${blanks.size} halaman kosong terdeteksi.`
          : "Pemindaian selesai: tidak ada halaman putih kosong terdeteksi.",
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal memindai halaman kosong dari PDF.";
      setErrorMsg(message);
      toast.error(message);
    }
  };

  const handleThresholdChange = (nextThreshold: number) => {
    form.setField("blankThresholdPercent", nextThreshold);
    setOutput(null);
    if (scannedPages && Number.isFinite(nextThreshold)) {
      const nextBlanks = new Set<number>();
      for (const item of scannedPages) {
        if (isBlankPageByCoverage(item.inkCoveragePercent, nextThreshold)) {
          nextBlanks.add(item.page);
        }
      }
      setSelectedBlankPages(nextBlanks);
    }
  };

  const toggleBlankSelection = (pageNumber: number) => {
    setOutput(null);
    setSelectedBlankPages((prev) => {
      const next = new Set(prev);
      if (next.has(pageNumber)) {
        next.delete(pageNumber);
      } else {
        next.add(pageNumber);
      }
      return next;
    });
  };

  const handleProcess = async () => {
    if (!doc || !form.isValid) {
      return;
    }
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      let blanksToRemove = selectedBlankPages;
      if (form.values.removeBlankPages && scannedPages === null) {
        const scanned = await scanBlankPages(
          doc,
          form.values.blankThresholdPercent,
        );
        blanksToRemove = scanned.blanks;
      }

      if (
        form.values.removeBlankPages &&
        blanksToRemove.size >= doc.totalPages
      ) {
        const msg =
          "Semua halaman ditandai untuk dihapus. Batalkan centang minimal 1 halaman terlebih dahulu.";
        setErrorMsg(msg);
        toast.error(msg);
        return;
      }

      const result = await buildBookSplitPdf(
        doc.buffer,
        form.values,
        blanksToRemove,
      );
      setOutput(result);
      toast.success(
        `Selesai: ${result.outputPages} halaman, ${result.removedBlankCount} halaman kosong dihapus`,
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memproses buku scan.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsProcessing(false);
    }
  };

  const detectedBlankMetrics = useMemo(() => {
    if (!scannedPages) {
      return [];
    }
    return scannedPages.filter(
      (item) =>
        isBlankPageByCoverage(
          item.inkCoveragePercent,
          form.values.blankThresholdPercent,
        ) || selectedBlankPages.has(item.page),
    );
  }, [scannedPages, form.values.blankThresholdPercent, selectedBlankPages]);

  const visibleScannedMetrics = showAllScanned
    ? (scannedPages ?? [])
    : detectedBlankMetrics;

  const busy = isLoading || isScanning || isProcessing;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-1">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <BookOpen className="h-5 w-5" />
          </span>
          <h2 className="text-xl font-semibold text-slate-100">
            Pisah Buku Scan &amp; Hapus Halaman Kosong
          </h2>
        </div>
        <p className="text-sm text-slate-400">
          Belah halaman pindaian dua muka (2-up) menjadi halaman tunggal sesuai
          arah baca dan hapus halaman putih kosong secara otomatis.
        </p>
      </div>

      {!doc ? (
        <PdfDropzone
          allowActiveDoc={true}
          sampleId="book-spread"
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
                {doc.totalPages} halaman total · {doc.landscapeCount} halaman
                lanskap (2-up)
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setDoc(null);
                setOutput(null);
                setErrorMsg(null);
                setScannedPages(null);
                setSelectedBlankPages(new Set());
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>Ganti PDF</span>
            </button>
          </div>

          <div className="space-y-5 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={form.values.splitSpreads}
                    onChange={(e) => {
                      form.setField("splitSpreads", e.target.checked);
                      setOutput(null);
                    }}
                    className="mt-0.5 h-4 w-4 rounded border-slate-700 accent-indigo-500"
                  />
                  <div>
                    <span className="block text-sm font-medium text-slate-100">
                      Belah halaman dua muka (2-up)
                    </span>
                    <span className="text-xs text-slate-400">
                      Pisahkan tiap lembar buku scan kiri dan kanan menjadi dua
                      halaman terpisah.
                    </span>
                  </div>
                </label>

                <fieldset
                  disabled={!form.values.splitSpreads}
                  className="space-y-3 disabled:opacity-50"
                >
                  <div>
                    <span className="mb-1.5 block text-xs font-medium text-slate-300">
                      Arah baca
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { value: "ltr", label: "Kiri ke Kanan" },
                          {
                            value: "rtl",
                            label: "Kanan ke Kiri (Arab/Manga)",
                          },
                        ] as const
                      ).map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => {
                            form.setField("readingOrder", option.value);
                            setOutput(null);
                          }}
                          className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                            form.values.readingOrder === option.value
                              ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                              : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600"
                          }`}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label
                        htmlFor="book-split-ratio"
                        className="text-xs font-medium text-slate-300"
                      >
                        Garis belah (%)
                      </label>
                      <span className="text-xs text-slate-400">35% – 65%</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={35}
                        max={65}
                        step={1}
                        aria-label="Penggeser garis belah"
                        value={
                          Number.isFinite(form.values.splitRatioPercent)
                            ? Math.min(
                                65,
                                Math.max(35, form.values.splitRatioPercent),
                              )
                            : 50
                        }
                        onChange={(e) => {
                          form.setField(
                            "splitRatioPercent",
                            Number(e.target.value),
                          );
                          setOutput(null);
                        }}
                        className="flex-1 accent-indigo-500"
                      />
                      <input
                        id="book-split-ratio"
                        type="number"
                        min={35}
                        max={65}
                        step={1}
                        value={
                          Number.isNaN(form.values.splitRatioPercent)
                            ? ""
                            : form.values.splitRatioPercent
                        }
                        onChange={(e) => {
                          const num =
                            e.target.value === ""
                              ? Number.NaN
                              : Number(e.target.value);
                          form.setField("splitRatioPercent", num);
                          setOutput(null);
                        }}
                        aria-invalid={Boolean(
                          form.fieldErrors.splitRatioPercent,
                        )}
                        className={`w-20 rounded-xl border bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 focus:outline-none ${
                          form.fieldErrors.splitRatioPercent
                            ? "border-rose-500"
                            : "border-slate-700 focus:border-indigo-500"
                        }`}
                      />
                    </div>
                    {form.fieldErrors.splitRatioPercent && (
                      <p role="alert" className="mt-1 text-xs text-rose-400">
                        {form.fieldErrors.splitRatioPercent}
                      </p>
                    )}
                  </div>

                  <label className="flex items-center gap-2.5 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={form.values.skipPortraitPages}
                      onChange={(e) => {
                        form.setField("skipPortraitPages", e.target.checked);
                        setOutput(null);
                      }}
                      className="h-4 w-4 rounded border-slate-700 accent-indigo-500"
                    />
                    <span>Biarkan halaman potret utuh (mis. sampul)</span>
                  </label>
                </fieldset>
              </div>

              <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={form.values.removeBlankPages}
                    onChange={(e) => {
                      form.setField("removeBlankPages", e.target.checked);
                      setOutput(null);
                    }}
                    className="mt-0.5 h-4 w-4 rounded border-slate-700 accent-indigo-500"
                  />
                  <div>
                    <span className="block text-sm font-medium text-slate-100">
                      Hapus halaman putih kosong otomatis
                    </span>
                    <span className="text-xs text-slate-400">
                      Deteksi halaman dengan persentase piksel gelap di bawah
                      ambang batas.
                    </span>
                  </div>
                </label>

                <fieldset
                  disabled={!form.values.removeBlankPages}
                  className="space-y-3 disabled:opacity-50"
                >
                  <div>
                    <label
                      htmlFor="book-blank-threshold"
                      className="mb-1.5 block text-xs font-medium text-slate-300"
                    >
                      Ambang tinta kosong (%, 0.1 – 5)
                    </label>
                    <input
                      id="book-blank-threshold"
                      type="number"
                      min={0.1}
                      max={5}
                      step={0.1}
                      value={
                        Number.isNaN(form.values.blankThresholdPercent)
                          ? ""
                          : form.values.blankThresholdPercent
                      }
                      onChange={(e) => {
                        const num =
                          e.target.value === ""
                            ? Number.NaN
                            : Number(e.target.value);
                        handleThresholdChange(num);
                      }}
                      aria-invalid={Boolean(
                        form.fieldErrors.blankThresholdPercent,
                      )}
                      className={`w-32 rounded-xl border bg-slate-950 px-3 py-1.5 text-sm text-slate-100 focus:outline-none ${
                        form.fieldErrors.blankThresholdPercent
                          ? "border-rose-500"
                          : "border-slate-700 focus:border-indigo-500"
                      }`}
                    />
                    {form.fieldErrors.blankThresholdPercent && (
                      <p role="alert" className="mt-1 text-xs text-rose-400">
                        {form.fieldErrors.blankThresholdPercent}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleScanBlankPages()}
                    disabled={!form.isValid || busy}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isScanning ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ScanSearch className="h-4 w-4" />
                    )}
                    <span>
                      {isScanning && scanProgress
                        ? `Memindai (${scanProgress.current}/${scanProgress.total})...`
                        : "Pindai Halaman Kosong"}
                    </span>
                  </button>
                </fieldset>
              </div>
            </div>

            {scannedPages !== null && (
              <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Hasil Pindai Halaman Kosong
                    </h3>
                    <p className="text-xs text-slate-400">
                      {selectedBlankPages.size} dari {scannedPages.length}{" "}
                      halaman ditandai untuk dihapus. Centang atau batalkan
                      sesuai kebutuhan.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAllScanned((prev) => !prev)}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    {showAllScanned
                      ? "Tampilkan Terdeteksi Saja"
                      : `Tampilkan Semua (${scannedPages.length})`}
                  </button>
                </div>

                {visibleScannedMetrics.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Tidak ada halaman kosong terdeteksi pada ambang{" "}
                    {form.values.blankThresholdPercent}%. Klik &ldquo;Tampilkan
                    Semua&rdquo; untuk memeriksa cakupan tinta tiap halaman.
                  </p>
                ) : (
                  <div className="grid max-h-56 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3 md:grid-cols-4">
                    {visibleScannedMetrics.map((metric) => {
                      const checked = selectedBlankPages.has(metric.page);
                      return (
                        <label
                          key={metric.page}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition-colors ${
                            checked
                              ? "border-rose-500/60 bg-rose-500/10 text-slate-100"
                              : "border-slate-800 bg-slate-900/70 text-slate-300"
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleBlankSelection(metric.page)}
                              className="h-3.5 w-3.5 rounded border-slate-700 accent-indigo-500"
                            />
                            <span className="font-medium">
                              Hal. {metric.page}
                            </span>
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {metric.inkCoveragePercent.toFixed(2)}%
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void handleProcess()}
                disabled={!form.isValid || busy}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isProcessing || isScanning ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Scissors className="h-4 w-4" />
                )}
                <span>
                  {isScanning && scanProgress
                    ? `Memindai (${scanProgress.current}/${scanProgress.total})...`
                    : isProcessing
                      ? "Memproses..."
                      : "Proses Buku Scan"}
                </span>
              </button>
              {output && (
                <span className="text-xs text-slate-400">
                  Hasil: {output.outputPages} halaman · {output.splitCount}{" "}
                  spread dibelah · {output.removedBlankCount} halaman kosong
                  dihapus
                </span>
              )}
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {output && (
            <OutputRelayBar
              outputBytes={output.bytes}
              sourceName={doc.name}
              defaultSuffix="buku-rapi"
              pageCount={output.outputPages}
              currentTool="/book-split"
            />
          )}
        </div>
      )}
    </div>
  );
}
