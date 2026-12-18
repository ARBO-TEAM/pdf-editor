import { BookOpen, FileUp, Info, Loader2, Printer } from "lucide-react";
import { PDFDocument } from "pdf-lib";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import { useZodForm } from "../hooks/useZodForm";
import { ptToMm } from "../lib/pdf-math";
import {
  BOOKLET_PAPER_SIZES_MM,
  type BookletPaperPreset,
  bookletConfigSchema,
  buildBookletPdf,
  computeBookletSpreads,
} from "../lib/print-layout";

interface LoadedBookletDoc {
  name: string;
  buffer: ArrayBuffer;
  pageCount: number;
  firstPageSizeMm: { width: number; height: number } | null;
}

const PAPER_PRESETS: ReadonlyArray<{
  id: BookletPaperPreset;
  label: string;
  dims: string;
}> = [
  {
    id: "A4",
    label: "A4 Landscape",
    dims: `${BOOKLET_PAPER_SIZES_MM.A4.height} × ${BOOKLET_PAPER_SIZES_MM.A4.width} mm`,
  },
  {
    id: "A3",
    label: "A3 Landscape",
    dims: `${BOOKLET_PAPER_SIZES_MM.A3.height} × ${BOOKLET_PAPER_SIZES_MM.A3.width} mm`,
  },
  {
    id: "F4",
    label: "F4 Landscape",
    dims: `${BOOKLET_PAPER_SIZES_MM.F4.height} × ${BOOKLET_PAPER_SIZES_MM.F4.width} mm`,
  },
  {
    id: "Letter",
    label: "Letter Landscape",
    dims: `${BOOKLET_PAPER_SIZES_MM.Letter.height} × ${BOOKLET_PAPER_SIZES_MM.Letter.width} mm`,
  },
];

function formatPageSlot(pageNum: number | null): string {
  return pageNum === null ? "Kosong" : `Hal ${pageNum}`;
}

