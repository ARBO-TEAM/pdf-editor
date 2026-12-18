import { AlertCircle, Check, Hash, Loader2 } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import {
  type ActiveDocument,
  useActiveDocument,
} from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import { parseHeaderFooterTemplate } from "../lib/pdf-math";
import { pageNumberSchema } from "../lib/schemas";

const POSITIONS = [
  { value: "top-left", label: "Atas Kiri" },
  { value: "top-center", label: "Atas Tengah" },
  { value: "top-right", label: "Atas Kanan" },
  { value: "bottom-left", label: "Bawah Kiri" },
  { value: "bottom-center", label: "Bawah Tengah" },
  { value: "bottom-right", label: "Bawah Kanan" },
] as const;

const FORMAT_TEMPLATES: Record<"number" | "page-of-total" | "dash", string> = {
  number: "{page}",
  "page-of-total": "Halaman {page} dari {total}",
  dash: "- {page} -",
};

export function PageNumbersPage() {
  const { activeDoc, setActiveDocument } = useActiveDocument();
  const [docState, setDocState] = useState<{
    name: string;
    buffer: ArrayBuffer;
    pageCount: number;
  } | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);

  const startFromId = useId();
  const fontSizeId = useId();
  const marginId = useId();

  const { values, fieldErrors, isValid, setField } = useZodForm(
    pageNumberSchema,
    {
      position: "bottom-center",
      format: "page-of-total",
      startFrom: 1,
      fontSize: 10,
      marginPt: 24,
    },
  );

  const todayStr = useMemo(
    () =>
      new Date().toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }),
    [],
  );

  const previewText = useMemo(() => {
    const template = FORMAT_TEMPLATES[values.format];
    return parseHeaderFooterTemplate(template, {
      page: values.startFrom,
      total: docState?.pageCount ?? 10,
      date: todayStr,
      filename: docState?.name ?? "dokumen.pdf",
    });
  }, [values.format, values.startFrom, docState, todayStr]);

  const loadDoc = async (name: string, buffer: ArrayBuffer) => {
    setErrorMsg(null);
    setOutputBytes(null);
    try {
      const pdfDoc = await PDFDocument.load(buffer);
      const pageCount = pdfDoc.getPageCount();
      setDocState({ name, buffer, pageCount });
      toast.success(`"${name}" berhasil dimuat (${pageCount} halaman).`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memuat file PDF.";
      setErrorMsg(message);
      toast.error(message);
    }
  };

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setActiveDocument({ name: file.name, buffer, lastTool: "/page-numbers" });
    await loadDoc(file.name, buffer);
  };

  const handleUseActiveDoc = async (doc: ActiveDocument) => {
    await loadDoc(doc.name, doc.buffer);
  };

  const handleApply = async () => {
    if (!docState || !isValid) return;
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const pdfDoc = await PDFDocument.load(docState.buffer);
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      const pages = pdfDoc.getPages();
      const total = pages.length;
      const template = FORMAT_TEMPLATES[values.format];
      const [vertical, horizontal] = values.position.split("-") as [
        "top" | "bottom",
        "left" | "center" | "right",
      ];

      pages.forEach((page, idx) => {
        const { width, height } = page.getSize();
        const text = parseHeaderFooterTemplate(template, {
          page: idx + values.startFrom,
          total,
          date: todayStr,
          filename: docState.name,
        });
        const textWidth = font.widthOfTextAtSize(text, values.fontSize);

        let x = values.marginPt;
        if (horizontal === "center") {
          x = (width - textWidth) / 2;
        } else if (horizontal === "right") {
          x = Math.max(values.marginPt, width - values.marginPt - textWidth);
        }

        const y =
          vertical === "top"
            ? Math.max(
                values.marginPt,
                height - values.marginPt - values.fontSize,
              )
            : values.marginPt;

        page.drawText(text, {
          x,
          y,
          size: values.fontSize,
          font,
          color: rgb(0.15, 0.2, 0.28),
        });
      });

      const saved = await pdfDoc.save();
      setOutputBytes(saved);
      toast.success("Nomor halaman berhasil diterapkan ke PDF.");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal menyisipkan nomor halaman.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Nomor Halaman
        </h1>
        <p className="text-sm text-slate-400">
          Sisipkan penomoran halaman otomatis dengan posisi, format, dan nomor
          awal sesuai kebutuhan.
        </p>
      </header>

      <PdfDropzone
        allowActiveDoc={Boolean(activeDoc) && !docState}
        onFilesSelected={handleFilesSelected}
        onUseActiveDoc={handleUseActiveDoc}
        label="Unggah PDF untuk memberi nomor halaman"
      />

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-[1.2fr_0.8fr]">
        <section className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-300 uppercase">
              Posisi Nomor
            </p>
            <div className="grid grid-cols-3 gap-2">
              {POSITIONS.map((pos) => {
                const active = values.position === pos.value;
                return (
                  <button
                    key={pos.value}
                    type="button"
                    onClick={() => {
                      setField("position", pos.value);
                      setOutputBytes(null);
                    }}
                    className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                      active
                        ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                        : "border-slate-700 bg-slate-800/70 text-slate-300 hover:border-slate-600"
                    }`}
                  >
                    {pos.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-300 uppercase">
              Format Tampilan
            </p>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { value: "number", label: "1, 2, 3" },
                  { value: "page-of-total", label: "Hal. 1 dari 10" },
                  { value: "dash", label: "- 1 -" },
                ] as const
              ).map((fmt) => {
                const active = values.format === fmt.value;
                return (
                  <button
                    key={fmt.value}
                    type="button"
                    onClick={() => {
                      setField("format", fmt.value);
                      setOutputBytes(null);
                    }}
                    className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                      active
                        ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                        : "border-slate-700 bg-slate-800/70 text-slate-300 hover:border-slate-600"
                    }`}
                  >
                    {fmt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1">
              <label
                htmlFor={startFromId}
                className="block text-xs font-medium text-slate-300"
              >
                Mulai dari
              </label>
              <input
                id={startFromId}
                type="number"
                min={1}
                max={9999}
                value={values.startFrom}
                onChange={(e) => setField("startFrom", Number(e.target.value))}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
              {fieldErrors.startFrom && (
                <p role="alert" className="text-xs text-rose-400">
                  {fieldErrors.startFrom}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <label
                htmlFor={fontSizeId}
                className="block text-xs font-medium text-slate-300"
              >
                Ukuran Font (pt)
              </label>
              <input
                id={fontSizeId}
                type="number"
                min={6}
                max={36}
                value={values.fontSize}
                onChange={(e) => setField("fontSize", Number(e.target.value))}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
              {fieldErrors.fontSize && (
                <p role="alert" className="text-xs text-rose-400">
                  {fieldErrors.fontSize}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <label
                htmlFor={marginId}
                className="block text-xs font-medium text-slate-300"
              >
                Margin (pt)
              </label>
              <input
                id={marginId}
                type="number"
                min={8}
                max={100}
                value={values.marginPt}
                onChange={(e) => setField("marginPt", Number(e.target.value))}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
              {fieldErrors.marginPt && (
                <p role="alert" className="text-xs text-rose-400">
                  {fieldErrors.marginPt}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleApply}
            disabled={!docState || !isValid || isProcessing}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isProcessing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Check className="h-4 w-4" />
            )}
            <span>Terapkan Nomor Halaman</span>
          </button>
        </section>

        <section className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 uppercase">
              <Hash className="h-4 w-4 text-indigo-400" />
              <span>Pratinjau Hasil</span>
            </div>
            <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-center">
              <p className="text-sm font-semibold text-indigo-200">
                {previewText}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Posisi:{" "}
                {POSITIONS.find((p) => p.value === values.position)?.label}
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
            {docState
              ? `Dokumen aktif: ${docState.name} (${docState.pageCount} halaman)`
              : "Belum ada dokumen PDF yang dipilih."}
          </div>
        </section>
      </div>

      {outputBytes && docState && (
        <OutputRelayBar
          outputBytes={outputBytes}
          sourceName={docState.name}
          defaultSuffix="numbered"
          pageCount={docState.pageCount}
          currentTool="/page-numbers"
        />
      )}
    </div>
  );
}
