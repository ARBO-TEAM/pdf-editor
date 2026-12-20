import {
  ArrowRight,
  Bot,
  CheckCircle2,
  ListTree,
  ShieldCheck,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useActiveDocument } from "../context/ActiveDocumentContext";

export const WELCOME_MODAL_STORAGE_KEY = "pdf-studio-welcome-dismissed";

export interface WelcomeModalProps {
  forceOpen?: boolean;
  onClose?: () => void;
}

function isWelcomeDismissed(): boolean {
  try {
    return localStorage.getItem(WELCOME_MODAL_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function persistWelcomeDismissed(): void {
  try {
    localStorage.setItem(WELCOME_MODAL_STORAGE_KEY, "1");
  } catch {
    return;
  }
}

const USAGE_STEPS: ReadonlyArray<{ title: string; detail: string }> = [
  {
    title: "Pilih alat dari sidebar atau tekan Ctrl+K",
    detail:
      "Jelajahi kategori di panel kiri atau gunakan palet perintah untuk melompat cepat ke alat yang dibutuhkan.",
  },
  {
    title: "Unggah PDF/gambar atau klik Muat Contoh PDF",
    detail:
      "Seret dan lepas dokumen milik Anda, atau muat contoh instan untuk langsung mencoba fitur tanpa menyiapkan file.",
  },
  {
    title: "Unduh hasil atau teruskan via Estafet ke alat lain",
    detail:
      "Simpan hasilnya ke perangkat Anda atau kirim langsung ke alat berikutnya tanpa unggah ulang.",
  },
];

export function WelcomeModal({
  forceOpen = false,
  onClose,
}: WelcomeModalProps) {
  const { navigate } = useActiveDocument();
  const titleId = useId();
  const descId = useId();
  const primaryButtonRef = useRef<HTMLButtonElement>(null);

  const [open, setOpen] = useState<boolean>(
    () => forceOpen || !isWelcomeDismissed(),
  );
  const [dontAskAgain, setDontAskAgain] = useState(false);

  useEffect(() => {
    if (forceOpen) {
      setOpen(true);
      setDontAskAgain(false);
    }
  }, [forceOpen]);

  const closeModal = useCallback(
    (targetPath?: string) => {
      if (dontAskAgain) {
        persistWelcomeDismissed();
      }
      setOpen(false);
      onClose?.();
      if (targetPath) {
        navigate(targetPath);
      }
    },
    [dontAskAgain, navigate, onClose],
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeModal();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    const frame = requestAnimationFrame(() => {
      primaryButtonRef.current?.focus();
    });
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      cancelAnimationFrame(frame);
    };
  }, [open, closeModal]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--c-backdrop)] p-4 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          closeModal();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="relative max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[var(--c-border)] bg-[var(--c-surface)] p-6 text-[var(--c-ink)] shadow-xl sm:p-7"
      >
        <button
          type="button"
          onClick={() => closeModal()}
          aria-label="Tutup panduan selamat datang"
          className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[var(--c-ink-muted)] transition-colors hover:border-[var(--c-border)] hover:bg-[var(--c-surface-alt)] hover:text-[var(--c-ink)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="space-y-2 pr-8">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--c-accent-soft)] px-2.5 py-1 text-xs font-medium text-[var(--c-accent-ink)]">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>100% Lokal &amp; Offline</span>
          </div>
          <h2
            id={titleId}
            className="text-xl font-semibold tracking-tight text-[var(--c-ink)] sm:text-2xl"
          >
            Selamat Datang di PDF Studio
          </h2>
          <p
            id={descId}
            className="text-sm leading-relaxed text-[var(--c-ink-soft)]"
          >
            Semua pemrosesan dokumen berjalan sepenuhnya di browser perangkat
            Anda secara offline. File tidak pernah diunggah ke server mana pun.
          </p>
        </div>

        <ol className="mt-5 space-y-2.5">
          {USAGE_STEPS.map((step, index) => (
            <li
              key={step.title}
              className="flex items-start gap-3 rounded-xl border border-[var(--c-border)] bg-[var(--c-surface-alt)]/55 p-3"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--c-accent)] text-xs font-semibold text-white">
                {index + 1}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--c-ink)]">
                  {step.title}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-[var(--c-ink-muted)]">
                  {step.detail}
                </p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-5 rounded-xl border border-[var(--c-accent)]/30 bg-[var(--c-accent-soft)] p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--c-surface)] text-[var(--c-accent-ink)] shadow-xs">
              <Bot className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 space-y-2">
              <div>
                <h3 className="text-sm font-semibold text-[var(--c-ink)]">
                  Dukungan AI Agent (CLI &amp; MCP Server)
                </h3>
                <p className="mt-0.5 text-xs leading-relaxed text-[var(--c-ink-soft)]">
                  AI Agent seperti Antigravity, Claude Code, Codex, dan Cursor
                  dapat menjalankan PDF Studio langsung melalui CLI JSON lokal
                  maupun MCP Server stdio.
                </p>
              </div>
              <button
                type="button"
                onClick={() => closeModal("/ai-docs")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--c-accent)]/35 bg-[var(--c-surface)] px-3 py-1.5 text-xs font-medium text-[var(--c-accent-ink)] transition-colors hover:bg-[var(--c-surface-alt)]"
              >
                <span>Buka Dokumentasi AI Agent</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-4 border-t border-[var(--c-border)] pt-4 sm:flex-row sm:items-center sm:justify-between">
          <label className="inline-flex items-center gap-2 text-xs text-[var(--c-ink-soft)] select-none">
            <input
              type="checkbox"
              checked={dontAskAgain}
              onChange={(event) => setDontAskAgain(event.target.checked)}
              className="h-4 w-4 rounded border-[var(--c-border)] accent-[var(--c-accent)]"
            />
            <span>Jangan tanyakan lagi</span>
          </label>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => closeModal("/fitur")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--c-border)] bg-[var(--c-surface-alt)] px-3.5 py-2 text-xs font-medium text-[var(--c-ink)] transition-colors hover:opacity-90"
            >
              <ListTree className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Lihat Daftar Fitur &amp; Daftar Isi</span>
            </button>
            <button
              ref={primaryButtonRef}
              type="button"
              onClick={() => closeModal()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--c-accent)] px-4 py-2 text-xs font-semibold text-white transition-colors hover:opacity-90"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Mulai Menggunakan</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
