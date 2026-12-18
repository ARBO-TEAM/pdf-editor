import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Loader2,
  Trash2,
} from "lucide-react";
import { PDFDocument } from "pdf-lib";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { PdfDropzone } from "../components/PdfDropzone";
import { useActiveDocument } from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import {
  evaluateTenderAuditRow,
  formatTenderAuditCsv,
  type TenderAuditFileInput,
} from "../lib/indonesian-standards";
import { extractPageText, loadPdfDocument } from "../lib/pdf-worker";
import { generateSampleAuditSet } from "../lib/sample-pdfs";
import { auditConfigSchema } from "../lib/schemas";

interface AuditItem {
  id: string;
  buffer: ArrayBuffer;
  input: TenderAuditFileInput;
}

let auditSeq = 0;

async function analyzeBuffer(
  name: string,
  buffer: ArrayBuffer,
): Promise<TenderAuditFileInput> {
  const base = {
    name,
    bytes: buffer.byteLength,
    pageCount: 0,
    isEncrypted: false,
    hasAuthorOrCreator: false,
    sampleTextChars: 0,
  };
  let pageCount: number;
  let hasAuthorOrCreator: boolean;
  try {
    const doc = await PDFDocument.load(buffer.slice(0));
    pageCount = doc.getPageCount();
    hasAuthorOrCreator = Boolean(doc.getAuthor() || doc.getCreator());
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/encrypt/i.test(msg)) return { ...base, isEncrypted: true };
    throw err;
  }

  let sampleTextChars = 0;
  const proxy = await loadPdfDocument(buffer);
  try {
    const limit = Math.min(3, proxy.numPages);
    for (let p = 1; p <= limit; p++) {
      sampleTextChars += (await extractPageText(proxy, p)).trim().length;
    }
  } finally {
    await proxy.cleanup();
  }
  return { ...base, pageCount, hasAuthorOrCreator, sampleTextChars };
}

