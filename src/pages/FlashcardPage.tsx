import {
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Download,
  FileText,
  GraduationCap,
  Loader2,
  Plus,
  RotateCw,
  Shuffle,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import { formatOutputFilename } from "../lib/pdf-math";
import { extractPageText, loadPdfDocument } from "../lib/pdf-worker";
import {
  buildFlashcardPdf,
  extractFlashcardsFromPages,
  FLASHCARD_DRAFT_KEY,
  type FlashcardDraft,
  type FlashcardItem,
  flashcardDraftSchema,
  flashcardItemSchema,
  formatFlashcardsAnkiCsv,
  newFlashcardId,
} from "../lib/study-tools";

function loadDraft(): FlashcardDraft | null {
  try {
    const raw = localStorage.getItem(FLASHCARD_DRAFT_KEY);
    if (!raw) {
      return null;
    }
    const parsed = flashcardDraftSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function getCardErrors(
  card: FlashcardItem,
): Partial<Record<"front" | "back" | "tag", string>> {
  const result = flashcardItemSchema.safeParse(card);
  if (result.success) {
    return {};
  }
  const errors: Partial<Record<"front" | "back" | "tag", string>> = {};
  for (const issue of result.error.issues) {
    const key = issue.path[0];
    if (
      (key === "front" || key === "back" || key === "tag") &&
      !(key in errors)
    ) {
      errors[key] = issue.message;
    }
  }
  return errors;
}

function mergeUniqueCards(
  existing: ReadonlyArray<FlashcardItem>,
  incoming: ReadonlyArray<FlashcardItem>,
): { merged: FlashcardItem[]; addedCount: number } {
  const seen = new Set(
    existing.map((c) => c.front.trim().toLowerCase().replace(/\s+/g, " ")),
  );
  const toAdd: FlashcardItem[] = [];
  for (const card of incoming) {
    const key = card.front.trim().toLowerCase().replace(/\s+/g, " ");
    if (!key || seen.has(key)) {
      continue;
    }
    seen.add(key);
    toAdd.push(card);
  }
  return {
    merged: [...existing, ...toAdd],
    addedCount: toAdd.length,
  };
}

export function FlashcardPage() {
  const { confirm } = useConfirm();
  const initialDraft = useRef(loadDraft()).current;

  const [title, setTitle] = useState(initialDraft?.title ?? "");
  const [defaultTag, setDefaultTag] = useState(initialDraft?.defaultTag ?? "");
  const [cards, setCards] = useState<FlashcardItem[]>(
    initialDraft?.cards ?? [],
  );
  const [sourceName, setSourceName] = useState("flashcard");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractProgress, setExtractProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [isBuildingPdf, setIsBuildingPdf] = useState(false);
  const [pdfOutput, setPdfOutput] = useState<{
    bytes: Uint8Array;
    pageCount: number;
  } | null>(null);

  const [practiceMode, setPracticeMode] = useState(false);
  const [practiceOrder, setPracticeOrder] = useState<number[]>([]);
  const [practiceCursor, setPracticeCursor] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);

  const restoredRef = useRef(false);

  useEffect(() => {
    if (initialDraft && initialDraft.cards.length > 0 && !restoredRef.current) {
      restoredRef.current = true;
      toast.info(
        `Draf flashcard dipulihkan (${initialDraft.cards.length} kartu).`,
      );
    }
  }, [initialDraft]);

  useEffect(() => {
    try {
      const payload: FlashcardDraft = { title, defaultTag, cards };
      localStorage.setItem(FLASHCARD_DRAFT_KEY, JSON.stringify(payload));
    } catch {
      // Storage quota exceeded or disabled; draft remains best-effort.
    }
  }, [title, defaultTag, cards]);

  const cardErrors = useMemo(() => cards.map(getCardErrors), [cards]);
  const validCards = useMemo(
    () =>
      cards.filter((_, idx) => Object.keys(cardErrors[idx] ?? {}).length === 0),
    [cards, cardErrors],
  );
  const allValid =
    cards.length > 0 &&
    cardErrors.every((err) => Object.keys(err).length === 0);

  const resetPdfOutput = () => setPdfOutput(null);

  const extractFromBuffer = async (name: string, buffer: ArrayBuffer) => {
    setIsExtracting(true);
    setExtractProgress(null);
    resetPdfOutput();
    try {
      const proxy = await loadPdfDocument(buffer);
      const pages: Array<{ page: number; text: string }> = [];
      try {
        setExtractProgress({ current: 0, total: proxy.numPages });
        for (let pageNum = 1; pageNum <= proxy.numPages; pageNum++) {
          const text = await extractPageText(proxy, pageNum);
          pages.push({ page: pageNum, text });
          setExtractProgress({ current: pageNum, total: proxy.numPages });
        }
      } finally {
        await proxy.cleanup();
      }

      const baseName = name.replace(/\.pdf$/i, "");
      setSourceName(baseName || "flashcard");
      if (!title.trim()) {
        setTitle(baseName);
      }

      const extracted = extractFlashcardsFromPages(pages, defaultTag);
      if (extracted.length === 0) {
        toast.info(
          `Tidak ditemukan pola istilah/tanya-jawab otomatis di "${name}". Anda bisa menempel teks atau menambah kartu manual.`,
        );
        return;
      }

      const { merged, addedCount } = mergeUniqueCards(cards, extracted);
      setCards(merged);
      toast.success(
        addedCount > 0
          ? `${addedCount} kartu diekstrak dari "${name}" (${proxy.numPages} halaman).`
          : `Semua kartu yang ditemukan di "${name}" sudah ada di dek.`,
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal mengekstrak teks dari file PDF.";
      toast.error(message);
    } finally {
      setIsExtracting(false);
      setExtractProgress(null);
    }
  };

  const handleExtractFromPaste = () => {
    const trimmed = pasteText.trim();
    if (!trimmed) {
      toast.error("Tempelkan teks catatan terlebih dahulu.");
      return;
    }
    const extracted = extractFlashcardsFromPages(
      [{ page: 1, text: trimmed }],
      defaultTag,
    );
    if (extracted.length === 0) {
      toast.info(
        'Belum ada pola yang cocok. Gunakan format "Istilah: Definisi", "X adalah ...", atau "Q: ... / A: ...".',
      );
      return;
    }
    const { merged, addedCount } = mergeUniqueCards(cards, extracted);
    setCards(merged);
    resetPdfOutput();
    setPasteText("");
    setPasteOpen(false);
    toast.success(`${addedCount} kartu berhasil diekstrak dari teks.`);
  };

  const handleAddManualCard = () => {
    setCards((prev) => [
      {
        id: newFlashcardId(),
        front: "",
        back: "",
        tag: defaultTag.trim().slice(0, 40),
      },
      ...prev,
    ]);
    resetPdfOutput();
    setPracticeMode(false);
  };

  const handleUpdateCard = (
    id: string,
    patch: Partial<Pick<FlashcardItem, "front" | "back" | "tag">>,
  ) => {
    setCards((prev) =>
      prev.map((card) => (card.id === id ? { ...card, ...patch } : card)),
    );
    resetPdfOutput();
  };

  const handleDeleteCard = (id: string) => {
    setCards((prev) => prev.filter((card) => card.id !== id));
    resetPdfOutput();
  };

  const handleClearAll = async () => {
    const confirmed = await confirm({
      title: "Bersihkan semua flashcard?",
      description:
        "Seluruh kartu pada dek saat ini dan draf tersimpan di browser akan dihapus.",
      confirmLabel: "Bersihkan Semua",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }
    setCards([]);
    setTitle("");
    setDefaultTag("");
    setPracticeMode(false);
    resetPdfOutput();
    localStorage.removeItem(FLASHCARD_DRAFT_KEY);
    toast.success("Semua kartu flashcard dibersihkan.");
  };

  const handleDownloadAnkiCsv = () => {
    if (!allValid) {
      toast.error(
        "Lengkapi bagian depan dan belakang semua kartu terlebih dahulu.",
      );
      return;
    }
    const csv = formatFlashcardsAnkiCsv(cards);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const filename = formatOutputFilename(
      title.trim() || sourceName || "flashcard",
      "anki",
      "csv",
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success(`CSV Anki berhasil diunduh (${cards.length} kartu).`);
  };

  const handleBuildPdf = async () => {
    if (!allValid) {
      toast.error(
        "Lengkapi bagian depan dan belakang semua kartu terlebih dahulu.",
      );
      return;
    }
    setIsBuildingPdf(true);
    try {
      const result = await buildFlashcardPdf(
        cards,
        title.trim() || sourceName || "Flashcard Belajar",
      );
      setPdfOutput(result);
      toast.success(
        `PDF kartu cetak duplex siap (${cards.length} kartu, ${result.pageCount} halaman A4).`,
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal membuat PDF flashcard.",
      );
    } finally {
      setIsBuildingPdf(false);
    }
  };

  const enterPracticeMode = () => {
    if (validCards.length === 0) {
      toast.error(
        "Tambahkan minimal 1 kartu yang terisi lengkap untuk latihan.",
      );
      return;
    }
    setPracticeOrder(validCards.map((_, idx) => idx));
    setPracticeCursor(0);
    setIsFlipped(false);
    setPracticeMode(true);
  };

  const shufflePracticeOrder = () => {
    const next = validCards.map((_, idx) => idx);
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = next[i];
      const swap = next[j];
      if (tmp !== undefined && swap !== undefined) {
        next[i] = swap;
        next[j] = tmp;
      }
    }
    setPracticeOrder(next);
    setPracticeCursor(0);
    setIsFlipped(false);
    toast.info("Urutan kartu latihan diacak.");
  };

  const activePracticeCard = useMemo(() => {
    if (!practiceMode || validCards.length === 0) {
      return null;
    }
    const safeCursor = Math.min(practiceCursor, validCards.length - 1);
    const mappedIdx = practiceOrder[safeCursor] ?? safeCursor;
    return validCards[mappedIdx] ?? validCards[0] ?? null;
  }, [practiceMode, validCards, practiceOrder, practiceCursor]);

  const movePractice = (delta: -1 | 1) => {
    if (validCards.length === 0) {
      return;
    }
    setPracticeCursor(
      (prev) => (prev + delta + validCards.length) % validCards.length,
    );
    setIsFlipped(false);
  };

  const effectiveSourceName = title.trim() || sourceName || "flashcard";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-1">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <GraduationCap className="h-5 w-5" />
          </span>
          <h2 className="text-xl font-semibold text-slate-100">
            Ekstraktor Catatan &amp; Flashcard Belajar
          </h2>
        </div>
        <p className="text-sm text-slate-400">
          Ekstrak istilah, definisi, dan tanya-jawab dari PDF materi kuliah atau
          teks catatan menjadi kartu latihan interaktif, CSV Anki, atau PDF
          cetak bolak-balik (duplex).
        </p>
      </div>

      <PdfDropzone
        allowActiveDoc={true}
        label="Unggah PDF materi kuliah atau jurnal untuk ekstrak kartu otomatis"
        hint="Pola Istilah: Definisi, kalimat adalah/merupakan, dan Q:/A: akan dipindai 100% lokal."
        sampleId="flashcard-article"
        onFilesSelected={async (files) => {
          const file = files[0];
          if (file) {
            await extractFromBuffer(file.name, await file.arrayBuffer());
          }
        }}
        onUseActiveDoc={(active) => {
          void extractFromBuffer(active.name, active.buffer);
        }}
      />

      {isExtracting && (
        <div className="flex items-center gap-2.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-xs font-medium text-indigo-200">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>
            {extractProgress
              ? `Mengekstrak teks PDF (${extractProgress.current}/${extractProgress.total} halaman)...`
              : "Membaca dokumen PDF..."}
          </span>
        </div>
      )}

      <div className="grid gap-4 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="flashcard-deck-title"
            className="mb-1.5 block text-xs font-medium text-slate-300"
          >
            Judul Dek / Mata Kuliah
          </label>
          <input
            id="flashcard-deck-title"
            type="text"
            maxLength={120}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              resetPdfOutput();
            }}
            placeholder="Contoh: Biologi Sel - UTS"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <div>
          <label
            htmlFor="flashcard-default-tag"
            className="mb-1.5 block text-xs font-medium text-slate-300"
          >
            Tag / Mata Kuliah Default
          </label>
          <input
            id="flashcard-default-tag"
            type="text"
            maxLength={40}
            value={defaultTag}
            onChange={(e) => setDefaultTag(e.target.value)}
            placeholder="Contoh: Biologi"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleAddManualCard}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Kartu Manual</span>
          </button>
          <button
            type="button"
            onClick={() => setPasteOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700"
          >
            <ClipboardPaste className="h-4 w-4" />
            <span>Tempel Teks Cepat</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (practiceMode) {
                setPracticeMode(false);
              } else {
                enterPracticeMode();
              }
            }}
            disabled={validCards.length === 0}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              practiceMode
                ? "border-indigo-500 bg-indigo-500 text-white hover:bg-indigo-600"
                : "border-indigo-500/40 bg-indigo-500/15 text-indigo-200 hover:bg-indigo-500/25"
            }`}
          >
            <RotateCw className="h-4 w-4" />
            <span>
              {practiceMode ? "Kembali ke Editor" : "Mode Latihan Cepat"}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => void handleClearAll()}
          disabled={cards.length === 0}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-rose-500/50 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Trash2 className="h-4 w-4" />
          <span>Bersihkan Semua</span>
        </button>
      </div>

      {pasteOpen && (
        <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <label
            htmlFor="flashcard-paste-area"
            className="block text-xs font-medium text-slate-300"
          >
            Tempel ringkasan catatan (contoh: &ldquo;Osmosis: Perpindahan
            pelarut...&rdquo; atau &ldquo;Q: ... / A: ...&rdquo;)
          </label>
          <textarea
            id="flashcard-paste-area"
            rows={5}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={
              "Mitokondria adalah organel penghasil energi ATP di dalam sel.\nQ: Apa rumus hukum II Newton?\nA: F = m x a"
            }
            className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExtractFromPaste}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-600"
            >
              <Sparkles className="h-4 w-4" />
              <span>Ekstrak dari Teks</span>
            </button>
            <button
              type="button"
              onClick={() => setPasteOpen(false)}
              className="rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-700"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {practiceMode && activePracticeCard ? (
        <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span className="font-semibold text-slate-200">
              Mode Latihan Cepat · Kartu{" "}
              {Math.min(practiceCursor + 1, validCards.length)} /{" "}
              {validCards.length}
            </span>
            <div className="flex items-center gap-2">
              {activePracticeCard.tag && (
                <span className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                  {activePracticeCard.tag}
                </span>
              )}
              <button
                type="button"
                onClick={shufflePracticeOrder}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span>Acak</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsFlipped((prev) => !prev)}
            className={`flex min-h-56 w-full flex-col items-center justify-center rounded-2xl border p-6 text-center transition-colors ${
              isFlipped
                ? "border-emerald-500/40 bg-emerald-500/10"
                : "border-indigo-500/40 bg-slate-950/80 hover:border-indigo-500"
            }`}
          >
            <span
              className={`mb-3 text-[11px] font-semibold tracking-wider uppercase ${
                isFlipped ? "text-emerald-300" : "text-indigo-300"
              }`}
            >
              {isFlipped
                ? "Belakang — Jawaban / Definisi"
                : "Depan — Pertanyaan / Istilah"}
            </span>
            <p className="max-w-2xl whitespace-pre-wrap text-base font-medium text-slate-100">
              {isFlipped ? activePracticeCard.back : activePracticeCard.front}
            </p>
            <span className="mt-5 text-xs text-slate-400">
              Klik kartu untuk membalik (
              {isFlipped ? "lihat depan" : "lihat jawaban"})
            </span>
          </button>

          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => movePractice(-1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Sebelumnya</span>
            </button>
            <button
              type="button"
              onClick={() => setIsFlipped((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-600"
            >
              <RotateCw className="h-4 w-4" />
              <span>Balik Kartu</span>
            </button>
            <button
              type="button"
              onClick={() => movePractice(1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              <span>Berikutnya</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : cards.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-8 text-center">
          <p className="text-sm font-medium text-slate-300">
            Belum ada kartu flashcard di dek ini.
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Unggah PDF materi kuliah di atas, tempel teks catatan, atau klik
            &ldquo;Tambah Kartu Manual&rdquo;.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>
              Total <strong className="text-slate-200">{cards.length}</strong>{" "}
              kartu ({Math.ceil(cards.length / 8)} lembar cetak duplex A4)
            </span>
            {!allValid && (
              <span className="text-rose-400">
                Ada kartu yang belum terisi lengkap.
              </span>
            )}
          </div>

          <div className="space-y-3">
            {cards.map((card, idx) => {
              const err = cardErrors[idx] ?? {};
              return (
                <div
                  key={card.id}
                  className="space-y-3 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <span className="font-semibold text-slate-200">
                        Kartu #{idx + 1}
                      </span>
                      {card.sourcePage && (
                        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                          Hal. {card.sourcePage}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={`Hapus kartu ${idx + 1}`}
                      onClick={() => handleDeleteCard(card.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid gap-3 md:grid-cols-12">
                    <div className="md:col-span-5">
                      <label
                        htmlFor={`fc-front-${card.id}`}
                        className="mb-1 block text-xs font-medium text-slate-300"
                      >
                        Depan (Pertanyaan / Istilah)
                      </label>
                      <textarea
                        id={`fc-front-${card.id}`}
                        rows={2}
                        maxLength={300}
                        value={card.front}
                        onChange={(e) =>
                          handleUpdateCard(card.id, { front: e.target.value })
                        }
                        aria-invalid={Boolean(err.front)}
                        placeholder="Masukkan istilah atau pertanyaan..."
                        className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                          err.front
                            ? "border-rose-500"
                            : "border-slate-700 focus:border-indigo-500"
                        }`}
                      />
                      {err.front && (
                        <p role="alert" className="mt-1 text-xs text-rose-400">
                          {err.front}
                        </p>
                      )}
                    </div>

                    <div className="md:col-span-5">
                      <label
                        htmlFor={`fc-back-${card.id}`}
                        className="mb-1 block text-xs font-medium text-slate-300"
                      >
                        Belakang (Jawaban / Definisi)
                      </label>
                      <textarea
                        id={`fc-back-${card.id}`}
                        rows={2}
                        maxLength={600}
                        value={card.back}
                        onChange={(e) =>
                          handleUpdateCard(card.id, { back: e.target.value })
                        }
                        aria-invalid={Boolean(err.back)}
                        placeholder="Masukkan jawaban atau definisi..."
                        className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                          err.back
                            ? "border-rose-500"
                            : "border-slate-700 focus:border-indigo-500"
                        }`}
                      />
                      {err.back && (
                        <p role="alert" className="mt-1 text-xs text-rose-400">
                          {err.back}
                        </p>
                      )}
                    </div>

                    <div className="md:col-span-2">
                      <label
                        htmlFor={`fc-tag-${card.id}`}
                        className="mb-1 block text-xs font-medium text-slate-300"
                      >
                        Tag
                      </label>
                      <input
                        id={`fc-tag-${card.id}`}
                        type="text"
                        maxLength={40}
                        value={card.tag}
                        onChange={(e) =>
                          handleUpdateCard(card.id, { tag: e.target.value })
                        }
                        aria-invalid={Boolean(err.tag)}
                        placeholder="Tag"
                        className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                          err.tag
                            ? "border-rose-500"
                            : "border-slate-700 focus:border-indigo-500"
                        }`}
                      />
                      {err.tag && (
                        <p role="alert" className="mt-1 text-xs text-rose-400">
                          {err.tag}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={handleDownloadAnkiCsv}
          disabled={!allValid}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          <span>Unduh CSV Anki (.csv)</span>
        </button>
        <button
          type="button"
          onClick={() => void handleBuildPdf()}
          disabled={!allValid || isBuildingPdf}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isBuildingPdf ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <FileText className="h-4 w-4" />
          )}
          <span>
            {isBuildingPdf ? "Membuat PDF..." : "Buat PDF Kartu Cetak (Duplex)"}
          </span>
        </button>
      </div>

      {pdfOutput && (
        <OutputRelayBar
          outputBytes={pdfOutput.bytes}
          sourceName={effectiveSourceName}
          defaultSuffix="flashcard"
          pageCount={pdfOutput.pageCount}
          currentTool="/flashcard"
        />
      )}
    </div>
  );
}
