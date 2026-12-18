import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Eraser,
  EyeOff,
  Loader2,
  ScanSearch,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { PDFDocument } from "pdf-lib";
import type * as pdfjsLib from "pdfjs-dist";
import { type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import type { ActiveDocument } from "../context/ActiveDocumentContext";
import { detectPiiAi } from "../lib/ai-lazy";
import {
  extractPageText,
  extractPageTextItems,
  loadPdfDocument,
  renderPageToCanvas,
} from "../lib/pdf-worker";
import {
  detectPiiRegex,
  findTextBoxesForTerms,
  type PiiMatch,
} from "../lib/pii-detect";

interface RedactBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface DetectedPiiItem {
  page: number;
  label: string;
  value: string;
}

type PiiScanMode = "regex" | "ai";

interface DragState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function isDuplicateBox(
  existing: readonly RedactBox[],
  candidate: { x: number; y: number; w: number; h: number },
): boolean {
  const eps = 0.005;
  return existing.some(
    (box) =>
      Math.abs(box.x - candidate.x) < eps &&
      Math.abs(box.y - candidate.y) < eps &&
      Math.abs(box.w - candidate.w) < eps &&
      Math.abs(box.h - candidate.h) < eps,
  );
}

function formatWorkerStatus(
  status: string,
  page: number,
  total: number,
): string {
  if (status === "running") {
    return `Menganalisis halaman ${page}/${total}...`;
  }
  if (status === "done" || status === "ready") {
    return `Model AI siap, memindai halaman ${page}/${total}...`;
  }
  return `Memuat model AI (${page}/${total})...`;
}

function normalizeRect(drag: DragState): {
  x: number;
  y: number;
  w: number;
  h: number;
} {
  const x = Math.min(drag.startX, drag.currentX);
  const y = Math.min(drag.startY, drag.currentY);
  const w = Math.abs(drag.currentX - drag.startX);
  const h = Math.abs(drag.currentY - drag.startY);
  return { x, y, w, h };
}

async function canvasToPngBytes(
  canvas: HTMLCanvasElement,
): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) {
        resolve(result);
      } else {
        reject(new Error("Gagal mengonversi halaman ke PNG"));
      }
    }, "image/png");
  });
  return new Uint8Array(await blob.arrayBuffer());
}

