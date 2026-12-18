import {
  Archive,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  KeyRound,
  Loader2,
  Plus,
  Shuffle,
  Sparkles,
  Trash2,
} from "lucide-react";
import { type ReactNode, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { useZodForm } from "../hooks/useZodForm";
import {
  buildExamPackPdfs,
  buildExamZipBundle,
  cloneSampleExamQuestions,
  computeExamSummary,
  DEFAULT_EXAM_CONFIG,
  type ExamConfig,
  type ExamPackPdfResult,
  type ExamQuestion,
  examConfigSchema,
  examQuestionSchema,
  newExamQuestionId,
  OPTION_LETTERS,
  slugifyExamName,
} from "../lib/exam-sheet";

const INPUT_CLASS =
  "w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none";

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

type QuestionErrorKey = "prompt" | "options" | "answerIndex" | "points";

function getQuestionErrors(
  question: ExamQuestion,
): Partial<Record<QuestionErrorKey, string>> {
  const res = examQuestionSchema.safeParse(question);
  if (res.success) return {};
  const errs: Partial<Record<QuestionErrorKey, string>> = {};
  for (const issue of res.error.issues) {
    const key = issue.path[0];
    if (
      (key === "prompt" ||
        key === "options" ||
        key === "answerIndex" ||
        key === "points") &&
      !(key in errs)
    ) {
      errs[key] = issue.message;
    }
  }
  return errs;
}

function downloadBlob(bytes: Uint8Array, filename: string, mimeType: string) {
  const copy = new Uint8Array(bytes).slice().buffer;
  const blob = new Blob([copy], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

type TextConfigKey =
  "institution" | "faculty" | "course" | "examTitle" | "dateText" | "lecturer";

export function ExamSheetPage() {
  const { confirm } = useConfirm();
  const { values, fieldErrors, isValid, setField, reset } = useZodForm(
    examConfigSchema,
    DEFAULT_EXAM_CONFIG,
  );
  const [questions, setQuestions] = useState<ExamQuestion[]>(() =>
    cloneSampleExamQuestions(),
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [pack, setPack] = useState<ExamPackPdfResult | null>(null);

  const paketBId = useId();
  const ljkId = useId();
  const durationId = useId();
  const seedId = useId();

  const summary = useMemo(() => computeExamSummary(questions), [questions]);
  const questionValidation = useMemo(() => {
    const perRow = questions.map((q) => getQuestionErrors(q));
    const hasError = perRow.some((e) => Object.keys(e).length > 0);
    return {
      perRow,
      isValid: questions.length > 0 && !hasError,
    };
  }, [questions]);

  const canGenerate = isValid && questionValidation.isValid && !isGenerating;
  const resetPack = () => setPack(null);

  const handleLoadSample = () => {
    reset(DEFAULT_EXAM_CONFIG);
    setQuestions(cloneSampleExamQuestions());
    resetPack();
    toast.success("Contoh 6 soal ujian (4 PG + 2 Esai) dimuat.");
  };

  const handleClearQuestions = async () => {
    const ok = await confirm({
      title: "Kosongkan seluruh daftar soal?",
      description:
        "Semua soal pilihan ganda dan esai yang telah ditulis akan dihapus dari lembar ujian.",
      confirmLabel: "Kosongkan Soal",
      tone: "danger",
    });
    if (!ok) return;
    setQuestions([]);
    resetPack();
    toast.success("Daftar soal ujian dikosongkan.");
  };

  const handleAddPg = () => {
    setQuestions((prev) => [
      ...prev,
      {
        id: newExamQuestionId("pg"),
        type: "pg",
        prompt: "",
        options: ["", "", "", ""],
        answerIndex: 0,
        essayKey: "",
        points: 10,
      },
    ]);
    resetPack();
  };

  const handleAddEssay = () => {
    setQuestions((prev) => [
      ...prev,
      {
        id: newExamQuestionId("essay"),
        type: "essay",
        prompt: "",
        options: [],
        answerIndex: 0,
        essayKey: "",
        points: 20,
      },
    ]);
    resetPack();
  };

  const updateQuestion = <K extends keyof ExamQuestion>(
    id: string,
    key: K,
    value: ExamQuestion[K],
  ) => {
    setQuestions((prev) =>
      prev.map((q) => (q.id === id ? { ...q, [key]: value } : q)),
    );
    resetPack();
  };

  const updateOption = (id: string, optionIdx: number, text: string) => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== id) return q;
        const nextOptions = [...q.options];
        nextOptions[optionIdx] = text;
        return { ...q, options: nextOptions };
      }),
    );
    resetPack();
  };

  const toggleFifthOption = (id: string) => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== id || q.type !== "pg") return q;
        if (q.options.length >= 5) {
          const trimmed = q.options.slice(0, 4);
          return {
            ...q,
            options: trimmed,
            answerIndex: Math.min(q.answerIndex, 3),
          };
        }
        return {
          ...q,
          options: [...q.options, ""],
        };
      }),
    );
    resetPack();
  };

  const moveQuestion = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= questions.length) return;
    setQuestions((prev) => {
      const next = [...prev];
      const current = next[index];
      const swap = next[target];
      if (!current || !swap) return prev;
      next[index] = swap;
      next[target] = current;
      return next;
    });
    resetPack();
  };

  const removeQuestion = (id: string) => {
    setQuestions((prev) => prev.filter((q) => q.id !== id));
    resetPack();
  };

  const handleGenerate = async () => {
    if (!canGenerate) {
      toast.error("Lengkapi identitas ujian dan seluruh soal terlebih dahulu.");
      return;
    }
    setIsGenerating(true);
    try {
      const result = await buildExamPackPdfs(questions, values);
      setPack(result);
      toast.success(
        result.paketBBytes
          ? "Paket A, Paket B, dan Kunci Jawaban berhasil dibuat."
          : "Paket A dan Kunci Jawaban berhasil dibuat.",
      );
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Gagal membuat PDF lembar ujian & kunci jawaban.",
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const baseFileSlug = useMemo(
    () => slugifyExamName(`${values.examTitle}-${values.course}`),
    [values.examTitle, values.course],
  );

  const handleDownloadPaketB = () => {
    if (!pack?.paketBBytes) return;
    const filename = `${baseFileSlug}-paket-b.pdf`;
    downloadBlob(pack.paketBBytes, filename, "application/pdf");
    toast.success(`Berhasil mengunduh ${filename}`);
  };

  const handleDownloadAnswerKey = () => {
    if (!pack) return;
    const filename = `${baseFileSlug}-kunci-jawaban.pdf`;
    downloadBlob(pack.answerKeyBytes, filename, "application/pdf");
    toast.success(`Berhasil mengunduh ${filename}`);
  };

  const handleDownloadZip = () => {
    if (!pack) return;
    const zipBytes = buildExamZipBundle(pack, baseFileSlug);
    const filename = `${baseFileSlug}-paket-ujian.zip`;
    downloadBlob(zipBytes, filename, "application/zip");
    toast.success(`Berhasil mengunduh arsip ${filename}`);
  };

  const textField = (
    key: TextConfigKey,
    label: string,
    placeholder?: string,
  ) => (
    <Field label={label} error={fieldErrors[key]}>
      {(id, cls) => (
        <input
          id={id}
          type="text"
          value={values[key]}
          placeholder={placeholder}
          onChange={(e) => {
            setField(key, e.target.value as ExamConfig[TextConfigKey]);
            resetPack();
          }}
          aria-invalid={Boolean(fieldErrors[key])}
          className={cls}
        />
      )}
    </Field>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">
            Pembuat Lembar Ujian & Kunci Jawaban
          </h1>
          <p className="text-sm text-slate-400">
            Susun naskah ujian rapi (Paket A & Paket B teracak deterministik),
            lembar LJK bulatan A–E, serta kunci jawaban dan rubrik esai dalam
            satu kali klik.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleLoadSample}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/50 bg-indigo-500/15 px-3.5 py-2 text-xs font-semibold text-indigo-200 transition-colors hover:bg-indigo-500/25"
          >
            <Sparkles className="h-4 w-4 text-indigo-300" />
            <span>Muat Contoh Soal Ujian</span>
          </button>
          <button
            type="button"
            onClick={() => void handleClearQuestions()}
            disabled={questions.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-rose-500/60 hover:text-rose-300 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Kosongkan Soal</span>
          </button>
        </div>
      </header>

      <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex items-center gap-2">
          <ClipboardList className="h-4 w-4 text-indigo-400" />
          <h2 className="text-xs font-semibold text-slate-300 uppercase">
            Kop Ujian & Opsi Paket
          </h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {textField(
            "institution",
            "Institusi / Sekolah / Kampus",
            "UNIVERSITAS TEKNOLOGI NUSANTARA",
          )}
          {textField(
            "faculty",
            "Fakultas / Jurusan (Opsional)",
            "Fakultas Teknik & Ilmu Komputer",
          )}
          {textField(
            "examTitle",
            "Judul Ujian",
            "UJIAN TENGAH SEMESTER (UTS) GANJIL",
          )}
          {textField(
            "course",
            "Mata Kuliah / Mata Pelajaran",
            "Algoritma & Struktur Data (IF2102)",
          )}
          {textField(
            "dateText",
            "Hari / Tanggal Ujian",
            "Senin, 20 Oktober 2026",
          )}
          {textField(
            "lecturer",
            "Dosen / Guru Pengampu",
            "Dr. Rina Kusuma, M.Kom.",
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <label
              htmlFor={durationId}
              className="block text-xs font-medium text-slate-300"
            >
              Durasi Ujian (menit)
            </label>
            <input
              id={durationId}
              type="number"
              min={10}
              max={360}
              step={5}
              value={
                Number.isNaN(values.durationMinutes)
                  ? ""
                  : values.durationMinutes
              }
              onChange={(e) => {
                const raw = e.target.value;
                setField(
                  "durationMinutes",
                  raw === "" ? Number.NaN : Number(raw),
                );
                resetPack();
              }}
              aria-invalid={Boolean(fieldErrors.durationMinutes)}
              className={`${INPUT_CLASS} ${
                fieldErrors.durationMinutes
                  ? "border-rose-500 focus:border-rose-400"
                  : "border-slate-700 focus:border-indigo-500"
              }`}
            />
            {fieldErrors.durationMinutes && (
              <p role="alert" className="text-[11px] text-rose-400">
                {fieldErrors.durationMinutes}
              </p>
            )}
          </div>

          <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <label
              htmlFor={paketBId}
              className="flex items-center gap-2.5 text-xs font-semibold text-slate-200"
            >
              <input
                id={paketBId}
                type="checkbox"
                checked={values.generatePaketB}
                onChange={(e) => {
                  setField("generatePaketB", e.target.checked);
                  resetPack();
                }}
                className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
              />
              <span className="inline-flex items-center gap-1.5">
                <Shuffle className="h-3.5 w-3.5 text-emerald-400" />
                Buat Paket B (Acak Soal & Opsi)
              </span>
            </label>

            {values.generatePaketB && (
              <div className="space-y-1 pt-1">
                <label
                  htmlFor={seedId}
                  className="block text-[11px] font-medium text-slate-400"
                >
                  Seed Acak (1–99999, hasil konsisten untuk seed sama)
                </label>
                <input
                  id={seedId}
                  type="number"
                  min={1}
                  max={99999}
                  step={1}
                  value={
                    Number.isNaN(values.shuffleSeed) ? "" : values.shuffleSeed
                  }
                  onChange={(e) => {
                    const raw = e.target.value;
                    setField(
                      "shuffleSeed",
                      raw === "" ? Number.NaN : Number(raw),
                    );
                    resetPack();
                  }}
                  aria-invalid={Boolean(fieldErrors.shuffleSeed)}
                  className={`${INPUT_CLASS} py-1.5 text-xs ${
                    fieldErrors.shuffleSeed
                      ? "border-rose-500 focus:border-rose-400"
                      : "border-slate-700 focus:border-indigo-500"
                  }`}
                />
                {fieldErrors.shuffleSeed && (
                  <p role="alert" className="text-[11px] text-rose-400">
                    {fieldErrors.shuffleSeed}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-col justify-center rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <label
              htmlFor={ljkId}
              className="flex items-start gap-2.5 text-xs font-semibold text-slate-200"
            >
              <input
                id={ljkId}
                type="checkbox"
                checked={values.includeLjkSheet}
                onChange={(e) => {
                  setField("includeLjkSheet", e.target.checked);
                  resetPack();
                }}
                className="mt-0.5 h-4 w-4 rounded border-slate-600 accent-indigo-500"
              />
              <span>
                Sertakan Lembar Jawaban (LJK)
                <span className="mt-0.5 block text-[11px] font-normal text-slate-400">
                  Menambahkan halaman bulatan A–D/E dan kotak rekap nilai di
                  akhir setiap paket.
                </span>
              </span>
            </label>
          </div>
        </div>

        <Field
          label="Petunjuk Pengerjaan (1 poin per baris)"
          error={fieldErrors.instructions}
        >
          {(id, cls) => (
            <textarea
              id={id}
              rows={3}
              value={values.instructions}
              placeholder="Tuliskan tata tertib dan instruksi pengerjaan ujian..."
              onChange={(e) => {
                setField("instructions", e.target.value);
                resetPack();
              }}
              aria-invalid={Boolean(fieldErrors.instructions)}
              className={cls}
            />
          )}
        </Field>
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-xs font-semibold text-slate-300 uppercase">
              Penyusun Soal Ujian
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-0.5 font-medium text-indigo-200">
                Pilihan Ganda: {summary.pgCount}
              </span>
              <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 font-medium text-emerald-300">
                Esai / Uraian: {summary.essayCount}
              </span>
              <span className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-0.5 font-semibold text-slate-200">
                Total Poin: {summary.totalPoints}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleAddPg}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/50 bg-indigo-500/15 px-3.5 py-2 text-xs font-semibold text-indigo-200 transition-colors hover:bg-indigo-500/25"
            >
              <Plus className="h-4 w-4" />
              <span>Tambah Pilihan Ganda</span>
            </button>
            <button
              type="button"
              onClick={handleAddEssay}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25"
            >
              <Plus className="h-4 w-4" />
              <span>Tambah Esai</span>
            </button>
          </div>
        </div>

        {questions.length === 0 ? (
          <p
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-300"
          >
            Minimal satu soal ujian wajib tersedia. Klik &ldquo;Tambah Pilihan
            Ganda&rdquo;, &ldquo;Tambah Esai&rdquo;, atau &ldquo;Muat Contoh
            Soal Ujian&rdquo;.
          </p>
        ) : (
          <div className="space-y-3">
            {questions.map((q, index) => {
              const errs = questionValidation.perRow[index] ?? {};
              const isPg = q.type === "pg";
              return (
                <div
                  key={q.id}
                  className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/80 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-slate-800 text-xs font-bold text-slate-200">
                        {index + 1}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          isPg
                            ? "border-indigo-500/40 bg-indigo-500/15 text-indigo-200"
                            : "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {isPg ? "Pilihan Ganda" : "Esai / Uraian"}
                      </span>

                      <div className="flex items-center gap-1.5 pl-1">
                        <label
                          htmlFor={`${q.id}-points`}
                          className="text-[11px] text-slate-400"
                        >
                          Poin:
                        </label>
                        <input
                          id={`${q.id}-points`}
                          type="number"
                          min={1}
                          max={100}
                          step={1}
                          value={Number.isNaN(q.points) ? "" : q.points}
                          onChange={(e) => {
                            const raw = e.target.value;
                            updateQuestion(
                              q.id,
                              "points",
                              raw === "" ? Number.NaN : Number(raw),
                            );
                          }}
                          aria-invalid={Boolean(errs.points)}
                          className={`w-16 rounded-lg border bg-slate-900 px-2 py-1 text-xs text-slate-100 focus:outline-none ${
                            errs.points
                              ? "border-rose-500"
                              : "border-slate-700 focus:border-indigo-500"
                          }`}
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveQuestion(index, -1)}
                        disabled={index === 0}
                        aria-label={`Pindahkan soal ${index + 1} ke atas`}
                        className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:border-indigo-500/60 disabled:opacity-40"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveQuestion(index, 1)}
                        disabled={index === questions.length - 1}
                        aria-label={`Pindahkan soal ${index + 1} ke bawah`}
                        className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:border-indigo-500/60 disabled:opacity-40"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeQuestion(q.id)}
                        aria-label={`Hapus soal ${index + 1}`}
                        className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-400 hover:border-rose-500/60 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {errs.points && (
                    <p role="alert" className="text-[11px] text-rose-400">
                      {errs.points}
                    </p>
                  )}

                  <div className="space-y-1">
                    <label
                      htmlFor={`${q.id}-prompt`}
                      className="block text-[11px] font-medium text-slate-400"
                    >
                      Pertanyaan / Soal
                    </label>
                    <textarea
                      id={`${q.id}-prompt`}
                      rows={2}
                      value={q.prompt}
                      placeholder="Tuliskan rumusan pertanyaan ujian..."
                      onChange={(e) =>
                        updateQuestion(q.id, "prompt", e.target.value)
                      }
                      aria-invalid={Boolean(errs.prompt)}
                      className={`${INPUT_CLASS} ${
                        errs.prompt
                          ? "border-rose-500 focus:border-rose-400"
                          : "border-slate-700 focus:border-indigo-500"
                      }`}
                    />
                    {errs.prompt && (
                      <p role="alert" className="text-[11px] text-rose-400">
                        {errs.prompt}
                      </p>
                    )}
                  </div>

                  {isPg ? (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-slate-400">
                          Opsi Jawaban (pilih radio di kiri untuk menentukan
                          kunci benar)
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleFifthOption(q.id)}
                          className="text-[11px] font-medium text-indigo-300 hover:text-indigo-200"
                        >
                          {q.options.length >= 5
                            ? "Hapus Opsi E (4 Opsi)"
                            : "+ Tambah Opsi E (5 Opsi)"}
                        </button>
                      </div>

                      <div className="grid gap-2 sm:grid-cols-2">
                        {q.options.map((opt, optIdx) => {
                          const letter = OPTION_LETTERS[optIdx] ?? "E";
                          const isCorrect = q.answerIndex === optIdx;
                          return (
                            <div
                              key={`${q.id}-opt-${letter}`}
                              className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 transition-colors ${
                                isCorrect
                                  ? "border-emerald-500/60 bg-emerald-500/10"
                                  : "border-slate-800 bg-slate-900/70"
                              }`}
                            >
                              <input
                                type="radio"
                                name={`${q.id}-answer`}
                                checked={isCorrect}
                                onChange={() =>
                                  updateQuestion(q.id, "answerIndex", optIdx)
                                }
                                aria-label={`Jadikan opsi ${letter} sebagai kunci soal ${index + 1}`}
                                className="h-4 w-4 accent-emerald-500"
                              />
                              <span
                                className={`w-5 text-xs font-bold ${
                                  isCorrect
                                    ? "text-emerald-300"
                                    : "text-slate-400"
                                }`}
                              >
                                {letter}.
                              </span>
                              <input
                                type="text"
                                value={opt}
                                placeholder={`Teks pilihan ${letter}`}
                                onChange={(e) =>
                                  updateOption(q.id, optIdx, e.target.value)
                                }
                                className="w-full bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                              />
                            </div>
                          );
                        })}
                      </div>

                      {(errs.options || errs.answerIndex) && (
                        <p role="alert" className="text-[11px] text-rose-400">
                          {errs.options ?? errs.answerIndex}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <label
                        htmlFor={`${q.id}-essayKey`}
                        className="block text-[11px] font-medium text-slate-400"
                      >
                        Pedoman Penilaian / Rubrik Kunci Esai (hanya dicetak di
                        PDF Kunci Jawaban)
                      </label>
                      <textarea
                        id={`${q.id}-essayKey`}
                        rows={2}
                        value={q.essayKey}
                        placeholder="Poin-poin kunci yang harus muncul dalam jawaban mahasiswa..."
                        onChange={(e) =>
                          updateQuestion(q.id, "essayKey", e.target.value)
                        }
                        className={`${INPUT_CLASS} border-slate-700 text-xs focus:border-indigo-500`}
                      />
                    </div>
                  )}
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
                ? "Membuat Paket Ujian..."
                : "Buat Lembar Ujian & Kunci Jawaban"}
            </span>
          </button>

          <span className="text-xs text-slate-400">
            Menghasilkan Paket A
            {values.generatePaketB ? " + Paket B (teracak)" : ""} + Kunci
            Jawaban
            {values.includeLjkSheet ? " + LJK" : ""}.
          </span>
        </div>
      </section>

      {pack && (
        <div className="space-y-4">
          <section className="space-y-3 rounded-2xl border border-emerald-500/30 bg-slate-900/80 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-400">
                <CheckCircle2 className="h-5 w-5" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Unduh Paket Ujian Lengkap
                </h2>
              </div>
              <span className="text-xs text-slate-400">
                Paket A: {pack.paketAPageCount} hal
                {pack.paketBPageCount
                  ? ` · Paket B: ${pack.paketBPageCount} hal`
                  : ""}{" "}
                · Kunci: {pack.answerKeyPageCount} hal
              </span>
            </div>

            <div className="flex flex-wrap gap-2.5">
              {pack.paketBBytes && (
                <button
                  type="button"
                  onClick={handleDownloadPaketB}
                  className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25"
                >
                  <Download className="h-4 w-4" />
                  <span>Unduh Paket B (PDF)</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleDownloadAnswerKey}
                className="inline-flex items-center gap-2 rounded-xl border border-amber-500/50 bg-amber-500/15 px-4 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25"
              >
                <KeyRound className="h-4 w-4" />
                <span>Unduh Kunci Jawaban (PDF)</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadZip}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-600"
              >
                <Archive className="h-4 w-4" />
                <span>Unduh Semua Paket (ZIP)</span>
              </button>
            </div>
          </section>

          <OutputRelayBar
            outputBytes={pack.paketABytes}
            sourceName={`${baseFileSlug}.pdf`}
            defaultSuffix="paket-a"
            pageCount={pack.paketAPageCount}
            currentTool="/lembar-ujian"
          />
        </div>
      )}
    </div>
  );
}
