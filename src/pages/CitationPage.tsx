import {
  AlertCircle,
  BookMarked,
  Check,
  Copy,
  Download,
  FileText,
  FileUp,
  Hash,
  Loader2,
  Search,
} from "lucide-react";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import {
  type ActiveDocument,
  useActiveDocument,
} from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import {
  type BibliographyEntry,
  buildBibliographyBibtex,
  buildBibliographyCsv,
  buildBibliographyPdf,
  buildBibliographyRis,
  citationRecordSchema,
  EMPTY_CITATION_RECORD,
  extractArxivIds,
  extractBibliographyEntries,
  extractDois,
  extractIsbns,
  formatApa7,
  formatBibtex,
  formatIeee,
  formatRis,
  parsePrimaryCitation,
} from "../lib/citation-extractor";
import { extractPageText, loadPdfDocument } from "../lib/pdf-worker";

type CitationFormatTab = "apa7" | "ieee" | "bibtex" | "ris";

const FORMAT_TABS: ReadonlyArray<{ id: CitationFormatTab; label: string }> = [
  { id: "apa7", label: "APA 7" },
  { id: "ieee", label: "IEEE" },
  { id: "bibtex", label: "BibTeX" },
  { id: "ris", label: "RIS" },
];

interface LoadedCitationDoc {
  name: string;
  pageCount: number;
  dois: string[];
  isbns: string[];
  arxivIds: string[];
  entries: BibliographyEntry[];
}

function downloadTextFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
  toast.success(`Berhasil mengunduh ${filename}`);
}

