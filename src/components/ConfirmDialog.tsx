import { HelpCircle, Trash2 } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "default";
  isLoading?: boolean;
  ariaLabel?: string;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export type ConfirmOptions = Omit<
  ConfirmDialogProps,
  "open" | "isLoading" | "onConfirm" | "onCancel"
>;

interface ConfirmContextValue {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

interface PendingConfirm {
  options: ConfirmOptions;
  resolve: (confirmed: boolean) => void;
}

const ConfirmContext = createContext<ConfirmContextValue | null>(null);

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Konfirmasi",
  cancelLabel = "Batal",
  tone = "default",
  isLoading = false,
  ariaLabel,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const isDanger = tone === "danger";

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        if (!isLoading) {
          onCancel();
        }
      }}
      onClick={(e) => {
        if (!isLoading && e.target === dialogRef.current) {
          onCancel();
        }
      }}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabel ? undefined : titleId}
      aria-describedby={descId}
      className="m-auto w-full max-w-md rounded-2xl border border-[var(--c-border)] bg-[var(--c-surface)] p-6 text-[var(--c-ink)] shadow-xl"
    >
      <div className="flex items-start gap-3">
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
            isDanger
              ? "bg-[var(--c-err-bg)] text-[var(--c-err-ink)]"
              : "bg-[var(--c-accent-soft)] text-[var(--c-accent-ink)]"
          }`}
        >
          {isDanger ? (
            <Trash2 className="h-5 w-5" aria-hidden="true" />
          ) : (
            <HelpCircle className="h-5 w-5" aria-hidden="true" />
          )}
        </span>
        <div>
          <h2
            id={titleId}
            className="text-base font-semibold text-[var(--c-ink)]"
          >
            {title}
          </h2>
          <p id={descId} className="mt-1.5 text-sm text-[var(--c-ink-muted)]">
            {description}
          </p>
        </div>
      </div>

      <div className="mt-6 flex items-center justify-end gap-2.5">
        <button
          type="button"
          onClick={onCancel}
          disabled={isLoading}
          className="rounded-lg border border-[var(--c-border-strong)] bg-[var(--c-surface-alt)] px-4 py-2 text-sm font-medium text-[var(--c-ink)] hover:opacity-90 disabled:opacity-50"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={() => void onConfirm()}
          disabled={isLoading}
          className={`rounded-lg px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50 ${
            isDanger ? "bg-[var(--c-err-solid)]" : "bg-[var(--c-accent)]"
          }`}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const pendingRef = useRef<PendingConfirm | null>(null);

  useEffect(() => {
    return () => {
      pendingRef.current?.resolve(false);
      pendingRef.current = null;
    };
  }, []);

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    if (pendingRef.current) {
      pendingRef.current.resolve(false);
    }
    return new Promise<boolean>((resolve) => {
      const next: PendingConfirm = { options, resolve };
      pendingRef.current = next;
      setPending(next);
    });
  }, []);

  const settle = useCallback((confirmed: boolean) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    current?.resolve(confirmed);
  }, []);

  const value = useMemo<ConfirmContextValue>(() => ({ confirm }), [confirm]);

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      <ConfirmDialog
        open={pending !== null}
        title={pending?.options.title ?? ""}
        description={pending?.options.description ?? ""}
        confirmLabel={pending?.options.confirmLabel}
        cancelLabel={pending?.options.cancelLabel}
        tone={pending?.options.tone}
        ariaLabel={pending?.options.ariaLabel}
        onConfirm={() => settle(true)}
        onCancel={() => settle(false)}
      />
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmContextValue {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error("useConfirm harus digunakan di dalam ConfirmProvider.");
  }
  return ctx;
}
