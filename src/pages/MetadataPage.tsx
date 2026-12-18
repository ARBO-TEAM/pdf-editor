import { AlertCircle, FileText, Loader2, Save, Trash2 } from "lucide-react";
import { PDFDocument } from "pdf-lib";
import { useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import type { ActiveDocument } from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import { metadataSchema } from "../lib/schemas";

interface MetadataValues extends Record<string, unknown> {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
}

const EMPTY_METADATA: MetadataValues = {
  title: "",
  author: "",
  subject: "",
  keywords: "",
  creator: "",
  producer: "",
};

const FIELD_CONFIG: ReadonlyArray<{
  key: keyof MetadataValues;
  label: string;
  placeholder: string;
}> = [
  { key: "title", label: "Judul (Title)", placeholder: "Judul dokumen" },
  {
    key: "author",
    label: "Penulis (Author)",
    placeholder: "Nama penulis atau organisasi",
  },
  {
    key: "subject",
    label: "Subjek (Subject)",
    placeholder: "Ringkasan topik dokumen",
  },
  {
    key: "keywords",
    label: "Kata Kunci (Keywords)",
    placeholder: "Pisahkan dengan koma",
  },
  {
    key: "creator",
    label: "Pembuat (Creator)",
    placeholder: "Aplikasi pembuat asli",
  },
  {
    key: "producer",
    label: "Produser (Producer)",
    placeholder: "Mesin pembuat PDF",
  },
];

export function MetadataPage() {
  const { confirm } = useConfirm();
  const [sourceDoc, setSourceDoc] = useState<{
    name: string;
    buffer: ArrayBuffer;
    pageCount: number;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);

  const { values, fieldErrors, isValid, setField, reset } =
    useZodForm<MetadataValues>(metadataSchema, EMPTY_METADATA);

  const loadMetadata = async (name: string, buffer: ArrayBuffer) => {
    setIsLoading(true);
    setErrorMsg(null);
    setOutputBytes(null);
    try {
      const pdfDoc = await PDFDocument.load(buffer.slice(0), {
        ignoreEncryption: true,
      });
      reset({
        title: pdfDoc.getTitle() ?? "",
        author: pdfDoc.getAuthor() ?? "",
        subject: pdfDoc.getSubject() ?? "",
        keywords: pdfDoc.getKeywords() ?? "",
        creator: pdfDoc.getCreator() ?? "",
        producer: pdfDoc.getProducer() ?? "",
      });
      setSourceDoc({ name, buffer, pageCount: pdfDoc.getPageCount() });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal membaca metadata PDF.";
      setErrorMsg(message);
      toast.error(message);
      setSourceDoc(null);
    } finally {
      setIsLoading(false);
    }
  };

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    await loadMetadata(file.name, buffer);
  };

  const handleUseActiveDoc = async (doc: ActiveDocument) => {
    await loadMetadata(doc.name, doc.buffer);
  };

  const applyAndSave = async (
    nextValues: MetadataValues,
    successMessage = "Metadata PDF berhasil disimpan.",
  ) => {
    if (!sourceDoc) return;

    setIsSaving(true);
    setErrorMsg(null);
    setOutputBytes(null);

    try {
      const pdfDoc = await PDFDocument.load(sourceDoc.buffer.slice(0));
      pdfDoc.setTitle(nextValues.title);
      pdfDoc.setAuthor(nextValues.author);
      pdfDoc.setSubject(nextValues.subject);
      const keywordList = nextValues.keywords
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean);
      pdfDoc.setKeywords(keywordList);
      pdfDoc.setCreator(nextValues.creator);
      pdfDoc.setProducer(nextValues.producer);

      const saved = await pdfDoc.save();
      setOutputBytes(saved);
      toast.success(successMessage);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal menyimpan metadata PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleClearAll = async () => {
    const confirmed = await confirm({
      title: "Hapus seluruh metadata dokumen?",
      description:
        "Judul, penulis, subjek, kata kunci, pembuat, dan produser akan dikosongkan demi privasi dokumen.",
      confirmLabel: "Hapus Metadata",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }
    reset(EMPTY_METADATA);
    await applyAndSave(
      EMPTY_METADATA,
      "Seluruh metadata dokumen berhasil dibersihkan.",
    );
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <FileText className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Editor Metadata PDF
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Lihat, ubah, atau hapus seluruh informasi properti dokumen PDF
              sebelum dibagikan.
            </p>
          </div>
        </div>
      </div>

      {!sourceDoc ? (
        <PdfDropzone
          onFilesSelected={handleFilesSelected}
          onUseActiveDoc={handleUseActiveDoc}
          label="Pilih atau seret file PDF untuk memeriksa metadata"
        />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-100">
                {sourceDoc.name}
              </p>
              <p className="text-xs text-slate-400">
                {sourceDoc.pageCount} halaman
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSourceDoc(null);
                setOutputBytes(null);
                setErrorMsg(null);
              }}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              Ganti File
            </button>
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/60 p-10">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
            </div>
          ) : (
            <div className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="grid gap-4 sm:grid-cols-2">
                {FIELD_CONFIG.map(({ key, label, placeholder }) => (
                  <div key={key}>
                    <label
                      htmlFor={`meta-${String(key)}`}
                      className="mb-1.5 block text-xs font-medium text-slate-300"
                    >
                      {label}
                    </label>
                    <input
                      id={`meta-${String(key)}`}
                      type="text"
                      value={String(values[key])}
                      onChange={(e) => setField(key, e.target.value)}
                      placeholder={placeholder}
                      aria-invalid={Boolean(fieldErrors[key])}
                      className={`w-full rounded-xl border bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:outline-none ${
                        fieldErrors[key]
                          ? "border-rose-500 focus:border-rose-400"
                          : "border-slate-700 focus:border-indigo-500"
                      }`}
                    />
                    {fieldErrors[key] && (
                      <p role="alert" className="mt-1 text-xs text-rose-400">
                        {fieldErrors[key]}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-4">
                <button
                  type="button"
                  disabled={!isValid || isSaving}
                  onClick={() => applyAndSave(values)}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Menyimpan...</span>
                    </>
                  ) : (
                    <>
                      <Save className="h-4 w-4" />
                      <span>Simpan Metadata</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleClearAll()}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-sm font-semibold text-rose-300 transition-colors hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Hapus semua metadata</span>
                </button>
              </div>
            </div>
          )}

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
              defaultSuffix="metadata"
              pageCount={sourceDoc.pageCount}
              currentTool="/metadata"
            />
          )}
        </div>
      )}
    </div>
  );
}
