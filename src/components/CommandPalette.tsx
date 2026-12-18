import { CornerDownLeft, Search, X } from "lucide-react";
import {
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useActiveDocument } from "../context/ActiveDocumentContext";
import { APP_ROUTES, type AppRoute } from "../routes";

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
  const { navigate, currentPath } = useActiveDocument();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const filteredRoutes = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return APP_ROUTES.filter((route) => matchesRoute(route, normalized));
  }, [query]);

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

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (filteredRoutes.length === 0) {
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filteredRoutes.length);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex(
        (prev) => (prev - 1 + filteredRoutes.length) % filteredRoutes.length,
      );
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const target = filteredRoutes[activeIndex];
      if (target) {
        selectRoute(target);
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
        {filteredRoutes.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-[var(--c-ink-muted)]">
            Tidak ada alat yang cocok dengan &ldquo;{query}&rdquo;.
          </p>
        ) : (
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
      </div>

      <div className="flex items-center justify-between border-t border-[var(--c-border)] px-4 py-2 text-xs text-[var(--c-ink-muted)]">
        <span>↑↓ pilih · Enter buka · Esc tutup</span>
        <span>{filteredRoutes.length} alat</span>
      </div>
    </dialog>
  );
}
