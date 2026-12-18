import { AlertCircle, Eye, EyeOff, Loader2, Lock } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import type { ActiveDocument } from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import { encryptPdf } from "../lib/qpdf-lazy";
import { protectSchema } from "../lib/schemas";

export function ProtectPage() {
  const [sourceDoc, setSourceDoc] = useState<{
    name: string;
    buffer: ArrayBuffer;
  } | null>(null);
  const [showUserPass, setShowUserPass] = useState(false);
  const [showOwnerPass, setShowOwnerPass] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);

  const userPassId = useId();
  const ownerPassId = useId();

  const { values, fieldErrors, isValid, setField } = useZodForm(protectSchema, {
    userPassword: "",
    ownerPassword: "",
    bits: 256,
    allowPrint: true,
    allowExtract: false,
    allowModify: false,
    allowAnnotate: false,
  });

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setSourceDoc({ name: file.name, buffer });
    setOutputBytes(null);
    setErrorMsg(null);
  };

  const handleUseActiveDoc = (doc: ActiveDocument) => {
    setSourceDoc({ name: doc.name, buffer: doc.buffer });
    setOutputBytes(null);
    setErrorMsg(null);
  };

  const handleEncrypt = async () => {
    if (!sourceDoc || !isValid) return;

    setIsProcessing(true);
    setProgress(0);
    setErrorMsg(null);
    setOutputBytes(null);

    try {
      const result = await encryptPdf(
        sourceDoc.buffer,
        {
          userPassword: values.userPassword,
          ownerPassword: values.ownerPassword || undefined,
          bits: values.bits,
          allow: {
            print: values.allowPrint,
            extract: values.allowExtract,
            modify: values.allowModify,
            annotate: values.allowAnnotate,
          },
        },
        (p) => setProgress(Math.round(p * 100)),
      );
      setOutputBytes(result);
      toast.success("PDF berhasil dikunci dan dienkripsi.");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal mengenkripsi dokumen PDF.";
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
            <Lock className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Kunci &amp; Izin PDF
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Enkripsi dokumen PDF dengan AES-256 atau AES-128 menggunakan QPDF
              WebAssembly secara lokal di browser Anda.
            </p>
          </div>
        </div>
      </div>

      {!sourceDoc ? (
        <PdfDropzone
          onFilesSelected={handleFilesSelected}
          onUseActiveDoc={handleUseActiveDoc}
          label="Pilih atau seret file PDF yang ingin dikunci"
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

          <div className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor={userPassId}
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  Kata Sandi Buka Dokumen (Wajib)
                </label>
                <div className="relative">
                  <input
                    id={userPassId}
                    type={showUserPass ? "text" : "password"}
                    value={values.userPassword}
                    onChange={(e) => setField("userPassword", e.target.value)}
                    placeholder="Masukkan kata sandi buka"
                    aria-invalid={Boolean(fieldErrors.userPassword)}
                    className={`w-full rounded-xl border bg-slate-950 py-2 pr-10 pl-3.5 text-sm text-slate-100 focus:outline-none ${
                      fieldErrors.userPassword
                        ? "border-rose-500 focus:border-rose-400"
                        : "border-slate-700 focus:border-indigo-500"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowUserPass((v) => !v)}
                    aria-label="Tampilkan atau sembunyikan kata sandi buka"
                    className="absolute inset-y-0 right-2.5 flex items-center text-slate-400 hover:text-slate-200"
                  >
                    {showUserPass ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
                {fieldErrors.userPassword && (
                  <p role="alert" className="mt-1 text-xs text-rose-400">
                    {fieldErrors.userPassword}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor={ownerPassId}
                  className="mb-1.5 block text-xs font-medium text-slate-300"
                >
                  Kata Sandi Pemilik (Opsional)
                </label>
                <div className="relative">
                  <input
                    id={ownerPassId}
                    type={showOwnerPass ? "text" : "password"}
                    value={values.ownerPassword}
                    onChange={(e) => setField("ownerPassword", e.target.value)}
                    placeholder="Kosongkan untuk samakan dengan sandi buka"
                    aria-invalid={Boolean(fieldErrors.ownerPassword)}
                    className={`w-full rounded-xl border bg-slate-950 py-2 pr-10 pl-3.5 text-sm text-slate-100 focus:outline-none ${
                      fieldErrors.ownerPassword
                        ? "border-rose-500 focus:border-rose-400"
                        : "border-slate-700 focus:border-indigo-500"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowOwnerPass((v) => !v)}
                    aria-label="Tampilkan atau sembunyikan kata sandi pemilik"
                    className="absolute inset-y-0 right-2.5 flex items-center text-slate-400 hover:text-slate-200"
                  >
                    {showOwnerPass ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
                {fieldErrors.ownerPassword && (
                  <p role="alert" className="mt-1 text-xs text-rose-400">
                    {fieldErrors.ownerPassword}
                  </p>
                )}
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-medium text-slate-300">
                Tingkat Enkripsi
              </p>
              <div className="flex flex-wrap gap-2">
                {([256, 128] as const).map((bits) => (
                  <button
                    key={bits}
                    type="button"
                    onClick={() => setField("bits", bits)}
                    className={`rounded-xl border px-4 py-2 text-xs font-semibold transition-colors ${
                      values.bits === bits
                        ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                        : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600"
                    }`}
                  >
                    AES-{bits}{" "}
                    {bits === 256
                      ? "(Direkomendasikan)"
                      : "(Kompatibilitas Lama)"}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-medium text-slate-300">
                Izin Dokumen
              </p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {(
                  [
                    ["allowPrint", "Izinkan Mencetak"],
                    ["allowExtract", "Izinkan Salin Teks & Gambar"],
                    ["allowModify", "Izinkan Mengubah Dokumen"],
                    ["allowAnnotate", "Izinkan Anotasi & Isi Formulir"],
                  ] as const
                ).map(([field, label]) => (
                  <label
                    key={field}
                    className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-sm text-slate-200 hover:border-slate-700"
                  >
                    <input
                      type="checkbox"
                      checked={values[field]}
                      onChange={(e) => setField(field, e.target.checked)}
                      className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-indigo-500 focus:ring-indigo-500"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>

            {isProcessing && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Mengenkripsi dokumen...</span>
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
              onClick={handleEncrypt}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Mengenkripsi...</span>
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4" />
                  <span>Kunci PDF</span>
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
              defaultSuffix="protected"
              currentTool="/protect"
            />
          )}
        </div>
      )}
    </div>
  );
}
