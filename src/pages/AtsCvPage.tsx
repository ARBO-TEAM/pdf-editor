import {
  Download,
  FileText,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from "lucide-react";
import { type ReactNode, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { useZodForm } from "../hooks/useZodForm";
import {
  type AtsCvData,
  type AtsCvProfile,
  atsCvProfileSchema,
  buildAtsCvPdf,
  countCvWords,
  CV_ACCENT_THEMES,
  CV_FONT_SIZES,
  CV_LANGUAGES,
  CV_THEME_META,
  type CvAccentTheme,
  type CvEducationItem,
  type CvExperienceItem,
  type CvFontSize,
  type CvLanguage,
  type CvProjectItem,
  EMPTY_ATS_CV_DATA,
  estimateCvPages,
  SAMPLE_ATS_CV_DATA,
} from "../lib/ats-cv";

const INPUT_CLASS =
  "w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none";

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function cloneCvData(data: AtsCvData): AtsCvData {
  return {
    profile: { ...data.profile },
    experience: data.experience.map((e) => ({ ...e, bullets: [...e.bullets] })),
    education: data.education.map((ed) => ({ ...ed })),
    projects: data.projects.map((p) => ({ ...p })),
    skills: [...data.skills],
    certifications: [...data.certifications],
  };
}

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

export function AtsCvPage() {
  const { confirm } = useConfirm();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const initialSample = useMemo(() => cloneCvData(SAMPLE_ATS_CV_DATA), []);
  const {
    values: profile,
    fieldErrors,
    isValid,
    setField,
    reset,
  } = useZodForm(atsCvProfileSchema, initialSample.profile);
  const [experience, setExperience] = useState<CvExperienceItem[]>(
    initialSample.experience,
  );
  const [education, setEducation] = useState<CvEducationItem[]>(
    initialSample.education,
  );
  const [projects, setProjects] = useState<CvProjectItem[]>(
    initialSample.projects,
  );
  const [skillsText, setSkillsText] = useState(initialSample.skills.join("\n"));
  const [certsText, setCertsText] = useState(
    initialSample.certifications.join("\n"),
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [output, setOutput] = useState<{
    bytes: Uint8Array;
    pageCount: number;
    sourceName: string;
  } | null>(null);

  const currentData: AtsCvData = useMemo(
    () => ({
      profile,
      experience,
      education,
      projects,
      skills: skillsText
        .split(/\r?\n|,/)
        .map((s) => s.trim())
        .filter(Boolean),
      certifications: certsText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
    }),
    [profile, experience, education, projects, skillsText, certsText],
  );

  const wordCount = useMemo(() => countCvWords(currentData), [currentData]);
  const estPages = useMemo(() => estimateCvPages(currentData), [currentData]);

  const setProfileField = <K extends keyof AtsCvProfile>(
    key: K,
    val: AtsCvProfile[K],
  ) => {
    setField(key, val);
    setOutput(null);
  };

  const applyData = (next: AtsCvData) => {
    const cloned = cloneCvData(next);
    reset(cloned.profile);
    setExperience(cloned.experience);
    setEducation(cloned.education);
    setProjects(cloned.projects);
    setSkillsText(cloned.skills.join("\n"));
    setCertsText(cloned.certifications.join("\n"));
    setOutput(null);
  };

  const handleLoadSample = () => {
    applyData(SAMPLE_ATS_CV_DATA);
    toast.success("Contoh CV ATS berhasil dimuat.");
  };

  const handleClear = async () => {
    const ok = await confirm({
      title: "Kosongkan formulir CV?",
      description:
        "Seluruh isian profil, pengalaman, pendidikan, proyek, keahlian, dan sertifikasi akan dihapus.",
      confirmLabel: "Kosongkan",
      cancelLabel: "Batal",
      tone: "danger",
    });
    if (!ok) return;
    applyData(EMPTY_ATS_CV_DATA);
    toast.info("Formulir CV dikosongkan.");
  };

  const handleSaveJson = () => {
    const json = JSON.stringify(currentData, null, 2);
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const slug = (profile.fullName || "cv-ats")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${slug || "cv-ats"}-draft.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success("Draft CV JSON berhasil diunduh.");
  };

  const handleLoadJsonFile = async (file: File) => {
    try {
      const text = await file.text();
      const raw = JSON.parse(text) as Partial<AtsCvData>;
      const parsedProfile = atsCvProfileSchema.safeParse(raw.profile);
      if (!parsedProfile.success) {
        toast.error("Format profil dalam JSON tidak valid.");
        return;
      }
      applyData({
        profile: parsedProfile.data,
        experience: Array.isArray(raw.experience) ? raw.experience : [],
        education: Array.isArray(raw.education) ? raw.education : [],
        projects: Array.isArray(raw.projects) ? raw.projects : [],
        skills: Array.isArray(raw.skills)
          ? raw.skills.filter((s): s is string => typeof s === "string")
          : [],
        certifications: Array.isArray(raw.certifications)
          ? raw.certifications.filter((s): s is string => typeof s === "string")
          : [],
      });
      toast.success(`Draft dimuat dari ${file.name}.`);
    } catch {
      toast.error("Gagal membaca file JSON.");
    }
  };

  const handleGeneratePdf = async () => {
    if (!isValid) {
      toast.error("Lengkapi nama lengkap dan periksa format email.");
      return;
    }
    setIsGenerating(true);
    try {
      const result = await buildAtsCvPdf(currentData);
      const slug = profile.fullName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      setOutput({
        bytes: result.bytes,
        pageCount: result.pageCount,
        sourceName: `${slug || "cv"}.pdf`,
      });
      toast.success(
        `CV ATS PDF siap diunduh (${result.pageCount} halaman, ${result.wordCount} kata).`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal membuat CV PDF.");
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">
            Pembuat CV ATS-Friendly
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            CV satu kolom berbasis vektor murni agar mudah dibaca sistem ATS dan
            tetap rapi saat dicetak ke PDF A4.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleLoadSample}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-indigo-500 hover:bg-indigo-950"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Muat Contoh CV</span>
          </button>
          <button
            type="button"
            onClick={handleSaveJson}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-indigo-500 hover:bg-indigo-950"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Simpan Draft JSON</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-indigo-500 hover:bg-indigo-950"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Muat Draft JSON</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                void handleLoadJsonFile(file);
              }
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => void handleClear()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-rose-400 hover:border-rose-500"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Kosongkan</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-xs text-slate-300">
        <span className="rounded-full bg-indigo-950 px-2.5 py-1 font-semibold text-indigo-300">
          {wordCount} kata
        </span>
        <span className="rounded-full bg-slate-800 px-2.5 py-1 font-semibold text-slate-200">
          Estimasi {estPages} halaman A4
        </span>
        <span className="rounded-full bg-slate-800 px-2.5 py-1 text-slate-300">
          {profile.language === "id" ? "Bahasa Indonesia" : "English"}
        </span>
        <div className="ml-auto">
          <button
            type="button"
            onClick={handleGeneratePdf}
            disabled={isGenerating}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isGenerating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileText className="h-4 w-4" />
            )}
            <span>{isGenerating ? "Membuat PDF..." : "Buat CV PDF"}</span>
          </button>
        </div>
      </div>

      <section className="space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5">
        <h2 className="text-sm font-semibold text-slate-100">
          Tema &amp; Bahasa
        </h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-300">
              Warna Aksen
            </span>
            <div className="flex flex-wrap gap-2">
              {CV_ACCENT_THEMES.map((theme: CvAccentTheme) => (
                <button
                  key={theme}
                  type="button"
                  onClick={() => setProfileField("accentTheme", theme)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium ${
                    profile.accentTheme === theme
                      ? "border-indigo-500 bg-indigo-950 text-indigo-300"
                      : "border-slate-700 bg-slate-950 text-slate-300 hover:border-indigo-500"
                  }`}
                >
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: CV_THEME_META[theme].swatch }}
                  />
                  <span>{CV_THEME_META[theme].label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-300">
              Ukuran Huruf
            </span>
            <div className="flex gap-2">
              {CV_FONT_SIZES.map((size: CvFontSize) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => setProfileField("fontSize", size)}
                  className={`flex-1 rounded-xl border px-2 py-1.5 text-xs font-semibold ${
                    profile.fontSize === size
                      ? "border-indigo-500 bg-indigo-500 text-white"
                      : "border-slate-700 bg-slate-950 text-slate-300 hover:border-indigo-500"
                  }`}
                >
                  {size}pt
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-300">
              Bahasa Heading
            </span>
            <div className="flex gap-2">
              {CV_LANGUAGES.map((lang: CvLanguage) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setProfileField("language", lang)}
                  className={`flex-1 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                    profile.language === lang
                      ? "border-indigo-500 bg-indigo-500 text-white"
                      : "border-slate-700 bg-slate-950 text-slate-300 hover:border-indigo-500"
                  }`}
                >
                  {lang === "id" ? "Indonesia" : "English"}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5">
        <h2 className="text-sm font-semibold text-slate-100">
          Profil &amp; Kontak
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nama Lengkap" error={fieldErrors.fullName}>
            {(id, cls) => (
              <input
                id={id}
                type="text"
                value={profile.fullName}
                onChange={(e) => setProfileField("fullName", e.target.value)}
                className={cls}
              />
            )}
          </Field>
          <Field label="Headline / Posisi" error={fieldErrors.headline}>
            {(id, cls) => (
              <input
                id={id}
                type="text"
                value={profile.headline}
                onChange={(e) => setProfileField("headline", e.target.value)}
                className={cls}
              />
            )}
          </Field>
          <Field label="Email" error={fieldErrors.email}>
            {(id, cls) => (
              <input
                id={id}
                type="email"
                value={profile.email}
                onChange={(e) => setProfileField("email", e.target.value)}
                className={cls}
              />
            )}
          </Field>
          <Field label="No. Telepon" error={fieldErrors.phone}>
            {(id, cls) => (
              <input
                id={id}
                type="text"
                value={profile.phone}
                onChange={(e) => setProfileField("phone", e.target.value)}
                className={cls}
              />
            )}
          </Field>
          <Field label="Kota / Lokasi" error={fieldErrors.location}>
            {(id, cls) => (
              <input
                id={id}
                type="text"
                value={profile.location}
                onChange={(e) => setProfileField("location", e.target.value)}
                className={cls}
              />
            )}
          </Field>
          <Field label="LinkedIn URL" error={fieldErrors.linkedinUrl}>
            {(id, cls) => (
              <input
                id={id}
                type="text"
                value={profile.linkedinUrl}
                onChange={(e) => setProfileField("linkedinUrl", e.target.value)}
                className={cls}
              />
            )}
          </Field>
        </div>
        <Field label="Portfolio / GitHub URL" error={fieldErrors.portfolioUrl}>
          {(id, cls) => (
            <input
              id={id}
              type="text"
              value={profile.portfolioUrl}
              onChange={(e) => setProfileField("portfolioUrl", e.target.value)}
              className={cls}
            />
          )}
        </Field>
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-700 bg-slate-900 p-5">
        <h2 className="text-sm font-semibold text-slate-100">Ringkasan</h2>
        <Field
          label="Profil singkat profesional (2-4 kalimat)"
          error={fieldErrors.summary}
        >
          {(id, cls) => (
            <textarea
              id={id}
              rows={3}
              value={profile.summary}
              onChange={(e) => setProfileField("summary", e.target.value)}
              className={cls}
            />
          )}
        </Field>
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">
            Pengalaman ({experience.length})
          </h2>
          <button
            type="button"
            onClick={() => {
              setExperience((prev) => [
                ...prev,
                {
                  id: uid("exp"),
                  role: "",
                  company: "",
                  location: "",
                  period: "",
                  bullets: [""],
                },
              ]);
              setOutput(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-indigo-500"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tambah Pengalaman</span>
          </button>
        </div>

        <div className="space-y-4">
          {experience.map((item, idx) => (
            <div
              key={item.id}
              className="space-y-3 rounded-xl border border-slate-700/80 bg-slate-950/60 p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-400">
                  Pengalaman #{idx + 1}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setExperience((prev) =>
                      prev.filter((e) => e.id !== item.id),
                    );
                    setOutput(null);
                  }}
                  aria-label={`Hapus pengalaman ${idx + 1}`}
                  className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:border-rose-500 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  placeholder="Jabatan / Role"
                  value={item.role}
                  onChange={(e) => {
                    setExperience((prev) =>
                      prev.map((x) =>
                        x.id === item.id ? { ...x, role: e.target.value } : x,
                      ),
                    );
                    setOutput(null);
                  }}
                  className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
                />
                <input
                  type="text"
                  placeholder="Periode (cth: Jan 2024 - Sekarang)"
                  value={item.period}
                  onChange={(e) => {
                    setExperience((prev) =>
                      prev.map((x) =>
                        x.id === item.id ? { ...x, period: e.target.value } : x,
                      ),
                    );
                    setOutput(null);
                  }}
                  className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
                />
                <input
                  type="text"
                  placeholder="Perusahaan / Organisasi"
                  value={item.company}
                  onChange={(e) => {
                    setExperience((prev) =>
                      prev.map((x) =>
                        x.id === item.id
                          ? { ...x, company: e.target.value }
                          : x,
                      ),
                    );
                    setOutput(null);
                  }}
                  className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
                />
                <input
                  type="text"
                  placeholder="Lokasi"
                  value={item.location}
                  onChange={(e) => {
                    setExperience((prev) =>
                      prev.map((x) =>
                        x.id === item.id
                          ? { ...x, location: e.target.value }
                          : x,
                      ),
                    );
                    setOutput(null);
                  }}
                  className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
                />
              </div>
              <textarea
                rows={3}
                placeholder="Poin pencapaian (satu poin per baris)"
                value={item.bullets.join("\n")}
                onChange={(e) => {
                  const bullets = e.target.value.split(/\r?\n/);
                  setExperience((prev) =>
                    prev.map((x) => (x.id === item.id ? { ...x, bullets } : x)),
                  );
                  setOutput(null);
                }}
                className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
              />
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">
            Pendidikan ({education.length})
          </h2>
          <button
            type="button"
            onClick={() => {
              setEducation((prev) => [
                ...prev,
                {
                  id: uid("edu"),
                  degree: "",
                  institution: "",
                  period: "",
                  gpa: "",
                  details: "",
                },
              ]);
              setOutput(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-indigo-500"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tambah Pendidikan</span>
          </button>
        </div>

        <div className="space-y-3">
          {education.map((ed, idx) => (
            <div
              key={ed.id}
              className="space-y-3 rounded-xl border border-slate-700/80 bg-slate-950/60 p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-400">
                  Pendidikan #{idx + 1}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEducation((prev) => prev.filter((x) => x.id !== ed.id));
                    setOutput(null);
                  }}
                  aria-label={`Hapus pendidikan ${idx + 1}`}
                  className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:border-rose-500 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  placeholder="Gelar / Jurusan"
                  value={ed.degree}
                  onChange={(e) => {
                    setEducation((prev) =>
                      prev.map((x) =>
                        x.id === ed.id ? { ...x, degree: e.target.value } : x,
                      ),
                    );
                    setOutput(null);
                  }}
                  className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
                />
                <input
                  type="text"
                  placeholder="Periode (cth: 2020 - 2024)"
                  value={ed.period}
                  onChange={(e) => {
                    setEducation((prev) =>
                      prev.map((x) =>
                        x.id === ed.id ? { ...x, period: e.target.value } : x,
                      ),
                    );
                    setOutput(null);
                  }}
                  className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
                />
                <input
                  type="text"
                  placeholder="Universitas / Institusi"
                  value={ed.institution}
                  onChange={(e) => {
                    setEducation((prev) =>
                      prev.map((x) =>
                        x.id === ed.id
                          ? { ...x, institution: e.target.value }
                          : x,
                      ),
                    );
                    setOutput(null);
                  }}
                  className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
                />
                <input
                  type="text"
                  placeholder="IPK / GPA (opsional)"
                  value={ed.gpa}
                  onChange={(e) => {
                    setEducation((prev) =>
                      prev.map((x) =>
                        x.id === ed.id ? { ...x, gpa: e.target.value } : x,
                      ),
                    );
                    setOutput(null);
                  }}
                  className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
                />
              </div>
              <textarea
                rows={2}
                placeholder="Skripsi, penghargaan, atau aktivitas relevan"
                value={ed.details}
                onChange={(e) => {
                  setEducation((prev) =>
                    prev.map((x) =>
                      x.id === ed.id ? { ...x, details: e.target.value } : x,
                    ),
                  );
                  setOutput(null);
                }}
                className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
              />
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">
            Proyek ({projects.length})
          </h2>
          <button
            type="button"
            onClick={() => {
              setProjects((prev) => [
                ...prev,
                {
                  id: uid("prj"),
                  name: "",
                  techStack: "",
                  period: "",
                  description: "",
                },
              ]);
              setOutput(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-indigo-500"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tambah Proyek</span>
          </button>
        </div>

        <div className="space-y-3">
          {projects.map((prj, idx) => (
            <div
              key={prj.id}
              className="space-y-3 rounded-xl border border-slate-700/80 bg-slate-950/60 p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-400">
                  Proyek #{idx + 1}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setProjects((prev) => prev.filter((x) => x.id !== prj.id));
                    setOutput(null);
                  }}
                  aria-label={`Hapus proyek ${idx + 1}`}
                  className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:border-rose-500 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <input
                  type="text"
                  placeholder="Nama Proyek"
                  value={prj.name}
                  onChange={(e) => {
                    setProjects((prev) =>
                      prev.map((x) =>
                        x.id === prj.id ? { ...x, name: e.target.value } : x,
                      ),
                    );
                    setOutput(null);
                  }}
                  className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500 sm:col-span-2`}
                />
                <input
                  type="text"
                  placeholder="Tahun / Periode"
                  value={prj.period}
                  onChange={(e) => {
                    setProjects((prev) =>
                      prev.map((x) =>
                        x.id === prj.id ? { ...x, period: e.target.value } : x,
                      ),
                    );
                    setOutput(null);
                  }}
                  className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
                />
              </div>
              <input
                type="text"
                placeholder="Tech stack / Tools"
                value={prj.techStack}
                onChange={(e) => {
                  setProjects((prev) =>
                    prev.map((x) =>
                      x.id === prj.id ? { ...x, techStack: e.target.value } : x,
                    ),
                  );
                  setOutput(null);
                }}
                className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
              />
              <textarea
                rows={2}
                placeholder="Deskripsi singkat & hasil proyek"
                value={prj.description}
                onChange={(e) => {
                  setProjects((prev) =>
                    prev.map((x) =>
                      x.id === prj.id
                        ? { ...x, description: e.target.value }
                        : x,
                    ),
                  );
                  setOutput(null);
                }}
                className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
              />
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-5 md:grid-cols-2">
        <div className="space-y-2 rounded-2xl border border-slate-700 bg-slate-900 p-5">
          <h2 className="text-sm font-semibold text-slate-100">Keahlian</h2>
          <p className="text-xs text-slate-400">
            Pisahkan dengan baris baru atau koma.
          </p>
          <textarea
            rows={6}
            aria-label="Daftar keahlian"
            value={skillsText}
            onChange={(e) => {
              setSkillsText(e.target.value);
              setOutput(null);
            }}
            className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
          />
        </div>
        <div className="space-y-2 rounded-2xl border border-slate-700 bg-slate-900 p-5">
          <h2 className="text-sm font-semibold text-slate-100">Sertifikasi</h2>
          <p className="text-xs text-slate-400">Satu sertifikasi per baris.</p>
          <textarea
            rows={6}
            aria-label="Daftar sertifikasi"
            value={certsText}
            onChange={(e) => {
              setCertsText(e.target.value);
              setOutput(null);
            }}
            className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
          />
        </div>
      </section>

      {output && (
        <OutputRelayBar
          outputBytes={output.bytes}
          sourceName={output.sourceName}
          defaultSuffix="cv-ats"
          pageCount={output.pageCount}
          currentTool="/cv-ats"
        />
      )}
    </div>
  );
}
