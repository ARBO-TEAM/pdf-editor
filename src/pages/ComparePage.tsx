import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Diff,
  Loader2,
  Search,
  Trash2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useCallback, useEffect, useRef, useState } from "react";
import { PdfDropzone } from "../components/PdfDropzone";
import { semanticSearchPages } from "../lib/ai-lazy";
import {
  extractPageText,
  loadPdfDocument,
  renderPageToCanvas,
} from "../lib/pdf-worker";

type CompareMode = "side-by-side" | "pixel-diff";

interface CompareSlot {
  name: string;
  proxy: PDFDocumentProxy;
  numPages: number;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.25;
const PIXEL_DIFF_THRESHOLD = 28;

export function ComparePage() {
  const [slotA, setSlotA] = useState<CompareSlot | null>(null);
  const [slotB, setSlotB] = useState<CompareSlot | null>(null);
  const [mode, setMode] = useState<CompareMode>("side-by-side");
  const [pageA, setPageA] = useState(1);
  const [pageB, setPageB] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [isAligning, setIsAligning] = useState(false);
  const [alignStatus, setAlignStatus] = useState("");
  const [matchBadge, setMatchBadge] = useState<string | null>(null);
  const [matchMessage, setMatchMessage] = useState<string | null>(null);
  const [diffRatio, setDiffRatio] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canvasARef = useRef<HTMLCanvasElement>(null);
  const canvasBRef = useRef<HTMLCanvasElement>(null);
  const diffCanvasRef = useRef<HTMLCanvasElement>(null);
  const scrollARef = useRef<HTMLDivElement>(null);
  const scrollBRef = useRef<HTMLDivElement>(null);
  const syncingScrollRef = useRef(false);
  const proxyARef = useRef<PDFDocumentProxy | null>(null);
  const proxyBRef = useRef<PDFDocumentProxy | null>(null);
  const renderTicketRef = useRef(0);
  const alignTicketRef = useRef(0);

  useEffect(() => {
    return () => {
      proxyARef.current?.cleanup().catch(() => {});
      proxyBRef.current?.cleanup().catch(() => {});
    };
  }, []);

  const loadSlot = async (
    side: "A" | "B",
    name: string,
    buffer: ArrayBuffer,
  ) => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const proxy = await loadPdfDocument(buffer);
      if (side === "A") {
        if (proxyARef.current) {
          await proxyARef.current.cleanup();
        }
        proxyARef.current = proxy;
        setSlotA({ name, proxy, numPages: proxy.numPages });
      } else {
        if (proxyBRef.current) {
          await proxyBRef.current.cleanup();
        }
        proxyBRef.current = proxy;
        setSlotB({ name, proxy, numPages: proxy.numPages });
      }
      alignTicketRef.current += 1;
      setPageA(1);
      setPageB(1);
      setMatchBadge(null);
      setMatchMessage(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : `Gagal memuat dokumen ${side}.`,
      );
    } finally {
      setIsLoading(false);
    }
  };

  const clearSlot = async (side: "A" | "B") => {
    if (side === "A") {
      if (proxyARef.current) {
        await proxyARef.current.cleanup();
        proxyARef.current = null;
      }
      setSlotA(null);
    } else {
      if (proxyBRef.current) {
        await proxyBRef.current.cleanup();
        proxyBRef.current = null;
      }
      setSlotB(null);
    }
    alignTicketRef.current += 1;
    setPageA(1);
    setPageB(1);
    setMatchBadge(null);
    setMatchMessage(null);
    setDiffRatio(null);
  };

  const maxPages = Math.max(slotA?.numPages ?? 0, slotB?.numPages ?? 0);

  useEffect(() => {
    if (!slotA || !slotB) {
      return;
    }

    const ticket = ++renderTicketRef.current;
    setIsRendering(true);
    setErrorMsg(null);

    const run = async () => {
      if (mode === "side-by-side") {
        setDiffRatio(null);
        if (canvasARef.current && pageA <= slotA.numPages) {
          await renderPageToCanvas(
            slotA.proxy,
            pageA,
            canvasARef.current,
            zoom,
          );
        }
        if (canvasBRef.current && pageB <= slotB.numPages) {
          await renderPageToCanvas(
            slotB.proxy,
            pageB,
            canvasBRef.current,
            zoom,
          );
        }
        return;
      }

      const offA = document.createElement("canvas");
      const offB = document.createElement("canvas");

      if (pageA <= slotA.numPages) {
        await renderPageToCanvas(slotA.proxy, pageA, offA, zoom);
      } else {
        offA.width = 1;
        offA.height = 1;
      }

      if (pageB <= slotB.numPages) {
        await renderPageToCanvas(slotB.proxy, pageB, offB, zoom);
      } else {
        offB.width = 1;
        offB.height = 1;
      }

      if (ticket !== renderTicketRef.current || !diffCanvasRef.current) {
        return;
      }

      const width = Math.max(offA.width, offB.width);
      const height = Math.max(offA.height, offB.height);
      const normA = document.createElement("canvas");
      const normB = document.createElement("canvas");
      normA.width = width;
      normA.height = height;
      normB.width = width;
      normB.height = height;

      const ctxA = normA.getContext("2d");
      const ctxB = normB.getContext("2d");
      const diffCtx = diffCanvasRef.current.getContext("2d");
      if (!ctxA || !ctxB || !diffCtx) {
        return;
      }

      ctxA.fillStyle = "#ffffff";
      ctxA.fillRect(0, 0, width, height);
      ctxA.drawImage(offA, 0, 0);

      ctxB.fillStyle = "#ffffff";
      ctxB.fillRect(0, 0, width, height);
      ctxB.drawImage(offB, 0, 0);

      const dataA = ctxA.getImageData(0, 0, width, height).data;
      const dataB = ctxB.getImageData(0, 0, width, height).data;
      const out = new Uint8ClampedArray(width * height * 4);

      let changedPixels = 0;
      const totalPixels = width * height;

      for (let i = 0; i < totalPixels; i++) {
        const offset = i * 4;
        const rA = dataA[offset] ?? 255;
        const gA = dataA[offset + 1] ?? 255;
        const bA = dataA[offset + 2] ?? 255;
        const rB = dataB[offset] ?? 255;
        const gB = dataB[offset + 1] ?? 255;
        const bB = dataB[offset + 2] ?? 255;

        const delta = Math.abs(rA - rB) + Math.abs(gA - gB) + Math.abs(bA - bB);

        if (delta > PIXEL_DIFF_THRESHOLD) {
          changedPixels += 1;
          out[offset] = 239;
          out[offset + 1] = 68;
          out[offset + 2] = 68;
          out[offset + 3] = 255;
        } else {
          const lum = Math.round((rA + gA + bA) / 3);
          const muted = Math.min(255, Math.round(lum * 0.35 + 165));
          out[offset] = muted;
          out[offset + 1] = muted;
          out[offset + 2] = muted;
          out[offset + 3] = 255;
        }
      }

      diffCanvasRef.current.width = width;
      diffCanvasRef.current.height = height;
      diffCtx.putImageData(new ImageData(out, width, height), 0, 0);
      setDiffRatio((changedPixels / Math.max(1, totalPixels)) * 100);
    };

    run()
      .catch((err) => {
        if (ticket === renderTicketRef.current) {
          setErrorMsg(
            err instanceof Error ? err.message : "Gagal membandingkan halaman.",
          );
        }
      })
      .finally(() => {
        if (ticket === renderTicketRef.current) {
          setIsRendering(false);
        }
      });
  }, [slotA, slotB, mode, pageA, pageB, zoom]);

  const goToSyncedPage = (nextPage: number) => {
    if (!slotA || !slotB) return;
    const clamped = Math.max(1, Math.min(maxPages, nextPage));
    setPageA(clamped);
    setPageB(Math.min(slotB.numPages, clamped));
    setMatchBadge(null);
    setMatchMessage(null);
  };

  const handleAlignWithAi = async () => {
    if (!slotA || !slotB || isAligning || pageA > slotA.numPages) {
      return;
    }

    const ticket = ++alignTicketRef.current;
    setIsAligning(true);
    setMatchBadge(null);
    setMatchMessage(null);
    setAlignStatus("Mengekstrak teks halaman...");

    try {
      const textA = await extractPageText(slotA.proxy, pageA);
      if (ticket !== alignTicketRef.current) return;

      if (!textA.trim()) {
        setMatchMessage(
          `Halaman ${pageA} Dokumen A tidak memiliki teks yang dapat diekstrak.`,
        );
        return;
      }

      const pagesB: Array<{ page: number; text: string }> = [];
      for (let p = 1; p <= slotB.numPages; p++) {
        const text = await extractPageText(slotB.proxy, p);
        if (ticket !== alignTicketRef.current) return;
        pagesB.push({ page: p, text });
      }

      const ranked = await semanticSearchPages(textA, pagesB, (_p, status) => {
        if (ticket !== alignTicketRef.current) return;
        setAlignStatus(
          status === "running"
            ? "Mencocokkan halaman (AI)..."
            : "Memuat model semantik AI...",
        );
      });
      if (ticket !== alignTicketRef.current) return;

      const bestMatch = ranked[0];
      if (!bestMatch) {
        setMatchMessage(
          "Tidak ditemukan teks yang cocok pada Dokumen B untuk dicocokkan.",
        );
        return;
      }

      setPageB(bestMatch.page);
      setMatchBadge(
        `Cocok dengan Hal. ${bestMatch.page} (${Math.round(bestMatch.score * 100)}%)`,
      );
    } catch (err) {
      if (ticket === alignTicketRef.current) {
        setMatchMessage(
          err instanceof Error
            ? err.message
            : "Gagal mencocokkan halaman dengan AI.",
        );
      }
    } finally {
      if (ticket === alignTicketRef.current) {
        setIsAligning(false);
        setAlignStatus("");
      }
    }
  };

  const handleSyncScroll = useCallback((source: "A" | "B") => {
    if (syncingScrollRef.current) {
      return;
    }
    const srcEl = source === "A" ? scrollARef.current : scrollBRef.current;
    const dstEl = source === "A" ? scrollBRef.current : scrollARef.current;
    if (!srcEl || !dstEl) {
      return;
    }

    syncingScrollRef.current = true;
    dstEl.scrollTop = srcEl.scrollTop;
    dstEl.scrollLeft = srcEl.scrollLeft;
    requestAnimationFrame(() => {
      syncingScrollRef.current = false;
    });
  }, []);

  const clampZoom = (next: number) =>
    Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(next * 100) / 100));

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold text-slate-100">Bandingkan PDF</h2>
        <p className="text-sm text-slate-400">
          Muat dua dokumen PDF untuk membandingkan berdampingan atau mendeteksi
          selisih piksel.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-200">
              Dokumen A (Asli)
            </h3>
            {slotA && (
              <button
                type="button"
                onClick={() => void clearSlot("A")}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-rose-500/50 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Ganti</span>
              </button>
            )}
          </div>

          {slotA ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
              <p className="truncate text-sm font-medium text-slate-100">
                {slotA.name}
              </p>
              <p className="text-xs text-slate-400">{slotA.numPages} halaman</p>
            </div>
          ) : (
            <PdfDropzone
              allowActiveDoc={true}
              label="Pilih Dokumen A"
              onFilesSelected={async (files) => {
                const file = files[0];
                if (file) {
                  await loadSlot("A", file.name, await file.arrayBuffer());
                }
              }}
              onUseActiveDoc={(doc) => {
                void loadSlot("A", doc.name, doc.buffer);
              }}
            />
          )}
        </div>

        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-200">
              Dokumen B (Pembanding)
            </h3>
            {slotB && (
              <button
                type="button"
                onClick={() => void clearSlot("B")}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-rose-500/50 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Ganti</span>
              </button>
            )}
          </div>

          {slotB ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
              <p className="truncate text-sm font-medium text-slate-100">
                {slotB.name}
              </p>
              <p className="text-xs text-slate-400">{slotB.numPages} halaman</p>
            </div>
          ) : (
            <PdfDropzone
              allowActiveDoc={true}
              label="Pilih Dokumen B"
              onFilesSelected={async (files) => {
                const file = files[0];
                if (file) {
                  await loadSlot("B", file.name, await file.arrayBuffer());
                }
              }}
              onUseActiveDoc={(doc) => {
                void loadSlot("B", doc.name, doc.buffer);
              }}
            />
          )}
        </div>
      </div>

      {isLoading && (
        <div className="flex items-center gap-2 text-sm text-indigo-300">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Memuat dokumen...</span>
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

      {slotA && slotB && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/80 p-3.5">
            <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
              <button
                type="button"
                onClick={() => setMode("side-by-side")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  mode === "side-by-side"
                    ? "bg-indigo-500 text-white"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                <span>Berdampingan</span>
              </button>
              <button
                type="button"
                onClick={() => setMode("pixel-diff")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  mode === "pixel-diff"
                    ? "bg-indigo-500 text-white"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                <Diff className="h-3.5 w-3.5" />
                <span>Selisih Piksel</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {diffRatio !== null && (
                <span className="rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-medium text-rose-300">
                  Perbedaan piksel: {diffRatio.toFixed(2)}%
                </span>
              )}

              {matchBadge && (
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
                  {matchBadge}
                </span>
              )}

              <button
                type="button"
                onClick={() => void handleAlignWithAi()}
                disabled={isAligning || pageA > slotA.numPages}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isAligning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Search className="h-3.5 w-3.5" />
                )}
                <span>
                  {isAligning
                    ? alignStatus || "Mencocokkan..."
                    : "Cocokkan Halaman Terdekat (AI)"}
                </span>
              </button>

              <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
                <button
                  type="button"
                  aria-label="Halaman sebelumnya"
                  onClick={() => goToSyncedPage(pageA - 1)}
                  disabled={pageA <= 1}
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="px-2 text-xs text-slate-300">
                  {pageA === pageB
                    ? `Hal ${pageA} / ${maxPages}`
                    : `Hal A:${pageA} | B:${pageB}`}
                </span>
                <button
                  type="button"
                  aria-label="Halaman berikutnya"
                  onClick={() => goToSyncedPage(pageA + 1)}
                  disabled={pageA >= maxPages}
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
                <button
                  type="button"
                  aria-label="Perkecil"
                  onClick={() => setZoom((z) => clampZoom(z - ZOOM_STEP))}
                  disabled={zoom <= MIN_ZOOM}
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <span className="min-w-12 text-center text-xs text-slate-300">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  aria-label="Perbesar"
                  onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))}
                  disabled={zoom >= MAX_ZOOM}
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {matchMessage && (
            <p
              role="status"
              className="rounded-xl border border-slate-700 bg-slate-900/70 px-4 py-2.5 text-xs text-slate-300"
            >
              {matchMessage}
            </p>
          )}

          {isRendering && (
            <div className="flex items-center gap-2 text-xs text-indigo-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Memproses tampilan perbandingan...</span>
            </div>
          )}

          {mode === "side-by-side" ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-400">
                  A: {slotA.name} (
                  {pageA <= slotA.numPages
                    ? `Hal ${pageA}`
                    : "Tidak ada halaman"}
                  )
                </p>
                <div
                  ref={scrollARef}
                  onScroll={() => handleSyncScroll("A")}
                  className="max-h-[65vh] overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-4"
                >
                  {pageA <= slotA.numPages ? (
                    <canvas
                      ref={canvasARef}
                      className="mx-auto rounded bg-white shadow-lg"
                    />
                  ) : (
                    <div className="flex h-64 items-center justify-center text-xs text-slate-500">
                      Dokumen A hanya memiliki {slotA.numPages} halaman.
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-400">
                  B: {slotB.name} (
                  {pageB <= slotB.numPages
                    ? `Hal ${pageB}`
                    : "Tidak ada halaman"}
                  )
                </p>
                <div
                  ref={scrollBRef}
                  onScroll={() => handleSyncScroll("B")}
                  className="max-h-[65vh] overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-4"
                >
                  {pageB <= slotB.numPages ? (
                    <canvas
                      ref={canvasBRef}
                      className="mx-auto rounded bg-white shadow-lg"
                    />
                  ) : (
                    <div className="flex h-64 items-center justify-center text-xs text-slate-500">
                      Dokumen B hanya memiliki {slotB.numPages} halaman.
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-slate-400">
                Piksel yang berbeda antara Dokumen A dan B ditandai dengan warna
                merah.
              </p>
              <div className="max-h-[70vh] overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-4">
                <canvas
                  ref={diffCanvasRef}
                  className="mx-auto rounded bg-white shadow-xl"
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
