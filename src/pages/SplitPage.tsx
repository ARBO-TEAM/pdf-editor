import { zipSync } from "fflate";
import { FileUp, Loader2, Scissors } from "lucide-react";
import { PDFDocument } from "pdf-lib";
import { useMemo, useState } from "react";
import { z } from "zod";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import { useZodForm } from "../hooks/useZodForm";
import { formatOutputFilename, parsePageRanges } from "../lib/pdf-math";
import { pageRangeSchema } from "../lib/schemas";

type SplitMode = "range" | "every-n";

interface LoadedSplitDoc {
  name: string;
  buffer: ArrayBuffer;
  totalPages: number;
}

export function SplitPage() {
  const [doc, setDoc] = useState<LoadedSplitDoc | null>(null);
  const [mode, setMode] = useState<SplitMode>("range");
  const [isLoading, setIsLoading] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [output, setOutput] = useState<{
    bytes: Uint8Array;
    ext: "pdf" | "zip";
    suffix: string;
    pageCount?: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const rangeSchema = useMemo(
    () =>
      z.object({
        range: pageRangeSchema(doc?.totalPages),
      }),
    [doc?.totalPages],
  );

  const everyNSchema = useMemo(
    () =>
      z.object({
        everyN: z
          .number({ error: "Masukkan angka yang valid" })
          .int("Harus bilangan bulat")
          .min(1, "Minimal 1 halaman")
          .max(
            doc?.totalPages ?? 9999,
            `Maksimal ${doc?.totalPages ?? 9999} halaman`,
          ),
      }),
    [doc?.totalPages],
  );

  const rangeForm = useZodForm(rangeSchema, { range: "1" });
  const everyNForm = useZodForm(everyNSchema, { everyN: 1 });

  const loadFromBuffer = async (name: string, buffer: ArrayBuffer) => {
    setIsLoading(true);
    setErrorMsg(null);
    setOutput(null);
    try {
      const pdf = await PDFDocument.load(buffer);
      const totalPages = pdf.getPageCount();
      setDoc({ name, buffer, totalPages });
      rangeForm.reset({ range: totalPages > 1 ? `1-${totalPages}` : "1" });
      everyNForm.reset({ everyN: 1 });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal memuat file PDF.",
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleSplitByRange = async () => {
    if (!doc || !rangeForm.isValid) {
      return;
    }
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const selectedPages = parsePageRanges(
        rangeForm.values.range,
        doc.totalPages,
      );
      const src = await PDFDocument.load(doc.buffer);
      const outDoc = await PDFDocument.create();
      const copied = await outDoc.copyPages(
        src,
        selectedPages.map((p) => p - 1),
      );
      for (const page of copied) {
        outDoc.addPage(page);
      }
      const bytes = await outDoc.save();
      setOutput({
        bytes,
        ext: "pdf",
        suffix: "extracted",
        pageCount: selectedPages.length,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal mengekstrak rentang halaman.",
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSplitEveryN = async () => {
    if (!doc || !everyNForm.isValid) {
      return;
    }
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const chunkSize = everyNForm.values.everyN;
      const src = await PDFDocument.load(doc.buffer);
      const total = src.getPageCount();
      const chunks: Array<{ start: number; end: number; bytes: Uint8Array }> =
        [];

      for (let start = 0; start < total; start += chunkSize) {
        const end = Math.min(total, start + chunkSize);
        const indices: number[] = [];
        for (let i = start; i < end; i++) {
          indices.push(i);
        }
        const chunkDoc = await PDFDocument.create();
        const copied = await chunkDoc.copyPages(src, indices);
        for (const page of copied) {
          chunkDoc.addPage(page);
        }
        const bytes = await chunkDoc.save();
        chunks.push({ start: start + 1, end, bytes });
      }

      if (chunks.length === 1 && chunks[0]) {
        setOutput({
          bytes: chunks[0].bytes,
          ext: "pdf",
          suffix: "split",
          pageCount: total,
        });
        return;
      }

      const zipEntries: Record<string, Uint8Array> = {};
      for (let idx = 0; idx < chunks.length; idx++) {
        const chunk = chunks[idx];
        if (!chunk) {
          continue;
        }
        const partName = formatOutputFilename(
          doc.name,
          `part-${idx + 1}_p${chunk.start}-${chunk.end}`,
          "pdf",
        );
        zipEntries[partName] = chunk.bytes;
      }

      const zipped = zipSync(zipEntries);
      setOutput({
        bytes: zipped,
        ext: "zip",
        suffix: "split",
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal memecah dokumen PDF.",
      );
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold text-slate-100">Pisah PDF</h2>
        <p className="text-sm text-slate-400">
          Ekstrak rentang halaman tertentu atau pecah dokumen setiap N halaman
          menjadi arsip ZIP.
        </p>
      </div>

      {!doc ? (
        <PdfDropzone
          allowActiveDoc={true}
          onFilesSelected={async (files) => {
            const file = files[0];
            if (file) {
              await loadFromBuffer(file.name, await file.arrayBuffer());
            }
          }}
          onUseActiveDoc={(active) => {
            void loadFromBuffer(active.name, active.buffer);
          }}
        />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/80 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-100">
                {doc.name}
              </p>
              <p className="text-xs text-slate-400">{doc.totalPages} halaman</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setDoc(null);
                setOutput(null);
                setErrorMsg(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>Ganti PDF</span>
            </button>
          </div>

          <div className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5 space-y-5">
            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode("range");
                  setOutput(null);
                }}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  mode === "range"
                    ? "bg-indigo-500 text-white"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                Rentang Halaman
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("every-n");
                  setOutput(null);
                }}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  mode === "every-n"
                    ? "bg-indigo-500 text-white"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                Setiap N Halaman
              </button>
            </div>

            {mode === "range" ? (
              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="split-range-input"
                    className="mb-1.5 block text-xs font-medium text-slate-300"
                  >
                    Rentang halaman (contoh: 1-3, 5)
                  </label>
                  <input
                    id="split-range-input"
                    type="text"
                    value={rangeForm.values.range}
                    onChange={(e) =>
                      rangeForm.setField("range", e.target.value)
                    }
                    aria-invalid={Boolean(rangeForm.fieldErrors.range)}
                    placeholder={`1-${doc.totalPages}`}
                    className={`w-full rounded-xl border bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none ${
                      rangeForm.fieldErrors.range
                        ? "border-rose-500 focus:border-rose-400"
                        : "border-slate-700 focus:border-indigo-500"
                    }`}
                  />
                  {rangeForm.fieldErrors.range && (
                    <p role="alert" className="mt-1.5 text-xs text-rose-400">
                      {rangeForm.fieldErrors.range}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void handleSplitByRange()}
                  disabled={!rangeForm.isValid || isProcessing}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isProcessing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Scissors className="h-4 w-4" />
                  )}
                  <span>
                    {isProcessing ? "Memproses..." : "Ekstrak Halaman"}
                  </span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="split-everyn-input"
                    className="mb-1.5 block text-xs font-medium text-slate-300"
                  >
                    Jumlah halaman per bagian (1 – {doc.totalPages})
                  </label>
                  <input
                    id="split-everyn-input"
                    type="number"
                    min={1}
                    max={doc.totalPages}
                    value={
                      Number.isNaN(everyNForm.values.everyN)
                        ? ""
                        : everyNForm.values.everyN
                    }
                    onChange={(e) => {
                      const num =
                        e.target.value === ""
                          ? Number.NaN
                          : Number(e.target.value);
                      everyNForm.setField("everyN", num);
                    }}
                    aria-invalid={Boolean(everyNForm.fieldErrors.everyN)}
                    className={`w-48 rounded-xl border bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none ${
                      everyNForm.fieldErrors.everyN
                        ? "border-rose-500 focus:border-rose-400"
                        : "border-slate-700 focus:border-indigo-500"
                    }`}
                  />
                  {everyNForm.fieldErrors.everyN && (
                    <p role="alert" className="mt-1.5 text-xs text-rose-400">
                      {everyNForm.fieldErrors.everyN}
                    </p>
                  )}
                  <p className="mt-1.5 text-xs text-slate-400">
                    Jika menghasilkan lebih dari 1 bagian, semua file akan
                    dikemas ke dalam satu arsip ZIP.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleSplitEveryN()}
                  disabled={!everyNForm.isValid || isProcessing}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isProcessing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Scissors className="h-4 w-4" />
                  )}
                  <span>{isProcessing ? "Memproses..." : "Pecah Dokumen"}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {isLoading && (
        <div className="flex items-center gap-2 text-xs text-indigo-300">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Memuat PDF...</span>
        </div>
      )}

      {errorMsg && (
        <p
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          {errorMsg}
        </p>
      )}

      {output && doc && (
        <OutputRelayBar
          outputBytes={output.bytes}
          sourceName={doc.name}
          defaultSuffix={output.suffix}
          ext={output.ext}
          pageCount={output.pageCount}
          currentTool="/split"
        />
      )}
    </div>
  );
}
