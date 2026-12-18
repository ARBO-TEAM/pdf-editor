import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookMarked,
  FileText,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import {
  type ActiveDocument,
  useActiveDocument,
} from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import {
  buildCheatSheetPdf,
  CHEAT_SHEET_ACCENT_THEMES,
  CHEAT_SHEET_COLUMNS,
  CHEAT_SHEET_MAX_PAGES,
  CHEAT_SHEET_ORIENTATIONS,
  CHEAT_SHEET_PAPER_SIZES,
  type CheatSheetAccentTheme,
  type CheatSheetBuildResult,
  type CheatSheetSection,
  cheatSheetConfigSchema,
  cloneSampleCheatSheetSections,
  DEFAULT_CHEAT_SHEET_CONFIG,
  extractCheatSheetSectionsFromText,
  newCheatSheetSectionId,
} from "../lib/cheat-sheet";
import { extractPageText, loadPdfDocument } from "../lib/pdf-worker";

const INPUT_CLASS =
  "w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none";

const THEME_LABELS: Record<
  CheatSheetAccentTheme,
  { label: string; swatch: string }
> = {
  indigo: { label: "Indigo", swatch: "bg-indigo-500" },
  emerald: { label: "Emerald", swatch: "bg-emerald-500" },
  slate: { label: "Slate", swatch: "bg-slate-400" },
  amber: { label: "Amber", swatch: "bg-amber-500" },
};

