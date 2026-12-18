import { FileText, Loader2, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { useZodForm } from "../hooks/useZodForm";
import {
  BAST_TYPE_META,
  BAST_TYPES,
  type BastValues,
  bastSchema,
  buildBastDocument,
  defaultBastValues,
  formatTanggalIndonesia,
  renderBastPdf,
} from "../lib/bast";

const DRAFT_KEY = "pdf-studio-bast-draft";

const INPUT_CLASS =
  "w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none";

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function loadDraft(): BastValues {
  const fallback = defaultBastValues(todayIso());
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return fallback;
    const parsed = bastSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : fallback;
  } catch {
    return fallback;
  }
}

type TextKey = {
  [K in keyof BastValues]: BastValues[K] extends string ? K : never;
}[keyof BastValues];
type NumberKey = {
  [K in keyof BastValues]: BastValues[K] extends number ? K : never;
}[keyof BastValues];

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

export function BastPage() {
  const { confirm } = useConfirm();
  const { values, fieldErrors, isValid, setField, reset } = useZodForm(
    bastSchema,
    loadDraft(),
  );
  const [isProcessing, setIsProcessing] = useState(false);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);
  const [newLampiran, setNewLampiran] = useState("");

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(values));
    } catch {
      // storage full or unavailable; the draft is best-effort
    }
  }, [values]);

  const model = buildBastDocument(values);
  const meta = BAST_TYPE_META[values.type];

  const text = (key: TextKey, label: string, type = "text") => (
    <Field label={label} error={fieldErrors[key]}>
      {(id, cls) => (
        <input
          id={id}
          type={type}
          value={values[key]}
          onChange={(e) => {
            setField(key, e.target.value);
            setOutputBytes(null);
          }}
          aria-invalid={Boolean(fieldErrors[key])}
          className={cls}
        />
      )}
    </Field>
  );

  const num = (key: NumberKey, label: string, step = 1) => (
    <Field label={label} error={fieldErrors[key]}>
      {(id, cls) => (
        <input
          id={id}
          type="number"
          step={step}
          min={0}
          value={Number.isNaN(values[key]) ? "" : values[key]}
          onChange={(e) => {
            setField(key, Number(e.target.value));
            setOutputBytes(null);
          }}
          aria-invalid={Boolean(fieldErrors[key])}
          className={cls}
        />
      )}
    </Field>
  );

  const addLampiran = () => {
    const line = newLampiran.trim();
    if (!line) return;
    setField("lampiran", [...values.lampiran, line]);
    setNewLampiran("");
    setOutputBytes(null);
  };

  const removeLampiran = (index: number) => {
    setField(
      "lampiran",
      values.lampiran.filter((_, i) => i !== index),
    );
    setOutputBytes(null);
  };

  const handleGenerate = async () => {
    if (!isValid) return;
    setIsProcessing(true);
    try {
      setOutputBytes(await renderBastPdf(model));
      toast.success(`${meta.label} berhasil dibuat.`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal membuat PDF BAST.",
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleClear = async () => {
    const ok = await confirm({
      title: "Bersihkan formulir BAST?",
      description: "Seluruh isian dan draf tersimpan akan dihapus.",
      confirmLabel: "Bersihkan",
      tone: "danger",
    });
    if (!ok) return;
    reset(defaultBastValues(todayIso()));
    setOutputBytes(null);
    toast.success("Formulir dibersihkan.");
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Pembuat BAST / Berita Acara
        </h1>
        <p className="text-sm text-slate-400">
          Susun berita acara pemeriksaan, serah terima (PHO/FHO), dan opname
          pekerjaan konstruksi, lalu ekspor ke PDF A4.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <Field label="Jenis Dokumen">
            {(id, cls) => (
              <select
                id={id}
                value={values.type}
                onChange={(e) => {
                  setField("type", e.target.value as BastValues["type"]);
                  setOutputBytes(null);
                }}
                className={cls}
              >
                {BAST_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {BAST_TYPE_META[t].label}
                  </option>
                ))}
              </select>
            )}
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            {text("nomor", "Nomor BA")}
            <div className="space-y-1">
              {text("tanggal", "Tanggal", "date")}
              <p className="text-[11px] text-slate-400">
                {formatTanggalIndonesia(values.tanggal)}
              </p>
            </div>
            {text("lokasi", "Lokasi")}
            {text("namaProyek", "Nama Proyek")}
            {text("paket", "Paket Pekerjaan")}
            {text("nomorKontrak", "Nomor Kontrak")}
            {text("tanggalKontrak", "Tanggal Kontrak", "date")}
            {num("nilaiKontrak", "Nilai Kontrak (Rp)")}
            {num("progres", "Progres Fisik (%)", 0.1)}
            {values.type === "pho" &&
              num("masaPemeliharaan", "Masa Pemeliharaan (bulan)")}
          </div>

          <fieldset className="space-y-3 border-t border-slate-800 pt-4">
            <legend className="text-xs font-semibold text-slate-300 uppercase">
              Pihak Pertama
            </legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {text("pihak1Nama", "Nama")}
              {text("pihak1Jabatan", "Jabatan")}
              {text("pihak1Instansi", "Instansi")}
            </div>
          </fieldset>

          <fieldset className="space-y-3 border-t border-slate-800 pt-4">
            <legend className="text-xs font-semibold text-slate-300 uppercase">
              Pihak Kedua
            </legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {text("pihak2Nama", "Nama")}
              {text("pihak2Jabatan", "Jabatan")}
              {text("pihak2Perusahaan", "Perusahaan")}
            </div>
          </fieldset>

          <fieldset className="space-y-3 border-t border-slate-800 pt-4">
            <legend className="text-xs font-semibold text-slate-300 uppercase">
              Pengawas (opsional)
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {text("pengawasNama", "Nama")}
              {text("pengawasPerusahaan", "Perusahaan")}
            </div>
          </fieldset>

          <div className="space-y-2 border-t border-slate-800 pt-4">
            <span className="text-xs font-semibold text-slate-300 uppercase">
              Daftar Lampiran
            </span>
            <ul className="space-y-1.5">
              {values.lampiran.map((line, i) => (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: lines are plain strings without ids
                  key={i}
                  className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-sm text-slate-200"
                >
                  <span className="flex-1">{line}</span>
                  <button
                    type="button"
                    onClick={() => removeLampiran(i)}
                    aria-label={`Hapus lampiran ${i + 1}`}
                    className="text-slate-400 hover:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <input
                type="text"
                value={newLampiran}
                onChange={(e) => setNewLampiran(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addLampiran();
                  }
                }}
                aria-label="Lampiran baru"
                placeholder="Contoh: Gambar As-Built"
                className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
              />
              <button
                type="button"
                onClick={addLampiran}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:border-indigo-500/60 hover:bg-indigo-500/15"
              >
                <Plus className="h-4 w-4" />
                Tambah
              </button>
            </div>
          </div>

          <Field label="Catatan">
            {(id, cls) => (
              <textarea
                id={id}
                rows={3}
                value={values.catatan}
                onChange={(e) => {
                  setField("catatan", e.target.value);
                  setOutputBytes(null);
                }}
                className={cls}
              />
            )}
          </Field>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleGenerate}
              disabled={!isValid || isProcessing}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isProcessing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileText className="h-4 w-4" />
              )}
              <span>Buat PDF BAST</span>
            </button>
            <button
              type="button"
              onClick={handleClear}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-300 hover:border-rose-500/60 hover:text-rose-300"
            >
              Bersihkan
            </button>
          </div>
        </section>

        <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <h2 className="text-xs font-semibold text-slate-300 uppercase">
            Pratinjau
          </h2>
          <article className="space-y-3 rounded-xl border border-slate-700 bg-white p-6 font-serif text-[12px] leading-relaxed text-slate-800 shadow-inner">
            <div className="text-center">
              <h3 className="text-sm font-bold">{model.title}</h3>
              <p>{model.nomorLine}</p>
            </div>
            <p>{model.opening}</p>
            <ol className="list-decimal space-y-1 pl-5">
              {model.parties.map((p) => (
                <li key={p.label}>
                  {p.nama}, {p.jabatan} pada {p.organisasi}, selanjutnya disebut{" "}
                  {p.label}.
                </li>
              ))}
            </ol>
            {model.paragraphs.map((p) => (
              <p key={p}>{p}</p>
            ))}
            <ol className="list-decimal space-y-1 pl-5">
              {model.clauses.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ol>
            {model.lampiran.length > 0 && (
              <div>
                <p className="font-bold">Daftar lampiran:</p>
                <ol className="list-decimal pl-5">
                  {model.lampiran.map((l, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: duplicate lines are allowed
                    <li key={i}>{l}</li>
                  ))}
                </ol>
              </div>
            )}
            {model.catatan && (
              <p>
                <span className="font-bold">Catatan:</span> {model.catatan}
              </p>
            )}
            <p>{model.closing}</p>
          </article>
        </section>
      </div>

      {outputBytes && (
        <OutputRelayBar
          outputBytes={outputBytes}
          sourceName="BAST.pdf"
          defaultSuffix={meta.suffix}
          currentTool="/bast"
        />
      )}
    </div>
  );
}
