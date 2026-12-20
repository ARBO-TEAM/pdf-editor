import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSearch,
  Loader2,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { PDFDocument } from "pdf-lib";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import { useActiveDocument } from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import { formatFileSizeMb } from "../lib/indonesian-standards";
import { extractPageText, loadPdfDocument } from "../lib/pdf-worker";
import {
  buildThesisAuditCsv,
  buildThesisAuditPdf,
  DEFAULT_THESIS_AUDIT_CONFIG,
  evaluateThesisAudit,
  type ThesisAuditInput,
  type ThesisCheckStatus,
  thesisAuditConfigSchema,
} from "../lib/thesis-audit";

const SIZE_LIMIT_PILLS = [2, 5, 10, 20] as const;

async function analyzeThesisFile(
  filename: string,
  buffer: ArrayBuffer,
): Promise<ThesisAuditInput> {
  const base: ThesisAuditInput = {
    filename,
    fileSizeBytes: buffer.byteLength,
    encrypted: false,
    pageSizesPt: [],
    pageTexts: [],
    metadata: {},
  };

  let pageSizesPt: Array<{ width: number; height: number }>;
  let metadata: ThesisAuditInput["metadata"];

  try {
    const pdf = await PDFDocument.load(buffer.slice(0));
    pageSizesPt = pdf.getPages().map((p) => p.getSize());
    metadata = {
      title: pdf.getTitle(),
      author: pdf.getAuthor(),
      subject: pdf.getSubject(),
      creator: pdf.getCreator(),
      producer: pdf.getProducer(),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/encrypt/i.test(msg)) {
      return { ...base, encrypted: true };
    }
    throw err;
  }

  const pageTexts: string[] = [];
  const proxy = await loadPdfDocument(buffer);
  try {
    for (let pageNum = 1; pageNum <= proxy.numPages; pageNum++) {
      pageTexts.push(await extractPageText(proxy, pageNum));
    }
  } finally {
    await proxy.cleanup();
  }

  return {
    ...base,
    pageSizesPt,
    pageTexts,
    metadata,
  };
}

function StatusIcon({ status }: { status: ThesisCheckStatus }) {
  if (status === "pass") {
    return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />;
  }
  if (status === "warn") {
    return <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />;
  }
  return <XCircle className="h-4 w-4 shrink-0 text-rose-400" />;
}

function statusPillClass(status: ThesisCheckStatus): string {
  if (status === "pass") {
    return "bg-[var(--c-ok-bg)] text-[var(--c-ok-ink)]";
  }
  if (status === "warn") {
    return "bg-amber-500/15 text-amber-600 dark:text-amber-400";
  }
  return "bg-[var(--c-err-bg)] text-[var(--c-err-ink)]";
}

function statusLabel(status: ThesisCheckStatus): string {
  if (status === "pass") return "Lolos";
  if (status === "warn") return "Peringatan";
  return "Gagal";
}

