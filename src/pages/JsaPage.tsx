import {
  ArrowDown,
  ArrowUp,
  FileText,
  Flame,
  HardHat,
  Loader2,
  Plus,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { useZodForm } from "../hooks/useZodForm";
import {
  APD_OPTIONS,
  clonePresetApd,
  clonePresetSteps,
  computeRiskSummary,
  defaultJsaHeader,
  formatTanggalIndonesia,
  JSA_PERMIT_TYPES,
  JSA_PRESETS,
  JSA_RISK_LEVELS,
  type JsaHeaderValues,
  type JsaPermitType,
  type JsaRiskLevel,
  type JsaStep,
  jsaHeaderSchema,
  jsaStepSchema,
  renderJsaPdf,
} from "../lib/jsa";

const DRAFT_KEY = "pdf-studio-jsa-draft";

const INPUT_CLASS =
  "w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none";

interface StepRow extends JsaStep {
  id: string;
}

interface JsaDraft {
  header: JsaHeaderValues;
  apd: string[];
  steps: StepRow[];
  stepsEdited: boolean;
}

const storedStepSchema = z.object({
  id: z.string().min(1),
  tahapan: z.string(),
  potensiBahaya: z.string(),
  risiko: z.enum(JSA_RISK_LEVELS),
  pengendalian: z.string(),
});

const storedDraftSchema = z.object({
  header: z.object({
    nomorIzin: z.string(),
    jenisIzin: z.enum(JSA_PERMIT_TYPES),
    tanggalPelaksanaan: z.string(),
    jamBerlaku: z.string(),
    namaProyek: z.string(),
    lokasiZona: z.string(),
    kontraktor: z.string(),
    pengawasK3: z.string(),
    pelaksanaLapangan: z.string(),
    penanggungJawabArea: z.string(),
    ringkasanPekerjaan: z.string(),
  }),
  apd: z.array(z.string()),
  steps: z.array(storedStepSchema),
  stepsEdited: z.boolean().optional(),
});

let nextStepId = 1;
function makeStepId(): string {
  nextStepId += 1;
  return `jsa-step-${Date.now()}-${nextStepId}`;
}

function toStepRows(steps: readonly JsaStep[]): StepRow[] {
  return steps.map((step) => ({ ...step, id: makeStepId() }));
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function createDefaultDraft(type: JsaPermitType = "crane"): JsaDraft {
  return {
    header: defaultJsaHeader(todayIso(), type),
    apd: clonePresetApd(type),
    steps: toStepRows(clonePresetSteps(type)),
    stepsEdited: false,
  };
}

function loadDraft(): JsaDraft {
  const fallback = createDefaultDraft("crane");
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return fallback;
    const parsed = storedDraftSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return fallback;
    return {
      header: parsed.data.header,
      apd: parsed.data.apd,
      steps: parsed.data.steps,
      stepsEdited: parsed.data.stepsEdited ?? false,
    };
  } catch {
    return fallback;
  }
}

type HeaderTextKey = Exclude<keyof JsaHeaderValues, "jenisIzin">;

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

const RISK_BADGE_CLASS: Record<JsaRiskLevel, string> = {
  Tinggi: "border-rose-500/40 bg-rose-500/15 text-rose-400",
  Sedang: "border-amber-600/40 bg-amber-500/15 text-amber-600",
  Rendah: "border-emerald-500/40 bg-emerald-500/15 text-emerald-400",
};

function getStepErrors(step: StepRow): Partial<Record<keyof JsaStep, string>> {
  const res = jsaStepSchema.safeParse(step);
  if (res.success) return {};
  const errs: Partial<Record<keyof JsaStep, string>> = {};
  for (const issue of res.error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !(key in errs)) {
      errs[key as keyof JsaStep] = issue.message;
    }
  }
  return errs;
}

