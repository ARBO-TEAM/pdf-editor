import { zipSync } from "fflate";
import {
  Download,
  FileArchive,
  FileSpreadsheet,
  FileUp,
  Loader2,
  ScanSearch,
  Scissors,
} from "lucide-react";
import { PDFDocument } from "pdf-lib";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import { useZodForm } from "../hooks/useZodForm";
import {
  buildDrawingFilename,
  formatFileSizeMb,
  formatSheetRegisterCsv,
  LPSE_LIMITS_MB,
  parseTitleBlockText,
  type TitleBlockEntry,
} from "../lib/indonesian-standards";
import { formatOutputFilename, parsePageRanges } from "../lib/pdf-math";
import { extractPageTextItems, loadPdfDocument } from "../lib/pdf-worker";
import {
  lpseSplitSizeSchema,
  pageRangeSchema,
  titleBlockRegionSchema,
} from "../lib/schemas";
import {
  buildTitleBlockZipEntries,
  extractRegionText,
  splitPdfByMaxBytes,
  type TitleBlockRegion,
} from "../lib/tender-pack";

type SplitMode = "range" | "every-n" | "lpse-size" | "title-block";

interface LoadedSplitDoc {
  name: string;
  buffer: ArrayBuffer;
  totalPages: number;
}

interface LpseChunkSummary {
  part: number;
  startPage: number;
  endPage: number;
  bytesLength: number;
  oversizedSinglePage: boolean;
}

const TITLE_BLOCK_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  description: string;
  region: TitleBlockRegion;
}> = [
  {
    id: "bottom-right",
    label: "Kanan Bawah",
    description: "Pojok Kanan Bawah (Standar CAD)",
    region: { nx: 0.55, ny: 0.72, nw: 0.45, nh: 0.28 },
  },
  {
    id: "bottom-full",
    label: "Bawah Penuh",
    description: "Strip Kop Bawah Penuh",
    region: { nx: 0, ny: 0.78, nw: 1, nh: 0.22 },
  },
  {
    id: "right-full",
    label: "Kanan Penuh",
    description: "Panel Kop Sisi Kanan Penuh",
    region: { nx: 0.72, ny: 0, nw: 0.28, nh: 1 },
  },
];