function baseFilenameSlug(name: string): string {
  return (
    name
      .replace(/\.pdf$/i, "")
      .replace(/[^A-Za-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "sitasi"
  );
}

export function CitationPage() {
  const { activeDoc, setActiveDocument } = useActiveDocument();
  const [doc, setDoc] = useState<LoadedCitationDoc | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isBuildingPdf, setIsBuildingPdf] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<CitationFormatTab>("apa7");
  const [pdfStyle, setPdfStyle] = useState<"apa7" | "ieee">("apa7");
  const [searchQuery, setSearchQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pdfOutput, setPdfOutput] = useState<{
    bytes: Uint8Array;
    pageCount: number;
  } | null>(null);

  const titleId = useId();
  const authorsId = useId();
  const yearId = useId();
  const journalId = useId();
  const volumeId = useId();
  const issueId = useId();
  const pagesId = useId();
  const doiId = useId();
  const isbnId = useId();
  const urlId = useId();
  const citeKeyId = useId();
  const searchId = useId();

  const { values, fieldErrors, isValid, setField, reset } = useZodForm(
    citationRecordSchema,
    EMPTY_CITATION_RECORD,
  );

  const formattedOutput = useMemo(() => {
    switch (activeTab) {
      case "apa7":
        return formatApa7(values);
      case "ieee":
        return formatIeee(values);
      case "bibtex":
        return formatBibtex(values);
      case "ris":
        return formatRis(values);
    }
  }, [activeTab, values]);

  const filteredEntries = useMemo(() => {
    const entries = doc?.entries ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return entries;
    }
    return entries.filter(
      (entry) =>
        entry.raw.toLowerCase().includes(q) ||
        entry.authors.toLowerCase().includes(q) ||
        entry.title.toLowerCase().includes(q) ||
        entry.year.includes(q) ||
        entry.doi.toLowerCase().includes(q),
    );
  }, [doc, searchQuery]);

  const copyText = async (text: string, label: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      toast.success(`${label} disalin ke papan klip.`);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === key ? null : prev));
      }, 1600);
    } catch {
      toast.error("Gagal menyalin ke papan klip browser.");
    }
  };

  const extractFromBuffer = async (name: string, buffer: ArrayBuffer) => {
    setErrorMsg(null);
    setPdfOutput(null);
    setIsExtracting(true);

    let pdfDoc: Awaited<ReturnType<typeof loadPdfDocument>> | null = null;
    try {
      pdfDoc = await loadPdfDocument(buffer);
      const pageCount = pdfDoc.numPages;
      const pagesText: string[] = [];

      for (let p = 1; p <= pageCount; p++) {
        pagesText.push(await extractPageText(pdfDoc, p));
      }

      const fullText = pagesText.join("\n\n");
      const dois = extractDois(fullText);
      const isbns = extractIsbns(fullText);
      const arxivIds = extractArxivIds(fullText);
      const primary = parsePrimaryCitation(pagesText, name);
      const entries = extractBibliographyEntries(pagesText);

      reset(primary);
      setSearchQuery("");
      setDoc({
        name,
        pageCount,
        dois,
        isbns,
        arxivIds,
        entries,
      });

      toast.success(
        `"${name}" diekstrak: ${dois.length} DOI, ${entries.length} referensi terdeteksi.`,
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal membaca teks dan sitasi dari PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      if (pdfDoc) {
        await pdfDoc.cleanup().catch(() => {});
      }
      setIsExtracting(false);
    }
  };

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) {
      return;
    }
    const buffer = await file.arrayBuffer();
    setActiveDocument({ name: file.name, buffer, lastTool: "/sitasi" });
    await extractFromBuffer(file.name, buffer);
  };

  const handleUseActiveDoc = (active: ActiveDocument) => {
    void extractFromBuffer(active.name, active.buffer);
  };

  const handleBuildBibliographyPdf = async () => {
    if (!doc || !isValid) {
      return;
    }
    setIsBuildingPdf(true);
    setErrorMsg(null);
    try {
      const result = await buildBibliographyPdf(values, doc.entries, pdfStyle);
      setPdfOutput(result);
      toast.success(
        `PDF Daftar Pustaka siap (${result.pageCount} halaman A4).`,
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal membuat PDF Daftar Pustaka.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsBuildingPdf(false);
    }
  };

  const totalIdentifiers =
    (doc?.dois.length ?? 0) +
    (doc?.isbns.length ?? 0) +
    (doc?.arxivIds.length ?? 0);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Ekstraktor Sitasi, DOI & Daftar Pustaka
        </h1>
        <p className="text-sm text-slate-400">
          Deteksi otomatis DOI, ISBN, arXiv, metadata sitasi utama, dan daftar
          referensi dari jurnal PDF secara lokal, lalu ekspor ke APA 7, IEEE,
          BibTeX, RIS, CSV, atau PDF A4.
        </p>
      </header>

      {!doc ? (
        <PdfDropzone
          allowActiveDoc={Boolean(activeDoc)}
          onFilesSelected={handleFilesSelected}
          onUseActiveDoc={handleUseActiveDoc}
          sampleId="two-column-journal"
          sampleGuide="Gunakan jurnal sampel bawaan untuk melihat ekstraksi DOI, sitasi utama, dan daftar referensi secara instan."
          label="Unggah PDF jurnal, artikel, atau buku akademik"
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/80 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-100">
              {doc.name}
            </p>
            <p className="text-xs text-slate-400">
              {doc.pageCount} halaman • {totalIdentifiers} pengenal akademik •{" "}
              {doc.entries.length} referensi
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setDoc(null);
              setPdfOutput(null);
              setErrorMsg(null);
              reset(EMPTY_CITATION_RECORD);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Ganti PDF</span>
          </button>
        </div>
      )}

      {isExtracting && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-sm text-indigo-200">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Memindai teks, pengenal DOI/ISBN, dan daftar pustaka...</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {doc && (
        <>
          <section className="space-y-3 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 uppercase">
              <Hash className="h-4 w-4 text-indigo-400" />
              <span>Pengenal Akademik Terdeteksi (Klik untuk Salin)</span>
            </div>

            {totalIdentifiers === 0 ? (
              <p className="text-xs text-slate-400">
                Tidak ada DOI, ISBN, atau ID arXiv yang terdeteksi otomatis di
                teks PDF. Anda tetap dapat mengisi kolom sitasi di bawah.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {doc.dois.map((doi) => {
                  const key = `doi-${doi}`;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => void copyText(doi, "DOI", key)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/40 bg-indigo-500/15 px-3 py-1 text-xs font-medium text-indigo-200 transition-colors hover:bg-indigo-500/25"
                    >
                      <span className="font-semibold">DOI:</span>
                      <span className="font-mono">{doi}</span>
                      {copiedId === key ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 opacity-70" />
                      )}
                    </button>
                  );
                })}
                {doc.isbns.map((isbn) => {
                  const key = `isbn-${isbn}`;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => void copyText(isbn, "ISBN", key)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-300 transition-colors hover:bg-emerald-500/25"
                    >
                      <span className="font-semibold">ISBN:</span>
                      <span className="font-mono">{isbn}</span>
                      {copiedId === key ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 opacity-70" />
                      )}
                    </button>
                  );
                })}
                {doc.arxivIds.map((arxiv) => {
                  const key = `arxiv-${arxiv}`;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        void copyText(`arXiv:${arxiv}`, "arXiv ID", key)
                      }
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-medium text-slate-200 transition-colors hover:border-indigo-500"
                    >
                      <span className="font-semibold">arXiv:</span>
                      <span className="font-mono">{arxiv}</span>
                      {copiedId === key ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 opacity-70" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="space-y-5 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 uppercase">
              <BookMarked className="h-4 w-4 text-indigo-400" />
              <span>Metadata Sitasi Utama (Dapat Disunting)</span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <label
                  htmlFor={titleId}
                  className="block text-xs font-medium text-slate-300"
                >
                  Judul Artikel / Dokumen
                </label>
                <input
                  id={titleId}
                  type="text"
                  value={values.title}
                  onChange={(e) => {
                    setField("title", e.target.value);
                    setPdfOutput(null);
                  }}
                  aria-invalid={Boolean(fieldErrors.title)}
                  className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                    fieldErrors.title
                      ? "border-rose-500"
                      : "border-slate-700 focus:border-indigo-500"
                  }`}
                />
                {fieldErrors.title && (
                  <p role="alert" className="text-xs text-rose-400">
                    {fieldErrors.title}
                  </p>
                )}
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label
                  htmlFor={authorsId}
                  className="block text-xs font-medium text-slate-300"
                >
                  Penulis (pisahkan beberapa penulis dengan titik koma{" "}
                  <span className="font-mono">;</span>)
                </label>
                <input
                  id={authorsId}
                  type="text"
                  value={values.authors}
                  onChange={(e) => {
                    setField("authors", e.target.value);
                    setPdfOutput(null);
                  }}
                  aria-invalid={Boolean(fieldErrors.authors)}
                  className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                    fieldErrors.authors
                      ? "border-rose-500"
                      : "border-slate-700 focus:border-indigo-500"
                  }`}
                />
                {fieldErrors.authors && (
                  <p role="alert" className="text-xs text-rose-400">
                    {fieldErrors.authors}
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <label
                  htmlFor={journalId}
                  className="block text-xs font-medium text-slate-300"
                >
                  Nama Jurnal / Prosiding
                </label>
                <input
                  id={journalId}
                  type="text"
                  value={values.journal}
                  onChange={(e) => {
                    setField("journal", e.target.value);
                    setPdfOutput(null);
                  }}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor={yearId}
                    className="block text-xs font-medium text-slate-300"
                  >
                    Tahun
                  </label>
                  <input
                    id={yearId}
                    type="text"
                    value={values.year}
                    onChange={(e) => {
                      setField("year", e.target.value);
                      setPdfOutput(null);
                    }}
                    placeholder="2025"
                    aria-invalid={Boolean(fieldErrors.year)}
                    className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                      fieldErrors.year
                        ? "border-rose-500"
                        : "border-slate-700 focus:border-indigo-500"
                    }`}
                  />
                  {fieldErrors.year && (
                    <p role="alert" className="text-xs text-rose-400">
                      {fieldErrors.year}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={citeKeyId}
                    className="block text-xs font-medium text-slate-300"
                  >
                    BibTeX Cite Key
                  </label>
                  <input
                    id={citeKeyId}
                    type="text"
                    value={values.citeKey}
                    onChange={(e) => {
                      setField("citeKey", e.target.value);
                      setPdfOutput(null);
                    }}
                    aria-invalid={Boolean(fieldErrors.citeKey)}
                    className={`w-full rounded-xl border bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 focus:outline-none ${
                      fieldErrors.citeKey
                        ? "border-rose-500"
                        : "border-slate-700 focus:border-indigo-500"
                    }`}
                  />
                  {fieldErrors.citeKey && (
                    <p role="alert" className="text-xs text-rose-400">
                      {fieldErrors.citeKey}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor={volumeId}
                    className="block text-xs font-medium text-slate-300"
                  >
                    Volume
                  </label>
                  <input
                    id={volumeId}
                    type="text"
                    value={values.volume}
                    onChange={(e) => {
                      setField("volume", e.target.value);
                      setPdfOutput(null);
                    }}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor={issueId}
                    className="block text-xs font-medium text-slate-300"
                  >
                    Nomor / Issue
                  </label>
                  <input
                    id={issueId}
                    type="text"
                    value={values.issue}
                    onChange={(e) => {
                      setField("issue", e.target.value);
                      setPdfOutput(null);
                    }}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor={pagesId}
                    className="block text-xs font-medium text-slate-300"
                  >
                    Halaman
                  </label>
                  <input
                    id={pagesId}
                    type="text"
                    value={values.pages}
                    onChange={(e) => {
                      setField("pages", e.target.value);
                      setPdfOutput(null);
                    }}
                    placeholder="12-24"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor={doiId}
                    className="block text-xs font-medium text-slate-300"
                  >
                    DOI
                  </label>
                  <input
                    id={doiId}
                    type="text"
                    value={values.doi}
                    onChange={(e) => {
                      setField("doi", e.target.value);
                      setPdfOutput(null);
                    }}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor={isbnId}
                    className="block text-xs font-medium text-slate-300"
                  >
                    ISBN
                  </label>
                  <input
                    id={isbnId}
                    type="text"
                    value={values.isbn}
                    onChange={(e) => {
                      setField("isbn", e.target.value);
                      setPdfOutput(null);
                    }}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label
                  htmlFor={urlId}
                  className="block text-xs font-medium text-slate-300"
                >
                  URL
                </label>
                <input
                  id={urlId}
                  type="text"
                  value={values.url}
                  onChange={(e) => {
                    setField("url", e.target.value);
                    setPdfOutput(null);
                  }}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-3 border-t border-slate-800 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="tablist"
                  aria-label="Format sitasi"
                  className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1"
                >
                  {FORMAT_TABS.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                        activeTab === tab.id
                          ? "bg-indigo-500 text-white"
                          : "text-slate-300 hover:bg-slate-800"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!isValid}
                    onClick={() =>
                      void copyText(
                        formattedOutput,
                        `Sitasi ${activeTab.toUpperCase()}`,
                        `primary-${activeTab}`,
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-600 disabled:opacity-40"
                  >
                    {copiedId === `primary-${activeTab}` ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>Salin</span>
                  </button>
                  <button
                    type="button"
                    disabled={!isValid}
                    onClick={() =>
                      downloadTextFile(
                        formatBibtex(values),
                        `${values.citeKey || "sitasi"}.bib`,
                        "application/x-bibtex;charset=utf-8",
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Unduh .bib</span>
                  </button>
                  <button
                    type="button"
                    disabled={!isValid}
                    onClick={() =>
                      downloadTextFile(
                        formatRis(values),
                        `${values.citeKey || "sitasi"}.ris`,
                        "application/x-research-info-systems;charset=utf-8",
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Unduh .ris</span>
                  </button>
                </div>
              </div>

              <pre className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-slate-100">
                {formattedOutput}
              </pre>
            </div>
          </section>

          <section className="space-y-4 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 uppercase">
                <FileText className="h-4 w-4 text-indigo-400" />
                <span>Daftar Pustaka Terdeteksi ({doc.entries.length})</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={doc.entries.length === 0}
                  onClick={() =>
                    downloadTextFile(
                      buildBibliographyCsv(doc.entries),
                      `${baseFilenameSlug(doc.name)}-referensi.csv`,
                      "text/csv;charset=utf-8",
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Ekspor .csv</span>
                </button>
                <button
                  type="button"
                  disabled={doc.entries.length === 0}
                  onClick={() =>
                    downloadTextFile(
                      buildBibliographyBibtex(doc.entries),
                      `${baseFilenameSlug(doc.name)}-referensi.bib`,
                      "application/x-bibtex;charset=utf-8",
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Ekspor .bib</span>
                </button>
                <button
                  type="button"
                  disabled={doc.entries.length === 0}
                  onClick={() =>
                    downloadTextFile(
                      buildBibliographyRis(doc.entries),
                      `${baseFilenameSlug(doc.name)}-referensi.ris`,
                      "application/x-research-info-systems;charset=utf-8",
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Ekspor .ris</span>
                </button>
              </div>
            </div>

            {doc.entries.length > 0 && (
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id={searchId}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari penulis, judul, tahun, atau DOI dalam daftar pustaka..."
                  aria-label="Cari referensi"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 pr-3 pl-9 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            )}

            {doc.entries.length === 0 ? (
              <p className="rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-4 text-xs text-slate-400">
                Bagian References / Daftar Pustaka tidak ditemukan dalam PDF
                ini. Anda tetap dapat membuat PDF ringkasan sitasi utama di
                bawah.
              </p>
            ) : filteredEntries.length === 0 ? (
              <p className="rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-4 text-xs text-slate-400">
                Tidak ada referensi yang cocok dengan kata kunci "{searchQuery}
                ".
              </p>
            ) : (
              <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
                {filteredEntries.map((entry) => {
                  const copyKey = `entry-${entry.index}`;
                  return (
                    <li
                      key={entry.citeKey}
                      className="rounded-xl border border-slate-800 bg-slate-950/75 p-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono font-semibold text-slate-200">
                              [{entry.index}]
                            </span>
                            {entry.year && (
                              <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-indigo-300">
                                {entry.year}
                              </span>
                            )}
                            {entry.doi && (
                              <span className="truncate rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-emerald-300">
                                DOI: {entry.doi}
                              </span>
                            )}
                          </div>
                          <p className="text-xs leading-relaxed text-slate-200">
                            {entry.raw}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void copyText(
                              entry.raw,
                              `Referensi [${entry.index}]`,
                              copyKey,
                            )
                          }
                          aria-label={`Salin referensi ${entry.index}`}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-indigo-500 hover:text-slate-100"
                        >
                          {copiedId === copyKey ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>Salin</span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-300">
                  Gaya PDF:
                </span>
                <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1">
                  {(
                    [
                      { value: "apa7", label: "APA 7" },
                      { value: "ieee", label: "IEEE" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setPdfStyle(opt.value);
                        setPdfOutput(null);
                      }}
                      className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
                        pdfStyle === opt.value
                          ? "bg-indigo-500 text-white"
                          : "text-slate-300 hover:bg-slate-800"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleBuildBibliographyPdf()}
                disabled={!isValid || isBuildingPdf}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isBuildingPdf ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FileText className="h-4 w-4" />
                )}
                <span>
                  {isBuildingPdf
                    ? "Menyusun PDF Daftar Pustaka..."
                    : "Buat PDF Daftar Pustaka"}
                </span>
              </button>
            </div>
          </section>

          {pdfOutput && (
            <OutputRelayBar
              outputBytes={pdfOutput.bytes}
              sourceName={doc.name}
              defaultSuffix="daftar-pustaka"
              pageCount={pdfOutput.pageCount}
              currentTool="/sitasi"
            />
          )}
        </>
      )}
    </div>
  );
}
