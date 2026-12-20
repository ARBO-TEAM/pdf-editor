import {
  Bot,
  Building2,
  FileText,
  GraduationCap,
  Layers,
  ListTree,
  Lock,
  Palette,
  SlidersHorizontal,
  Wrench,
  X,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { PdfDropzone } from "../components/PdfDropzone";
import { useActiveDocument } from "../context/ActiveDocumentContext";
import { loadPdfDocument } from "../lib/pdf-worker";
import { APP_ROUTES, SIDEBAR_GROUPS, type SidebarGroup } from "../routes";

const GROUP_META: Record<
  SidebarGroup,
  { title: string; subtitle: string; icon: typeof FileText }
> = {
  UMUM: {
    title: "Umum",
    subtitle: "Lihat, bandingkan dokumen, buat invoice, dan susun CV ATS",
    icon: FileText,
  },
  PROYEK: {
    title: "Proyek & Lelang",
    subtitle:
      "Takeoff, RAB, Kurva-S, revisi gambar, BAST, laporan, JSA K3, dan audit lelang",
    icon: Building2,
  },
  "DESAIN & CETAK": {
    title: "Desain & Percetakan",
    subtitle:
      "Booklet lipat, bleed & garis potong, grayscale DPI, dan contact sheet",
    icon: Palette,
  },
  AKADEMIK: {
    title: "Pelajar & Mahasiswa",
    subtitle:
      "Skripsi, cover & audit skripsi, slide catatan, pisah buku scan, flashcard, revisi dosen, mode baca, jurnal HP, sitasi DOI, ringkasan & pembuat ujian, serta ekstrak jurnal",
    icon: GraduationCap,
  },
  "ATUR HALAMAN": {
    title: "Atur Halaman",
    subtitle: "Gabung, pisah, kelola, crop, dan ubah ukuran",
    icon: Layers,
  },
  EDIT: {
    title: "Edit & Anotasi",
    subtitle: "Teks, tanda tangan, watermark, dan formulir",
    icon: Wrench,
  },
  KEAMANAN: {
    title: "Keamanan & Privasi",
    subtitle: "Redaksi permanen, enkripsi, dan metadata",
    icon: Lock,
  },
  OPTIMASI: {
    title: "Optimasi & Konversi",
    subtitle: "Kompresi, ratakan PDF, gambar, dan OCR lokal",
    icon: SlidersHorizontal,
  },
};

const QUICK_JUMPS: ReadonlyArray<{ label: string; path: string }> = [
  { label: "Buka di Viewer", path: "/viewer" },
  { label: "Ukur & Takeoff", path: "/takeoff" },
  { label: "Gabung PDF", path: "/merge" },
  { label: "Pisah Halaman", path: "/split" },
  { label: "Kelola Halaman", path: "/organize" },
  { label: "Kompres PDF", path: "/compress" },
  { label: "Kunci PDF", path: "/protect" },
];

export function HomePage() {
  const { activeDoc, setActiveDocument, clearActiveDocument, navigate } =
    useActiveDocument();
  const { confirm } = useConfirm();
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) {
      return;
    }

    setIsLoadingFile(true);
    setLoadError(null);
    try {
      const buffer = await file.arrayBuffer();
      let pageCount: number | undefined;
      try {
        const proxy = await loadPdfDocument(buffer);
        pageCount = proxy.numPages;
        await proxy.cleanup();
      } catch {
        pageCount = undefined;
      }

      setActiveDocument({
        name: file.name,
        buffer,
        pageCount,
        lastTool: "/",
      });
      toast.success(`"${file.name}" siap diproses di semua alat.`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal membaca file PDF.";
      setLoadError(message);
      toast.error(message);
    } finally {
      setIsLoadingFile(false);
    }
  };

  const handleRemoveActiveDoc = async () => {
    if (!activeDoc) {
      return;
    }
    const confirmed = await confirm({
      title: "Hapus dokumen aktif?",
      description: `Hapus "${activeDoc.name}" dari sesi aktif? Dokumen di komputer Anda tidak ikut terhapus.`,
      confirmLabel: "Hapus",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }
    clearActiveDocument();
    toast.success("Dokumen aktif dihapus.");
  };

  return (
    <div className="mx-auto max-w-6xl space-y-10">
      <section className="space-y-5">
        <div className="max-w-2xl space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100 sm:text-3xl">
            Studio PDF Privat di Browser Anda
          </h1>
          <p className="text-sm leading-relaxed text-slate-300">
            Semua pemrosesan berjalan 100% lokal di perangkat Anda menggunakan
            WebAssembly dan Web Worker. Berfungsi penuh secara offline tanpa
            mengunggah dokumen ke server.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => navigate("/fitur")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--c-border)] bg-[var(--c-surface)] px-3 py-1.5 text-xs font-medium text-[var(--c-ink-soft)] transition-colors hover:border-[var(--c-border-strong)] hover:bg-[var(--c-surface-alt)] hover:text-[var(--c-ink)]"
            >
              <ListTree className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Daftar Fitur &amp; Daftar Isi
            </button>
            <button
              type="button"
              onClick={() => navigate("/ai-docs")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--c-border)] bg-[var(--c-surface)] px-3 py-1.5 text-xs font-medium text-[var(--c-ink-soft)] transition-colors hover:border-[var(--c-border-strong)] hover:bg-[var(--c-surface-alt)] hover:text-[var(--c-ink)]"
            >
              <Bot className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Dokumentasi AI Agent
            </button>
          </div>
        </div>

        <PdfDropzone
          allowActiveDoc={false}
          onFilesSelected={handleFilesSelected}
          label="Mulai cepat: seret & lepas file PDF di sini"
          hint="Setelah dipilih, dokumen langsung tersedia di seluruh alat lewat Estafet."
        />

        {isLoadingFile && (
          <p className="text-xs font-medium text-indigo-300">
            Memuat dokumen ke sesi lokal...
          </p>
        )}

        {loadError && (
          <p role="alert" className="text-xs font-medium text-rose-400">
            {loadError}
          </p>
        )}

        {activeDoc && (
          <div className="rounded-xl border border-[var(--c-accent)]/30 bg-[var(--c-accent-soft)] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--c-accent-ink)]">
                  Dokumen aktif siap diproses
                </p>
                <p className="truncate text-sm font-semibold text-slate-100">
                  {activeDoc.name}
                  {activeDoc.pageCount !== undefined
                    ? ` (${activeDoc.pageCount} halaman)`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleRemoveActiveDoc()}
                aria-label="Hapus dokumen aktif"
                title="Hapus dokumen aktif"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--c-border-strong)] bg-[var(--c-surface)] text-[var(--c-ink-muted)] transition-colors hover:border-[var(--c-err-ink)]/40 hover:bg-[var(--c-err-bg)] hover:text-[var(--c-err-ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {QUICK_JUMPS.map((jump) => (
                <button
                  key={jump.path}
                  type="button"
                  onClick={() => navigate(jump.path)}
                  className="rounded-lg border border-[var(--c-border-strong)] bg-[var(--c-surface)] px-3 py-1.5 text-xs font-medium text-slate-100 transition-colors hover:border-[var(--c-accent)] hover:bg-[var(--c-surface-alt)]"
                >
                  {jump.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <section aria-label="Kategori alat PDF" className="space-y-8">
        {SIDEBAR_GROUPS.map((group) => {
          const meta = GROUP_META[group];
          const Icon = meta.icon;
          const routes = APP_ROUTES.filter(
            (route) => route.group === group && route.path !== "/",
          );

          return (
            <div key={group} className="space-y-3">
              <div className="flex items-center gap-2.5 border-b border-[var(--c-border)] pb-2.5">
                <Icon
                  className="h-4 w-4 shrink-0 text-indigo-400"
                  aria-hidden="true"
                />
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <h2 className="text-sm font-semibold text-slate-100">
                    {meta.title}
                  </h2>
                  <p className="text-xs text-slate-400">{meta.subtitle}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
                {routes.map((route) => (
                  <button
                    key={route.path}
                    type="button"
                    onClick={() => navigate(route.path)}
                    className="group flex flex-col items-start rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-slate-800/60"
                  >
                    <span className="text-sm font-medium text-slate-100 group-hover:text-indigo-300">
                      {route.label}
                    </span>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                      {route.description}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
