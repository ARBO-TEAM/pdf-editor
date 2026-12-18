import {
  AlertCircle,
  CheckSquare,
  Download,
  FileText,
  FileUp,
  Loader2,
  MessageSquarePlus,
  Search,
  Trash2,
} from "lucide-react";
import { PDFDocument } from "pdf-lib";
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
  type AdvisorNoteItem,
  type AdvisorNotePriority,
  advisorChecklistMetaSchema,
  buildAdvisorChecklistCsv,
  buildAdvisorChecklistPdf,
  DEFAULT_ADVISOR_CHECKLIST_META,
  extractAdvisorNotesFromPdf,
  manualAdvisorNoteSchema,
  newAdvisorNoteId,
  PRIORITY_LABELS,
  SUBTYPE_LABELS,
} from "../lib/advisor-notes";

type StatusFilter = "all" | "pending" | "done";

interface LoadedAdvisorDoc {
  name: string;
  pageCount: number;
}

const PRIORITY_STYLES: Readonly<Record<AdvisorNotePriority, string>> = {
  tinggi: "border-rose-500/40 bg-rose-500/10 text-rose-300",
  sedang: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  rendah: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
};

const FILTER_OPTIONS: ReadonlyArray<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "Semua" },
  { value: "pending", label: "Belum Selesai" },
  { value: "done", label: "Selesai" },
];

