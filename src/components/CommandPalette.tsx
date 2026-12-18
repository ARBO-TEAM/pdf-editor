import { CornerDownLeft, Search, X } from "lucide-react";
import {
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useActiveDocument } from "../context/ActiveDocumentContext";
import { extractPageText, loadPdfDocument } from "../lib/pdf-worker";
import { APP_ROUTES, type AppRoute } from "../routes";

interface DocHit {
  page: number;
  snippet: string;
}

const VIEWER_GOTO_KEY = "pdf-studio-viewer-goto";
const DOC_SEARCH_MIN_CHARS = 3;
const DOC_SEARCH_MAX_RESULTS = 5;

function buildSnippet(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 30);
  const end = Math.min(text.length, index + length + 50);
  const body = text.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "..." : ""}${body}${end < text.length ? "..." : ""}`;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

function matchesRoute(route: AppRoute, normalizedQuery: string): boolean {
  if (!normalizedQuery) {
    return true;
  }
  if (route.label.toLowerCase().includes(normalizedQuery)) {
    return true;
  }
  if (route.description.toLowerCase().includes(normalizedQuery)) {
    return true;
  }
  if (route.path.toLowerCase().includes(normalizedQuery)) {
    return true;
  }
  return route.keywords.some((kw) =>
    kw.toLowerCase().includes(normalizedQuery),
  );
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const { navigate, currentPath, activeDoc } = useActiveDocument();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [docHits, setDocHits] = useState<DocHit[]>([]);
  const [isDocSearching, setIsDocSearching] = useState(false);
  const docCacheRef = useRef<{
    doc: ArrayBuffer;
    proxy: Awaited<ReturnType<typeof loadPdfDocument>> | null;
    texts: Map<number, string>;
  } | null>(null);

  const filteredRoutes = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return APP_ROUTES.filter((route) => matchesRoute(route, normalized));
  }, [query]);

  useEffect(() => {
    const cache = docCacheRef.current;
    if (cache && cache.doc !== activeDoc?.buffer) {
      cache.proxy?.cleanup().catch(() => {});
      docCacheRef.current = null;
    }
  }, [activeDoc]);

  useEffect(() => {
    return () => {
      docCacheRef.current?.proxy?.cleanup().catch(() => {});
      docCacheRef.current = null;
    };
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!open || !activeDoc || trimmed.length < DOC_SEARCH_MIN_CHARS) {
      setDocHits([]);
      setIsDocSearching(false);
      return;
    }
    let cancelled = false;
    setIsDocSearching(true);
    const timer = setTimeout(async () => {
      try {
        let cache = docCacheRef.current;
        if (!cache || cache.doc !== activeDoc.buffer) {
          cache?.proxy?.cleanup().catch(() => {});
          cache = { doc: activeDoc.buffer, proxy: null, texts: new Map() };
          docCacheRef.current = cache;
        }
        const needle = trimmed.toLowerCase();
        const hits: DocHit[] = [];
        for (let page = 1; ; page++) {
          if (cancelled) {
            return;
          }
          let text = cache.texts.get(page);
          if (text === undefined) {
            cache.proxy ??= await loadPdfDocument(activeDoc.buffer);
            if (cancelled) {
              return;
            }
            if (page > cache.proxy.numPages) {
              break;
            }
            text = await extractPageText(cache.proxy, page);
            cache.texts.set(page, text);
          }
          const idx = text.toLowerCase().indexOf(needle);
          if (idx >= 0) {
            hits.push({
              page,
              snippet: buildSnippet(text, idx, needle.length),
            });
            if (hits.length >= DOC_SEARCH_MAX_RESULTS) {
              break;
            }
          }
        }
        if (!cancelled) {
          setDocHits(hits);
        }
      } catch {
        if (!cancelled) {
          setDocHits([]);
        }
      } finally {
        if (!cancelled) {
          setIsDocSearching(false);
        }
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open, activeDoc]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (open) {
      setQuery("");
      setActiveIndex(0);
      if (!dialog.open) {
        dialog.showModal();
      }
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const selectRoute = (route: AppRoute) => {
    navigate(route.path);
    onClose();
  };

  const selectDocHit = (hit: DocHit) => {
    sessionStorage.setItem(VIEWER_GOTO_KEY, String(hit.page));
    navigate("/viewer");
    onClose();
  };

  const totalItems = filteredRoutes.length + docHits.length;

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (totalItems === 0) {
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % totalItems);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + totalItems) % totalItems);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const target = filteredRoutes[activeIndex];
      if (target) {
        selectRoute(target);
        return;
      }
      const hit = docHits[activeIndex - filteredRoutes.length];
      if (hit) {
        selectDocHit(hit);
      }
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          onClose();
        }
      }}
      aria-label="Palet perintah navigasi"
      className="m-auto w-full max-w-xl rounded-2xl border border-[var(--c-border)] bg-[var(--c-surface)] p-0 text-[var(--c-ink)] shadow-xl"
    >
      <div className="flex items-center gap-3 border-b border-[var(--c-border)] px-4 py-3 focus-within:ring-2 focus-within:ring-inset focus-within:ring-indigo-500">
        <Search className="h-4 w-4 shrink-0 text-[var(--c-ink-muted)]" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Cari alat PDF (mis. gabung, redaksi, kompres, ocr)..."
          className="w-full rounded-md bg-transparent py-0.5 text-sm text-[var(--c-ink)] placeholder:text-[var(--c-ink-muted)]"
        />
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup pencarian"
          className="rounded-md p-1 text-[var(--c-ink-muted)] hover:bg-[var(--c-surface-alt)] hover:text-[var(--c-ink)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="max-h-80 overflow-y-auto p-2">
        {filteredRoutes.length === 0 && docHits.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-[var(--c-ink-muted)]">
            Tidak ada alat yang cocok dengan &ldquo;{query}&rdquo;.
          </p>
        ) : filteredRoutes.length === 0 ? null : (
          <ul className="space-y-1">
            {filteredRoutes.map((route, idx) => {
              const isSelected = idx === activeIndex;
              const isCurrent = route.path === currentPath;
              return (
                <li key={route.path}>
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => selectRoute(route)}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      isSelected
                        ? "bg-[var(--c-accent-soft)] text-[var(--c-ink)]"
                        : "text-[var(--c-ink)] hover:bg-[var(--c-surface-alt)]"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">
                          {route.label}
                        </span>
                        <span className="rounded bg-[var(--c-surface-alt)] px-1.5 py-0.5 text-xs font-medium text-[var(--c-ink-muted)]">
                          {route.group}
                        </span>
                        {isCurrent && (
                          <span className="rounded bg-[var(--c-accent-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--c-accent-ink)]">
                            Aktif
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-[var(--c-ink-muted)]">
                        {route.description}
                      </p>
                    </div>
                    {isSelected && (
                      <CornerDownLeft className="h-4 w-4 shrink-0 text-[var(--c-accent-ink)]" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {(docHits.length > 0 || isDocSearching) && (
          <section aria-label="Di dokumen aktif" className="mt-2">
            <h3 className="px-3 py-1 text-xs font-semibold uppercase tracking-wide text-[var(--c-ink-muted)]">
              Di dokumen aktif
            </h3>
            {docHits.length === 0 ? (
              <p className="px-3 py-2 text-xs text-[var(--c-ink-muted)]">
                Mencari di dokumen...
              </p>
            ) : (
              <ul className="space-y-1">
                {docHits.map((hit, i) => {
                  const idx = filteredRoutes.length + i;
                  const isSelected = idx === activeIndex;
                  return (
                    <li key={hit.page}>
                      <button
                        type="button"
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => selectDocHit(hit)}
                        className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                          isSelected
                            ? "bg-[var(--c-accent-soft)] text-[var(--c-ink)]"
                            : "text-[var(--c-ink)] hover:bg-[var(--c-surface-alt)]"
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="text-sm font-medium">
                            Halaman {hit.page}
                          </span>
                          <p className="truncate text-xs text-[var(--c-ink-muted)]">
                            {hit.snippet}
                          </p>
                        </div>
                        {isSelected && (
                          <CornerDownLeft className="h-4 w-4 shrink-0 text-[var(--c-accent-ink)]" />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-[var(--c-border)] px-4 py-2 text-xs text-[var(--c-ink-muted)]">
        <span>↑↓ pilih · Enter buka · Esc tutup</span>
        <span>{filteredRoutes.length} alat</span>
      </div>
    </dialog>
  );
}