export function JsaPage() {
  const { confirm } = useConfirm();
  const [initialDraft] = useState<JsaDraft>(() => loadDraft());
  const { values, fieldErrors, isValid, setField, reset } = useZodForm(
    jsaHeaderSchema,
    initialDraft.header,
  );
  const [apd, setApd] = useState<string[]>(initialDraft.apd);
  const [steps, setSteps] = useState<StepRow[]>(initialDraft.steps);
  const [stepsEdited, setStepsEdited] = useState<boolean>(
    initialDraft.stepsEdited,
  );
  const [isProcessing, setIsProcessing] = useState(false);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);

  useEffect(() => {
    try {
      const payload: JsaDraft = {
        header: values,
        apd,
        steps,
        stepsEdited,
      };
      localStorage.setItem(DRAFT_KEY, JSON.stringify(payload));
    } catch {
      // Storage may be full or restricted; draft persistence is best-effort.
    }
  }, [values, apd, steps, stepsEdited]);

  const stepValidation = useMemo(() => {
    const perRow = steps.map((row) => getStepErrors(row));
    const hasRowError = perRow.some((errs) => Object.keys(errs).length > 0);
    return {
      perRow,
      isValid: steps.length > 0 && !hasRowError,
    };
  }, [steps]);

  const riskSummary = useMemo(() => computeRiskSummary(steps), [steps]);
  const activePreset = JSA_PRESETS[values.jenisIzin];
  const canGenerate = isValid && stepValidation.isValid && !isProcessing;

  const handleSelectPreset = async (type: JsaPermitType) => {
    const targetPreset = JSA_PRESETS[type];
    if (stepsEdited) {
      const ok = await confirm({
        title: `Muat preset ${targetPreset.shortLabel}?`,
        description:
          "Langkah JSA dan daftar APD yang sudah Anda ubah akan diganti dengan bawaan preset ini.",
        confirmLabel: "Muat Preset",
      });
      if (!ok) return;
    }
    setField("jenisIzin", type);
    setApd(clonePresetApd(type));
    setSteps(toStepRows(clonePresetSteps(type)));
    setStepsEdited(false);
    setOutputBytes(null);
    toast.success(`Preset ${targetPreset.shortLabel} dimuat.`);
  };

  const toggleApd = (item: string) => {
    setApd((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item],
    );
    setOutputBytes(null);
  };

  const updateStep = <K extends keyof JsaStep>(
    id: string,
    field: K,
    value: JsaStep[K],
  ) => {
    setSteps((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row)),
    );
    setStepsEdited(true);
    setOutputBytes(null);
  };

  const addStep = () => {
    setSteps((prev) => [
      ...prev,
      {
        id: makeStepId(),
        tahapan: "",
        potensiBahaya: "",
        risiko: "Sedang",
        pengendalian: "",
      },
    ]);
    setStepsEdited(true);
    setOutputBytes(null);
  };

  const moveStep = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= steps.length) return;
    setSteps((prev) => {
      const next = [...prev];
      const current = next[index];
      const swap = next[target];
      if (!current || !swap) return prev;
      next[index] = swap;
      next[target] = current;
      return next;
    });
    setStepsEdited(true);
    setOutputBytes(null);
  };

  const removeStep = (id: string) => {
    setSteps((prev) => prev.filter((row) => row.id !== id));
    setStepsEdited(true);
    setOutputBytes(null);
  };

  const handleGenerate = async () => {
    if (!isValid || !stepValidation.isValid) {
      toast.error("Lengkapi seluruh data izin kerja dan langkah JSA.");
      return;
    }
    setIsProcessing(true);
    try {
      const cleanSteps: JsaStep[] = steps.map(
        ({ tahapan, potensiBahaya, risiko, pengendalian }) => ({
          tahapan,
          potensiBahaya,
          risiko,
          pengendalian,
        }),
      );
      const bytes = await renderJsaPdf({
        header: values,
        apd,
        steps: cleanSteps,
      });
      setOutputBytes(bytes);
      toast.success("PDF JSA & Izin Kerja K3 berhasil dibuat.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal membuat PDF JSA & Izin K3.",
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleClear = async () => {
    const ok = await confirm({
      title: "Bersihkan formulir JSA & Izin K3?",
      description:
        "Seluruh isian, langkah JSA, dan draf tersimpan akan dikembalikan ke awal.",
      confirmLabel: "Bersihkan",
      tone: "danger",
    });
    if (!ok) return;
    const fresh = createDefaultDraft("crane");
    reset(fresh.header);
    setApd(fresh.apd);
    setSteps(fresh.steps);
    setStepsEdited(false);
    setOutputBytes(null);
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      // Ignore storage access failure during reset.
    }
    toast.success("Formulir JSA & Izin K3 dibersihkan.");
  };

  const textField = (
    key: HeaderTextKey,
    label: string,
    placeholder?: string,
    type = "text",
  ) => (
    <Field label={label} error={fieldErrors[key]}>
      {(id, cls) => (
        <input
          id={id}
          type={type}
          value={values[key]}
          placeholder={placeholder}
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

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Pembuat JSA & Izin Kerja K3
        </h1>
        <p className="text-sm text-slate-400">
          Susun Job Safety Analysis (RKK / SMK3 Konstruksi & Precast) beserta
          daftar APD wajib dan lembar persetujuan, lalu ekspor ke PDF A4
          landscape.
        </p>
      </header>

      <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-rose-400" />
            <h2 className="text-xs font-semibold text-slate-300 uppercase">
              Preset Izin Kerja K3
            </h2>
          </div>
          <span className="rounded-full border border-slate-700 bg-slate-950 px-3 py-1 text-xs font-medium text-slate-300">
            {activePreset.label}
          </span>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {JSA_PERMIT_TYPES.map((type) => {
            const preset = JSA_PRESETS[type];
            const active = values.jenisIzin === type;
            return (
              <button
                key={type}
                type="button"
                onClick={() => void handleSelectPreset(type)}
                aria-pressed={active}
                className={`flex flex-col items-start gap-1 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                  active
                    ? "border-indigo-500 bg-indigo-500/15 text-slate-100"
                    : "border-slate-700 bg-slate-950 text-slate-300 hover:border-indigo-500/60 hover:bg-slate-800/70"
                }`}
              >
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  {type === "hotwork" ? (
                    <Flame className="h-3.5 w-3.5 text-rose-400" />
                  ) : (
                    <HardHat className="h-3.5 w-3.5 text-indigo-400" />
                  )}
                  {preset.shortLabel}
                </span>
                <span className="text-[11px] text-slate-400">
                  {preset.defaultSteps.length} langkah &middot;{" "}
                  {preset.defaultApd.length} APD
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <h2 className="text-xs font-semibold text-slate-300 uppercase">
          Data Izin Kerja & Proyek
        </h2>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {textField("nomorIzin", "Nomor Izin", "PTW-K3-001")}
          <div className="space-y-1">
            {textField(
              "tanggalPelaksanaan",
              "Tanggal Pelaksanaan",
              undefined,
              "date",
            )}
            <p className="text-[11px] text-slate-400">
              {formatTanggalIndonesia(values.tanggalPelaksanaan)}
            </p>
          </div>
          {textField("jamBerlaku", "Jam Berlaku", "08:00 - 17:00")}
          {textField(
            "namaProyek",
            "Nama Proyek",
            "Erection Gedung Precast Tahap II",
          )}
          {textField(
            "lokasiZona",
            "Lokasi / Zona Kerja",
            "Zona B - As 4 s/d 8",
          )}
          {textField(
            "kontraktor",
            "Kontraktor / Subkontraktor",
            "PT Karya Beton Nusantara",
          )}
          {textField(
            "pengawasK3",
            "Pengawas K3 (HSE Officer)",
            "Budi Santoso, S.T.",
          )}
          {textField("pelaksanaLapangan", "Pelaksana Lapangan", "Andi Wijaya")}
          {textField(
            "penanggungJawabArea",
            "Penanggung Jawab Area",
            "Ir. Hendra Pratama",
          )}
        </div>

        <Field
          label="Ringkasan Pekerjaan"
          error={fieldErrors.ringkasanPekerjaan}
        >
          {(id, cls) => (
            <textarea
              id={id}
              rows={2}
              value={values.ringkasanPekerjaan}
              placeholder="Contoh: Pengangkatan dan pemasangan 12 panel dinding precast menggunakan mobile crane 50 ton."
              onChange={(e) => {
                setField("ringkasanPekerjaan", e.target.value);
                setOutputBytes(null);
              }}
              aria-invalid={Boolean(fieldErrors.ringkasanPekerjaan)}
              className={cls}
            />
          )}
        </Field>
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-slate-300 uppercase">
            Alat Pelindung Diri (APD) Wajib
          </h2>
          <span className="text-xs text-slate-400">
            {apd.length} / {APD_OPTIONS.length} dipilih
          </span>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {APD_OPTIONS.map((item) => {
            const checked = apd.includes(item);
            return (
              <label
                key={item}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                  checked
                    ? "border-indigo-500/70 bg-indigo-500/15 text-slate-100"
                    : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600"
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleApd(item)}
                  className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
                />
                <span>{item}</span>
              </label>
            );
          })}
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-xs font-semibold text-slate-300 uppercase">
              Tabel Analisis Keselamatan Pekerjaan (JSA)
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 font-medium text-rose-400">
                Tinggi: {riskSummary.tinggi}
              </span>
              <span className="rounded-full border border-amber-600/40 bg-amber-500/15 px-2.5 py-0.5 font-medium text-amber-600">
                Sedang: {riskSummary.sedang}
              </span>
              <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 font-medium text-emerald-400">
                Rendah: {riskSummary.rendah}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={addStep}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-indigo-500/60 hover:bg-indigo-500/15"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Langkah</span>
          </button>
        </div>

        {steps.length === 0 ? (
          <p
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-400"
          >
            Minimal satu langkah JSA wajib tersedia. Klik &ldquo;Tambah
            Langkah&rdquo; atau pilih preset di atas.
          </p>
        ) : (
          <div className="space-y-3">
            {steps.map((step, index) => {
              const rowErrors = stepValidation.perRow[index] ?? {};
              return (
                <div
                  key={step.id}
                  className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/80 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-slate-800 text-xs font-bold text-slate-200">
                        {index + 1}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${RISK_BADGE_CLASS[step.risiko]}`}
                      >
                        Risiko {step.risiko}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveStep(index, -1)}
                        disabled={index === 0}
                        aria-label={`Pindahkan langkah ${index + 1} ke atas`}
                        className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:border-indigo-500/60 disabled:opacity-40"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveStep(index, 1)}
                        disabled={index === steps.length - 1}
                        aria-label={`Pindahkan langkah ${index + 1} ke bawah`}
                        className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:border-indigo-500/60 disabled:opacity-40"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeStep(step.id)}
                        aria-label={`Hapus langkah ${index + 1}`}
                        className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-400 hover:border-rose-500/60 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid gap-3 lg:grid-cols-[1fr_1.1fr_150px_1.3fr]">
                    <div className="space-y-1">
                      <label
                        htmlFor={`${step.id}-tahapan`}
                        className="block text-[11px] font-medium text-slate-400"
                      >
                        Tahapan Pekerjaan
                      </label>
                      <textarea
                        id={`${step.id}-tahapan`}
                        rows={2}
                        value={step.tahapan}
                        placeholder="Uraian tahapan kerja"
                        onChange={(e) =>
                          updateStep(step.id, "tahapan", e.target.value)
                        }
                        aria-invalid={Boolean(rowErrors.tahapan)}
                        className={`${INPUT_CLASS} ${
                          rowErrors.tahapan
                            ? "border-rose-500 focus:border-rose-400"
                            : "border-slate-700 focus:border-indigo-500"
                        }`}
                      />
                      {rowErrors.tahapan && (
                        <p role="alert" className="text-[11px] text-rose-400">
                          {rowErrors.tahapan}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor={`${step.id}-bahaya`}
                        className="block text-[11px] font-medium text-slate-400"
                      >
                        Potensi Bahaya
                      </label>
                      <textarea
                        id={`${step.id}-bahaya`}
                        rows={2}
                        value={step.potensiBahaya}
                        placeholder="Bahaya yang dapat terjadi"
                        onChange={(e) =>
                          updateStep(step.id, "potensiBahaya", e.target.value)
                        }
                        aria-invalid={Boolean(rowErrors.potensiBahaya)}
                        className={`${INPUT_CLASS} ${
                          rowErrors.potensiBahaya
                            ? "border-rose-500 focus:border-rose-400"
                            : "border-slate-700 focus:border-indigo-500"
                        }`}
                      />
                      {rowErrors.potensiBahaya && (
                        <p role="alert" className="text-[11px] text-rose-400">
                          {rowErrors.potensiBahaya}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor={`${step.id}-risiko`}
                        className="block text-[11px] font-medium text-slate-400"
                      >
                        Tingkat Risiko
                      </label>
                      <select
                        id={`${step.id}-risiko`}
                        value={step.risiko}
                        onChange={(e) =>
                          updateStep(
                            step.id,
                            "risiko",
                            e.target.value as JsaRiskLevel,
                          )
                        }
                        className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
                      >
                        {JSA_RISK_LEVELS.map((level) => (
                          <option key={level} value={level}>
                            {level}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor={`${step.id}-pengendalian`}
                        className="block text-[11px] font-medium text-slate-400"
                      >
                        Tindakan Pengendalian
                      </label>
                      <textarea
                        id={`${step.id}-pengendalian`}
                        rows={2}
                        value={step.pengendalian}
                        placeholder="Pengendalian teknis, administratif, atau APD"
                        onChange={(e) =>
                          updateStep(step.id, "pengendalian", e.target.value)
                        }
                        aria-invalid={Boolean(rowErrors.pengendalian)}
                        className={`${INPUT_CLASS} ${
                          rowErrors.pengendalian
                            ? "border-rose-500 focus:border-rose-400"
                            : "border-slate-700 focus:border-indigo-500"
                        }`}
                      />
                      {rowErrors.pengendalian && (
                        <p role="alert" className="text-[11px] text-rose-400">
                          {rowErrors.pengendalian}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-2">
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={!canGenerate}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isProcessing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileText className="h-4 w-4" />
            )}
            <span>Buat PDF JSA & Izin K3</span>
          </button>
          <button
            type="button"
            onClick={() => void handleClear()}
            className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-300 hover:border-rose-500/60 hover:text-rose-300"
          >
            Bersihkan
          </button>
        </div>
      </section>

      {outputBytes && (
        <OutputRelayBar
          outputBytes={outputBytes}
          sourceName="JSA_Izin_K3.pdf"
          defaultSuffix="jsa-k3"
          currentTool="/jsa"
        />
      )}
    </div>
  );
}
