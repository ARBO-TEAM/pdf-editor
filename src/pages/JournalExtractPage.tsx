import { strToU8, zipSync } from "fflate";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileArchive,
  FileCode2,
  FileText,
  Loader2,
  Table2,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { PdfDropzone } from "../components/PdfDropzone";
import {
  type ActiveDocument,
  useActiveDocument,
} from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import {
  buildJournalMarkdown,
  buildJournalTableCsv,
  DEFAULT_JOURNAL_EXTRACT_CONFIG,
  detectJournalSections,
  type ExtractedJournalTable,
  extractNumericTablesFromText,
  journalExtractConfigSchema,
  type JournalSectionKey,
} from "../lib/journal-extract";
import { formatOutputFilename } from "../lib/pdf-math";
import { extractPageText, loadPdfDocument } from "../lib/pdf-worker";

interface LoadedJournalState {
  name: string;
  pageCount: number;
  pagesText: string[];
}

const SECTION_KEY_LABELS: Record<JournalSectionKey, string> = {
  abstract: "Abstrak",
  introduction: "Pendahuluan",
  "related-work": "Tinjauan Pustaka",
  methodology: "Metodologi",
  results: "Hasil",
  discussion: "Pembahasan",
  conclusion: "Kesimpulan",
  references: "Daftar Pustaka",
  document: "Dokumen",
};

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function JournalExtractPage() {
  const { setActiveDocument } = useActiveDocument();
  const [loaded, setLoaded] = useState<LoadedJournalState | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractProgress, setExtractProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [excludedSectionIds, setExcludedSectionIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [expandedSectionIds, setExpandedSectionIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  const frontmatterId = useId();
  const pageMarkersId = useId();
  const tablesInMdId = useId();
  const stripHyphenId = useId();

  const { values, setField } = useZodForm(
    journalExtractConfigSchema,
    DEFAULT_JOURNAL_EXTRACT_CONFIG,
  );

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const sections = useMemo(() => {
    if (!loaded) {
      return [];
    }
    return detectJournalSections(loaded.pagesText, values);
  }, [loaded, values]);

  const tables = useMemo(() => {
    if (!loaded) {
      return [];
    }
    return extractNumericTablesFromText(loaded.pagesText);
  }, [loaded]);

  const includedSections = useMemo(
    () => sections.filter((section) => !excludedSectionIds.has(section.id)),
    [sections, excludedSectionIds],
  );

  const totalWords = useMemo(
    () => includedSections.reduce((sum, sec) => sum + sec.wordCount, 0),
    [includedSections],
  );

  const markdownOutput = useMemo(() => {
    if (!loaded) {
      return "";
    }
    return buildJournalMarkdown(loaded.name, includedSections, tables, values);
  }, [loaded, includedSections, tables, values]);

  const extractFromBuffer = async (
    name: string,
    buffer: ArrayBuffer,
    updateActiveDoc: boolean,
  ) => {
    setIsExtracting(true);
    setExtractProgress(null);
    setErrorMsg(null);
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

        const pageCount = proxy.numPages;
        if (updateActiveDoc) {
          setActiveDocument({
            name,
            buffer,
            pageCount,
            lastTool: "/ekstrak-jurnal",
          });
        }

        const detectedSections = detectJournalSections(pagesText, values);
        const detectedTables = extractNumericTablesFromText(pagesText);

        setLoaded({ name, pageCount, pagesText });
        setExcludedSectionIds(new Set());
        setExpandedSectionIds(
          new Set(detectedSections.slice(0, 2).map((sec) => sec.id)),
        );

        toast.success(
          `"${name}" diekstrak (${detectedSections.length} bagian, ${detectedTables.length} tabel).`,
        );
      } finally {
        await proxy.cleanup();
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal mengekstrak struktur teks dari file PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsExtracting(false);
      setExtractProgress(null);
    }
  };

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) {
      return;
    }
    const buffer = await file.arrayBuffer();
    await extractFromBuffer(file.name, buffer, true);
  };

  const handleUseActiveDoc = (doc: ActiveDocument) => {
    void extractFromBuffer(doc.name, doc.buffer, false);
  };

  const toggleSectionIncluded = (id: string) => {
    setExcludedSectionIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSectionExpanded = (id: string) => {
    setExpandedSectionIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleCopyMarkdown = async () => {
    if (!markdownOutput) {
      return;
    }
    try {
      await navigator.clipboard.writeText(markdownOutput);
      setCopiedMarkdown(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedMarkdown(false);
      }, 2000);
      toast.success(
        "Markdown disalin ke clipboard (siap tempel ke Notion / Obsidian).",
      );
    } catch {
      toast.error("Gagal menyalin Markdown ke clipboard browser.");
    }
  };

  const handleDownloadMarkdown = () => {
    if (!loaded || !markdownOutput) {
      return;
    }
    const filename = formatOutputFilename(loaded.name, "jurnal", "md");
    const blob = new Blob([markdownOutput], {
      type: "text/markdown;charset=utf-8",
    });
    triggerDownload(blob, filename);
    toast.success(`Markdown berhasil diunduh (${filename}).`);
  };

  const handleDownloadTableCsv = (
    table: ExtractedJournalTable,
    index: number,
  ) => {
    if (!loaded) {
      return;
    }
    const csv = buildJournalTableCsv(table);
    const filename = formatOutputFilename(
      loaded.name,
      `tabel-${index + 1}`,
      "csv",
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    triggerDownload(blob, filename);
    toast.success(`CSV berhasil diunduh (${filename}).`);
  };

  const handleDownloadAllZip = () => {
    if (!loaded || tables.length === 0) {
      return;
    }
    try {
      const entries: Record<string, Uint8Array> = {};
      const mdFilename = formatOutputFilename(loaded.name, "jurnal", "md");
      entries[mdFilename] = strToU8(markdownOutput);

      tables.forEach((table, idx) => {
        const csvName = formatOutputFilename(
          loaded.name,
          `tabel-${idx + 1}`,
          "csv",
        );
        entries[csvName] = strToU8(buildJournalTableCsv(table));
      });

      const zipped = zipSync(entries);
      const zipFilename = formatOutputFilename(
        loaded.name,
        "ekstrak-jurnal",
        "zip",
      );
      const blob = new Blob([new Uint8Array(zipped)], {
        type: "application/zip",
      });
      triggerDownload(blob, zipFilename);
      toast.success(
        `Paket ZIP diunduh (1 Markdown + ${tables.length} CSV tabel).`,
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal mengemas file ZIP.",
      );
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="space-y-1">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <FileCode2 className="h-5 w-5" />
          </span>
          <h1 className="text-xl font-semibold text-slate-100">
            Ekstraktor Struktur Jurnal ke Markdown &amp; CSV
          </h1>
        </div>
        <p className="text-sm text-slate-400">
          Deteksi otomatis bagian Abstrak, Pendahuluan, Metodologi, Hasil,
          Kesimpulan, dan tabel angka dari PDF jurnal ilmiah menjadi Markdown
          siap tempel untuk Notion/Obsidian serta CSV untuk Excel.
        </p>
      </div>

      <PdfDropzone
        sampleId="two-column-journal"
        allowActiveDoc={true}
        label="Unggah PDF jurnal ilmiah atau makalah untuk ekstrak struktur & tabel"
        hint="Pemindaian teks, pemisahan bagian ilmiah, dan ekstraksi tabel angka berjalan 100% lokal."
        onFilesSelected={(files) => void handleFilesSelected(files)}
        onUseActiveDoc={handleUseActiveDoc}
      />

      {isExtracting && (
        <div className="flex items-center gap-2.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-xs font-medium text-indigo-200">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>
            {extractProgress
              ? `Mengekstrak teks jurnal (${extractProgress.current}/${extractProgress.total} halaman)...`
              : "Membaca dokumen PDF..."}
          </span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-300"
        >
          {errorMsg}
        </div>
      )}

      <section className="space-y-3 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-4">
        <h2 className="text-sm font-semibold text-slate-100">
          Opsi Ekstraksi Markdown
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label
            htmlFor={frontmatterId}
            className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-200"
          >
            <input
              id={frontmatterId}
              type="checkbox"
              checked={values.includeFrontmatter}
              onChange={(e) => setField("includeFrontmatter", e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-600 accent-indigo-500"
            />
            <span>
              <strong className="block font-medium text-slate-100">
                Sertakan YAML Frontmatter
              </strong>
              <span className="text-slate-400">
                Tambahkan metadata judul, file sumber, jumlah bagian, dan total
                kata untuk Obsidian/Notion.
              </span>
            </span>
          </label>

          <label
            htmlFor={pageMarkersId}
            className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-200"
          >
            <input
              id={pageMarkersId}
              type="checkbox"
              checked={values.includePageMarkers}
              onChange={(e) => setField("includePageMarkers", e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-600 accent-indigo-500"
            />
            <span>
              <strong className="block font-medium text-slate-100">
                Tampilkan Penanda Halaman
              </strong>
              <span className="text-slate-400">
                Sisipkan penanda halaman sumber pada setiap perpindahan halaman
                jurnal.
              </span>
            </span>
          </label>

          <label
            htmlFor={tablesInMdId}
            className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-200"
          >
            <input
              id={tablesInMdId}
              type="checkbox"
              checked={values.includeTablesInMarkdown}
              onChange={(e) =>
                setField("includeTablesInMarkdown", e.target.checked)
              }
              className="mt-0.5 h-4 w-4 rounded border-slate-600 accent-indigo-500"
            />
            <span>
              <strong className="block font-medium text-slate-100">
                Sertakan Tabel di Markdown
              </strong>
              <span className="text-slate-400">
                Tambahkan seluruh tabel angka terdeteksi sebagai tabel Markdown
                (| kolom |).
              </span>
            </span>
          </label>

          <label
            htmlFor={stripHyphenId}
            className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-200"
          >
            <input
              id={stripHyphenId}
              type="checkbox"
              checked={values.stripHyphenation}
              onChange={(e) => setField("stripHyphenation", e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-600 accent-indigo-500"
            />
            <span>
              <strong className="block font-medium text-slate-100">
                Sambungkan Kata Terpotong
              </strong>
              <span className="text-slate-400">
                Gabungkan kata yang terpecah tanda hubung di akhir baris
                (misalnya algorit- + ma menjadi algoritma).
              </span>
            </span>
          </label>
        </div>
      </section>

      {loaded && (
        <>
          <section
            aria-label="Ringkasan hasil ekstraksi"
            className="grid gap-3 sm:grid-cols-3"
          >
            <div className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-4">
              <p className="text-xs font-medium text-slate-400">
                Jumlah Bagian
              </p>
              <p className="mt-1 text-2xl font-semibold text-slate-100">
                {includedSections.length}
                {includedSections.length !== sections.length && (
                  <span className="ml-1.5 text-xs font-normal text-slate-400">
                    / {sections.length}
                  </span>
                )}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-4">
              <p className="text-xs font-medium text-slate-400">Total Kata</p>
              <p className="mt-1 text-2xl font-semibold text-slate-100">
                {totalWords.toLocaleString("id-ID")}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-4">
              <p className="text-xs font-medium text-slate-400">
                Jumlah Tabel Terdeteksi
              </p>
              <p className="mt-1 text-2xl font-semibold text-slate-100">
                {tables.length}
              </p>
            </div>
          </section>

          <section className="space-y-3 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-indigo-400" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Struktur Bagian Jurnal ({sections.length})
                </h2>
              </div>
              <span className="text-xs text-slate-400">
                {loaded.name} · {loaded.pageCount} halaman
              </span>
            </div>

            {sections.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-800 p-4 text-center text-xs text-slate-400">
                Tidak ada teks yang dapat diekstrak dari dokumen ini. Jika PDF
                berupa hasil pindaian gambar, jalankan alat OCR terlebih dahulu.
              </p>
            ) : (
              <div className="space-y-2">
                {sections.map((section) => {
                  const isIncluded = !excludedSectionIds.has(section.id);
                  const isExpanded = expandedSectionIds.has(section.id);
                  return (
                    <div
                      key={section.id}
                      className={`rounded-xl border transition-colors ${
                        isIncluded
                          ? "border-slate-800 bg-slate-950/60"
                          : "border-slate-800/60 bg-slate-950/30 opacity-65"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={isIncluded}
                            onChange={() => toggleSectionIncluded(section.id)}
                            aria-label={`Sertakan bagian ${section.title}`}
                            className="h-4 w-4 shrink-0 rounded border-slate-600 accent-indigo-500"
                          />
                          <button
                            type="button"
                            onClick={() => toggleSectionExpanded(section.id)}
                            aria-expanded={isExpanded}
                            className="flex min-w-0 items-center gap-1.5 text-left text-sm font-medium text-slate-100 hover:text-indigo-300"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                            ) : (
                              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                            )}
                            <span className="truncate">{section.title}</span>
                          </button>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-300">
                            {SECTION_KEY_LABELS[section.key]}
                          </span>
                          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                            Hal. {section.pageStart}
                          </span>
                          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-200">
                            {section.wordCount.toLocaleString("id-ID")} kata
                          </span>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-slate-800/80 px-3.5 py-3">
                          <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-300">
                            {section.content || "(Bagian kosong)"}
                          </pre>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="space-y-3 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Hasil Markdown (Notion / Obsidian)
                </h2>
                <p className="text-xs text-slate-400">
                  Siap disalin langsung atau diunduh sebagai berkas{" "}
                  <code className="font-mono">.md</code>.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyMarkdown()}
                  disabled={!markdownOutput}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 transition-colors hover:bg-slate-700 disabled:opacity-50"
                >
                  {copiedMarkdown ? (
                    <Check className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  <span>{copiedMarkdown ? "Tersalin" : "Salin Markdown"}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadMarkdown}
                  disabled={!markdownOutput}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-600 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  <span>Unduh .md</span>
                </button>
              </div>
            </div>

            <textarea
              readOnly
              aria-label="Pratinjau Markdown hasil ekstraksi"
              rows={14}
              value={markdownOutput}
              className="w-full rounded-xl border border-slate-800 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-200 focus:border-indigo-500 focus:outline-none"
            />
          </section>

          <section className="space-y-3 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Table2 className="h-4 w-4 text-indigo-400" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Tabel Angka Terdeteksi ({tables.length})
                </h2>
              </div>
              {tables.length > 0 && (
                <button
                  type="button"
                  onClick={handleDownloadAllZip}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-600"
                >
                  <FileArchive className="h-4 w-4" />
                  <span>Unduh Semua (ZIP)</span>
                </button>
              )}
            </div>

            {tables.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-800 p-4 text-center text-xs text-slate-400">
                Belum ada tabel angka terstruktur yang terdeteksi pada teks PDF
                ini.
              </p>
            ) : (
              <div className="space-y-4">
                {tables.map((table, index) => (
                  <div
                    key={table.id}
                    className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-xs font-semibold text-slate-100">
                          {table.title}
                        </h3>
                        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                          Hal. {table.page}
                        </span>
                        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400">
                          {table.rows.length} baris × {table.headers.length}{" "}
                          kolom
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDownloadTableCsv(table, index)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 transition-colors hover:bg-slate-700"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Unduh CSV</span>
                      </button>
                    </div>

                    <div className="overflow-x-auto rounded-lg border border-slate-800">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-800 bg-slate-900/90 text-slate-200">
                            {table.headers.map((header, colIdx) => (
                              <th
                                key={`${table.id}-h-${colIdx}`}
                                className="px-3 py-2 font-semibold whitespace-nowrap"
                              >
                                {header}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {table.rows.map((row, rowIdx) => (
                            <tr
                              key={`${table.id}-r-${rowIdx}`}
                              className="border-b border-slate-800/60 last:border-b-0 odd:bg-slate-950/40"
                            >
                              {row.map((cell, colIdx) => (
                                <td
                                  key={`${table.id}-c-${rowIdx}-${colIdx}`}
                                  className="px-3 py-1.5 text-slate-300 whitespace-nowrap"
                                >
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
