import {
  BookOpenCheck,
  FilePlus2,
  ImagePlus,
  Loader2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { PDFDocument } from "pdf-lib";
import {
  type ChangeEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import { useActiveDocument } from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import { formatTanggalIndonesia } from "../lib/bast";
import { formatFileSizeMb } from "../lib/indonesian-standards";
import {
  buildThesisFrontPagesPdf,
  DEFAULT_THESIS_COVER_VALUES,
  SAMPLE_THESIS_COVER_VALUES,
  THESIS_DOCUMENT_TYPES,
  type ThesisCoverValues,
  thesisCoverSchema,
} from "../lib/thesis-cover";

const INPUT_CLASS =
  "w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none";

type StringKey = {
  [K in keyof ThesisCoverValues]: ThesisCoverValues[K] extends string
    ? K
    : never;
}[keyof ThesisCoverValues];

type BoolKey = {
  [K in keyof ThesisCoverValues]: ThesisCoverValues[K] extends boolean
    ? K
    : never;
}[keyof ThesisCoverValues];

interface FieldProps {
  label: string;
  error?: string;
  children: (id: string, className: string) => ReactNode;
}

function Field({ label, error, children }: FieldProps) {
  const id = useId();
  const border = error
    ? "border-rose-500 focus:border-rose-400"
    : "border-slate-700 focus:border-indigo-500";
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-slate-300">
        {label}
      </label>
      {children(id, `${INPUT_CLASS} ${border}`)}
      {error && (
        <p role="alert" className="text-[11px] text-rose-400">
          {error}
        </p>
      )}
    </div>
  );
}

interface ToggleOption {
  key: BoolKey;
  label: string;
  hint: string;
}

const SECTION_TOGGLES: ReadonlyArray<ToggleOption> = [
  {
    key: "includeCover",
    label: "Halaman Sampul",
    hint: "Cover formal A4 dengan logo, judul, identitas, dan instansi.",
  },
  {
    key: "includeApproval",
    label: "Lembar Pengesahan",
    hint: "Kolom tanda tangan Pembimbing, Penguji, dan Ketua Prodi.",
  },
  {
    key: "includeStatement",
    label: "Surat Pernyataan Keaslian",
    hint: "Pernyataan bebas plagiat dengan kotak e-Meterai Rp10.000.",
  },
  {
    key: "showMarginGuide",
    label: "Garis Bantu Margin 4-4-3-3",
    hint: "Tampilkan garis putus-putus batas cetak 4-4-3-3 cm untuk pengecekan.",
  },
];

interface LoadedLogo {
  name: string;
  bytes: Uint8Array;
  type: "image/png" | "image/jpeg";
  previewUrl: string;
}

interface LoadedThesisDoc {
  name: string;
  buffer: ArrayBuffer;
  pageCount: number;
}

export function ThesisCoverPage() {
  useActiveDocument();
  const { values, fieldErrors, isValid, setField, reset } = useZodForm(
    thesisCoverSchema,
    DEFAULT_THESIS_COVER_VALUES,
  );
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [logo, setLogo] = useState<LoadedLogo | null>(null);
  const [thesisDoc, setThesisDoc] = useState<LoadedThesisDoc | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [output, setOutput] = useState<{
    bytes: Uint8Array;
    frontPageCount: number;
    totalPageCount: number;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (logo?.previewUrl) {
        URL.revokeObjectURL(logo.previewUrl);
      }
    };
  }, [logo]);

  const hasSelectedSection =
    values.includeCover || values.includeApproval || values.includeStatement;

  const text = (
    key: StringKey,
    label: string,
    opts?: { type?: string; placeholder?: string },
  ) => (
    <Field label={label} error={fieldErrors[key]}>
      {(id, cls) => (
        <input
          id={id}
          type={opts?.type ?? "text"}
          value={values[key]}
          placeholder={opts?.placeholder}
          onChange={(e) => {
            setField(key, e.target.value);
            setOutput(null);
          }}
          aria-invalid={Boolean(fieldErrors[key])}
          className={cls}
        />
      )}
    </Field>
  );

  const handleLoadSample = () => {
    reset(SAMPLE_THESIS_COVER_VALUES);
    setOutput(null);
    toast.success("Contoh data skripsi berhasil dimuat.");
  };

  const handleLogoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.type !== "image/png" && file.type !== "image/jpeg") {
      toast.error("Logo harus berformat PNG atau JPG.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Ukuran logo maksimal 5 MB.");
      return;
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const previewUrl = URL.createObjectURL(file);
      setLogo((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return {
          name: file.name,
          bytes,
          type: file.type as "image/png" | "image/jpeg",
          previewUrl,
        };
      });
      setOutput(null);
      toast.success(`Logo "${file.name}" ditambahkan.`);
    } catch {
      toast.error("Gagal membaca file logo.");
    }
  };

  const handleThesisSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const parsed = await PDFDocument.load(buffer.slice(0));
      setThesisDoc({
        name: file.name,
        buffer,
        pageCount: parsed.getPageCount(),
      });
      setOutput(null);
      toast.success(
        `Naskah "${file.name}" (${parsed.getPageCount()} halaman) siap digabungkan.`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      toast.error(
        /encrypt/i.test(msg)
          ? "Naskah terkunci kata sandi. Buka kuncinya terlebih dahulu."
          : "File PDF naskah gagal dibaca.",
      );
    }
  };

  const handleGenerate = async () => {
    if (!isValid || !hasSelectedSection) return;
    setIsProcessing(true);
    try {
      const result = await buildThesisFrontPagesPdf(values, {
        logoBytes: logo?.bytes,
        logoType: logo?.type,
        mergeThesisBuffer: thesisDoc?.buffer,
      });
      setOutput(result);
      toast.success(
        thesisDoc
          ? `${result.frontPageCount} halaman awal digabungkan dengan naskah (total ${result.totalPageCount} hal).`
          : `${result.frontPageCount} halaman awal berhasil dibuat (A4, margin 4-4-3-3 cm).`,
      );
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Gagal membuat PDF cover & lembar pengesahan.",
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const formattedDate = formatTanggalIndonesia(values.defenseDate);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">
            Pembuat Cover & Lembar Pengesahan
          </h1>
          <p className="text-sm text-slate-400">
            Susun halaman sampul, lembar pengesahan, dan surat pernyataan
            keaslian berstandar A4 dengan margin Indonesia 4-4-3-3 cm.
          </p>
        </div>
        <button
          type="button"
          onClick={handleLoadSample}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--c-accent)]/40 bg-[var(--c-accent-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--c-accent-ink)] transition-colors hover:border-[var(--c-accent)]"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>Muat Contoh Data Skripsi</span>
        </button>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
        <section className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <fieldset className="space-y-2.5">
            <legend className="text-xs font-semibold uppercase tracking-wide text-slate-300">
              Halaman yang Disertakan
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {SECTION_TOGGLES.map((item) => {
                const checked = values[item.key];
                return (
                  <label
                    key={item.key}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition-colors ${
                      checked
                        ? "border-[var(--c-accent)]/50 bg-[var(--c-accent-soft)]"
                        : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setField(item.key, e.target.checked);
                        setOutput(null);
                      }}
                      className="mt-0.5 h-4 w-4 accent-[var(--c-accent)]"
                    />
                    <span className="space-y-0.5">
                      <span className="block text-xs font-semibold text-slate-100">
                        {item.label}
                      </span>
                      <span className="block text-[11px] leading-snug text-slate-400">
                        {item.hint}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            {!hasSelectedSection && (
              <p role="alert" className="text-xs text-rose-400">
                Pilih minimal satu halaman yang akan dibuat.
              </p>
            )}
          </fieldset>

          <div className="space-y-3 border-t border-slate-800 pt-4">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
              Identitas Naskah
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Jenis Dokumen">
                {(id, cls) => (
                  <select
                    id={id}
                    value={values.documentType}
                    onChange={(e) => {
                      setField(
                        "documentType",
                        e.target.value as ThesisCoverValues["documentType"],
                      );
                      setOutput(null);
                    }}
                    className={cls}
                  >
                    {THESIS_DOCUMENT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              {text("year", "Tahun", { placeholder: "2026" })}
            </div>

            <Field label="Judul Karya Ilmiah" error={fieldErrors.title}>
              {(id, cls) => (
                <textarea
                  id={id}
                  rows={2}
                  value={values.title}
                  placeholder="Contoh: Analisis Pengaruh Penambahan Abu Terbang terhadap Kuat Tekan Beton..."
                  onChange={(e) => {
                    setField("title", e.target.value);
                    setOutput(null);
                  }}
                  aria-invalid={Boolean(fieldErrors.title)}
                  className={cls}
                />
              )}
            </Field>

            {text("purpose", "Tujuan Pengajuan")}
          </div>

          <fieldset className="space-y-3 border-t border-slate-800 pt-4">
            <legend className="text-xs font-semibold uppercase tracking-wide text-slate-300">
              Mahasiswa & Institusi
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {text("studentName", "Nama Mahasiswa")}
              {text("nim", "NIM")}
              {text("programStudi", "Program Studi")}
              {text("faculty", "Fakultas")}
              {text("university", "Universitas")}
              {text("city", "Kota")}
              <div className="space-y-1">
                {text("defenseDate", "Tanggal Sidang / Pernyataan", {
                  type: "date",
                })}
                {formattedDate && (
                  <p className="text-[11px] text-slate-400">{formattedDate}</p>
                )}
              </div>
            </div>
          </fieldset>

          <fieldset className="space-y-3 border-t border-slate-800 pt-4">
            <legend className="text-xs font-semibold uppercase tracking-wide text-slate-300">
              Pembimbing, Penguji & Kaprodi (Opsional)
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {text("advisor1Name", "Pembimbing I")}
              {text("advisor1Id", "NIDN / NIP Pembimbing I")}
              {text("advisor2Name", "Pembimbing II")}
              {text("advisor2Id", "NIDN / NIP Pembimbing II")}
              {text("examiner1Name", "Penguji I")}
              {text("examiner1Id", "NIDN / NIP Penguji I")}
              {text("examiner2Name", "Penguji II")}
              {text("examiner2Id", "NIDN / NIP Penguji II")}
              {text("headOfProgramName", "Ketua Program Studi")}
              {text("headOfProgramId", "NIDN / NIP Kaprodi")}
            </div>
          </fieldset>

          <div className="space-y-3 border-t border-slate-800 pt-4">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
              Logo Kampus (Opsional)
            </h2>
            <input
              ref={logoInputRef}
              type="file"
              accept="image/png,image/jpeg"
              onChange={(e) => void handleLogoChange(e)}
              className="sr-only"
            />
            {logo ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950 p-3">
                <div className="flex min-w-0 items-center gap-3">
                  <img
                    src={logo.previewUrl}
                    alt="Pratinjau logo kampus"
                    className="h-12 w-12 rounded-lg border border-slate-800 bg-white object-contain p-1"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-100">
                      {logo.name}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {formatFileSizeMb(logo.bytes.byteLength)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLogo(null);
                    setOutput(null);
                  }}
                  aria-label="Hapus logo"
                  className="rounded-lg border border-slate-700 p-2 text-slate-400 hover:border-rose-500/50 hover:text-rose-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-700 bg-slate-950/60 px-4 py-3 text-xs font-medium text-slate-300 transition-colors hover:border-indigo-500 hover:text-slate-100"
              >
                <ImagePlus className="h-4 w-4" />
                <span>Unggah Logo Kampus (PNG / JPG)</span>
              </button>
            )}
          </div>

          <div className="space-y-3 border-t border-slate-800 pt-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                Gabungkan ke Depan Naskah Skripsi (Opsional)
              </h2>
              {thesisDoc && (
                <button
                  type="button"
                  onClick={() => {
                    setThesisDoc(null);
                    setOutput(null);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-400 hover:underline"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Lepas Naskah</span>
                </button>
              )}
            </div>
            {thesisDoc ? (
              <div className="flex items-center gap-3 rounded-xl border border-[var(--c-ok-ink)]/30 bg-[var(--c-ok-bg)] px-4 py-3">
                <FilePlus2 className="h-5 w-5 shrink-0 text-[var(--c-ok-ink)]" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[var(--c-ink)]">
                    {thesisDoc.name}
                  </p>
                  <p className="text-[11px] text-[var(--c-ink-muted)]">
                    {thesisDoc.pageCount} halaman •{" "}
                    {formatFileSizeMb(thesisDoc.buffer.byteLength)} — akan
                    disisipkan tepat setelah halaman awal.
                  </p>
                </div>
              </div>
            ) : (
              <PdfDropzone
                sampleId="skripsi-draft"
                label="Opsional: pilih PDF naskah untuk digabungkan"
                hint="Halaman sampul & pengesahan akan langsung ditempel di bagian depan naskah Anda."
                onFilesSelected={(files) => void handleThesisSelected(files)}
              />
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={!isValid || !hasSelectedSection || isProcessing}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isProcessing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <BookOpenCheck className="h-4 w-4" />
            )}
            <span>
              {thesisDoc
                ? "Buat & Gabungkan dengan Naskah (PDF)"
                : "Buat Cover & Lembar Pengesahan (PDF)"}
            </span>
          </button>
        </section>

        <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
              Pratinjau Tata Letak A4
            </h2>
            <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] text-slate-300">
              Margin 4-4-3-3 cm
            </span>
          </div>

          {values.includeCover ? (
            <div className="mx-auto aspect-[210/297] w-full max-w-[360px] rounded-xl border border-slate-700 bg-white p-6 font-serif text-[#1c1f23] shadow-sm">
              <div
                className={`flex h-full flex-col items-center justify-between text-center ${
                  values.showMarginGuide
                    ? "border border-dashed border-sky-400 p-3"
                    : "p-2"
                }`}
              >
                <div className="flex w-full flex-col items-center gap-3 pt-2">
                  {logo && (
                    <img
                      src={logo.previewUrl}
                      alt="Logo"
                      className="h-14 w-14 object-contain"
                    />
                  )}
                  <p className="text-[10px] font-bold tracking-wider uppercase">
                    {values.documentType}
                  </p>
                  <p className="text-[11px] leading-snug font-bold uppercase">
                    {values.title || "JUDUL KARYA ILMIAH ANDA"}
                  </p>
                  {values.purpose && (
                    <p className="max-w-[230px] text-[9px] leading-relaxed italic text-[#4a525d]">
                      {values.purpose}
                    </p>
                  )}
                </div>

                <div className="space-y-0.5 text-[9.5px]">
                  <p className="text-[9px]">Oleh:</p>
                  <p className="font-bold underline">
                    {values.studentName || "Nama Mahasiswa"}
                  </p>
                  <p className="font-bold">NIM {values.nim || "0000000000"}</p>
                </div>

                <div className="space-y-0.5 pb-1 text-[9.5px] font-bold uppercase">
                  <p>PROGRAM STUDI {values.programStudi || "..."}</p>
                  <p>{values.faculty || "FAKULTAS ..."}</p>
                  <p>{values.university || "UNIVERSITAS ..."}</p>
                  <p>{values.city || "KOTA"}</p>
                  <p>{values.year || "2026"}</p>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/60 p-8 text-center text-xs text-slate-400">
              Halaman Sampul dinonaktifkan. Pratinjau aktif saat opsi Halaman
              Sampul dicentang.
            </div>
          )}

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-300">
            <p className="font-semibold text-slate-100">
              Urutan Halaman Output
            </p>
            <ol className="mt-2 list-decimal space-y-1 pl-4 text-[11px] text-slate-400">
              {values.includeCover && (
                <li>Halaman Sampul ({values.documentType})</li>
              )}
              {values.includeApproval && <li>Lembar Pengesahan</li>}
              {values.includeStatement && (
                <li>Surat Pernyataan Keaslian & Bebas Plagiat (e-Meterai)</li>
              )}
              {thesisDoc && (
                <li className="text-emerald-400">
                  Naskah utama: {thesisDoc.name} ({thesisDoc.pageCount} hal)
                </li>
              )}
            </ol>
          </div>
        </section>
      </div>

      {output && (
        <OutputRelayBar
          outputBytes={output.bytes}
          sourceName={thesisDoc?.name ?? `cover-${values.documentType}.pdf`}
          defaultSuffix={thesisDoc ? "dengan-cover" : "halaman-awal"}
          pageCount={output.totalPageCount}
          currentTool="/cover-skripsi"
        />
      )}
    </div>
  );
}