export function CheatSheetPage() {
  const { activeDoc, setActiveDocument } = useActiveDocument();
  const { confirm } = useConfirm();
  const { values, fieldErrors, isValid, setField } = useZodForm(
    cheatSheetConfigSchema,
    DEFAULT_CHEAT_SHEET_CONFIG,
  );

  const [sections, setSections] = useState<CheatSheetSection[]>(() =>
    cloneSampleCheatSheetSections(),
  );
  const [sourceName, setSourceName] = useState("ringkasan-ujian.pdf");
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractProgress, setExtractProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [output, setOutput] = useState<CheatSheetBuildResult | null>(null);

  const titleId = useId();
  const courseId = useId();
  const fontSizeId = useId();
  const showBordersId = useId();

  const stats = useMemo(() => {
    let itemCount = 0;
    let emptyHeadingCount = 0;
    for (const sec of sections) {
      if (!sec.heading.trim()) {
        emptyHeadingCount += 1;
      }
      itemCount += sec.items.filter((it) => it.trim().length > 0).length;
    }
    return {
      sectionCount: sections.length,
      itemCount,
      emptyHeadingCount,
    };
  }, [sections]);

  const canGenerate =
    isValid &&
    stats.itemCount > 0 &&
    stats.emptyHeadingCount === 0 &&
    !isGenerating &&
    !isExtracting;

  const resetOutput = () => setOutput(null);

  const extractFromBuffer = async (name: string, buffer: ArrayBuffer) => {
    setIsExtracting(true);
    setExtractProgress(null);
    resetOutput();
    try {
      const proxy = await loadPdfDocument(buffer);
      const pagesText: string[] = [];
      try {
        setExtractProgress({ current: 0, total: proxy.numPages });
        for (let pageNum = 1; pageNum <= proxy.numPages; pageNum++) {
          const text = await extractPageText(proxy, pageNum);
          pagesText.push(text);
          setExtractProgress({ current: pageNum, total: proxy.numPages });
        }
      } finally {
        await proxy.cleanup();
      }

      const extracted = extractCheatSheetSectionsFromText(pagesText);
      const baseName = name.replace(/\.pdf$/i, "");
      setSourceName(name);

      if (extracted.length === 0) {
        toast.info(
          `Tidak ditemukan rumus atau poin ringkasan otomatis di "${name}". Anda dapat menambahkan bagian secara manual.`,
        );
        return;
      }

      setSections(extracted);
      setField("title", `Ringkasan ${baseName}`.slice(0, 120));
      const totalExtracted = extracted.reduce(
        (sum, sec) => sum + sec.items.length,
        0,
      );
      toast.success(
        `${extracted.length} bagian (${totalExtracted} poin) diekstrak dari "${name}".`,
      );
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Gagal mengekstrak teks dari file PDF.",
      );
    } finally {
      setIsExtracting(false);
      setExtractProgress(null);
    }
  };

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setActiveDocument({ name: file.name, buffer, lastTool: "/cheat-sheet" });
    await extractFromBuffer(file.name, buffer);
  };

  const handleUseActiveDoc = (doc: ActiveDocument) => {
    void extractFromBuffer(doc.name, doc.buffer);
  };

  const handleLoadSample = () => {
    setSections(cloneSampleCheatSheetSections());
    setField("title", DEFAULT_CHEAT_SHEET_CONFIG.title);
    setField("course", DEFAULT_CHEAT_SHEET_CONFIG.course);
    setSourceName("ringkasan-kalkulus-mekanika.pdf");
    resetOutput();
    toast.success("Contoh materi Kalkulus & Mekanika Teknik dimuat.");
  };

  const handleClearAll = async () => {
    const ok = await confirm({
      title: "Kosongkan seluruh bagian ringkasan?",
      description:
        "Semua topik dan poin rumus yang sedang diedit akan dihapus dari halaman ini.",
      confirmLabel: "Kosongkan",
      tone: "danger",
    });
    if (!ok) return;
    setSections([]);
    resetOutput();
    toast.success("Seluruh materi ringkasan dikosongkan.");
  };

  const handleAddSection = () => {
    setSections((prev) => [
      ...prev,
      {
        id: newCheatSheetSectionId(),
        heading: `Topik ${prev.length + 1}`,
        items: [""],
      },
    ]);
    resetOutput();
  };

  const handleUpdateHeading = (id: string, heading: string) => {
    setSections((prev) =>
      prev.map((sec) => (sec.id === id ? { ...sec, heading } : sec)),
    );
    resetOutput();
  };

  const handleUpdateItemsText = (id: string, rawText: string) => {
    const nextItems = rawText.split(/\r?\n/);
    setSections((prev) =>
      prev.map((sec) => (sec.id === id ? { ...sec, items: nextItems } : sec)),
    );
    resetOutput();
  };

  const handleMoveSection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= sections.length) return;
    setSections((prev) => {
      const next = [...prev];
      const current = next[index];
      const swap = next[target];
      if (!current || !swap) return prev;
      next[index] = swap;
      next[target] = current;
      return next;
    });
    resetOutput();
  };

  const handleDeleteSection = (id: string) => {
    setSections((prev) => prev.filter((sec) => sec.id !== id));
    resetOutput();
  };

  const handleGenerate = async () => {
    if (!canGenerate) {
      toast.error(
        "Pastikan judul ringkasan, judul tiap bagian, dan minimal satu poin materi terisi.",
      );
      return;
    }
    setIsGenerating(true);
    try {
      const result = await buildCheatSheetPdf(sections, values);
      setOutput(result);
      if (result.overflowItems > 0) {
        toast.warning(
          `PDF dibuat (${result.pageCount} halaman), namun ${result.overflowItems} poin melebihi batas halaman.`,
        );
      } else {
        toast.success(
          `Lembar ringkasan ujian siap (${result.pageCount} halaman, ${result.itemCount} poin).`,
        );
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Gagal membuat PDF lembar ringkasan ujian.",
      );
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">
            Pembuat Lembar Ringkasan Ujian
          </h1>
          <p className="text-sm text-slate-400">
            Padatkan rumus, definisi, dan catatan penting ke dalam cheat sheet 2
            atau 3 kolom siap cetak (A4 / Letter).
          </p>
        </div>

        <button
          type="button"
          onClick={handleLoadSample}
          className="inline-flex items-center gap-2 rounded-xl border border-indigo-500/50 bg-indigo-500/15 px-4 py-2 text-xs font-semibold text-indigo-200 transition-colors hover:bg-indigo-500/25"
        >
          <Sparkles className="h-4 w-4 text-indigo-300" />
          <span>Muat Contoh Materi Ujian</span>
        </button>
      </header>

      <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookMarked className="h-4 w-4 text-indigo-400" />
            <h2 className="text-xs font-semibold text-slate-300 uppercase">
              Impor Materi dari PDF (Opsional)
            </h2>
          </div>
          {isExtracting && extractProgress && (
            <span className="inline-flex items-center gap-1.5 text-xs text-indigo-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Mengekstrak halaman {extractProgress.current} /{" "}
              {extractProgress.total}
            </span>
          )}
        </div>

        <PdfDropzone
          allowActiveDoc={Boolean(activeDoc)}
          onFilesSelected={(files) => void handleFilesSelected(files)}
          onUseActiveDoc={handleUseActiveDoc}
          sampleId="flashcard-article"
          sampleGuide="Coba ekstrak rumus, definisi, dan poin penting otomatis dari artikel materi contoh."
          label="Unggah slide kuliah atau diktat PDF untuk diekstrak otomatis"
          hint="Otomatis mendeteksi judul bagian, rumus (=), definisi (Istilah: Penjelasan), dan poin ringkas."
        />
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <h2 className="text-xs font-semibold text-slate-300 uppercase">
          Pengaturan Tata Letak & Kepadatan
        </h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <label
              htmlFor={titleId}
              className="block text-xs font-medium text-slate-300"
            >
              Judul Lembar Ringkasan
            </label>
            <input
              id={titleId}
              type="text"
              value={values.title}
              placeholder="Contoh: Cheat Sheet Kalkulus I"
              onChange={(e) => {
                setField("title", e.target.value);
                resetOutput();
              }}
              aria-invalid={Boolean(fieldErrors.title)}
              className={`${INPUT_CLASS} ${
                fieldErrors.title
                  ? "border-rose-500 focus:border-rose-400"
                  : "border-slate-700 focus:border-indigo-500"
              }`}
            />
            {fieldErrors.title && (
              <p role="alert" className="text-xs text-rose-400">
                {fieldErrors.title}
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor={courseId}
              className="block text-xs font-medium text-slate-300"
            >
              Mata Kuliah / Keterangan Footer
            </label>
            <input
              id={courseId}
              type="text"
              value={values.course}
              placeholder="Contoh: MA1101 - Semester Ganjil"
              onChange={(e) => {
                setField("course", e.target.value);
                resetOutput();
              }}
              aria-invalid={Boolean(fieldErrors.course)}
              className={`${INPUT_CLASS} ${
                fieldErrors.course
                  ? "border-rose-500 focus:border-rose-400"
                  : "border-slate-700 focus:border-indigo-500"
              }`}
            />
            {fieldErrors.course && (
              <p role="alert" className="text-xs text-rose-400">
                {fieldErrors.course}
              </p>
            )}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-300">
              Jumlah Kolom
            </span>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
              {CHEAT_SHEET_COLUMNS.map((cols) => (
                <button
                  key={cols}
                  type="button"
                  onClick={() => {
                    setField("columns", cols);
                    resetOutput();
                  }}
                  aria-pressed={values.columns === cols}
                  className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
                    values.columns === cols
                      ? "bg-indigo-500 text-white"
                      : "text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  {cols} Kolom
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor={fontSizeId}
              className="block text-xs font-medium text-slate-300"
            >
              Ukuran Font (
              {Number.isNaN(values.fontSizePt) ? "-" : values.fontSizePt} pt)
            </label>
            <input
              id={fontSizeId}
              type="number"
              min={6}
              max={11}
              step={0.5}
              value={Number.isNaN(values.fontSizePt) ? "" : values.fontSizePt}
              onChange={(e) => {
                const raw = e.target.value;
                setField("fontSizePt", raw === "" ? Number.NaN : Number(raw));
                resetOutput();
              }}
              aria-invalid={Boolean(fieldErrors.fontSizePt)}
              className={`${INPUT_CLASS} ${
                fieldErrors.fontSizePt
                  ? "border-rose-500 focus:border-rose-400"
                  : "border-slate-700 focus:border-indigo-500"
              }`}
            />
            {fieldErrors.fontSizePt && (
              <p role="alert" className="text-xs text-rose-400">
                {fieldErrors.fontSizePt}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-300">
              Ukuran Kertas
            </span>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
              {CHEAT_SHEET_PAPER_SIZES.map((paper) => (
                <button
                  key={paper}
                  type="button"
                  onClick={() => {
                    setField("paperSize", paper);
                    resetOutput();
                  }}
                  aria-pressed={values.paperSize === paper}
                  className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
                    values.paperSize === paper
                      ? "bg-indigo-500 text-white"
                      : "text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  {paper}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-300">
              Orientasi
            </span>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
              {CHEAT_SHEET_ORIENTATIONS.map((orient) => (
                <button
                  key={orient}
                  type="button"
                  onClick={() => {
                    setField("orientation", orient);
                    resetOutput();
                  }}
                  aria-pressed={values.orientation === orient}
                  className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
                    values.orientation === orient
                      ? "bg-indigo-500 text-white"
                      : "text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  {orient === "portrait" ? "Potret" : "Lanskap"}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-300">
              Batas Halaman
            </span>
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
              {CHEAT_SHEET_MAX_PAGES.map((limit) => (
                <button
                  key={limit}
                  type="button"
                  onClick={() => {
                    setField("maxPages", limit);
                    resetOutput();
                  }}
                  aria-pressed={values.maxPages === limit}
                  className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
                    values.maxPages === limit
                      ? "bg-indigo-500 text-white"
                      : "text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  {limit} Hal
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-800 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-300">
              Tema Warna:
            </span>
            {CHEAT_SHEET_ACCENT_THEMES.map((theme) => {
              const meta = THEME_LABELS[theme];
              const active = values.accentTheme === theme;
              return (
                <button
                  key={theme}
                  type="button"
                  onClick={() => {
                    setField("accentTheme", theme);
                    resetOutput();
                  }}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "border-indigo-400 bg-indigo-500/20 text-slate-100"
                      : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600"
                  }`}
                >
                  <span className={`h-2.5 w-2.5 rounded-full ${meta.swatch}`} />
                  <span>{meta.label}</span>
                </button>
              );
            })}
          </div>

          <label
            htmlFor={showBordersId}
            className="flex items-center gap-2 text-xs font-medium text-slate-200"
          >
            <input
              id={showBordersId}
              type="checkbox"
              checked={values.showBorders}
              onChange={(e) => {
                setField("showBorders", e.target.checked);
                resetOutput();
              }}
              className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
            />
            <span>Tampilkan bingkai & garis pemisah kolom</span>
          </label>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-xs font-semibold text-slate-300 uppercase">
              Editor Bagian & Poin Ringkasan
            </h2>
            <p className="text-xs text-slate-400">
              {stats.sectionCount} bagian &middot; {stats.itemCount} poin materi
              (tulis satu rumus atau poin per baris).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleAddSection}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-indigo-500/60 hover:bg-indigo-500/15"
            >
              <Plus className="h-4 w-4" />
              <span>Tambah Bagian</span>
            </button>
            <button
              type="button"
              onClick={() => void handleClearAll()}
              disabled={sections.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-rose-500/60 hover:text-rose-300 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Kosongkan</span>
            </button>
          </div>
        </div>

        {sections.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/60 p-6 text-center">
            <p className="text-sm text-slate-300">
              Belum ada bagian materi ringkasan.
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Klik &ldquo;Muat Contoh Materi Ujian&rdquo;, unggah PDF di atas,
              atau tambahkan bagian secara manual.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {sections.map((sec, index) => {
              const activeItems = sec.items.filter((i) => i.trim().length > 0);
              const headingEmpty = sec.heading.trim().length === 0;
              return (
                <div
                  key={sec.id}
                  className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/80 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-indigo-500/20 text-xs font-bold text-indigo-300">
                        {index + 1}
                      </span>
                      <span className="text-xs text-slate-400">
                        {activeItems.length} poin
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleMoveSection(index, -1)}
                        disabled={index === 0}
                        aria-label={`Pindahkan bagian ${index + 1} ke atas`}
                        className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:border-indigo-500/60 disabled:opacity-40"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveSection(index, 1)}
                        disabled={index === sections.length - 1}
                        aria-label={`Pindahkan bagian ${index + 1} ke bawah`}
                        className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:border-indigo-500/60 disabled:opacity-40"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSection(sec.id)}
                        aria-label={`Hapus bagian ${index + 1}`}
                        className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-400 hover:border-rose-500/60 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor={`${sec.id}-heading`}
                      className="block text-[11px] font-medium text-slate-400"
                    >
                      Judul Bagian / Topik
                    </label>
                    <input
                      id={`${sec.id}-heading`}
                      type="text"
                      value={sec.heading}
                      placeholder="Contoh: Turunan & Aturan Rantai"
                      onChange={(e) =>
                        handleUpdateHeading(sec.id, e.target.value)
                      }
                      aria-invalid={headingEmpty}
                      className={`${INPUT_CLASS} ${
                        headingEmpty
                          ? "border-rose-500 focus:border-rose-400"
                          : "border-slate-700 focus:border-indigo-500"
                      }`}
                    />
                    {headingEmpty && (
                      <p role="alert" className="text-[11px] text-rose-400">
                        Judul bagian wajib diisi.
                      </p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor={`${sec.id}-items`}
                      className="block text-[11px] font-medium text-slate-400"
                    >
                      Daftar Rumus & Poin (1 baris = 1 poin)
                    </label>
                    <textarea
                      id={`${sec.id}-items`}
                      rows={6}
                      value={sec.items.join("\n")}
                      placeholder={
                        "Aturan Pangkat: d/dx(x^n) = n*x^(n-1)\nHukum Hooke: sigma = E * eps"
                      }
                      onChange={(e) =>
                        handleUpdateItemsText(sec.id, e.target.value)
                      }
                      className={`${INPUT_CLASS} border-slate-700 font-mono text-xs leading-relaxed focus:border-indigo-500`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={!canGenerate}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none"
          >
            {isGenerating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileText className="h-4 w-4" />
            )}
            <span>
              {isGenerating
                ? "Menyusun Cheat Sheet..."
                : "Buat PDF Lembar Ringkasan"}
            </span>
          </button>

          {output && (
            <span className="text-xs text-slate-400">
              Tercetak {output.itemCount} poin dalam {output.pageCount} halaman
              (batas {values.maxPages} halaman).
            </span>
          )}
        </div>
      </section>

      {output && output.overflowItems > 0 && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
          <div className="space-y-1">
            <p className="font-semibold">
              {output.overflowItems} poin tidak muat dalam batas{" "}
              {values.maxPages} halaman!
            </p>
            <p className="text-xs text-amber-200/80">
              Coba perkecil ukuran font (misalnya 7 pt), ubah ke tata letak 3
              kolom atau orientasi lanskap, atau naikkan batas halaman ke{" "}
              {values.maxPages === 1 ? "2 atau 4" : "4"} halaman.
            </p>
          </div>
        </div>
      )}

      {output && (
        <OutputRelayBar
          outputBytes={output.bytes}
          sourceName={sourceName}
          defaultSuffix="cheat-sheet"
          pageCount={output.pageCount}
          currentTool="/cheat-sheet"
        />
      )}
    </div>
  );
}