export function AuditPage() {
  const { navigate, setActiveDocument } = useActiveDocument();
  const { confirm } = useConfirm();
  const [items, setItems] = useState<AuditItem[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const { values, setField } = useZodForm(auditConfigSchema, { limitMb: 10 });

  const rows = useMemo(
    () =>
      items.map((item) => ({
        item,
        row: evaluateTenderAuditRow(item.input, values.limitMb),
      })),
    [items, values.limitMb],
  );

  const readyCount = rows.filter((r) => r.row.status === "siap").length;
  const attentionCount = rows.length - readyCount;
  const totalMb = rows.reduce((sum, r) => sum + r.row.sizeMb, 0);

  const handleFilesSelected = async (files: File[]) => {
    if (files.length === 0) return;
    setIsAnalyzing(true);
    const added: AuditItem[] = [];
    let failed = 0;
    for (const file of files) {
      try {
        const buffer = await file.arrayBuffer();
        const input = await analyzeBuffer(file.name, buffer);
        auditSeq += 1;
        added.push({ id: `audit-${auditSeq}`, buffer, input });
      } catch (err) {
        failed += 1;
        const msg = err instanceof Error ? err.message : "PDF tidak terbaca.";
        toast.error(`${file.name}: ${msg}`);
      }
    }
    setItems((prev) => [...prev, ...added]);
    setIsAnalyzing(false);
    if (added.length > 0) {
      const ready = added.filter(
        (a) =>
          evaluateTenderAuditRow(a.input, values.limitMb).status === "siap",
      ).length;
      toast.success(
        `Audit selesai: ${ready} siap, ${added.length - ready + failed} perlu perhatian`,
      );
    }
  };

  const handleClearAll = async () => {
    const ok = await confirm({
      title: "Bersihkan semua file?",
      description: "Seluruh file dan hasil audit akan dihapus dari daftar.",
      confirmLabel: "Bersihkan",
      tone: "danger",
    });
    if (ok) setItems([]);
  };

  const handleDownloadCsv = () => {
    const csv = formatTenderAuditCsv(
      rows.map((r) => r.row),
      values.limitMb,
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "laporan-audit-lelang.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success("Laporan audit (.csv) berhasil diunduh.");
  };

  const quickFix = (item: AuditItem, path: string) => {
    setActiveDocument({
      name: item.input.name,
      buffer: item.buffer.slice(0),
      pageCount: item.input.pageCount || undefined,
      lastTool: "/audit",
    });
    navigate(path);
  };

  const fixBtn =
    "rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-medium text-slate-200 transition-colors hover:border-indigo-500/60 hover:bg-indigo-500/15";
  const badge = (ok: boolean, yes: string, no: string) => (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
        ok
          ? "bg-emerald-500/15 text-emerald-300"
          : "bg-amber-500/15 text-amber-300"
      }`}
    >
      {ok ? yes : no}
    </span>
  );

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <ClipboardCheck className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Audit Kesiapan Lelang
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Periksa batas ukuran LPSE, kunci kata sandi, kebutuhan OCR, dan
              metadata sebelum dokumen penawaran diunggah.
            </p>
          </div>
        </div>
      </div>

      <PdfDropzone
        multiple
        allowActiveDoc={false}
        onFilesSelected={handleFilesSelected}
        onLoadCustomSample={generateSampleAuditSet}
        sampleLabel="Muat Contoh 3 File LPSE"
        sampleGuide="Unggah beberapa dokumen lelang PDF sekaligus untuk menguji kesiapan unggah LPSE."
      />

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
        <span className="text-sm font-medium text-slate-300">
          Batas Ukuran LPSE
        </span>
        {([10, 20] as const).map((mb) => (
          <button
            key={mb}
            type="button"
            aria-pressed={values.limitMb === mb}
            onClick={() => setField("limitMb", mb)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              values.limitMb === mb
                ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                : "border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700"
            }`}
          >
            {mb} MB
          </button>
        ))}
        {isAnalyzing && (
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Menganalisis...
          </span>
        )}
      </div>

      {rows.length > 0 && (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:grid-cols-4">
            <div>
              <p className="text-xs text-slate-400">Total File</p>
              <p className="mt-0.5 text-base font-semibold text-slate-100">
                {rows.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Siap</p>
              <p className="mt-0.5 text-base font-semibold text-emerald-400">
                {readyCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Perlu Perhatian</p>
              <p className="mt-0.5 text-base font-semibold text-amber-400">
                {attentionCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Total Ukuran</p>
              <p className="mt-0.5 text-base font-semibold text-indigo-300">
                {totalMb.toFixed(2)} MB
              </p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/60">
            <table className="w-full text-left text-sm text-slate-300">
              <thead className="border-b border-slate-800 text-xs text-slate-400">
                <tr>
                  <th className="px-3 py-2">Nama File</th>
                  <th className="px-3 py-2">Ukuran (MB)</th>
                  <th className="px-3 py-2">LPSE</th>
                  <th className="px-3 py-2">Halaman</th>
                  <th className="px-3 py-2">Terkunci</th>
                  <th className="px-3 py-2">Perlu OCR</th>
                  <th className="px-3 py-2">Metadata</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ item, row }) => (
                  <tr
                    key={item.id}
                    className="border-b border-slate-800/60 align-top last:border-0"
                  >
                    <td className="max-w-56 break-words px-3 py-2 font-medium text-slate-100">
                      {row.name}
                    </td>
                    <td className="px-3 py-2">{row.sizeMb.toFixed(2)}</td>
                    <td className="px-3 py-2">
                      {badge(row.lpsePass, "Lolos", "Melebihi")}
                    </td>
                    <td className="px-3 py-2">{row.pageCount}</td>
                    <td className="px-3 py-2">
                      {row.isEncrypted ? "Ya" : "Tidak"}
                    </td>
                    <td className="px-3 py-2">
                      {row.needsOcr ? "Ya" : "Tidak"}
                    </td>
                    <td className="px-3 py-2">
                      {row.hasMetadata ? "Ada" : "Bersih"}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold ${
                          row.status === "siap"
                            ? "text-emerald-300"
                            : "text-amber-300"
                        }`}
                      >
                        {row.status === "siap" ? (
                          <CheckCircle2 className="h-4 w-4" />
                        ) : (
                          <AlertTriangle className="h-4 w-4" />
                        )}
                        {row.status === "siap" ? "Siap" : "Perlu Perhatian"}
                      </span>
                      {row.issues.length > 0 && (
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-slate-400">
                          {row.issues.map((issue) => (
                            <li key={issue}>{issue}</li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1.5">
                        {!row.lpsePass && (
                          <button
                            type="button"
                            className={fixBtn}
                            onClick={() => quickFix(item, "/compress")}
                          >
                            Kompres
                          </button>
                        )}
                        {row.isEncrypted && (
                          <button
                            type="button"
                            className={fixBtn}
                            onClick={() => quickFix(item, "/unlock")}
                          >
                            Buka kunci
                          </button>
                        )}
                        {row.needsOcr && (
                          <button
                            type="button"
                            className={fixBtn}
                            onClick={() => quickFix(item, "/ocr")}
                          >
                            OCR
                          </button>
                        )}
                        {row.hasMetadata && (
                          <button
                            type="button"
                            className={fixBtn}
                            onClick={() => quickFix(item, "/metadata")}
                          >
                            Bersihkan metadata
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`Hapus ${row.name}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-400"
                          onClick={() =>
                            setItems((prev) =>
                              prev.filter((p) => p.id !== item.id),
                            )
                          }
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600"
            >
              <Download className="h-4 w-4" />
              Unduh Laporan (.csv)
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-700"
            >
              Bersihkan semua
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