export function ThesisAuditPage() {
  useActiveDocument();
  const minWordsId = useId();
  const { values, fieldErrors, setField } = useZodForm(
    thesisAuditConfigSchema,
    DEFAULT_THESIS_AUDIT_CONFIG,
  );
  const [auditInput, setAuditInput] = useState<ThesisAuditInput | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isBuildingPdf, setIsBuildingPdf] = useState(false);
  const [reportPdf, setReportPdf] = useState<{
    bytes: Uint8Array;
    pageCount: number;
  } | null>(null);

  const safeConfig = useMemo(() => {
    const parsed = thesisAuditConfigSchema.safeParse(values);
    return parsed.success ? parsed.data : DEFAULT_THESIS_AUDIT_CONFIG;
  }, [values]);

  const report = useMemo(
    () => (auditInput ? evaluateThesisAudit(auditInput, safeConfig) : null),
    [auditInput, safeConfig],
  );

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setIsAnalyzing(true);
    setReportPdf(null);
    try {
      const buffer = await file.arrayBuffer();
      const input = await analyzeThesisFile(file.name, buffer);
      setAuditInput(input);
      const evaluated = evaluateThesisAudit(input, safeConfig);
      if (evaluated.readyForUpload) {
        toast.success(`Audit "${file.name}" selesai: siap unggah.`);
      } else {
        toast.warning(`Audit "${file.name}" selesai: perlu perbaikan.`);
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Gagal menganalisis file PDF skripsi.",
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleExportCsv = () => {
    if (!report) return;
    const csv = buildThesisAuditCsv(report);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${report.filename.replace(/\.pdf$/i, "")}-audit-turnitin.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success("Laporan CSV berhasil diunduh.");
  };

  const handleBuildPdf = async () => {
    if (!report) return;
    setIsBuildingPdf(true);
    try {
      const built = await buildThesisAuditPdf(report);
      setReportPdf(built);
      toast.success("Laporan audit PDF berhasil dibuat.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal membuat laporan audit PDF.",
      );
    } finally {
      setIsBuildingPdf(false);
    }
  };

  const warningCount = report
    ? report.checks.filter((c) => c.status === "warn").length
    : 0;
  const failCount = report
    ? report.checks.filter((c) => c.status === "fail").length
    : 0;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Audit Kesiapan Skripsi & Turnitin
        </h1>
        <p className="text-sm text-slate-400">
          Periksa ukuran file portal kampus, enkripsi, konsistensi kertas A4,
          halaman kosong, kepadatan teks (scan tanpa OCR), dan metadata tersisa.
        </p>
      </header>

      <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-300">
              Batas Ukuran Portal / Turnitin
            </p>
            <div className="flex flex-wrap gap-2">
              {SIZE_LIMIT_PILLS.map((limit) => {
                const active = values.maxFileSizeMb === limit;
                return (
                  <button
                    key={limit}
                    type="button"
                    onClick={() => {
                      setField("maxFileSizeMb", limit);
                      setReportPdf(null);
                    }}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? "border-indigo-500 bg-indigo-500 text-white"
                        : "border-slate-700 bg-slate-950 text-slate-300 hover:border-indigo-500/60"
                    }`}
                  >
                    {limit} MB
                  </button>
                );
              })}
            </div>
          </div>

          <div className="w-full space-y-1 sm:w-52">
            <label
              htmlFor={minWordsId}
              className="block text-xs font-semibold text-slate-300"
            >
              Minimal Kata per Halaman
            </label>
            <input
              id={minWordsId}
              type="number"
              min={1}
              max={500}
              value={
                Number.isNaN(values.minWordsPerPage)
                  ? ""
                  : values.minWordsPerPage
              }
              onChange={(e) => {
                setField("minWordsPerPage", Number(e.target.value));
                setReportPdf(null);
              }}
              aria-invalid={Boolean(fieldErrors.minWordsPerPage)}
              className={`w-full rounded-xl border bg-slate-950 px-3 py-1.5 text-sm text-slate-100 focus:outline-none ${
                fieldErrors.minWordsPerPage
                  ? "border-rose-500"
                  : "border-slate-700 focus:border-indigo-500"
              }`}
            />
            {fieldErrors.minWordsPerPage && (
              <p role="alert" className="text-[11px] text-rose-400">
                {fieldErrors.minWordsPerPage}
              </p>
            )}
          </div>
        </div>

        <PdfDropzone
          sampleId="skripsi-draft"
          label="Pilih atau seret file PDF skripsi untuk diaudit"
          hint="Seluruh pemeriksaan teks, ukuran halaman, dan metadata berjalan 100% lokal di browser."
          onFilesSelected={(files) => void handleFilesSelected(files)}
        />

        {isAnalyzing && (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-800 bg-slate-950 py-4 text-xs text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
            <span>Memindai struktur halaman, teks, dan metadata PDF...</span>
          </div>
        )}
      </section>

      {report && (
        <div className="space-y-5">
          <div
            className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-5 ${
              report.readyForUpload
                ? "border-[var(--c-ok-ink)]/35 bg-[var(--c-ok-bg)]"
                : "border-[var(--c-err-ink)]/35 bg-[var(--c-err-bg)]"
            }`}
          >
            <div className="flex items-start gap-3">
              {report.readyForUpload ? (
                <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[var(--c-ok-ink)]" />
              ) : (
                <XCircle className="mt-0.5 h-6 w-6 shrink-0 text-[var(--c-err-ink)]" />
              )}
              <div>
                <h2 className="text-base font-bold text-[var(--c-ink)]">
                  {report.readyForUpload ? "Siap Unggah" : "Perlu Perbaikan"}
                </h2>
                <p className="text-xs text-[var(--c-ink-muted)]">
                  {report.filename} •{" "}
                  {failCount > 0
                    ? `${failCount} pemeriksaan gagal, ${warningCount} peringatan.`
                    : warningCount > 0
                      ? `Lolos syarat utama dengan ${warningCount} peringatan opsional.`
                      : "Seluruh pemeriksaan utama dan opsional lolos."}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--c-border-strong)] bg-[var(--c-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--c-ink)] hover:border-indigo-500"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Ekspor CSV</span>
              </button>
              <button
                type="button"
                onClick={() => void handleBuildPdf()}
                disabled={isBuildingPdf}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isBuildingPdf ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileSearch className="h-3.5 w-3.5" />
                )}
                <span>Buat Laporan Audit (PDF)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuditInput(null);
                  setReportPdf(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--c-border-strong)] bg-[var(--c-surface)] px-3 py-2 text-xs font-medium text-[var(--c-ink-muted)] hover:text-[var(--c-ink)]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <p className="text-xs text-slate-400">Halaman</p>
              <p className="mt-1 text-2xl font-bold text-slate-100">
                {report.pageCount}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <p className="text-xs text-slate-400">Total Kata</p>
              <p className="mt-1 text-2xl font-bold text-slate-100">
                {report.totalWords.toLocaleString("id-ID")}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <p className="text-xs text-slate-400">Ukuran File</p>
              <p className="mt-1 text-2xl font-bold text-slate-100">
                {formatFileSizeMb(report.fileSizeBytes)}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <p className="text-xs text-slate-400">Halaman A4</p>
              <p className="mt-1 text-2xl font-bold text-slate-100">
                {report.a4CompliantPages}/{report.pageCount}
              </p>
            </div>
          </div>

          <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <h2 className="text-sm font-semibold text-slate-100">
              Checklist Kesiapan
            </h2>
            <ul className="divide-y divide-slate-800">
              {report.checks.map((check) => (
                <li
                  key={check.id}
                  className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-1 last:pb-1"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <div className="mt-0.5">
                      <StatusIcon status={check.status} />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-medium text-slate-100">
                        {check.label}
                      </p>
                      <p className="text-xs text-slate-400">{check.detail}</p>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusPillClass(check.status)}`}
                  >
                    {statusLabel(check.status)}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {report.metadataFields.length > 0 && (
            <section className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <h2 className="text-sm font-semibold text-slate-100">
                Metadata Tersimpan
              </h2>
              <div className="flex flex-wrap gap-2">
                {report.metadataFields.map((field) => (
                  <span
                    key={field}
                    className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-xs text-slate-300"
                  >
                    {field}
                  </span>
                ))}
              </div>
            </section>
          )}

          {report.pages.length > 0 && (
            <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <h2 className="text-sm font-semibold text-slate-100">
                Rincian Per Halaman
              </h2>
              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950 text-slate-400">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">Hal.</th>
                      <th className="px-3.5 py-2.5 font-semibold">
                        Ukuran (mm)
                      </th>
                      <th className="px-3.5 py-2.5 font-semibold">A4</th>
                      <th className="px-3.5 py-2.5 font-semibold">
                        Jumlah Kata
                      </th>
                      <th className="px-3.5 py-2.5 font-semibold">Catatan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 bg-slate-900/40 text-slate-200">
                    {report.pages.map((p) => {
                      const tags: string[] = [];
                      if (!p.isA4) tags.push("Non-A4");
                      if (p.isBlank) tags.push("Kosong");
                      else if (p.isLowText) tags.push("Minim teks");
                      const status: ThesisCheckStatus = p.isBlank
                        ? "fail"
                        : !p.isA4 || p.isLowText
                          ? "warn"
                          : "pass";
                      return (
                        <tr key={p.page}>
                          <td className="px-3.5 py-2 font-medium">{p.page}</td>
                          <td className="px-3.5 py-2 tabular-nums">
                            {p.widthMm.toFixed(1)} × {p.heightMm.toFixed(1)}
                          </td>
                          <td className="px-3.5 py-2">
                            {p.isA4 ? "Ya" : "Tidak"}
                          </td>
                          <td className="px-3.5 py-2 tabular-nums">
                            {p.wordCount.toLocaleString("id-ID")}
                          </td>
                          <td className="px-3.5 py-2">
                            <span
                              className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusPillClass(status)}`}
                            >
                              {tags.length > 0 ? tags.join(" · ") : "OK"}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {reportPdf && report && (
        <OutputRelayBar
          outputBytes={reportPdf.bytes}
          sourceName={report.filename}
          defaultSuffix="laporan-audit-skripsi"
          pageCount={reportPdf.pageCount}
          currentTool="/audit-skripsi"
        />
      )}
    </div>
  );
}