export function SplitPage() {
  const [doc, setDoc] = useState<LoadedSplitDoc | null>(null);
  const [mode, setMode] = useState<SplitMode>("range");
  const [isLoading, setIsLoading] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isScanningTitleBlocks, setIsScanningTitleBlocks] = useState(false);
  const [lpseChunks, setLpseChunks] = useState<LpseChunkSummary[]>([]);
  const [titleBlockEntries, setTitleBlockEntries] = useState<TitleBlockEntry[]>(
    [],
  );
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
  const lpseForm = useZodForm(lpseSplitSizeSchema, {
    maxMb: LPSE_LIMITS_MB.strict,
  });
  const titleBlockForm = useZodForm(titleBlockRegionSchema, {
    nx: 0.55,
    ny: 0.72,
    nw: 0.45,
    nh: 0.28,
  });

  const loadFromBuffer = async (name: string, buffer: ArrayBuffer) => {
    setIsLoading(true);
    setErrorMsg(null);
    setOutput(null);
    setLpseChunks([]);
    setTitleBlockEntries([]);
    try {
      const pdf = await PDFDocument.load(buffer);
      const totalPages = pdf.getPageCount();
      setDoc({ name, buffer, totalPages });
      rangeForm.reset({ range: totalPages > 1 ? `1-${totalPages}` : "1" });
      everyNForm.reset({ everyN: 1 });
      toast.success(`"${name}" dimuat (${totalPages} halaman).`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memuat file PDF.";
      setErrorMsg(message);
      toast.error(message);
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
      toast.success(
        `Berhasil mengekstrak ${selectedPages.length} halaman dari "${doc.name}".`,
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal mengekstrak rentang halaman.";
      setErrorMsg(message);
      toast.error(message);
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
        toast.success(`Dokumen selesai diproses (${total} halaman).`);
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
      toast.success(`Dokumen dipecah menjadi ${chunks.length} bagian (ZIP).`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memecah dokumen PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSplitByLpseSize = async () => {
    if (!doc || !lpseForm.isValid) {
      return;
    }
    setIsProcessing(true);
    setErrorMsg(null);
    setLpseChunks([]);
    try {
      const maxMb = lpseForm.values.maxMb;
      const result = await splitPdfByMaxBytes(doc.buffer, maxMb);

      if (result.oversizedPages.length > 0) {
        toast.warning(
          `Halaman ${result.oversizedPages.join(", ")} melebihi batas ${maxMb} MB sendirian dan ditempatkan pada file terpisah.`,
        );
      }

      const zipEntries: Record<string, Uint8Array> = {};
      const summaries: LpseChunkSummary[] = [];

      result.chunks.forEach((chunk, idx) => {
        const partName = formatOutputFilename(
          doc.name,
          `lpse-part-${idx + 1}_p${chunk.startPage}-${chunk.endPage}`,
          "pdf",
        );
        zipEntries[partName] = chunk.bytes;
        summaries.push({
          part: idx + 1,
          startPage: chunk.startPage,
          endPage: chunk.endPage,
          bytesLength: chunk.bytes.byteLength,
          oversizedSinglePage: chunk.oversizedSinglePage,
        });
      });

      const zipped = zipSync(zipEntries);
      setLpseChunks(summaries);
      setOutput({
        bytes: zipped,
        ext: "zip",
        suffix: "lpse-split",
      });
      toast.success(
        `Berhasil memecah dokumen menjadi ${result.chunks.length} bagian ZIP (batas ${maxMb} MB).`,
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal memecah PDF berdasarkan batas ukuran LPSE.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleScanTitleBlocks = async () => {
    if (!doc || !titleBlockForm.isValid) {
      return;
    }
    setIsScanningTitleBlocks(true);
    setErrorMsg(null);
    setOutput(null);
    try {
      const proxy = await loadPdfDocument(doc.buffer);
      try {
        const entries: TitleBlockEntry[] = [];
        for (let pageNum = 1; pageNum <= proxy.numPages; pageNum++) {
          const items = await extractPageTextItems(proxy, pageNum);
          const joined = extractRegionText(items, titleBlockForm.values);
          entries.push(parseTitleBlockText(joined, pageNum));
        }
        setTitleBlockEntries(entries);
        toast.success(
          `Pemindaian kop gambar selesai (${entries.length} halaman).`,
        );
      } finally {
        await proxy.cleanup();
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal memindai teks kop gambar dari PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsScanningTitleBlocks(false);
    }
  };

  const updateTitleBlockEntry = (
    index: number,
    field: "drawingNo" | "revision" | "pieceMark" | "title",
    value: string,
  ) => {
    setOutput(null);
    setTitleBlockEntries((prev) =>
      prev.map((entry, idx) =>
        idx === index ? { ...entry, [field]: value } : entry,
      ),
    );
  };

  const handleDownloadRegisterCsv = () => {
    if (!doc || titleBlockEntries.length === 0) {
      return;
    }
    const csv = formatSheetRegisterCsv(titleBlockEntries);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = formatOutputFilename(doc.name, "daftar-gambar", "csv");
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success("Daftar gambar (.csv) berhasil diunduh.");
  };

  const handleExportTitleBlockZip = async () => {
    if (!doc || titleBlockEntries.length === 0) {
      return;
    }
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const zipEntries = await buildTitleBlockZipEntries(
        doc.buffer,
        titleBlockEntries,
      );
      const zipped = zipSync(zipEntries);
      setOutput({
        bytes: zipped,
        ext: "zip",
        suffix: "kop-gambar",
      });
      toast.success(
        `${Object.keys(zipEntries).length} gambar kerja berhasil dikemas ke ZIP.`,
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal mengekspor ZIP per gambar kerja.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsProcessing(false);
    }
  };

  const switchMode = (nextMode: SplitMode) => {
    setMode(nextMode);
    setOutput(null);
    setErrorMsg(null);
  };

  const activePresetId = TITLE_BLOCK_PRESETS.find(
    (preset) =>
      preset.region.nx === titleBlockForm.values.nx &&
      preset.region.ny === titleBlockForm.values.ny &&
      preset.region.nw === titleBlockForm.values.nw &&
      preset.region.nh === titleBlockForm.values.nh,
  )?.id;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold text-slate-100">Pisah PDF</h2>
        <p className="text-sm text-slate-400">
          Ekstrak rentang halaman, pecah per N halaman, bagi sesuai batas ukuran
          LPSE, atau pecah per gambar kerja berdasarkan kop gambar.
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
                setLpseChunks([]);
                setTitleBlockEntries([]);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>Ganti PDF</span>
            </button>
          </div>

          <div className="space-y-5 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
            <div className="flex flex-wrap gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
              <button
                type="button"
                onClick={() => switchMode("range")}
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
                onClick={() => switchMode("every-n")}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  mode === "every-n"
                    ? "bg-indigo-500 text-white"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                Setiap N Halaman
              </button>
              <button
                type="button"
                onClick={() => switchMode("lpse-size")}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  mode === "lpse-size"
                    ? "bg-indigo-500 text-white"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                Batas Ukuran LPSE (ZIP)
              </button>
              <button
                type="button"
                onClick={() => switchMode("title-block")}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  mode === "title-block"
                    ? "bg-indigo-500 text-white"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                Kop Gambar / Title Block (ZIP)
              </button>
            </div>

            {mode === "range" && (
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
            )}

            {mode === "every-n" && (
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

            {mode === "lpse-size" && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-slate-300">
                      Preset Batas LPSE:
                    </span>
                    {(
                      [LPSE_LIMITS_MB.strict, LPSE_LIMITS_MB.standard] as const
                    ).map((mb) => (
                      <button
                        key={mb}
                        type="button"
                        onClick={() => {
                          lpseForm.setField("maxMb", mb);
                          setOutput(null);
                        }}
                        className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                          lpseForm.values.maxMb === mb
                            ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                            : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600"
                        }`}
                      >
                        {mb} MB
                      </button>
                    ))}
                  </div>

                  <div>
                    <label
                      htmlFor="split-lpse-maxmb"
                      className="mb-1.5 block text-xs font-medium text-slate-300"
                    >
                      Batas ukuran maksimal per bagian (MB, 1 – 100)
                    </label>
                    <input
                      id="split-lpse-maxmb"
                      type="number"
                      min={1}
                      max={100}
                      step={0.5}
                      value={
                        Number.isNaN(lpseForm.values.maxMb)
                          ? ""
                          : lpseForm.values.maxMb
                      }
                      onChange={(e) => {
                        const num =
                          e.target.value === ""
                            ? Number.NaN
                            : Number(e.target.value);
                        lpseForm.setField("maxMb", num);
                        setOutput(null);
                      }}
                      aria-invalid={Boolean(lpseForm.fieldErrors.maxMb)}
                      className={`w-48 rounded-xl border bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none ${
                        lpseForm.fieldErrors.maxMb
                          ? "border-rose-500 focus:border-rose-400"
                          : "border-slate-700 focus:border-indigo-500"
                      }`}
                    />
                    {lpseForm.fieldErrors.maxMb && (
                      <p role="alert" className="mt-1.5 text-xs text-rose-400">
                        {lpseForm.fieldErrors.maxMb}
                      </p>
                    )}
                    <p className="mt-1.5 text-xs text-slate-400">
                      Halaman akan dikelompokkan berurutan agar setiap PDF tetap
                      di bawah batas ukuran unggah LPSE, lalu dikemas ke ZIP.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleSplitByLpseSize()}
                  disabled={!lpseForm.isValid || isProcessing}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isProcessing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <FileArchive className="h-4 w-4" />
                  )}
                  <span>
                    {isProcessing
                      ? "Memecah & Mengemas..."
                      : "Pecah Batas LPSE (ZIP)"}
                  </span>
                </button>

                {lpseChunks.length > 0 && (
                  <ul className="space-y-1.5 border-t border-slate-800 pt-3">
                    {lpseChunks.map((chunk) => (
                      <li
                        key={chunk.part}
                        className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
                      >
                        <span className="font-medium text-slate-200">
                          Bagian {chunk.part} (Halaman {chunk.startPage}–
                          {chunk.endPage})
                        </span>
                        <span
                          className={
                            chunk.oversizedSinglePage
                              ? "font-semibold text-amber-300"
                              : "text-emerald-300"
                          }
                        >
                          {formatFileSizeMb(chunk.bytesLength)}
                          {chunk.oversizedSinglePage
                            ? " (Halaman tunggal melebihi batas)"
                            : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {mode === "title-block" && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-300">
                      Area Kop Gambar (Koordinat Ternormalisasi 0–1)
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {TITLE_BLOCK_PRESETS.find((p) => p.id === activePresetId)
                        ?.description ?? "Area Kustom"}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {TITLE_BLOCK_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          titleBlockForm.setValues(preset.region);
                        }}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                          activePresetId === preset.id
                            ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                            : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600"
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {(
                    [
                      { key: "nx", label: "Posisi X (nx)" },
                      { key: "ny", label: "Posisi Y (ny)" },
                      { key: "nw", label: "Lebar (nw)" },
                      { key: "nh", label: "Tinggi (nh)" },
                    ] as const
                  ).map(({ key, label }) => {
                    const err = titleBlockForm.fieldErrors[key];
                    const rawVal = titleBlockForm.values[key];
                    return (
                      <div key={key}>
                        <label
                          htmlFor={`tb-${key}`}
                          className="mb-1 block text-xs font-medium text-slate-300"
                        >
                          {label}
                        </label>
                        <input
                          id={`tb-${key}`}
                          type="number"
                          min={0}
                          max={1}
                          step={0.01}
                          value={Number.isNaN(rawVal) ? "" : rawVal}
                          onChange={(e) => {
                            const num =
                              e.target.value === ""
                                ? Number.NaN
                                : Number(e.target.value);
                            titleBlockForm.setField(key, num);
                          }}
                          aria-invalid={Boolean(err)}
                          className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                            err
                              ? "border-rose-500 focus:border-rose-400"
                              : "border-slate-700 focus:border-indigo-500"
                          }`}
                        />
                        {err && (
                          <p
                            role="alert"
                            className="mt-1 text-xs text-rose-400"
                          >
                            {err}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void handleScanTitleBlocks()}
                    disabled={!titleBlockForm.isValid || isScanningTitleBlocks}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isScanningTitleBlocks ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ScanSearch className="h-4 w-4" />
                    )}
                    <span>
                      {isScanningTitleBlocks
                        ? "Memindai Kop..."
                        : "Pindai Kop Gambar"}
                    </span>
                  </button>

                  {titleBlockEntries.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={handleDownloadRegisterCsv}
                        className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700"
                      >
                        <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
                        <span>Unduh Daftar Gambar (.csv)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleExportTitleBlockZip()}
                        disabled={isProcessing}
                        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        {isProcessing ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Download className="h-4 w-4" />
                        )}
                        <span>Ekspor ZIP per Gambar</span>
                      </button>
                    </>
                  )}
                </div>

                {titleBlockEntries.length > 0 && (
                  <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/60">
                    <table className="w-full min-w-[640px] text-left text-xs">
                      <thead className="border-b border-slate-800 bg-slate-900/90 text-[11px] uppercase text-slate-400">
                        <tr>
                          <th className="px-3 py-2.5">Hal</th>
                          <th className="px-3 py-2.5">Kode Gambar</th>
                          <th className="px-3 py-2.5">Revisi</th>
                          <th className="px-3 py-2.5">Piece Mark</th>
                          <th className="px-3 py-2.5">Keterangan</th>
                          <th className="px-3 py-2.5">Nama File</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {titleBlockEntries.map((entry, idx) => (
                          <tr
                            key={entry.page}
                            className="hover:bg-slate-900/40"
                          >
                            <td className="px-3 py-2 font-semibold text-slate-300">
                              {entry.page}
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="text"
                                aria-label={`Kode Gambar halaman ${entry.page}`}
                                value={entry.drawingNo}
                                onChange={(e) =>
                                  updateTitleBlockEntry(
                                    idx,
                                    "drawingNo",
                                    e.target.value,
                                  )
                                }
                                className="w-32 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="text"
                                aria-label={`Revisi halaman ${entry.page}`}
                                value={entry.revision}
                                onChange={(e) =>
                                  updateTitleBlockEntry(
                                    idx,
                                    "revision",
                                    e.target.value,
                                  )
                                }
                                className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="text"
                                aria-label={`Piece Mark halaman ${entry.page}`}
                                value={entry.pieceMark}
                                onChange={(e) =>
                                  updateTitleBlockEntry(
                                    idx,
                                    "pieceMark",
                                    e.target.value,
                                  )
                                }
                                className="w-24 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="text"
                                aria-label={`Keterangan halaman ${entry.page}`}
                                value={entry.title}
                                onChange={(e) =>
                                  updateTitleBlockEntry(
                                    idx,
                                    "title",
                                    e.target.value,
                                  )
                                }
                                className="w-40 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                              />
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] text-indigo-300">
                              {buildDrawingFilename(entry)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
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