export function AdvisorNotesPage() {
  const { activeDoc, setActiveDocument } = useActiveDocument();
  const { confirm } = useConfirm();

  const [doc, setDoc] = useState<LoadedAdvisorDoc | null>(null);
  const [notes, setNotes] = useState<AdvisorNoteItem[]>([]);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoadingPdf, setIsLoadingPdf] = useState(false);
  const [isBuildingPdf, setIsBuildingPdf] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [output, setOutput] = useState<{
    bytes: Uint8Array;
    pageCount: number;
  } | null>(null);

  const searchId = useId();
  const manualPageId = useId();
  const manualAuthorId = useId();
  const manualPriorityId = useId();
  const manualContentId = useId();
  const studentNameId = useId();
  const nimId = useId();
  const advisorNameId = useId();
  const thesisTitleId = useId();
  const includeDoneId = useId();

  const manualForm = useZodForm(manualAdvisorNoteSchema, {
    page: 1,
    author: "Dosen Pembimbing",
    content: "",
    priority: "sedang" as AdvisorNotePriority,
  });

  const metaForm = useZodForm(
    advisorChecklistMetaSchema,
    DEFAULT_ADVISOR_CHECKLIST_META,
  );

  const doneCount = useMemo(
    () => notes.filter((item) => item.done).length,
    [notes],
  );

  const progressPercent = useMemo(() => {
    if (notes.length === 0) {
      return 0;
    }
    return Math.round((doneCount / notes.length) * 100);
  }, [doneCount, notes.length]);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notes.filter((item) => {
      if (filter === "pending" && item.done) {
        return false;
      }
      if (filter === "done" && !item.done) {
        return false;
      }
      if (!q) {
        return true;
      }
      const haystack = [
        item.content,
        item.author,
        item.subject ?? "",
        SUBTYPE_LABELS[item.subtype],
        PRIORITY_LABELS[item.priority],
        `hal ${item.page}`,
        String(item.page),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [notes, filter, searchQuery]);

  const loadFromBuffer = async (name: string, buffer: ArrayBuffer) => {
    setIsLoadingPdf(true);
    setErrorMsg(null);
    setOutput(null);
    try {
      const pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
      const pageCount = pdfDoc.getPageCount();
      const extracted = await extractAdvisorNotesFromPdf(buffer);

      setDoc({ name, pageCount });
      setNotes(extracted);

      if (extracted.length > 0) {
        toast.success(
          `Berhasil mengekstrak ${extracted.length} komentar dari "${name}".`,
        );
      } else {
        toast.info(
          `"${name}" dimuat (${pageCount} hal.), tidak ditemukan anotasi PDF. Anda dapat menambahkan catatan manual di bawah.`,
        );
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal membaca komentar dari file PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsLoadingPdf(false);
    }
  };

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) {
      return;
    }
    const buffer = await file.arrayBuffer();
    setActiveDocument({ name: file.name, buffer, lastTool: "/revisi-dosen" });
    await loadFromBuffer(file.name, buffer);
  };

  const handleUseActiveDoc = (active: ActiveDocument) => {
    void loadFromBuffer(active.name, active.buffer);
  };

  const handleToggleDone = (id: string) => {
    setNotes((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, done: !item.done } : item,
      ),
    );
    setOutput(null);
  };

  const handleChangePriority = (id: string, priority: AdvisorNotePriority) => {
    setNotes((prev) =>
      prev.map((item) => (item.id === id ? { ...item, priority } : item)),
    );
    setOutput(null);
  };

  const handleDeleteNote = (id: string) => {
    setNotes((prev) => prev.filter((item) => item.id !== id));
    setOutput(null);
    toast.success("Catatan revisi dihapus.");
  };

  const handleClearAll = async () => {
    if (notes.length === 0) {
      return;
    }
    const confirmed = await confirm({
      title: "Hapus semua catatan revisi?",
      description: `Semua ${notes.length} item checklist revisi di halaman ini akan dikosongkan. File PDF asli tidak berubah.`,
      confirmLabel: "Hapus Semua",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }
    setNotes([]);
    setOutput(null);
    toast.success("Daftar catatan revisi dikosongkan.");
  };

  const handleAddManualNote = () => {
    if (!manualForm.isValid) {
      toast.error("Periksa isian catatan manual terlebih dahulu.");
      return;
    }
    const now = new Date();
    const dateLabel = now.toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

    const newItem: AdvisorNoteItem = {
      id: newAdvisorNoteId("manual"),
      page: manualForm.values.page,
      subtype: "Manual",
      author: manualForm.values.author.trim() || "Dosen Pembimbing",
      content: manualForm.values.content.trim(),
      dateLabel,
      done: false,
      priority: manualForm.values.priority,
    };

    setNotes((prev) => [...prev, newItem]);
    manualForm.setField("content", "");
    setOutput(null);
    toast.success(`Catatan revisi halaman ${newItem.page} ditambahkan.`);
  };

  const handleExportCsv = () => {
    if (notes.length === 0) {
      toast.error("Belum ada catatan revisi untuk diekspor.");
      return;
    }
    const csv = buildAdvisorChecklistCsv(notes);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const baseName = (doc?.name ?? "revisi-dosen").replace(/\.pdf$/i, "");
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${baseName}-revisi.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success(
      `CSV checklist revisi (${notes.length} item) berhasil diunduh.`,
    );
  };

  const handleBuildPdf = async () => {
    if (notes.length === 0 || !metaForm.isValid) {
      return;
    }
    setIsBuildingPdf(true);
    setErrorMsg(null);
    try {
      const result = await buildAdvisorChecklistPdf(notes, metaForm.values);
      setOutput(result);
      toast.success(
        `PDF Checklist Revisi siap (${result.pageCount} halaman A4).`,
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal membuat PDF Checklist Revisi.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsBuildingPdf(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Ekstraktor Komentar & Revisi Dosen
        </h1>
        <p className="text-sm text-slate-400">
          Ekstrak seluruh catatan tempel, stabilo, dan komentar anotasi dari PDF
          bimbingan menjadi daftar periksa revisi siap cetak atau CSV.
        </p>
      </header>

      {!doc ? (
        <PdfDropzone
          allowActiveDoc={Boolean(activeDoc)}
          onFilesSelected={handleFilesSelected}
          onUseActiveDoc={handleUseActiveDoc}
          sampleId="advisor-annotated"
          sampleGuide="Coba contoh naskah PDF berisi catatan tempel, stabilo, dan koreksi dosen pembimbing."
          label="Unggah PDF naskah yang sudah dikomentari dosen"
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/80 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-100">
              {doc.name}
            </p>
            <p className="text-xs text-slate-400">
              {doc.pageCount} halaman • {notes.length} catatan revisi
            </p>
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
      )}

      {isLoadingPdf && (
        <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3 text-sm text-slate-300">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
          <span>Membaca anotasi dan komentar dari PDF...</span>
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

      <section className="space-y-4 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CheckSquare className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Daftar Revisi
            </h2>
            <span className="rounded-full border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-0.5 text-xs font-semibold text-indigo-200">
              {doneCount} / {notes.length} selesai
            </span>
          </div>

          {notes.length > 0 && (
            <button
              type="button"
              onClick={() => void handleClearAll()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Bersihkan Semua</span>
            </button>
          )}
        </div>

        {notes.length > 0 && (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1">
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setFilter(opt.value)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  filter === opt.value
                    ? "bg-indigo-500 text-white"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 sm:max-w-xs">
            <label htmlFor={searchId} className="sr-only">
              Cari catatan revisi
            </label>
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id={searchId}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari komentar, dosen, atau halaman..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 py-1.5 pr-3 pl-9 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        {filteredNotes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/60 px-4 py-8 text-center">
            <p className="text-sm font-medium text-slate-300">
              {notes.length === 0
                ? "Belum ada catatan revisi."
                : "Tidak ada catatan yang cocok dengan filter pencarian."}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {notes.length === 0
                ? "Unggah PDF beranotasi atau tambahkan catatan masukan lisan dosen secara manual di bawah."
                : "Ubah filter status atau kata kunci pencarian untuk melihat item lain."}
            </p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {filteredNotes.map((note) => (
              <li
                key={note.id}
                className={`rounded-xl border p-3.5 transition-colors ${
                  note.done
                    ? "border-slate-800/70 bg-slate-950/40 opacity-75"
                    : "border-slate-800 bg-slate-950/80"
                }`}
              >
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={note.done}
                    onChange={() => handleToggleDone(note.id)}
                    aria-label={`Tandai revisi halaman ${note.page} selesai`}
                    className="mt-1 h-4 w-4 shrink-0 rounded border-slate-600 accent-indigo-500"
                  />

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md border border-indigo-500/40 bg-indigo-500/15 px-2 py-0.5 text-[11px] font-semibold text-indigo-200">
                        Hal. {note.page}
                      </span>
                      <span className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                        {SUBTYPE_LABELS[note.subtype]}
                      </span>
                      <span className="text-xs font-medium text-slate-300">
                        {note.author}
                      </span>
                      {note.dateLabel && (
                        <span className="text-[11px] text-slate-400">
                          • {note.dateLabel}
                        </span>
                      )}
                    </div>

                    <p
                      className={`text-sm leading-relaxed whitespace-pre-line ${
                        note.done
                          ? "text-slate-400 line-through"
                          : "text-slate-100"
                      }`}
                    >
                      {note.content}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <select
                      aria-label={`Prioritas revisi halaman ${note.page}`}
                      value={note.priority}
                      onChange={(e) =>
                        handleChangePriority(
                          note.id,
                          e.target.value as AdvisorNotePriority,
                        )
                      }
                      className={`rounded-lg border px-2 py-1 text-xs font-medium focus:outline-none ${PRIORITY_STYLES[note.priority]}`}
                    >
                      <option
                        value="tinggi"
                        className="bg-slate-900 text-slate-100"
                      >
                        Tinggi
                      </option>
                      <option
                        value="sedang"
                        className="bg-slate-900 text-slate-100"
                      >
                        Sedang
                      </option>
                      <option
                        value="rendah"
                        className="bg-slate-900 text-slate-100"
                      >
                        Rendah
                      </option>
                    </select>

                    <button
                      type="button"
                      onClick={() => handleDeleteNote(note.id)}
                      aria-label={`Hapus catatan halaman ${note.page}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-400 transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 uppercase">
          <MessageSquarePlus className="h-4 w-4 text-indigo-400" />
          <span>Tambah Catatan Revisi Manual (Masukan Lisan)</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <label
              htmlFor={manualPageId}
              className="block text-xs font-medium text-slate-300"
            >
              Halaman
            </label>
            <input
              id={manualPageId}
              type="number"
              min={1}
              max={9999}
              step={1}
              value={
                Number.isNaN(manualForm.values.page)
                  ? ""
                  : manualForm.values.page
              }
              onChange={(e) =>
                manualForm.setField(
                  "page",
                  e.target.value === "" ? Number.NaN : Number(e.target.value),
                )
              }
              aria-invalid={Boolean(manualForm.fieldErrors.page)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
            {manualForm.fieldErrors.page && (
              <p role="alert" className="text-xs text-rose-400">
                {manualForm.fieldErrors.page}
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor={manualAuthorId}
              className="block text-xs font-medium text-slate-300"
            >
              Dosen / Penulis
            </label>
            <input
              id={manualAuthorId}
              type="text"
              value={manualForm.values.author}
              onChange={(e) => manualForm.setField("author", e.target.value)}
              placeholder="Contoh: Dr. Budi Santoso"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor={manualPriorityId}
              className="block text-xs font-medium text-slate-300"
            >
              Prioritas
            </label>
            <select
              id={manualPriorityId}
              value={manualForm.values.priority}
              onChange={(e) =>
                manualForm.setField(
                  "priority",
                  e.target.value as AdvisorNotePriority,
                )
              }
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="tinggi">Tinggi</option>
              <option value="sedang">Sedang</option>
              <option value="rendah">Rendah</option>
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label
            htmlFor={manualContentId}
            className="block text-xs font-medium text-slate-300"
          >
            Isi Komentar / Perintah Revisi
          </label>
          <textarea
            id={manualContentId}
            rows={2}
            value={manualForm.values.content}
            onChange={(e) => manualForm.setField("content", e.target.value)}
            placeholder="Contoh: Tambahkan uji normalitas pada Bab 3 dan perbaiki sitasi tabel 2.1."
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <button
          type="button"
          onClick={handleAddManualNote}
          disabled={!manualForm.isValid}
          className="inline-flex items-center gap-2 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-4 py-2 text-xs font-semibold text-indigo-200 transition-colors hover:bg-indigo-500/25 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <MessageSquarePlus className="h-4 w-4" />
          <span>Tambah ke Checklist</span>
        </button>
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 uppercase">
          <FileText className="h-4 w-4 text-indigo-400" />
          <span>Identitas & Ekspor Checklist Revisi</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label
              htmlFor={studentNameId}
              className="block text-xs font-medium text-slate-300"
            >
              Nama Mahasiswa (opsional)
            </label>
            <input
              id={studentNameId}
              type="text"
              value={metaForm.values.studentName}
              onChange={(e) => {
                metaForm.setField("studentName", e.target.value);
                setOutput(null);
              }}
              placeholder="Contoh: Rina Kartika"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor={nimId}
              className="block text-xs font-medium text-slate-300"
            >
              NIM (opsional)
            </label>
            <input
              id={nimId}
              type="text"
              value={metaForm.values.nim}
              onChange={(e) => {
                metaForm.setField("nim", e.target.value);
                setOutput(null);
              }}
              placeholder="Contoh: 21051204018"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor={advisorNameId}
              className="block text-xs font-medium text-slate-300"
            >
              Dosen Pembimbing (opsional)
            </label>
            <input
              id={advisorNameId}
              type="text"
              value={metaForm.values.advisorName}
              onChange={(e) => {
                metaForm.setField("advisorName", e.target.value);
                setOutput(null);
              }}
              placeholder="Contoh: Prof. Dr. Hendra Wijaya"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor={thesisTitleId}
              className="block text-xs font-medium text-slate-300"
            >
              Judul Skripsi / Makalah (opsional)
            </label>
            <input
              id={thesisTitleId}
              type="text"
              value={metaForm.values.thesisTitle}
              onChange={(e) => {
                metaForm.setField("thesisTitle", e.target.value);
                setOutput(null);
              }}
              placeholder="Judul tugas akhir atau makalah"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <label
          htmlFor={includeDoneId}
          className="flex items-center gap-2.5 text-sm text-slate-200"
        >
          <input
            id={includeDoneId}
            type="checkbox"
            checked={metaForm.values.includeDone}
            onChange={(e) => {
              metaForm.setField("includeDone", e.target.checked);
              setOutput(null);
            }}
            className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
          />
          <span>Sertakan item yang sudah selesai di PDF checklist</span>
        </label>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => void handleBuildPdf()}
            disabled={notes.length === 0 || !metaForm.isValid || isBuildingPdf}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isBuildingPdf ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileText className="h-4 w-4" />
            )}
            <span>
              {isBuildingPdf
                ? "Membuat PDF Checklist..."
                : "Buat PDF Checklist Revisi"}
            </span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={notes.length === 0}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Download className="h-4 w-4" />
            <span>Ekspor CSV</span>
          </button>
        </div>
      </section>

      {output && (
        <OutputRelayBar
          outputBytes={output.bytes}
          sourceName={doc?.name ?? "revisi-dosen.pdf"}
          defaultSuffix="checklist-revisi"
          pageCount={output.pageCount}
          currentTool="/revisi-dosen"
        />
      )}
    </div>
  );
}
