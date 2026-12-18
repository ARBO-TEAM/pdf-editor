import {
  ChevronLeft,
  ChevronRight,
  FileUp,
  Loader2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import { useActiveDocument } from "../context/ActiveDocumentContext";
import { loadPdfDocument, renderPageToCanvas } from "../lib/pdf-worker";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;

interface LoadedViewerDoc {
  name: string;
  buffer: ArrayBuffer;
  proxy: PDFDocumentProxy;
  numPages: number;
}

export function ViewerPage() {
  const { activeDoc, setActiveDocument } = useActiveDocument();
  const [docState, setDocState] = useState<LoadedViewerDoc | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [zoom, setZoom] = useState(1.25);
  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderTicketRef = useRef(0);
  const proxyRef = useRef<PDFDocumentProxy | null>(null);

  const loadFromBuffer = useCallback(
    async (name: string, buffer: ArrayBuffer, persistActive: boolean) => {
      setIsLoadingDoc(true);
      setErrorMsg(null);
      try {
        const proxy = await loadPdfDocument(buffer);
        if (proxyRef.current) {
          await proxyRef.current.cleanup();
        }
        proxyRef.current = proxy;
        setDocState({
          name,
          buffer,
          proxy,
          numPages: proxy.numPages,
        });
        setCurrentPage(1);
        setPageInput("1");
        if (persistActive) {
          setActiveDocument({
            name,
            buffer,
            pageCount: proxy.numPages,
            lastTool: "/viewer",
          });
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Gagal memuat dokumen PDF.",
        );
      } finally {
        setIsLoadingDoc(false);
      }
    },
    [setActiveDocument],
  );

  useEffect(() => {
    return () => {
      if (proxyRef.current) {
        proxyRef.current.cleanup().catch(() => {});
        proxyRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!docState || !canvasRef.current) {
      return;
    }

    const ticket = ++renderTicketRef.current;
    setIsRendering(true);
    setErrorMsg(null);

    renderPageToCanvas(docState.proxy, currentPage, canvasRef.current, zoom)
      .catch((err) => {
        if (ticket === renderTicketRef.current) {
          setErrorMsg(
            err instanceof Error ? err.message : "Gagal merender halaman PDF.",
          );
        }
      })
      .finally(() => {
        if (ticket === renderTicketRef.current) {
          setIsRendering(false);
        }
      });
  }, [docState, currentPage, zoom]);

  const clampZoom = useCallback((next: number) => {
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(next * 100) / 100));
  }, []);

  const goToPage = useCallback(
    (page: number) => {
      if (!docState) {
        return;
      }
      const clamped = Math.min(docState.numPages, Math.max(1, page));
      setCurrentPage(clamped);
      setPageInput(String(clamped));
    },
    [docState],
  );

  useEffect(() => {
    if (!docState) {
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        setZoom((prev) => clampZoom(prev + ZOOM_STEP));
      } else if (e.key === "-") {
        e.preventDefault();
        setZoom((prev) => clampZoom(prev - ZOOM_STEP));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goToPage(currentPage - 1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goToPage(currentPage + 1);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [docState, clampZoom, goToPage, currentPage]);

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) {
      return;
    }
    const buffer = await file.arrayBuffer();
    await loadFromBuffer(file.name, buffer, true);
  };

  const handlePageJumpSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(pageInput, 10);
    if (!Number.isNaN(parsed)) {
      goToPage(parsed);
    } else {
      setPageInput(String(currentPage));
    }
  };

  const handleResetDoc = async () => {
    if (proxyRef.current) {
      await proxyRef.current.cleanup();
      proxyRef.current = null;
    }
    setDocState(null);
    setErrorMsg(null);
  };

  if (!docState) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold text-slate-100">PDF Viewer</h2>
          <p className="text-sm text-slate-400">
            Baca dan periksa halaman PDF secara lokal dengan kontrol zoom dan
            navigasi cepat.
          </p>
        </div>

        <PdfDropzone
          allowActiveDoc={true}
          onFilesSelected={handleFilesSelected}
          onUseActiveDoc={(doc) => {
            void loadFromBuffer(doc.name, doc.buffer, false);
          }}
        />

        {isLoadingDoc && (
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

        {activeDoc && !isLoadingDoc && (
          <p className="text-xs text-slate-400">
            Tip: Anda dapat langsung memakai dokumen aktif ({activeDoc.name})
            dari tombol di atas.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/80 p-3.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-100">
            {docState.name}
          </p>
          <p className="text-xs text-slate-400">
            {docState.numPages} halaman · Pintasan: + / - untuk zoom, Panah
            Kiri/Kanan untuk halaman
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
            <button
              type="button"
              aria-label="Halaman sebelumnya"
              onClick={() => goToPage(currentPage - 1)}
              disabled={currentPage <= 1}
              className="rounded-lg p-1.5 text-slate-300 transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <form
              onSubmit={handlePageJumpSubmit}
              className="flex items-center gap-1.5 px-1.5"
            >
              <label htmlFor="viewer-page-input" className="sr-only">
                Nomor halaman
              </label>
              <input
                id="viewer-page-input"
                type="number"
                min={1}
                max={docState.numPages}
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                onBlur={() => {
                  const parsed = Number.parseInt(pageInput, 10);
                  if (!Number.isNaN(parsed)) {
                    goToPage(parsed);
                  } else {
                    setPageInput(String(currentPage));
                  }
                }}
                className="w-14 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-center text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
              <span className="text-xs text-slate-400">
                / {docState.numPages}
              </span>
            </form>

            <button
              type="button"
              aria-label="Halaman berikutnya"
              onClick={() => goToPage(currentPage + 1)}
              disabled={currentPage >= docState.numPages}
              className="rounded-lg p-1.5 text-slate-300 transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
            <button
              type="button"
              aria-label="Perkecil tampilan"
              onClick={() => setZoom((prev) => clampZoom(prev - ZOOM_STEP))}
              disabled={zoom <= MIN_ZOOM}
              className="rounded-lg p-1.5 text-slate-300 transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Reset zoom ke 100%"
              onClick={() => setZoom(1)}
              className="min-w-14 rounded-lg px-2 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              aria-label="Perbesar tampilan"
              onClick={() => setZoom((prev) => clampZoom(prev + ZOOM_STEP))}
              disabled={zoom >= MAX_ZOOM}
              className="rounded-lg p-1.5 text-slate-300 transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleResetDoc()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-indigo-500/50 hover:bg-slate-700"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Ganti PDF</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <p
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          {errorMsg}
        </p>
      )}

      <div className="relative flex min-h-[60vh] items-start justify-center overflow-auto rounded-2xl border border-slate-800/80 bg-slate-950/80 p-6">
        {isRendering && (
          <div className="absolute right-4 top-4 z-10 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/90 px-2.5 py-1 text-xs text-indigo-300">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Merender...</span>
          </div>
        )}
        <canvas
          ref={canvasRef}
          aria-label={`Pratinjau halaman ${currentPage} dari ${docState.numPages}`}
          className="rounded-lg bg-white shadow-2xl"
        />
      </div>

      <OutputRelayBar
        outputBytes={docState.buffer}
        sourceName={docState.name}
        defaultSuffix="viewer"
        pageCount={docState.numPages}
        currentTool="/viewer"
      />
    </div>
  );
}