export function BookletPage() {
  const [doc, setDoc] = useState<LoadedBookletDoc | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [output, setOutput] = useState<{
    bytes: Uint8Array;
    sheetCount: number;
    outputPages: number;
    blankPagesAdded: number;
  } | null>(null);

  const form = useZodForm(bookletConfigSchema, {
    paperPreset: "A4",
    binding: "left",
    marginMm: 5,
    gutterMm: 6,
    drawFoldLine: true,
  });

  const spreads = useMemo(() => {
    if (!doc || doc.pageCount < 1) {
      return [];
    }
    return computeBookletSpreads(doc.pageCount, form.values.binding);
  }, [doc, form.values.binding]);

  const sheetCount = spreads.length / 2;
  const blankPagesAdded = doc ? spreads.length * 2 - doc.pageCount : 0;

  const loadFromBuffer = async (name: string, buffer: ArrayBuffer) => {
    setIsLoading(true);
    setErrorMsg(null);
    setOutput(null);
    try {
      const pdf = await PDFDocument.load(buffer);
      const pageCount = pdf.getPageCount();
      if (pageCount < 1) {
        throw new Error("Dokumen PDF tidak memiliki halaman.");
      }
      const firstSize = pdf.getPages()[0]?.getSize();
      setDoc({
        name,
        buffer,
        pageCount,
        firstPageSizeMm: firstSize
          ? { width: ptToMm(firstSize.width), height: ptToMm(firstSize.height) }
          : null,
      });
      toast.success(`"${name}" dimuat (${pageCount} halaman).`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memuat file PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleBuildBooklet = async () => {
    if (!doc || !form.isValid) {
      return;
    }
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const result = await buildBookletPdf(doc.buffer, form.values);
      setOutput(result);
      toast.success(
        `PDF Booklet siap: ${result.sheetCount} lembar cetak (${result.outputPages} sisi halaman).`,
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal menyusun PDF booklet.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold text-slate-100">
          Booklet Imposition Cetak Lipat
        </h2>
        <p className="text-sm text-slate-400">
          Susun urutan halaman metode saddle-stitch untuk cetak brosur, katalog,
          atau buku lipat bolak-balik.
        </p>
      </div>

      {!doc ? (
        <PdfDropzone
          allowActiveDoc={true}
          sampleId="booklet-brochure"
          onFilesSelected={async (files) => {
            const file = files[0];
            if (file) {
              await loadFromBuffer(file.name, await file.arrayBuffer());
            }
          }}
          onUseActiveDoc={(active) => {
            void loadFromBuffer(active.name, active.buffer);
          }}
        />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/80 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-100">
                {doc.name}
              </p>
              <p className="text-xs text-slate-400">
                {doc.pageCount} halaman sumber
                {doc.firstPageSizeMm
                  ? ` · ${Math.round(doc.firstPageSizeMm.width)} × ${Math.round(doc.firstPageSizeMm.height)} mm`
                  : ""}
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

          <div className="space-y-5 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-300">
                Ukuran Kertas Lembar (Landscape)
              </span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {PAPER_PRESETS.map((preset) => {
                  const active = form.values.paperPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        form.setField("paperPreset", preset.id);
                        setOutput(null);
                      }}
                      className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                        active
                          ? "border-indigo-500 bg-indigo-500/15 text-indigo-200"
                          : "border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <span className="block text-xs font-semibold">
                        {preset.label}
                      </span>
                      <span className="block text-[11px] text-slate-400">
                        {preset.dims}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-300">
                Arah Jilid Lipatan
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(
                  [
                    {
                      id: "left",
                      label: "Jilid Kiri (Umum)",
                      hint: "Urutan baca kiri ke kanan (LTR)",
                    },
                    {
                      id: "right",
                      label: "Jilid Kanan (Arab / Manga)",
                      hint: "Urutan baca kanan ke kiri (RTL)",
                    },
                  ] as const
                ).map((option) => {
                  const active = form.values.binding === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => {
                        form.setField("binding", option.id);
                        setOutput(null);
                      }}
                      className={`rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                        active
                          ? "border-indigo-500 bg-indigo-500/15 text-indigo-200"
                          : "border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <span className="block text-xs font-semibold">
                        {option.label}
                      </span>
                      <span className="block text-[11px] text-slate-400">
                        {option.hint}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="booklet-margin-mm"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Margin Luar (mm)
                </label>
                <input
                  id="booklet-margin-mm"
                  type="number"
                  min={0}
                  max={25}
                  step={0.5}
                  value={
                    Number.isNaN(form.values.marginMm)
                      ? ""
                      : form.values.marginMm
                  }
                  onChange={(e) => {
                    const num =
                      e.target.value === ""
                        ? Number.NaN
                        : Number(e.target.value);
                    form.setField("marginMm", num);
                    setOutput(null);
                  }}
                  aria-invalid={Boolean(form.fieldErrors.marginMm)}
                  className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                    form.fieldErrors.marginMm
                      ? "border-rose-500"
                      : "border-slate-700 focus:border-indigo-500"
                  }`}
                />
                {form.fieldErrors.marginMm && (
                  <p role="alert" className="mt-1 text-xs text-rose-400">
                    {form.fieldErrors.marginMm}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="booklet-gutter-mm"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Gutter Tengah / Lipatan (mm)
                </label>
                <input
                  id="booklet-gutter-mm"
                  type="number"
                  min={0}
                  max={25}
                  step={0.5}
                  value={
                    Number.isNaN(form.values.gutterMm)
                      ? ""
                      : form.values.gutterMm
                  }
                  onChange={(e) => {
                    const num =
                      e.target.value === ""
                        ? Number.NaN
                        : Number(e.target.value);
                    form.setField("gutterMm", num);
                    setOutput(null);
                  }}
                  aria-invalid={Boolean(form.fieldErrors.gutterMm)}
                  className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                    form.fieldErrors.gutterMm
                      ? "border-rose-500"
                      : "border-slate-700 focus:border-indigo-500"
                  }`}
                />
                {form.fieldErrors.gutterMm && (
                  <p role="alert" className="mt-1 text-xs text-rose-400">
                    {form.fieldErrors.gutterMm}
                  </p>
                )}
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-sm text-slate-200 hover:border-slate-700">
              <input
                type="checkbox"
                checked={form.values.drawFoldLine}
                onChange={(e) => {
                  form.setField("drawFoldLine", e.target.checked);
                  setOutput(null);
                }}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-indigo-500"
              />
              <span>Garis bantu lipat tengah</span>
            </label>

            <div className="flex items-start gap-2.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-xs text-indigo-200">
              <Printer className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  Petunjuk Cetak: Cetak bolak-balik / Duplex Flip on Short Edge
                </p>
                <p className="text-slate-300">
                  Menghasilkan{" "}
                  <span className="font-semibold text-slate-100">
                    {sheetCount} lembar {form.values.paperPreset}
                  </span>{" "}
                  ({spreads.length} sisi cetak)
                  {blankPagesAdded > 0
                    ? ` dengan ${blankPagesAdded} halaman kosong otomatis untuk kelipatan 4.`
                    : ", pas kelipatan 4 tanpa halaman kosong tambahan."}
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-300">
                  <BookOpen className="h-3.5 w-3.5 text-indigo-400" />
                  <span>Urutan Lembar Cetak</span>
                </h3>
                <span className="text-xs text-slate-400">
                  {sheetCount} lembar · {spreads.length} sisi
                </span>
              </div>

              <div className="max-h-72 overflow-auto rounded-xl border border-slate-800 bg-slate-950">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 bg-slate-900 text-slate-400">
                    <tr className="border-b border-slate-800">
                      <th className="px-3.5 py-2 font-medium">Lembar</th>
                      <th className="px-3.5 py-2 font-medium">Sisi</th>
                      <th className="px-3.5 py-2 font-medium">Halaman Kiri</th>
                      <th className="px-3.5 py-2 font-medium">Halaman Kanan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {spreads.map((spread) => (
                      <tr
                        key={`${spread.sheetNumber}-${spread.side}`}
                        className="text-slate-200"
                      >
                        <td className="px-3.5 py-2 font-medium">
                          Lembar {spread.sheetNumber}
                        </td>
                        <td className="px-3.5 py-2">
                          <span
                            className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-medium ${
                              spread.side === "front"
                                ? "bg-indigo-500/15 text-indigo-300"
                                : "bg-slate-800 text-slate-300"
                            }`}
                          >
                            {spread.side === "front" ? "Depan" : "Belakang"}
                          </span>
                        </td>
                        <td className="px-3.5 py-2 font-mono">
                          {spread.leftPage === null ? (
                            <span className="text-slate-500">
                              {formatPageSlot(null)}
                            </span>
                          ) : (
                            formatPageSlot(spread.leftPage)
                          )}
                        </td>
                        <td className="px-3.5 py-2 font-mono">
                          {spread.rightPage === null ? (
                            <span className="text-slate-500">
                              {formatPageSlot(null)}
                            </span>
                          ) : (
                            formatPageSlot(spread.rightPage)
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {blankPagesAdded > 0 && (
                <p className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                  <Info className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Slot &ldquo;Kosong&rdquo; akan dibiarkan putih bersih agar
                    susunan lipatan tetap presisi.
                  </span>
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleBuildBooklet()}
              disabled={!form.isValid || isProcessing}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isProcessing && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>
                {isProcessing ? "Menyusun Booklet..." : "Buat PDF Booklet"}
              </span>
            </button>
          </div>
        </div>
      )}

      {isLoading && (
        <div className="flex items-center gap-2 text-sm text-indigo-300">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Memuat dokumen PDF...</span>
        </div>
      )}

      {errorMsg && (
        <p
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          {errorMsg}
        </p>
      )}

      {output && doc && (
        <OutputRelayBar
          outputBytes={output.bytes}
          sourceName={doc.name}
          defaultSuffix="booklet"
          pageCount={output.outputPages}
          currentTool="/booklet"
        />
      )}
    </div>
  );
}
