import {
  ArrowDown,
  ArrowUp,
  FileText,
  Layers,
  Loader2,
  Trash2,
} from "lucide-react";
import { PDFDocument } from "pdf-lib";
import { useState } from "react";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";

interface MergeItem {
  id: string;
  name: string;
  buffer: ArrayBuffer;
  pageCount: number;
  sizeKb: number;
}

export function MergePage() {
  const [items, setItems] = useState<MergeItem[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);
  const [mergedPageCount, setMergedPageCount] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const appendBuffers = async (
    entries: Array<{ name: string; buffer: ArrayBuffer }>,
  ) => {
    setIsAdding(true);
    setErrorMsg(null);
    setOutputBytes(null);
    try {
      const nextItems: MergeItem[] = [];
      for (const entry of entries) {
        const doc = await PDFDocument.load(entry.buffer);
        nextItems.push({
          id: `${entry.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: entry.name,
          buffer: entry.buffer,
          pageCount: doc.getPageCount(),
          sizeKb: Math.max(1, Math.round(entry.buffer.byteLength / 1024)),
        });
      }
      setItems((prev) => [...prev, ...nextItems]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Salah satu file PDF tidak dapat dibaca atau terenkripsi.",
      );
    } finally {
      setIsAdding(false);
    }
  };

  const handleFilesSelected = async (files: File[]) => {
    const entries = await Promise.all(
      files.map(async (file) => ({
        name: file.name,
        buffer: await file.arrayBuffer(),
      })),
    );
    await appendBuffers(entries);
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= items.length) {
      return;
    }
    setOutputBytes(null);
    setItems((prev) => {
      const copy = [...prev];
      const current = copy[index];
      const swapped = copy[target];
      if (!current || !swapped) {
        return prev;
      }
      copy[index] = swapped;
      copy[target] = current;
      return copy;
    });
  };

  const removeItem = (id: string) => {
    setOutputBytes(null);
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleMerge = async () => {
    if (items.length < 2) {
      return;
    }
    setIsMerging(true);
    setErrorMsg(null);
    try {
      const merged = await PDFDocument.create();
      let totalPages = 0;

      for (const item of items) {
        const src = await PDFDocument.load(item.buffer);
        const copied = await merged.copyPages(src, src.getPageIndices());
        for (const page of copied) {
          merged.addPage(page);
        }
        totalPages += copied.length;
      }

      const bytes = await merged.save();
      setMergedPageCount(totalPages);
      setOutputBytes(bytes);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal menggabungkan file PDF.",
      );
    } finally {
      setIsMerging(false);
    }
  };

  const totalInputPages = items.reduce((acc, item) => acc + item.pageCount, 0);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold text-slate-100">Gabung PDF</h2>
        <p className="text-sm text-slate-400">
          Unggah beberapa file PDF, atur urutannya, lalu gabungkan menjadi satu
          dokumen utuh.
        </p>
      </div>

      <PdfDropzone
        multiple={true}
        allowActiveDoc={true}
        onFilesSelected={handleFilesSelected}
        onUseActiveDoc={(doc) => {
          void appendBuffers([{ name: doc.name, buffer: doc.buffer }]);
        }}
        label="Seret & lepas beberapa file PDF untuk digabungkan"
      />

      {isAdding && (
        <div className="flex items-center gap-2 text-xs text-indigo-300">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Memeriksa file PDF...</span>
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

      {items.length > 0 && (
        <section className="space-y-4 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-indigo-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Daftar Dokumen ({items.length} file · {totalInputPages} halaman)
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setItems([]);
                setOutputBytes(null);
              }}
              className="text-xs font-medium text-slate-400 hover:text-rose-300"
            >
              Kosongkan daftar
            </button>
          </div>

          <ul className="space-y-2">
            {items.map((item, idx) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-xs font-semibold text-indigo-300">
                    {idx + 1}
                  </span>
                  <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-100">
                      {item.name}
                    </p>
                    <p className="text-xs text-slate-400">
                      {item.pageCount} halaman ·{" "}
                      {item.sizeKb.toLocaleString("id-ID")} KB
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Pindah ${item.name} ke atas`}
                    onClick={() => moveItem(idx, -1)}
                    disabled={idx === 0}
                    className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Pindah ${item.name} ke bawah`}
                    onClick={() => moveItem(idx, 1)}
                    disabled={idx === items.length - 1}
                    className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Hapus ${item.name}`}
                    onClick={() => removeItem(item.id)}
                    className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="flex items-center justify-between pt-2">
            <p className="text-xs text-slate-400">
              {items.length < 2
                ? "Tambahkan minimal 2 file PDF untuk digabungkan."
                : "Siap digabungkan sesuai urutan di atas."}
            </p>
            <button
              type="button"
              onClick={() => void handleMerge()}
              disabled={items.length < 2 || isMerging}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isMerging && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{isMerging ? "Menggabungkan..." : "Gabungkan PDF"}</span>
            </button>
          </div>
        </section>
      )}

      {outputBytes && (
        <OutputRelayBar
          outputBytes={outputBytes}
          sourceName={items[0]?.name ?? "dokumen.pdf"}
          defaultSuffix="merged"
          pageCount={mergedPageCount}
          currentTool="/merge"
        />
      )}
    </div>
  );
}
