import { AlertCircle, FileCheck2, UploadCloud, X } from "lucide-react";
import {
  type ChangeEvent,
  type DragEvent,
  useId,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import {
  type ActiveDocument,
  useActiveDocument,
} from "../context/ActiveDocumentContext";
import { pdfFileSchema } from "../lib/schemas";
import { useConfirm } from "./ConfirmDialog";

export interface PdfDropzoneProps {
  multiple?: boolean;
  allowActiveDoc?: boolean;
  onFilesSelected: (files: File[]) => void;
  onUseActiveDoc?: (doc: ActiveDocument) => void;
  label?: string;
  hint?: string;
}

export function PdfDropzone({
  multiple = false,
  allowActiveDoc = true,
  onFilesSelected,
  onUseActiveDoc,
  label,
  hint,
}: PdfDropzoneProps) {
  const { activeDoc, clearActiveDocument } = useActiveDocument();
  const { confirm } = useConfirm();
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const processFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) {
      return;
    }

    const candidates = multiple
      ? Array.from(fileList)
      : [fileList[0]].filter((f): f is File => !!f);
    const validFiles: File[] = [];

    for (const file of candidates) {
      const parsed = pdfFileSchema.safeParse(file);
      if (!parsed.success) {
        const message =
          parsed.error.issues[0]?.message ?? `File "${file.name}" tidak valid.`;
        setErrorMsg(message);
        toast.error(message);
        return;
      }
      validFiles.push(file);
    }

    setErrorMsg(null);
    onFilesSelected(validFiles);
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    processFiles(e.target.files);
    e.target.value = "";
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    processFiles(e.dataTransfer.files);
  };

  const handleUseActiveDoc = () => {
    if (!activeDoc) {
      return;
    }
    setErrorMsg(null);
    if (onUseActiveDoc) {
      onUseActiveDoc(activeDoc);
      return;
    }
    const file = new File([activeDoc.buffer], activeDoc.name, {
      type: "application/pdf",
    });
    onFilesSelected([file]);
  };

  const handleRemoveActiveDoc = async () => {
    if (!activeDoc) {
      return;
    }
    const confirmed = await confirm({
      title: "Hapus dokumen aktif?",
      description: `Hapus "${activeDoc.name}" dari sesi aktif? Dokumen di komputer Anda tidak ikut terhapus.`,
      confirmLabel: "Hapus",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }
    clearActiveDocument();
    toast.success("Dokumen aktif dihapus.");
  };

  return (
    <div className="space-y-3">
      {allowActiveDoc && activeDoc && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--c-accent)]/30 bg-[var(--c-accent-soft)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <FileCheck2 className="h-5 w-5 shrink-0 text-[var(--c-accent-ink)]" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--c-accent-ink)]">
                Dokumen aktif tersedia
              </p>
              <p className="truncate text-sm font-semibold text-[var(--c-ink)]">
                {activeDoc.name}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleUseActiveDoc}
              className="rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-600"
            >
              Gunakan dokumen aktif: {activeDoc.name}
            </button>
            <button
              type="button"
              onClick={() => void handleRemoveActiveDoc()}
              aria-label="Hapus dokumen aktif"
              title="Hapus dokumen aktif"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--c-border-strong)] bg-[var(--c-surface)] text-[var(--c-ink-muted)] transition-colors hover:border-[var(--c-err-ink)]/40 hover:bg-[var(--c-err-bg)] hover:text-[var(--c-err-ink)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
          isDragging
            ? "border-[var(--c-accent)] bg-[var(--c-accent-soft)]"
            : "border-[var(--c-border-strong)] bg-[var(--c-surface)] hover:border-[var(--c-accent)]"
        }`}
      >
        <input
          id={inputId}
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf"
          multiple={multiple}
          onChange={handleInputChange}
          className="sr-only"
        />

        <div className="mx-auto flex max-w-md flex-col items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--c-surface-alt)] text-[var(--c-accent-ink)]">
            <UploadCloud className="h-5 w-5" />
          </span>

          <div>
            <p className="text-sm font-medium text-[var(--c-ink)]">
              {label ??
                (multiple
                  ? "Seret & lepas beberapa file PDF di sini"
                  : "Seret & lepas file PDF di sini")}
            </p>
            <p className="mt-1 text-xs text-[var(--c-ink-muted)]">
              {hint ??
                "Diproses 100% lokal di browser Anda tanpa unggah ke server."}
            </p>
          </div>

          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="mt-1 rounded-xl border border-[var(--c-border-strong)] bg-[var(--c-surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--c-ink)] transition-colors hover:border-[var(--c-accent)] hover:bg-[var(--c-surface)]"
          >
            {multiple ? "Pilih File PDF" : "Pilih Satu File PDF"}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[var(--c-err-ink)]/30 bg-[var(--c-err-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--c-err-ink)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
}
