import { ArrowRight, CheckCircle2, Download } from "lucide-react";
import { useEffect, useId, useMemo } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { useActiveDocument } from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import { formatOutputFilename } from "../lib/pdf-math";
import { outputFilenameSchema } from "../lib/schemas";

export interface OutputRelayBarProps {
  outputBytes: Uint8Array | ArrayBuffer;
  sourceName: string;
  defaultSuffix: string;
  ext?: string;
  mimeType?: string;
  pageCount?: number;
  currentTool?: string;
}

const RELAY_TARGETS: ReadonlyArray<{ label: string; path: string }> = [
  { label: "Lanjut ke Kompres", path: "/compress" },
  { label: "Tambahkan Watermark", path: "/watermark" },
  { label: "Buka di Viewer", path: "/viewer" },
  { label: "Kunci PDF", path: "/protect" },
  { label: "Ratakan PDF", path: "/flatten" },
];

const filenameFormSchema = z.object({
  filename: outputFilenameSchema,
});

function toArrayBuffer(bytes: Uint8Array | ArrayBuffer): ArrayBuffer {
  if (bytes instanceof ArrayBuffer) {
    return bytes;
  }
  return new Uint8Array(bytes).slice().buffer;
}

function resolveMimeType(
  ext: string | undefined,
  explicitMime?: string,
): string {
  if (explicitMime) {
    return explicitMime;
  }
  if (ext === "zip") {
    return "application/zip";
  }
  if (ext === "txt") {
    return "text/plain;charset=utf-8";
  }
  return "application/pdf";
}

export function OutputRelayBar({
  outputBytes,
  sourceName,
  defaultSuffix,
  ext,
  mimeType,
  pageCount,
  currentTool,
}: OutputRelayBarProps) {
  const { setActiveDocument, navigate } = useActiveDocument();
  const inputId = useId();
  const defaultFilename = useMemo(
    () => formatOutputFilename(sourceName, defaultSuffix, ext),
    [sourceName, defaultSuffix, ext],
  );

  const { values, fieldErrors, isValid, setField, reset } = useZodForm(
    filenameFormSchema,
    {
      filename: defaultFilename,
    },
  );

  useEffect(() => {
    reset({ filename: defaultFilename });
  }, [defaultFilename, reset]);

  const isPdfOutput = !ext || ext.toLowerCase() === "pdf";

  const handleDownload = () => {
    if (!isValid) {
      return;
    }
    const buffer = toArrayBuffer(outputBytes);
    const blob = new Blob([buffer], { type: resolveMimeType(ext, mimeType) });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = values.filename;
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success(`Berhasil mengunduh ${values.filename}`);
  };

  const handleRelay = (targetPath: string) => {
    if (!isValid || !isPdfOutput) {
      return;
    }
    const buffer = toArrayBuffer(outputBytes);
    setActiveDocument({
      name: values.filename,
      buffer,
      pageCount,
      lastTool: currentTool,
    });
    navigate(targetPath);
    toast.info(`${values.filename} diteruskan ke alat berikutnya.`);
  };

  const sizeKb = Math.max(1, Math.round(outputBytes.byteLength / 1024));

  return (
    <section
      aria-label="Hasil proses dan estafet alat"
      className="space-y-4 rounded-2xl border border-[var(--c-ok-ink)]/30 bg-[var(--c-surface)] p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-emerald-400">
          <CheckCircle2 className="h-5 w-5" />
          <h3 className="text-sm font-semibold text-slate-100">
            Dokumen siap diunduh
          </h3>
        </div>
        <span className="rounded-full bg-[var(--c-surface-alt)] px-2.5 py-0.5 text-xs text-slate-300">
          {sizeKb.toLocaleString("id-ID")} KB
        </span>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label
            htmlFor={inputId}
            className="mb-1.5 block text-xs font-medium text-slate-300"
          >
            Nama file output
          </label>
          <input
            id={inputId}
            type="text"
            value={values.filename}
            onChange={(e) => setField("filename", e.target.value)}
            aria-invalid={Boolean(fieldErrors.filename)}
            className={`w-full rounded-xl border bg-[var(--c-bg)] px-3.5 py-2 text-sm text-[var(--c-ink)] ${
              fieldErrors.filename
                ? "border-rose-500 focus:border-rose-400"
                : "border-[var(--c-border-strong)] focus:border-indigo-500"
            }`}
          />
          {fieldErrors.filename && (
            <p role="alert" className="mt-1 text-xs text-rose-400">
              {fieldErrors.filename}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={handleDownload}
          disabled={!isValid}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          <span>Unduh</span>
        </button>
      </div>

      {isPdfOutput && (
        <div className="border-t border-[var(--c-border)] pt-3">
          <p className="mb-2 text-xs font-medium text-slate-400">
            Estafet ke alat lain
          </p>
          <div className="flex flex-wrap gap-2">
            {RELAY_TARGETS.map((target) => (
              <button
                key={target.path}
                type="button"
                onClick={() => handleRelay(target.path)}
                disabled={!isValid}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--c-border-strong)] bg-[var(--c-surface-alt)] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-[var(--c-accent)] hover:bg-[var(--c-accent-soft)] hover:text-[var(--c-accent-ink)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span>{target.label}</span>
                <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
