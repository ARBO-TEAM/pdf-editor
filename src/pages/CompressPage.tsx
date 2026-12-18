import {
  AlertCircle,
  ArrowDownRight,
  FileArchive,
  Loader2,
} from "lucide-react";
import { PDFDocument } from "pdf-lib";
import { useState } from "react";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import type { ActiveDocument } from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import { compressPdfWithQpdf } from "../lib/qpdf-lazy";
import { compressSchema } from "../lib/schemas";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const QPDF_LEVEL_MAP = {
  low: 3,
  medium: 6,
  high: 9,
} as const;

export function CompressPage() {
  const [sourceDoc, setSourceDoc] = useState<{
    name: string;
    buffer: ArrayBuffer;
  } | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);

  const { values, isValid, setField } = useZodForm(compressSchema, {
    level: "medium",
    useQpdf: true,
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

  const handleCompress = async () => {
    if (!sourceDoc || !isValid) return;

    setIsProcessing(true);
    setProgress(0);
    setErrorMsg(null);
    setOutputBytes(null);

    try {
      let result: Uint8Array;
      if (values.useQpdf) {
        const qpdfLevel = QPDF_LEVEL_MAP[values.level];
        result = await compressPdfWithQpdf(sourceDoc.buffer, qpdfLevel, (p) =>
          setProgress(Math.round(p * 100)),
        );
      } else {
        setProgress(35);
        const pdfDoc = await PDFDocument.load(sourceDoc.buffer.slice(0));
        result = await pdfDoc.save({
          useObjectStreams: true,
          addDefaultPage: false,
        });
        setProgress(100);
      }
      setOutputBytes(result);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengompres dokumen PDF.",
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const originalSize = sourceDoc?.buffer.byteLength ?? 0;
  const compressedSize = outputBytes?.byteLength ?? 0;
  const savedBytes = originalSize - compressedSize;
  const reductionPct =
    originalSize > 0 ? Math.round((savedBytes / originalSize) * 1000) / 10 : 0;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <FileArchive className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Kompres PDF
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Perkecil ukuran file PDF dengan kompresi stream QPDF WASM atau
              optimasi object stream pdf-lib secara lokal.
            </p>
          </div>
        </div>
      </div>

      {!sourceDoc ? (
        <PdfDropzone
          onFilesSelected={handleFilesSelected}
          onUseActiveDoc={handleUseActiveDoc}
          label="Pilih atau seret file PDF untuk dikompres"
        />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-100">
                {sourceDoc.name}
              </p>
              <p className="text-xs text-slate-400">
                Ukuran awal: {formatBytes(originalSize)}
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

          <div className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <div>
              <p className="mb-2 text-xs font-medium text-slate-300">
                Tingkat Kompresi
              </p>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {(
                  [
                    {
                      id: "low",
                      label: "Ringan",
                      desc: "Cepat, kompresi minimal",
                    },
                    {
                      id: "medium",
                      label: "Sedang",
                      desc: "Seimbang ukuran & kecepatan",
                    },
                    {
                      id: "high",
                      label: "Maksimal",
                      desc: "Kompresi stream tertinggi",
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setField("level", item.id)}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      values.level === item.id
                        ? "border-indigo-500 bg-indigo-500/15 text-indigo-200"
                        : "border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700"
                    }`}
                  >
                    <span className="block text-sm font-semibold">
                      {item.label}
                    </span>
                    <span className="mt-0.5 block text-xs text-slate-400">
                      {item.desc}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3 text-sm text-slate-200 hover:border-slate-700">
              <input
                type="checkbox"
                checked={values.useQpdf}
                onChange={(e) => setField("useQpdf", e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-indigo-500 focus:ring-indigo-500"
              />
              <div>
                <span className="block font-medium">
                  Gunakan mesin QPDF WASM
                </span>
                <span className="block text-xs text-slate-400">
                  Matikan untuk menggunakan optimasi object stream cepat dari
                  pdf-lib.
                </span>
              </div>
            </label>

            {isProcessing && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Mengompres PDF...</span>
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
              onClick={handleCompress}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Mengompres...</span>
                </>
              ) : (
                <>
                  <FileArchive className="h-4 w-4" />
                  <span>Kompres PDF</span>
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
            <div className="space-y-4">
              <div className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:grid-cols-3">
                <div>
                  <p className="text-xs text-slate-400">Ukuran Awal</p>
                  <p className="mt-0.5 text-base font-semibold text-slate-100">
                    {formatBytes(originalSize)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Ukuran Akhir</p>
                  <p className="mt-0.5 text-base font-semibold text-emerald-400">
                    {formatBytes(compressedSize)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Pengurangan</p>
                  <p className="mt-0.5 flex items-center gap-1 text-base font-semibold text-indigo-300">
                    <ArrowDownRight className="h-4 w-4" />
                    <span>
                      {reductionPct > 0
                        ? `${reductionPct}% lebih kecil`
                        : "0% (sudah optimal)"}
                    </span>
                  </p>
                </div>
              </div>

              <OutputRelayBar
                outputBytes={outputBytes}
                sourceName={sourceDoc.name}
                defaultSuffix="compressed"
                currentTool="/compress"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