export function RedactPage() {
  const { confirm } = useConfirm();
  const [sourceDoc, setSourceDoc] = useState<{
    name: string;
    buffer: ArrayBuffer;
    pageCount: number;
  } | null>(null);
  const [pdfProxy, setPdfProxy] = useState<pdfjsLib.PDFDocumentProxy | null>(
    null,
  );
  const [currentPage, setCurrentPage] = useState(1);
  const [boxesByPage, setBoxesByPage] = useState<Record<number, RedactBox[]>>(
    {},
  );
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [isRendering, setIsRendering] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [isScanningPii, setIsScanningPii] = useState(false);
  const [scanMode, setScanMode] = useState<PiiScanMode | null>(null);
  const [hasScannedPii, setHasScannedPii] = useState(false);
  const [piiProgress, setPiiProgress] = useState(0);
  const [piiStatus, setPiiStatus] = useState("");
  const [detectedPii, setDetectedPii] = useState<DetectedPiiItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  const resetPiiScanState = () => {
    setIsScanningPii(false);
    setScanMode(null);
    setHasScannedPii(false);
    setPiiProgress(0);
    setPiiStatus("");
    setDetectedPii([]);
  };

  const loadBuffer = async (name: string, buffer: ArrayBuffer) => {
    setErrorMsg(null);
    setOutputBytes(null);
    setBoxesByPage({});
    setCurrentPage(1);
    resetPiiScanState();
    setIsRendering(true);
    try {
      const proxy = await loadPdfDocument(buffer);
      setPdfProxy(proxy);
      setSourceDoc({ name, buffer, pageCount: proxy.numPages });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memuat dokumen PDF.";
      setErrorMsg(message);
      toast.error(message);
      setPdfProxy(null);
      setSourceDoc(null);
    } finally {
      setIsRendering(false);
    }
  };

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    await loadBuffer(file.name, buffer);
  };

  const handleUseActiveDoc = async (doc: ActiveDocument) => {
    await loadBuffer(doc.name, doc.buffer);
  };

  useEffect(() => {
    if (!pdfProxy || !canvasRef.current) return;
    let cancelled = false;
    setIsRendering(true);

    renderPageToCanvas(pdfProxy, currentPage, canvasRef.current, 1.5)
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : "Gagal merender halaman.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsRendering(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pdfProxy, currentPage]);

  const currentBoxes = boxesByPage[currentPage] ?? [];

  const totalBoxes = useMemo(
    () =>
      Object.values(boxesByPage).reduce((sum, list) => sum + list.length, 0),
    [boxesByPage],
  );

  const allBoxesFlat = useMemo(() => {
    const items: Array<{ page: number; box: RedactBox; index: number }> = [];
    const pages = Object.keys(boxesByPage)
      .map(Number)
      .sort((a, b) => a - b);
    for (const page of pages) {
      const list = boxesByPage[page] ?? [];
      list.forEach((box, idx) => {
        items.push({ page, box, index: idx + 1 });
      });
    }
    return items;
  }, [boxesByPage]);

  const getRelativeCoords = (e: PointerEvent<HTMLDivElement>) => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) {
      return { x: 0, y: 0 };
    }
    return {
      x: clamp01((e.clientX - rect.left) / rect.width),
      y: clamp01((e.clientY - rect.top) / rect.height),
    };
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (isRendering || isApplying) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = getRelativeCoords(e);
    setDragState({ startX: x, startY: y, currentX: x, currentY: y });
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragState) return;
    const { x, y } = getRelativeCoords(e);
    setDragState((prev) =>
      prev ? { ...prev, currentX: x, currentY: y } : null,
    );
  };

  const handlePointerUp = () => {
    if (!dragState) return;
    const rect = normalizeRect(dragState);
    setDragState(null);

    if (rect.w < 0.008 || rect.h < 0.008) {
      return;
    }

    const newBox: RedactBox = {
      id: `${currentPage}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ...rect,
    };

    setBoxesByPage((prev) => ({
      ...prev,
      [currentPage]: [...(prev[currentPage] ?? []), newBox],
    }));
    setOutputBytes(null);
  };

  const removeBox = (page: number, id: string) => {
    setBoxesByPage((prev) => {
      const nextList = (prev[page] ?? []).filter((b) => b.id !== id);
      const next = { ...prev };
      if (nextList.length === 0) {
        delete next[page];
      } else {
        next[page] = nextList;
      }
      return next;
    });
    setOutputBytes(null);
  };

  const clearCurrentPageBoxes = async () => {
    if (currentBoxes.length === 0) return;
    const confirmed = await confirm({
      title: `Bersihkan ${currentBoxes.length} kotak redaksi di halaman ${currentPage}?`,
      description:
        "Semua area yang ditandai pada halaman ini akan dihapus sebelum redaksi diterapkan.",
      confirmLabel: "Bersihkan",
      tone: "danger",
    });
    if (!confirmed) return;
    setBoxesByPage((prev) => {
      const next = { ...prev };
      delete next[currentPage];
      return next;
    });
    setOutputBytes(null);
    toast.info(`Kotak redaksi halaman ${currentPage} dibersihkan.`);
  };

  const runPiiScan = async (mode: PiiScanMode) => {
    if (!sourceDoc || !pdfProxy || isScanningPii || isApplying) return;

    setIsScanningPii(true);
    setScanMode(mode);
    setHasScannedPii(false);
    setPiiProgress(0);
    setPiiStatus(
      mode === "ai"
        ? "Menyiapkan model Deteksi PII AI..."
        : "Memindai teks halaman...",
    );
    setErrorMsg(null);

    const numPages = sourceDoc.pageCount;
    const foundItems: DetectedPiiItem[] = [];
    const newBoxesByPage: Record<number, RedactBox[]> = {};

    try {
      for (let pageNum = 1; pageNum <= numPages; pageNum++) {
        const [pageText, textItems] = await Promise.all([
          extractPageText(pdfProxy, pageNum),
          extractPageTextItems(pdfProxy, pageNum),
        ]);

        let matches: PiiMatch[] = [];
        if (mode === "regex") {
          matches = detectPiiRegex(pageText);
        } else if (pageText.trim().length > 0) {
          matches = await detectPiiAi(pageText, (p, status) => {
            const overall = ((pageNum - 1 + p) / numPages) * 100;
            setPiiProgress(Math.min(100, Math.max(0, Math.round(overall))));
            setPiiStatus(formatWorkerStatus(status, pageNum, numPages));
          });
        }

        for (const match of matches) {
          foundItems.push({
            page: pageNum,
            label: match.label,
            value: match.value,
          });
        }

        if (matches.length > 0 && textItems.length > 0) {
          const matchedBoxes = findTextBoxesForTerms(textItems, matches);
          if (matchedBoxes.length > 0) {
            const existingPageBoxes = boxesByPage[pageNum] ?? [];
            const addedForPage: RedactBox[] = [];

            for (let idx = 0; idx < matchedBoxes.length; idx++) {
              const m = matchedBoxes[idx];
              if (!m) continue;
              const candidate = { x: m.x, y: m.y, w: m.w, h: m.h };
              if (
                !isDuplicateBox(existingPageBoxes, candidate) &&
                !isDuplicateBox(addedForPage, candidate)
              ) {
                addedForPage.push({
                  id: `pii-${pageNum}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
                  ...candidate,
                });
              }
            }

            if (addedForPage.length > 0) {
              newBoxesByPage[pageNum] = addedForPage;
            }
          }
        }

        setPiiProgress(Math.round((pageNum / numPages) * 100));
      }

      const addedPages = Object.keys(newBoxesByPage);
      if (addedPages.length > 0) {
        setBoxesByPage((prev) => {
          const next = { ...prev };
          for (const key of addedPages) {
            const pageNum = Number(key);
            const additions = newBoxesByPage[pageNum] ?? [];
            if (additions.length === 0) continue;
            const existing = next[pageNum] ?? [];
            const filtered = additions.filter(
              (box) => !isDuplicateBox(existing, box),
            );
            if (filtered.length > 0) {
              next[pageNum] = [...existing, ...filtered];
            }
          }
          return next;
        });
        setOutputBytes(null);
      }

      const addedBoxCount = Object.values(newBoxesByPage).reduce(
        (sum, list) => sum + list.length,
        0,
      );

      setDetectedPii(foundItems);
      setHasScannedPii(true);
      if (addedBoxCount > 0) {
        toast.success(`Menandai ${addedBoxCount} area sensitif`);
      } else if (foundItems.length > 0) {
        toast.info(`Ditemukan ${foundItems.length} item PII.`);
      } else {
        toast.info("Tidak ada data sensitif yang terdeteksi.");
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memindai PII pada dokumen.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsScanningPii(false);
      setPiiStatus("");
    }
  };

  const handleApplyRedaction = async () => {
    if (!sourceDoc || !pdfProxy || totalBoxes === 0) return;

    setIsApplying(true);
    setProgress(0);
    setErrorMsg(null);
    setOutputBytes(null);

    try {
      const srcPdf = await PDFDocument.load(sourceDoc.buffer.slice(0));
      const outPdf = await PDFDocument.create();
      const numPages = sourceDoc.pageCount;

      for (let pageNum = 1; pageNum <= numPages; pageNum++) {
        const boxes = boxesByPage[pageNum] ?? [];

        if (boxes.length === 0) {
          const [copied] = await outPdf.copyPages(srcPdf, [pageNum - 1]);
          if (copied) {
            outPdf.addPage(copied);
          }
        } else {
          const offscreen = document.createElement("canvas");
          await renderPageToCanvas(pdfProxy, pageNum, offscreen, 2.0);
          const ctx = offscreen.getContext("2d");
          if (!ctx) {
            throw new Error("Konteks kanvas 2D tidak tersedia.");
          }

          ctx.fillStyle = "#000000";
          for (const box of boxes) {
            ctx.fillRect(
              box.x * offscreen.width,
              box.y * offscreen.height,
              box.w * offscreen.width,
              box.h * offscreen.height,
            );
          }

          const pngBytes = await canvasToPngBytes(offscreen);
          const embeddedPng = await outPdf.embedPng(pngBytes);
          const origPage = srcPdf.getPage(pageNum - 1);
          const { width, height } = origPage.getSize();
          const newPage = outPdf.addPage([width, height]);
          newPage.drawImage(embeddedPng, { x: 0, y: 0, width, height });
        }

        setProgress(Math.round((pageNum / numPages) * 100));
      }

      const saved = await outPdf.save();
      setOutputBytes(saved);
      toast.success("Redaksi permanen berhasil diterapkan");
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal menerapkan redaksi permanen.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsApplying(false);
    }
  };

  const activeDragRect = dragState ? normalizeRect(dragState) : null;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <EyeOff className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Redaksi Permanen
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Seret pada halaman untuk menandai area sensitif. Halaman yang
              disensor akan dirasterisasi ulang (2x DPI) dengan blok hitam
              permanen sehingga teks di bawahnya terhapus total, sedangkan
              halaman tanpa redaksi tetap dipertahankan sebagai vektor.
            </p>
          </div>
        </div>
      </div>

      {!sourceDoc ? (
        <PdfDropzone
          onFilesSelected={handleFilesSelected}
          onUseActiveDoc={handleUseActiveDoc}
          label="Pilih atau seret file PDF untuk disensor"
          sampleId="redact-letter"
        />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-100">
                {sourceDoc.name}
              </p>
              <p className="text-xs text-slate-400">
                {sourceDoc.pageCount} halaman · {totalBoxes} kotak redaksi
                ditandai
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSourceDoc(null);
                setPdfProxy(null);
                setBoxesByPage({});
                setOutputBytes(null);
                resetPiiScanState();
              }}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              Ganti File
            </button>
          </div>

          <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
            <div className="space-y-3">
              <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={currentPage <= 1 || isRendering}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                    aria-label="Halaman sebelumnya"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="text-xs font-medium text-slate-200">
                    Halaman {currentPage} / {sourceDoc.pageCount}
                  </span>
                  <button
                    type="button"
                    disabled={currentPage >= sourceDoc.pageCount || isRendering}
                    onClick={() =>
                      setCurrentPage((p) =>
                        Math.min(sourceDoc.pageCount, p + 1),
                      )
                    }
                    className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                    aria-label="Halaman berikutnya"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                {currentBoxes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void clearCurrentPageBoxes()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-300 hover:border-rose-500/40 hover:text-rose-300"
                  >
                    <Eraser className="h-3.5 w-3.5" />
                    <span>Bersihkan Halaman</span>
                  </button>
                )}
              </div>

              <div className="relative overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-4">
                <div className="relative mx-auto inline-block select-none">
                  <canvas
                    ref={canvasRef}
                    className="block max-w-full rounded shadow-lg"
                  />
                  <div
                    ref={overlayRef}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    className="absolute inset-0 cursor-crosshair touch-none"
                  >
                    {currentBoxes.map((box, idx) => (
                      <div
                        key={box.id}
                        style={{
                          left: `${box.x * 100}%`,
                          top: `${box.y * 100}%`,
                          width: `${box.w * 100}%`,
                          height: `${box.h * 100}%`,
                        }}
                        className="group absolute border border-rose-400/80 bg-black/90"
                      >
                        <span className="absolute -top-5 left-0 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-semibold text-white opacity-90">
                          #{idx + 1}
                        </span>
                      </div>
                    ))}

                    {activeDragRect && (
                      <div
                        style={{
                          left: `${activeDragRect.x * 100}%`,
                          top: `${activeDragRect.y * 100}%`,
                          width: `${activeDragRect.w * 100}%`,
                          height: `${activeDragRect.h * 100}%`,
                        }}
                        className="absolute border-2 border-dashed border-indigo-400 bg-black/70"
                      />
                    )}
                  </div>

                  {isRendering && (
                    <div className="absolute inset-0 flex items-center justify-center bg-slate-950/60">
                      <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
                    </div>
                  )}
                </div>
              </div>
            </div>

            <aside className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="space-y-4">
                <div className="space-y-3 border-b border-slate-800 pb-4">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-indigo-400" />
                    <h3 className="text-sm font-semibold text-slate-100">
                      Asisten Deteksi PII
                    </h3>
                  </div>
                  <p className="text-xs text-slate-400">
                    Deteksi otomatis data sensitif di seluruh halaman untuk
                    ditandai sebagai kotak redaksi.
                  </p>
                  <div className="grid gap-2">
                    <button
                      type="button"
                      disabled={isScanningPii || isApplying}
                      onClick={() => void runPiiScan("regex")}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-100 transition-colors hover:border-indigo-500/50 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isScanningPii && scanMode === "regex" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ScanSearch className="h-3.5 w-3.5 text-indigo-400" />
                      )}
                      <span>Pindai PII Instan (Regex)</span>
                    </button>
                    <button
                      type="button"
                      disabled={isScanningPii || isApplying}
                      onClick={() => void runPiiScan("ai")}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isScanningPii && scanMode === "ai" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Cpu className="h-3.5 w-3.5" />
                      )}
                      <span>Deteksi PII AI (BERT)</span>
                    </button>
                  </div>

                  {isScanningPii && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
                        <span className="truncate">
                          {piiStatus || "Memindai PII..."}
                        </span>
                        <span className="font-mono">{piiProgress}%</span>
                      </div>
                      <div
                        role="progressbar"
                        aria-valuenow={piiProgress}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        className="h-2 overflow-hidden rounded-full bg-slate-800"
                      >
                        <div
                          className="h-full bg-indigo-500 transition-all"
                          style={{ width: `${piiProgress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {!isScanningPii && hasScannedPii && (
                    <div className="space-y-1.5">
                      {detectedPii.length === 0 ? (
                        <p className="rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-slate-400">
                          {scanMode === "ai"
                            ? "Tidak ada PII terdeteksi oleh model AI."
                            : "Tidak ada PII terdeteksi oleh pola standar."}
                        </p>
                      ) : (
                        <>
                          <p className="text-xs font-medium text-slate-300">
                            {detectedPii.length} item PII terdeteksi
                          </p>
                          <ul className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                            {detectedPii.map((item, idx) => (
                              <li
                                key={`${item.page}-${item.label}-${item.value}-${idx}`}
                              >
                                <button
                                  type="button"
                                  onClick={() => setCurrentPage(item.page)}
                                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-1.5 text-left text-xs transition-colors hover:border-indigo-500/50 hover:bg-slate-800"
                                >
                                  <span className="min-w-0 truncate text-slate-200">
                                    <span className="mr-1.5 rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-300">
                                      {item.label}
                                    </span>
                                    <span>{item.value}</span>
                                  </span>
                                  <span className="shrink-0 text-[11px] font-medium text-slate-400">
                                    Hal. {item.page}
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-100">
                      Daftar Kotak Redaksi
                    </h3>
                    <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                      {totalBoxes}
                    </span>
                  </div>

                  {allBoxesFlat.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-800 p-4 text-center text-xs text-slate-400">
                      Belum ada area yang ditandai. Klik dan seret di atas
                      halaman PDF untuk menambahkan kotak redaksi.
                    </p>
                  ) : (
                    <ul className="max-h-64 space-y-2 overflow-y-auto pr-1">
                      {allBoxesFlat.map(({ page, box, index }) => (
                        <li
                          key={box.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => setCurrentPage(page)}
                            className="text-left text-slate-200 hover:text-indigo-300"
                          >
                            <span className="font-semibold">Hal. {page}</span> ·
                            Kotak #{index}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeBox(page, box.id)}
                            aria-label={`Hapus kotak redaksi halaman ${page} nomor ${index}`}
                            className="rounded p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="space-y-3 border-t border-slate-800 pt-4">
                {isApplying && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs text-slate-300">
                      <span>Menerapkan redaksi...</span>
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
                  disabled={totalBoxes === 0 || isApplying}
                  onClick={handleApplyRedaction}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isApplying ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Memproses...</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="h-4 w-4" />
                      <span>Terapkan Redaksi Permanen</span>
                    </>
                  )}
                </button>
              </div>
            </aside>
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

          {outputBytes && (
            <OutputRelayBar
              outputBytes={outputBytes}
              sourceName={sourceDoc.name}
              defaultSuffix="redacted"
              pageCount={sourceDoc.pageCount}
              currentTool="/redact"
            />
          )}
        </div>
      )}
    </div>
  );
}
