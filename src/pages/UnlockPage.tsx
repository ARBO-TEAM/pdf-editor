import { AlertCircle, Eye, EyeOff, Loader2, Unlock } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import type { ActiveDocument } from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import { decryptPdf } from "../lib/qpdf-lazy";
import { unlockSchema } from "../lib/schemas";

export function UnlockPage() {
  const [sourceDoc, setSourceDoc] = useState<{
    name: string;
    buffer: ArrayBuffer;
  } | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);

  const passwordId = useId();
  const { values, fieldErrors, isValid, setField, reset } = useZodForm(
    unlockSchema,
    {
      password: "",
    },
  );

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setSourceDoc({ name: file.name, buffer });
    setOutputBytes(null);
    setErrorMsg(null);
    reset({ password: "" });
  };

  const handleUseActiveDoc = (doc: ActiveDocument) => {
    setSourceDoc({ name: doc.name, buffer: doc.buffer });
    setOutputBytes(null);
    setErrorMsg(null);
    reset({ password: "" });
  };

  const handleDecrypt = async () => {
    if (!sourceDoc || !isValid) return;

    setIsProcessing(true);
    setProgress(0);
    setErrorMsg(null);
    setOutputBytes(null);

    try {
      const result = await decryptPdf(sourceDoc.buffer, values.password, (p) =>
        setProgress(Math.round(p * 100)),
      );
      setOutputBytes(result);
      toast.success("Kunci kata sandi PDF berhasil dibuka.");
    } catch (err) {
      const raw = err instanceof Error ? err.message : "";
      const lower = raw.toLowerCase();
      const message =
        lower.includes("password") ||
        lower.includes("decrypt") ||
        lower.includes("invalid")
          ? "Kata sandi salah atau tidak cocok dengan dokumen PDF ini."
          : raw || "Gagal mendekripsi dokumen PDF. Pastikan kata sandi benar.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <Unlock className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Buka Kunci PDF
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Hapus proteksi kata sandi dari file PDF yang terenkripsi sehingga
              dapat dibuka dan diedit tanpa sandi.
            </p>
          </div>
        </div>
      </div>

      {!sourceDoc ? (
        <PdfDropzone
          onFilesSelected={handleFilesSelected}
          onUseActiveDoc={handleUseActiveDoc}
          label="Pilih atau seret file PDF yang terenkripsi"
        />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 px-4 py-3">
            <p className="truncate text-sm font-semibold text-slate-100">
              {sourceDoc.name}
            </p>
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

          <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <div>
              <label
                htmlFor={passwordId}
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Kata Sandi PDF
              </label>
              <div className="relative max-w-md">
                <input
                  id={passwordId}
                  type={showPassword ? "text" : "password"}
                  value={values.password}
                  onChange={(e) => setField("password", e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && isValid && !isProcessing) {
                      handleDecrypt();
                    }
                  }}
                  placeholder="Masukkan kata sandi dokumen"
                  aria-invalid={Boolean(fieldErrors.password)}
                  className={`w-full rounded-xl border bg-slate-950 py-2 pr-10 pl-3.5 text-sm text-slate-100 focus:outline-none ${
                    fieldErrors.password
                      ? "border-rose-500 focus:border-rose-400"
                      : "border-slate-700 focus:border-indigo-500"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label="Tampilkan atau sembunyikan kata sandi"
                  className="absolute inset-y-0 right-2.5 flex items-center text-slate-400 hover:text-slate-200"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              {fieldErrors.password && (
                <p role="alert" className="mt-1 text-xs text-rose-400">
                  {fieldErrors.password}
                </p>
              )}
            </div>

            {isProcessing && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Mendekripsi PDF...</span>
                  <span>{progress}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-indigo-500 transition-all"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={!isValid || isProcessing}
              onClick={handleDecrypt}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Membuka kunci...</span>
                </>
              ) : (
                <>
                  <Unlock className="h-4 w-4" />
                  <span>Buka Kunci PDF</span>
                </>
              )}
            </button>
          </div>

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
              defaultSuffix="unlocked"
              currentTool="/unlock"
            />
          )}
        </div>
      )}
    </div>
  );
}
