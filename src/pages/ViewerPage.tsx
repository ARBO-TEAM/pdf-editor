import {
  ChevronLeft,
  ChevronRight,
  Cpu,
  FileUp,
  Loader2,
  Search,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import { useActiveDocument } from "../context/ActiveDocumentContext";
import { semanticSearchPages } from "../lib/ai-lazy";
import {
  extractPageText,
  loadPdfDocument,
  renderPageToCanvas,
} from "../lib/pdf-worker";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;

interface BookmarkEntry {
  title: string;
  depth: number;
  page: number | null;
}

async function resolveOutlineDest(
  proxy: PDFDocumentProxy,
  dest: unknown,
): Promise<number | null> {
  try {
    const resolved =
      typeof dest === "string" ? await proxy.getDestination(dest) : dest;
    if (!Array.isArray(resolved) || resolved.length === 0) return null;
    const ref = resolved[0];
    if (typeof ref === "number") return ref + 1;
    return (await proxy.getPageIndex(ref)) + 1;
  } catch {
    return null;
  }
}

async function loadBookmarks(
  proxy: PDFDocumentProxy,
): Promise<BookmarkEntry[]> {
  const outline = await proxy.getOutline();
  if (!outline) return [];
  const out: BookmarkEntry[] = [];
  const walk = async (items: typeof outline, depth: number) => {
    for (const item of items) {
      out.push({
        title: item.title,
        depth,
        page: await resolveOutlineDest(proxy, item.dest),
      });
      if (item.items?.length) await walk(item.items, depth + 1);
    }
  };
  await walk(outline, 0);
  return out;
}

interface LoadedViewerDoc {
  name: string;
  buffer: ArrayBuffer;
  proxy: PDFDocumentProxy;
  numPages: number;
}

interface SearchResultItem {
  page: number;
  snippet: string;
  score?: number;
}

type SearchMode = "keyword" | "semantic";

function buildKeywordSnippet(text: string, query: string): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  const idx = normalized.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) {
    return normalized.length <= 180
      ? normalized
      : `${normalized.slice(0, 177).trimEnd()}...`;
  }
  const start = Math.max(0, idx - 60);
  const end = Math.min(normalized.length, idx + query.length + 120);
  const prefix = start > 0 ? "..." : "";
  const suffix = end < normalized.length ? "..." : "";
  return `${prefix}${normalized.slice(start, end).trim()}${suffix}`;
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

  const [searchQuery, setSearchQuery] = useState("");
  const [searchMode, setSearchMode] = useState<SearchMode | null>(null);
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchProgress, setSearchProgress] = useState(0);
  const [searchStatus, setSearchStatus] = useState("");

  const searchInputId = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderTicketRef = useRef(0);
  const proxyRef = useRef<PDFDocumentProxy | null>(null);
  const pageTextsCacheRef = useRef<Array<{
    page: number;
    text: string;
  }> | null>(null);

  const resetSearchState = useCallback(() => {
    setSearchQuery("");
    setSearchMode(null);
    setSearchResults([]);
    setHasSearched(false);
    setIsSearching(false);
    setSearchProgress(0);
    setSearchStatus("");
    pageTextsCacheRef.current = null;
  }, []);

  const loadFromBuffer = useCallback(
    async (name: string, buffer: ArrayBuffer, persistActive: boolean) => {
      setIsLoadingDoc(true);
      setErrorMsg(null);
      resetSearchState();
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
        const message =
          err instanceof Error ? err.message : "Gagal memuat dokumen PDF.";
        setErrorMsg(message);
        toast.error(message);
      } finally {
        setIsLoadingDoc(false);
      }
    },
    [resetSearchState, setActiveDocument],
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

  const [bookmarks, setBookmarks] = useState<BookmarkEntry[]>([]);
  const [bookmarkOpen, setBookmarkOpen] = useState(true);

  useEffect(() => {
    if (!docState) {
      setBookmarks([]);
      return;
    }
    let cancelled = false;
    loadBookmarks(docState.proxy)
      .then((items) => {
        if (!cancelled) setBookmarks(items);
      })
      .catch(() => {
        if (!cancelled) setBookmarks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [docState]);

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

  const pendingGotoRef = useRef<number | null>(
    (() => {
      const raw = sessionStorage.getItem("pdf-studio-viewer-goto");
      if (raw === null) {
        return null;
      }
      const parsed = Number.parseInt(raw, 10);
      return Number.isFinite(parsed) ? parsed : null;
    })(),
  );

  useEffect(() => {
    if (pendingGotoRef.current === null) {
      return;
    }
    if (docState) {
      goToPage(pendingGotoRef.current);
      pendingGotoRef.current = null;
      sessionStorage.removeItem("pdf-studio-viewer-goto");
    } else if (activeDoc && !isLoadingDoc) {
      loadFromBuffer(activeDoc.name, activeDoc.buffer, false);
    }
  }, [docState, activeDoc, isLoadingDoc, goToPage, loadFromBuffer]);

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
    resetSearchState();
  };

  const getAllPageTexts = useCallback(async () => {
    if (!docState) return [];
    if (pageTextsCacheRef.current) return pageTextsCacheRef.current;

    const pages: Array<{ page: number; text: string }> = [];
    for (let pageNum = 1; pageNum <= docState.numPages; pageNum++) {
      const text = await extractPageText(docState.proxy, pageNum);
      pages.push({ page: pageNum, text });
    }
    pageTextsCacheRef.current = pages;
    return pages;
  }, [docState]);

  const handleKeywordSearch = async () => {
    const trimmed = searchQuery.trim();
    if (!docState || !trimmed || isSearching) return;

    setIsSearching(true);
    setSearchMode("keyword");
    setHasSearched(false);
    setSearchProgress(0);
    setSearchStatus("Mencari kata kunci...");
    setErrorMsg(null);

    try {
      const pages = await getAllPageTexts();
      const needle = trimmed.toLowerCase();
      const matches: SearchResultItem[] = [];

      for (const entry of pages) {
        if (entry.text.toLowerCase().includes(needle)) {
          matches.push({
            page: entry.page,
            snippet: buildKeywordSnippet(entry.text, trimmed),
          });
        }
      }

      setSearchResults(matches);
      setHasSearched(true);
      if (matches.length > 0) {
        toast.info(`Ditemukan pada ${matches.length} halaman.`);
      } else {
        toast.info("Kata tidak ditemukan.");
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal mencari teks di PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsSearching(false);
      setSearchStatus("");
    }
  };

  const handleSemanticSearch = async () => {
    const trimmed = searchQuery.trim();
    if (!docState || !trimmed || isSearching) return;

    setIsSearching(true);
    setSearchMode("semantic");
    setHasSearched(false);
    setSearchProgress(0);
    setSearchStatus("Mengekstrak teks halaman...");
    setErrorMsg(null);

    try {
      const allPages = await getAllPageTexts();
      const ranked = await semanticSearchPages(
        trimmed,
        allPages,
        (p, status) => {
          setSearchProgress(Math.min(100, Math.max(0, Math.round(p * 100))));
          setSearchStatus(
            status === "running"
              ? "Menghitung kemiripan semantik..."
              : "Memuat model semantik AI...",
          );
        },
      );

      const topResults = ranked.slice(0, 5).map((item) => ({
        page: item.page,
        score: item.score,
        snippet: item.snippet,
      }));
      setSearchResults(topResults);
      setSearchProgress(100);
      setHasSearched(true);
      if (topResults.length > 0) {
        toast.info(`Ditemukan pada ${topResults.length} halaman.`);
      } else {
        toast.info("Kata tidak ditemukan.");
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal menjalankan pencarian semantik AI.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsSearching(false);
      setSearchStatus("");
    }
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

      <section
        aria-label="Cari di Dokumen"
        className="space-y-3 rounded-2xl border border-slate-800/80 bg-slate-900/80 p-4"
      >
        <div className="flex items-center gap-2">
          <Search className="h-4 w-4 text-indigo-400" />
          <h3 className="text-sm font-semibold text-slate-100">
            Cari di Dokumen
          </h3>
        </div>

        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            void handleKeywordSearch();
          }}
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
        >
          <div className="flex-1 space-y-1">
            <label
              htmlFor={searchInputId}
              className="block text-xs font-medium text-slate-300"
            >
              Cari teks atau makna di PDF
            </label>
            <input
              id={searchInputId}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Ketik kata kunci atau topik yang dicari..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!searchQuery.trim() || isSearching}
              onClick={() => void handleKeywordSearch()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 transition-colors hover:border-indigo-500/50 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSearching && searchMode === "keyword" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5 text-indigo-400" />
              )}
              <span>Cari Kata</span>
            </button>

            <button
              type="button"
              disabled={!searchQuery.trim() || isSearching}
              onClick={() => void handleSemanticSearch()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSearching && searchMode === "semantic" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Cpu className="h-3.5 w-3.5" />
              )}
              <span>Cari Semantik AI</span>
            </button>
          </div>
        </form>

        {isSearching && searchMode === "semantic" && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>{searchStatus || "Memproses pencarian semantik..."}</span>
              <span className="font-mono">{searchProgress}%</span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={searchProgress}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2 overflow-hidden rounded-full bg-slate-800"
            >
              <div
                className="h-full bg-indigo-500 transition-all"
                style={{ width: `${searchProgress}%` }}
              />
            </div>
          </div>
        )}

        {!isSearching && hasSearched && (
          <div className="space-y-2">
            {searchResults.length === 0 ? (
              <p className="rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-slate-400">
                Tidak ada halaman yang cocok untuk pencarian ini.
              </p>
            ) : (
              <ul className="max-h-56 space-y-2 overflow-y-auto pr-1">
                {searchResults.map((result) => (
                  <li key={`${searchMode}-${result.page}`}>
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentPage(result.page);
                        setPageInput(String(result.page));
                      }}
                      className="w-full rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-left transition-colors hover:border-indigo-500/50 hover:bg-slate-800"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-indigo-300">
                          Halaman {result.page}
                        </span>
                        {result.score !== undefined && (
                          <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-300">
                            {Math.round(result.score * 100)}%
                          </span>
                        )}
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-slate-400">
                        {result.snippet}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <div className="flex flex-col gap-4 lg:flex-row">
        <aside className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-3 lg:w-64 lg:shrink-0">
          <button
            type="button"
            aria-expanded={bookmarkOpen}
            onClick={() => setBookmarkOpen((v) => !v)}
            className="w-full text-left text-sm font-semibold text-slate-200"
          >
            Bookmark {bookmarkOpen ? "▾" : "▸"}
          </button>
          {bookmarkOpen &&
            (bookmarks.length === 0 ? (
              <p className="mt-2 text-xs text-slate-400">
                Dokumen ini tidak memiliki bookmark.
              </p>
            ) : (
              <ul className="mt-2 max-h-[60vh] space-y-1 overflow-y-auto">
                {bookmarks.map((item, idx) => (
                  <li key={`${idx}-${item.title}`}>
                    <button
                      type="button"
                      disabled={item.page === null}
                      onClick={() => item.page !== null && goToPage(item.page)}
                      style={{ paddingLeft: 8 + item.depth * 12 }}
                      className="w-full truncate rounded-lg py-1 pr-2 text-left text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-50"
                      title={item.title}
                    >
                      {item.title}
                      {item.page !== null && (
                        <span className="ml-1 text-slate-500">
                          · {item.page}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            ))}
        </aside>
        <div className="relative flex min-h-[60vh] min-w-0 flex-1 items-start justify-center overflow-auto rounded-2xl border border-slate-800/80 bg-slate-950/80 p-6">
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
