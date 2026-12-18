import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileUp,
  Loader2,
  RotateCcw,
  RotateCw,
  Trash2,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { degrees, PDFDocument } from "pdf-lib";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import { loadPdfDocument, renderPageToCanvas } from "../lib/pdf-worker";

interface PageCard {
  id: string;
  originalIndex: number;
  rotationDelta: number;
  thumbUrl: string;
}

interface LoadedOrganizeDoc {
  name: string;
  buffer: ArrayBuffer;
  totalPages: number;
}

export function OrganizePage() {
  const { confirm } = useConfirm();
  const [doc, setDoc] = useState<LoadedOrganizeDoc | null>(null);
  const [initialCards, setInitialCards] = useState<PageCard[]>([]);
  const [cards, setCards] = useState<PageCard[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const proxyRef = useRef<PDFDocumentProxy | null>(null);

  useEffect(() => {
    return () => {
      proxyRef.current?.cleanup().catch(() => {});
    };
  }, []);

  const hasEdits = useMemo(() => {
    if (!doc) {
      return false;
    }
    if (cards.length !== initialCards.length) {
      return true;
    }
    return cards.some(
      (card, idx) => card.originalIndex !== idx || card.rotationDelta !== 0,
    );
  }, [doc, cards, initialCards.length]);

  const loadFromBuffer = async (name: string, buffer: ArrayBuffer) => {
    setIsLoading(true);
    setErrorMsg(null);
    setOutputBytes(null);
    setSelectedIds(new Set());
    try {
      const proxy = await loadPdfDocument(buffer);
      if (proxyRef.current) {
        await proxyRef.current.cleanup();
      }
      proxyRef.current = proxy;

      const generated: PageCard[] = [];
      const canvas = document.createElement("canvas");
      for (let pageNum = 1; pageNum <= proxy.numPages; pageNum++) {
        await renderPageToCanvas(proxy, pageNum, canvas, 0.35);
        generated.push({
          id: `page-${pageNum}-${Date.now()}`,
          originalIndex: pageNum - 1,
          rotationDelta: 0,
          thumbUrl: canvas.toDataURL("image/png"),
        });
      }

      setDoc({ name, buffer, totalPages: proxy.numPages });
      setInitialCards(generated);
      setCards(generated);
      toast.success(`"${name}" dimuat (${proxy.numPages} halaman).`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memuat halaman PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  };

  const moveCard = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= cards.length) {
      return;
    }
    setOutputBytes(null);
    setCards((prev) => {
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

  const rotateCard = (id: string) => {
    setOutputBytes(null);
    setCards((prev) =>
      prev.map((card) =>
        card.id === id
          ? { ...card, rotationDelta: (card.rotationDelta + 90) % 360 }
          : card,
      ),
    );
  };

  const deleteCard = (id: string) => {
    if (cards.length <= 1) {
      return;
    }
    setOutputBytes(null);
    setCards((prev) => prev.filter((card) => card.id !== id));
    setSelectedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    toast.info("Halaman dihapus dari susunan.");
  };

  const toggleSelectCard = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleDeleteSelected = async () => {
    if (selectedIds.size === 0) {
      return;
    }
    const remaining = cards.length - selectedIds.size;
    if (remaining < 1) {
      toast.error("Minimal harus menyisakan 1 halaman di dokumen.");
      return;
    }
    if (selectedIds.size > 1) {
      const confirmed = await confirm({
        title: "Hapus halaman terpilih?",
        description: `Hapus ${selectedIds.size} halaman yang dipilih dari dokumen? Anda masih dapat mereset perubahan sebelum menyimpan.`,
        confirmLabel: "Hapus Halaman",
        tone: "danger",
      });
      if (!confirmed) {
        return;
      }
    }
    const count = selectedIds.size;
    setOutputBytes(null);
    setCards((prev) => prev.filter((card) => !selectedIds.has(card.id)));
    setSelectedIds(new Set());
    toast.info(`${count} halaman dihapus dari susunan.`);
  };

  const handleResetEdits = async () => {
    if (!hasEdits) {
      return;
    }
    const confirmed = await confirm({
      title: "Reset perubahan halaman?",
      description:
        "Kembalikan semua urutan, rotasi, dan halaman yang dihapus ke kondisi awal?",
      confirmLabel: "Reset",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }
    setCards(initialCards.map((c) => ({ ...c, rotationDelta: 0 })));
    setSelectedIds(new Set());
    setOutputBytes(null);
    toast.info("Perubahan halaman direset ke kondisi awal.");
  };

  const handleReplaceDoc = async () => {
    if (hasEdits) {
      const confirmed = await confirm({
        title: "Ganti dokumen PDF?",
        description:
          "Anda memiliki perubahan halaman yang belum disimpan. Yakin ingin mengganti PDF?",
        confirmLabel: "Ganti PDF",
        tone: "danger",
      });
      if (!confirmed) {
        return;
      }
    }
    setDoc(null);
    setInitialCards([]);
    setCards([]);
    setSelectedIds(new Set());
    setOutputBytes(null);
    setErrorMsg(null);
  };

  const handleApply = async () => {
    if (!doc || cards.length === 0) {
      return;
    }
    setIsApplying(true);
    setErrorMsg(null);
    try {
      const src = await PDFDocument.load(doc.buffer);
      const outDoc = await PDFDocument.create();
      const copied = await outDoc.copyPages(
        src,
        cards.map((c) => c.originalIndex),
      );

      for (let i = 0; i < copied.length; i++) {
        const page = copied[i];
        const card = cards[i];
        if (!page || !card) {
          continue;
        }
        if (card.rotationDelta !== 0) {
          const existingAngle = page.getRotation().angle;
          page.setRotation(degrees((existingAngle + card.rotationDelta) % 360));
        }
        outDoc.addPage(page);
      }

      const bytes = await outDoc.save();
      setOutputBytes(bytes);
      toast.success("Urutan halaman berhasil disimpan.");
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal menerapkan perubahan halaman.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold text-slate-100">Kelola Halaman</h2>
        <p className="text-sm text-slate-400">
          Urutkan ulang, putar 90° searah jarum jam, atau hapus halaman PDF
          secara visual.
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
              <p className="text-xs text-slate-400">
                {cards.length} halaman aktif (asal {doc.totalPages} halaman)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => void handleDeleteSelected()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Hapus Terpilih ({selectedIds.size})</span>
                </button>
              )}
              {hasEdits && (
                <button
                  type="button"
                  onClick={() => void handleResetEdits()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Perubahan</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleReplaceDoc()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <FileUp className="h-3.5 w-3.5" />
                <span>Ganti PDF</span>
              </button>
              <button
                type="button"
                onClick={() => void handleApply()}
                disabled={isApplying || cards.length === 0}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-600 disabled:opacity-50"
              >
                {isApplying ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                <span>
                  {isApplying ? "Menyimpan..." : "Terapkan Perubahan"}
                </span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {cards.map((card, idx) => {
              const isSelected = selectedIds.has(card.id);
              return (
                <div
                  key={card.id}
                  className={`flex flex-col justify-between rounded-2xl border p-3 transition-colors ${
                    isSelected
                      ? "border-indigo-500 bg-indigo-500/10"
                      : "border-slate-800/80 bg-slate-900/70"
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-200">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectCard(card.id)}
                        aria-label={`Pilih halaman ${idx + 1}`}
                        className="h-3.5 w-3.5 rounded border-slate-700 accent-indigo-500"
                      />
                      <span>Hal {idx + 1}</span>
                    </label>
                    <span className="text-slate-400">
                      Asal #{card.originalIndex + 1}
                      {card.rotationDelta > 0
                        ? ` · ${card.rotationDelta}°`
                        : ""}
                    </span>
                  </div>

                  <div className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-xl border border-slate-800 bg-slate-950 p-2">
                    <img
                      src={card.thumbUrl}
                      alt={`Thumbnail halaman ${idx + 1}`}
                      style={{ transform: `rotate(${card.rotationDelta}deg)` }}
                      className="max-h-full max-w-full rounded object-contain transition-transform duration-200"
                    />
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Geser halaman ${idx + 1} ke kiri`}
                        onClick={() => moveCard(idx, -1)}
                        disabled={idx === 0}
                        className="rounded-lg border border-slate-800 bg-slate-950 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-35"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Geser halaman ${idx + 1} ke kanan`}
                        onClick={() => moveCard(idx, 1)}
                        disabled={idx === cards.length - 1}
                        className="rounded-lg border border-slate-800 bg-slate-950 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-35"
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Putar halaman ${idx + 1} 90 derajat`}
                        onClick={() => rotateCard(card.id)}
                        className="rounded-lg border border-slate-800 bg-slate-950 p-1.5 text-indigo-300 hover:bg-slate-800"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Hapus halaman ${idx + 1}`}
                        onClick={() => deleteCard(card.id)}
                        disabled={cards.length <= 1}
                        className="rounded-lg border border-slate-800 bg-slate-950 p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-300 disabled:opacity-35"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {isLoading && (
        <div className="flex items-center gap-2 text-sm text-indigo-300">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Merender thumbnail halaman...</span>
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

      {outputBytes && doc && (
        <OutputRelayBar
          outputBytes={outputBytes}
          sourceName={doc.name}
          defaultSuffix="organized"
          pageCount={cards.length}
          currentTool="/organize"
        />
      )}
    </div>
  );
}
