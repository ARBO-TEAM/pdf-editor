import { FileUp, Grid2x2, Loader2, Maximize2, Printer } from "lucide-react";
import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  rgb,
  StandardFonts,
} from "pdf-lib";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import { useZodForm } from "../hooks/useZodForm";
import {
  computePosterTilingPlan,
  POSTER_PAPER_SIZES_MM,
  type PosterTilingPlan,
  resolvePosterTileSizePt,
} from "../lib/construction-math";
import {
  computeNupLayout,
  computeScaleAndPlacement,
  mmToPt,
  PAPER_SIZES_MM,
  ptToMm,
} from "../lib/pdf-math";
import {
  nupSchema,
  paperResizeSchema,
  posterTilingSchema,
} from "../lib/schemas";

type ResizeTab = "resize" | "nup" | "tile";

interface PosterTilingFormValues {
  targetPreset: keyof typeof POSTER_PAPER_SIZES_MM;
  orientation: "auto" | "portrait" | "landscape";
  overlapMm: number;
  scalePercent: number;
  addCutMarks: boolean;
  addLabels: boolean;
}

interface LoadedResizeDoc {
  name: string;
  buffer: ArrayBuffer;
  pageCount: number;
  firstPageSize: { widthPt: number; heightPt: number } | null;
}

function buildPosterPlan(
  srcWidthPt: number,
  srcHeightPt: number,
  values: PosterTilingFormValues,
): PosterTilingPlan {
  const paper = POSTER_PAPER_SIZES_MM[values.targetPreset];
  const tileSize = resolvePosterTileSizePt(
    mmToPt(paper.width),
    mmToPt(paper.height),
    srcWidthPt,
    srcHeightPt,
    values.orientation,
  );
  return computePosterTilingPlan({
    srcWidthPt,
    srcHeightPt,
    tileWidthPt: tileSize.widthPt,
    tileHeightPt: tileSize.heightPt,
    overlapPt: mmToPt(values.overlapMm),
    scalePercent: values.scalePercent,
  });
}

function drawTileCutMarks(
  page: PDFPage,
  tileWidthPt: number,
  tileHeightPt: number,
  overlapPt: number,
): void {
  const inset = overlapPt > 0 ? overlapPt : 12;
  const arm = 10;
  const markColor = rgb(0.35, 0.35, 0.35);
  const corners = [
    { x: inset, y: inset },
    { x: tileWidthPt - inset, y: inset },
    { x: inset, y: tileHeightPt - inset },
    { x: tileWidthPt - inset, y: tileHeightPt - inset },
  ];

  for (const corner of corners) {
    page.drawLine({
      start: { x: Math.max(0, corner.x - arm), y: corner.y },
      end: { x: Math.min(tileWidthPt, corner.x + arm), y: corner.y },
      thickness: 0.6,
      color: markColor,
    });
    page.drawLine({
      start: { x: corner.x, y: Math.max(0, corner.y - arm) },
      end: { x: corner.x, y: Math.min(tileHeightPt, corner.y + arm) },
      thickness: 0.6,
      color: markColor,
    });
  }
}

function drawTileCornerLabel(
  page: PDFPage,
  tileWidthPt: number,
  tileHeightPt: number,
  text: string,
  font: PDFFont,
): void {
  const fontSize = 8.5;
  const padX = 6;
  const padY = 4;
  const margin = 8;
  const textWidth = font.widthOfTextAtSize(text, fontSize);
  const boxWidth = textWidth + padX * 2;
  const boxHeight = fontSize + padY * 2;
  const boxX = Math.max(margin, tileWidthPt - margin - boxWidth);
  const boxY = Math.max(margin, tileHeightPt - margin - boxHeight);

  page.drawRectangle({
    x: boxX,
    y: boxY,
    width: boxWidth,
    height: boxHeight,
    color: rgb(1, 1, 1),
    opacity: 0.92,
    borderColor: rgb(0.35, 0.35, 0.35),
    borderWidth: 0.5,
  });

  page.drawText(text, {
    x: boxX + padX,
    y: boxY + padY + 1.5,
    size: fontSize,
    font,
    color: rgb(0.15, 0.18, 0.24),
  });
}

export function ResizePage() {
  const [doc, setDoc] = useState<LoadedResizeDoc | null>(null);
  const [activeTab, setActiveTab] = useState<ResizeTab>("resize");
  const [isLoading, setIsLoading] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [output, setOutput] = useState<{
    bytes: Uint8Array;
    suffix: string;
    pageCount: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const resizeForm = useZodForm(paperResizeSchema, {
    preset: "A4",
    widthMm: PAPER_SIZES_MM.A4.width,
    heightMm: PAPER_SIZES_MM.A4.height,
    mode: "fit",
  });

  const nupForm = useZodForm(nupSchema, {
    pagesPerSheet: 2,
    preset: "A4",
    marginMm: 8,
  });

  const tileForm = useZodForm(posterTilingSchema, {
    targetPreset: "A3",
    orientation: "auto",
    overlapMm: 12,
    scalePercent: 100,
    addCutMarks: true,
    addLabels: true,
  });

  const tilePreview = useMemo(() => {
    if (!doc?.firstPageSize || !tileForm.isValid) {
      return null;
    }
    const { widthPt, heightPt } = doc.firstPageSize;
    if (widthPt <= 0 || heightPt <= 0) {
      return null;
    }
    try {
      return buildPosterPlan(widthPt, heightPt, tileForm.values);
    } catch {
      return null;
    }
  }, [doc, tileForm.isValid, tileForm.values]);

  const loadFromBuffer = async (name: string, buffer: ArrayBuffer) => {
    setIsLoading(true);
    setErrorMsg(null);
    setOutput(null);
    try {
      const pdf = await PDFDocument.load(buffer);
      const firstPage = pdf.getPages()[0];
      const firstSize = firstPage?.getSize();
      setDoc({
        name,
        buffer,
        pageCount: pdf.getPageCount(),
        firstPageSize: firstSize
          ? { widthPt: firstSize.width, heightPt: firstSize.height }
          : null,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memuat file PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handlePresetChange = (preset: "A4" | "F4" | "Letter" | "Custom") => {
    setOutput(null);
    if (preset === "Custom") {
      resizeForm.setField("preset", "Custom");
      return;
    }
    const size = PAPER_SIZES_MM[preset];
    resizeForm.setValues((prev) => ({
      ...prev,
      preset,
      widthMm: size.width,
      heightMm: size.height,
    }));
  };

  const handleResizeApply = async () => {
    if (!doc || !resizeForm.isValid) {
      return;
    }
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const src = await PDFDocument.load(doc.buffer);
      const outDoc = await PDFDocument.create();
      const dstW = mmToPt(resizeForm.values.widthMm);
      const dstH = mmToPt(resizeForm.values.heightMm);

      const srcPages = src.getPages();
      const embeddedPages = await outDoc.embedPages(srcPages);

      for (const embedded of embeddedPages) {
        const placement = computeScaleAndPlacement(
          embedded.width,
          embedded.height,
          dstW,
          dstH,
          resizeForm.values.mode,
        );
        const page = outDoc.addPage([dstW, dstH]);
        page.drawPage(embedded, {
          x: placement.x,
          y: placement.y,
          width: placement.width,
          height: placement.height,
        });
      }

      const bytes = await outDoc.save();
      setOutput({
        bytes,
        suffix: "resized",
        pageCount: embeddedPages.length,
      });
      toast.success(
        `Ukuran ${embeddedPages.length} halaman PDF berhasil diubah.`,
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal mengubah ukuran halaman PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleNupApply = async () => {
    if (!doc || !nupForm.isValid) {
      return;
    }
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const src = await PDFDocument.load(doc.buffer);
      const outDoc = await PDFDocument.create();
      const paper = PAPER_SIZES_MM[nupForm.values.preset];
      const sheetW = mmToPt(paper.width);
      const sheetH = mmToPt(paper.height);
      const marginPt = mmToPt(nupForm.values.marginMm);

      const layout = computeNupLayout(
        nupForm.values.pagesPerSheet,
        sheetW,
        sheetH,
        marginPt,
      );

      const embeddedPages = await outDoc.embedPages(src.getPages());
      const perSheet = nupForm.values.pagesPerSheet;

      for (let i = 0; i < embeddedPages.length; i += perSheet) {
        const sheet = outDoc.addPage([sheetW, sheetH]);
        for (let slotIdx = 0; slotIdx < perSheet; slotIdx++) {
          const embedded = embeddedPages[i + slotIdx];
          const cell = layout.cells[slotIdx];
          if (!embedded || !cell) {
            continue;
          }
          const placement = computeScaleAndPlacement(
            embedded.width,
            embedded.height,
            cell.width,
            cell.height,
            "fit",
          );
          sheet.drawPage(embedded, {
            x: cell.x + placement.x,
            y: cell.y + placement.y,
            width: placement.width,
            height: placement.height,
          });
        }
      }

      const bytes = await outDoc.save();
      const outPageCount = outDoc.getPageCount();
      setOutput({
        bytes,
        suffix: "nup",
        pageCount: outPageCount,
      });
      toast.success(`PDF N-up berhasil disusun: ${outPageCount} lembar.`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal menyusun N-up PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleTileApply = async () => {
    if (!doc || !tileForm.isValid) {
      return;
    }
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const src = await PDFDocument.load(doc.buffer);
      const outDoc = await PDFDocument.create();
      const embeddedPages = await outDoc.embedPages(src.getPages());
      const labelFont = tileForm.values.addLabels
        ? await outDoc.embedFont(StandardFonts.HelveticaBold)
        : null;

      for (let pageIdx = 0; pageIdx < embeddedPages.length; pageIdx++) {
        const embedded = embeddedPages[pageIdx];
        if (!embedded) {
          continue;
        }
        const plan = buildPosterPlan(
          embedded.width,
          embedded.height,
          tileForm.values,
        );

        for (const tile of plan.tiles) {
          const page = outDoc.addPage([plan.tileWidthPt, plan.tileHeightPt]);
          page.drawPage(embedded, {
            x: tile.drawX,
            y: tile.drawY,
            width: tile.drawWidth,
            height: tile.drawHeight,
          });
          if (tileForm.values.addCutMarks) {
            drawTileCutMarks(
              page,
              plan.tileWidthPt,
              plan.tileHeightPt,
              plan.overlapPt,
            );
          }
          if (tileForm.values.addLabels && labelFont) {
            drawTileCornerLabel(
              page,
              plan.tileWidthPt,
              plan.tileHeightPt,
              `Hal ${pageIdx + 1} · ${tile.label}`,
              labelFont,
            );
          }
        }
      }

      const bytes = await outDoc.save();
      const tileCount = outDoc.getPageCount();
      setOutput({
        bytes,
        suffix: "tiled",
        pageCount: tileCount,
      });
      toast.success(
        `Poster Tile ${tileForm.values.targetPreset} selesai dibuat: ${tileCount} lembar`,
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal membagi halaman poster PDF.";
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
          Ubah Ukuran & N-up
        </h2>
        <p className="text-sm text-slate-400">
          Standarisasi halaman ke ukuran A4, F4/Folio, Letter, kustom, atau
          susun N-up hemat kertas.
        </p>
      </div>

      {!doc ? (
        <PdfDropzone
          allowActiveDoc={true}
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
              <p className="text-xs text-slate-400">{doc.pageCount} halaman</p>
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
            <div className="inline-flex flex-wrap rounded-xl border border-slate-800 bg-slate-950 p-1">
              {(
                [
                  { id: "resize", label: "Ubah Ukuran", Icon: Maximize2 },
                  { id: "nup", label: "Susun N-up", Icon: Grid2x2 },
                  { id: "tile", label: "Poster Tile", Icon: Printer },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setActiveTab(id);
                    setOutput(null);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                    activeTab === id
                      ? "bg-indigo-500 text-white"
                      : "text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {activeTab === "resize" && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(["A4", "F4", "Letter", "Custom"] as const).map((preset) => {
                    const active = resizeForm.values.preset === preset;
                    const label =
                      preset === "F4"
                        ? "F4 / Folio (215×330)"
                        : preset === "A4"
                          ? "A4 (210×297)"
                          : preset === "Letter"
                            ? "Letter (215.9×279.4)"
                            : "Kustom (mm)";
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handlePresetChange(preset)}
                        className={`rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors ${
                          active
                            ? "border-indigo-500 bg-indigo-500/15 text-indigo-200"
                            : "border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="resize-width-mm"
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Lebar (mm)
                    </label>
                    <input
                      id="resize-width-mm"
                      type="number"
                      min={20}
                      max={2000}
                      step={0.1}
                      disabled={resizeForm.values.preset !== "Custom"}
                      value={
                        Number.isNaN(resizeForm.values.widthMm)
                          ? ""
                          : resizeForm.values.widthMm
                      }
                      onChange={(e) => {
                        const num =
                          e.target.value === ""
                            ? Number.NaN
                            : Number(e.target.value);
                        resizeForm.setField("widthMm", num);
                        setOutput(null);
                      }}
                      aria-invalid={Boolean(resizeForm.fieldErrors.widthMm)}
                      className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none disabled:opacity-60 ${
                        resizeForm.fieldErrors.widthMm
                          ? "border-rose-500"
                          : "border-slate-700 focus:border-indigo-500"
                      }`}
                    />
                    {resizeForm.fieldErrors.widthMm && (
                      <p role="alert" className="mt-1 text-xs text-rose-400">
                        {resizeForm.fieldErrors.widthMm}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="resize-height-mm"
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Tinggi (mm)
                    </label>
                    <input
                      id="resize-height-mm"
                      type="number"
                      min={20}
                      max={2000}
                      step={0.1}
                      disabled={resizeForm.values.preset !== "Custom"}
                      value={
                        Number.isNaN(resizeForm.values.heightMm)
                          ? ""
                          : resizeForm.values.heightMm
                      }
                      onChange={(e) => {
                        const num =
                          e.target.value === ""
                            ? Number.NaN
                            : Number(e.target.value);
                        resizeForm.setField("heightMm", num);
                        setOutput(null);
                      }}
                      aria-invalid={Boolean(resizeForm.fieldErrors.heightMm)}
                      className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none disabled:opacity-60 ${
                        resizeForm.fieldErrors.heightMm
                          ? "border-rose-500"
                          : "border-slate-700 focus:border-indigo-500"
                      }`}
                    />
                    {resizeForm.fieldErrors.heightMm && (
                      <p role="alert" className="mt-1 text-xs text-rose-400">
                        {resizeForm.fieldErrors.heightMm}
                      </p>
                    )}
                  </div>

                  <div>
                    <span className="mb-1 block text-xs font-medium text-slate-300">
                      Mode Penyesuaian
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
                      <button
                        type="button"
                        onClick={() => {
                          resizeForm.setField("mode", "fit");
                          setOutput(null);
                        }}
                        className={`rounded-lg py-1.5 text-xs font-medium ${
                          resizeForm.values.mode === "fit"
                            ? "bg-indigo-500 text-white"
                            : "text-slate-300 hover:bg-slate-800"
                        }`}
                      >
                        Fit (Utuh)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          resizeForm.setField("mode", "fill");
                          setOutput(null);
                        }}
                        className={`rounded-lg py-1.5 text-xs font-medium ${
                          resizeForm.values.mode === "fill"
                            ? "bg-indigo-500 text-white"
                            : "text-slate-300 hover:bg-slate-800"
                        }`}
                      >
                        Fill (Penuh)
                      </button>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleResizeApply()}
                  disabled={!resizeForm.isValid || isProcessing}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isProcessing && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>
                    {isProcessing ? "Memproses..." : "Ubah Ukuran Halaman"}
                  </span>
                </button>
              </div>
            )}

            {activeTab === "nup" && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <span className="mb-1 block text-xs font-medium text-slate-300">
                      Halaman per Lembar
                    </span>
                    <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
                      {([2, 4, 6] as const).map((count) => (
                        <button
                          key={count}
                          type="button"
                          onClick={() => {
                            nupForm.setField("pagesPerSheet", count);
                            setOutput(null);
                          }}
                          className={`rounded-lg py-1.5 text-xs font-semibold ${
                            nupForm.values.pagesPerSheet === count
                              ? "bg-indigo-500 text-white"
                              : "text-slate-300 hover:bg-slate-800"
                          }`}
                        >
                          {count}-up
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="nup-preset"
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Ukuran Kertas Target
                    </label>
                    <select
                      id="nup-preset"
                      value={nupForm.values.preset}
                      onChange={(e) => {
                        nupForm.setField(
                          "preset",
                          e.target.value as "A4" | "F4" | "Letter",
                        );
                        setOutput(null);
                      }}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="A4">A4 (210 × 297 mm)</option>
                      <option value="F4">F4 / Folio (215 × 330 mm)</option>
                      <option value="Letter">Letter (215.9 × 279.4 mm)</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="nup-margin-mm"
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Margin Lembar (mm)
                    </label>
                    <input
                      id="nup-margin-mm"
                      type="number"
                      min={0}
                      max={40}
                      step={1}
                      value={
                        Number.isNaN(nupForm.values.marginMm)
                          ? ""
                          : nupForm.values.marginMm
                      }
                      onChange={(e) => {
                        const num =
                          e.target.value === ""
                            ? Number.NaN
                            : Number(e.target.value);
                        nupForm.setField("marginMm", num);
                        setOutput(null);
                      }}
                      aria-invalid={Boolean(nupForm.fieldErrors.marginMm)}
                      className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                        nupForm.fieldErrors.marginMm
                          ? "border-rose-500"
                          : "border-slate-700 focus:border-indigo-500"
                      }`}
                    />
                    {nupForm.fieldErrors.marginMm && (
                      <p role="alert" className="mt-1 text-xs text-rose-400">
                        {nupForm.fieldErrors.marginMm}
                      </p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleNupApply()}
                  disabled={!nupForm.isValid || isProcessing}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isProcessing && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{isProcessing ? "Menyusun..." : "Susun N-up"}</span>
                </button>
              </div>
            )}

            {activeTab === "tile" && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="tile-target-preset"
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Kertas Cetak Target
                    </label>
                    <select
                      id="tile-target-preset"
                      value={tileForm.values.targetPreset}
                      onChange={(e) => {
                        tileForm.setField(
                          "targetPreset",
                          e.target.value as keyof typeof POSTER_PAPER_SIZES_MM,
                        );
                        setOutput(null);
                      }}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                    >
                      {(
                        Object.entries(POSTER_PAPER_SIZES_MM) as Array<
                          [
                            keyof typeof POSTER_PAPER_SIZES_MM,
                            { width: number; height: number },
                          ]
                        >
                      ).map(([preset, size]) => (
                        <option key={preset} value={preset}>
                          {preset} ({size.width} x {size.height} mm)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="tile-orientation"
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Orientasi Tile
                    </label>
                    <select
                      id="tile-orientation"
                      value={tileForm.values.orientation}
                      onChange={(e) => {
                        tileForm.setField(
                          "orientation",
                          e.target.value as "auto" | "portrait" | "landscape",
                        );
                        setOutput(null);
                      }}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="auto">Auto (Sesuai Gambar)</option>
                      <option value="portrait">Portrait</option>
                      <option value="landscape">Landscape</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="tile-overlap-mm"
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Overlap Margin (mm)
                    </label>
                    <input
                      id="tile-overlap-mm"
                      type="number"
                      min={0}
                      max={30}
                      step={1}
                      value={
                        Number.isNaN(tileForm.values.overlapMm)
                          ? ""
                          : tileForm.values.overlapMm
                      }
                      onChange={(e) => {
                        const num =
                          e.target.value === ""
                            ? Number.NaN
                            : Number(e.target.value);
                        tileForm.setField("overlapMm", num);
                        setOutput(null);
                      }}
                      aria-invalid={Boolean(tileForm.fieldErrors.overlapMm)}
                      className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                        tileForm.fieldErrors.overlapMm
                          ? "border-rose-500"
                          : "border-slate-700 focus:border-indigo-500"
                      }`}
                    />
                    {tileForm.fieldErrors.overlapMm && (
                      <p role="alert" className="mt-1 text-xs text-rose-400">
                        {tileForm.fieldErrors.overlapMm}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="tile-scale-percent"
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Skala Cetak (%)
                    </label>
                    <input
                      id="tile-scale-percent"
                      type="number"
                      min={25}
                      max={200}
                      step={1}
                      value={
                        Number.isNaN(tileForm.values.scalePercent)
                          ? ""
                          : tileForm.values.scalePercent
                      }
                      onChange={(e) => {
                        const num =
                          e.target.value === ""
                            ? Number.NaN
                            : Number(e.target.value);
                        tileForm.setField("scalePercent", num);
                        setOutput(null);
                      }}
                      aria-invalid={Boolean(tileForm.fieldErrors.scalePercent)}
                      className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                        tileForm.fieldErrors.scalePercent
                          ? "border-rose-500"
                          : "border-slate-700 focus:border-indigo-500"
                      }`}
                    />
                    {tileForm.fieldErrors.scalePercent && (
                      <p role="alert" className="mt-1 text-xs text-rose-400">
                        {tileForm.fieldErrors.scalePercent}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-sm text-slate-200 hover:border-slate-700">
                    <input
                      type="checkbox"
                      checked={tileForm.values.addCutMarks}
                      onChange={(e) => {
                        tileForm.setField("addCutMarks", e.target.checked);
                        setOutput(null);
                      }}
                      className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-indigo-500"
                    />
                    <span>Cetak tanda potong sudut</span>
                  </label>

                  <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-sm text-slate-200 hover:border-slate-700">
                    <input
                      type="checkbox"
                      checked={tileForm.values.addLabels}
                      onChange={(e) => {
                        tileForm.setField("addLabels", e.target.checked);
                        setOutput(null);
                      }}
                      className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-indigo-500"
                    />
                    <span>Label posisi grid (R1-C1)</span>
                  </label>
                </div>

                {tilePreview && doc.firstPageSize && (
                  <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-xs text-indigo-200">
                    Halaman 1 ({Math.round(ptToMm(doc.firstPageSize.widthPt))}x
                    {Math.round(ptToMm(doc.firstPageSize.heightPt))} mm) akan
                    dibagi menjadi{" "}
                    <span className="font-semibold text-white">
                      {tilePreview.cols} x {tilePreview.rows} ={" "}
                      {tilePreview.tiles.length} lembar{" "}
                      {tileForm.values.targetPreset}
                    </span>{" "}
                    per halaman.
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void handleTileApply()}
                  disabled={!tileForm.isValid || isProcessing}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isProcessing && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>
                    {isProcessing ? "Memproses..." : "Buat Poster Tile"}
                  </span>
                </button>
              </div>
            )}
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
          defaultSuffix={output.suffix}
          pageCount={output.pageCount}
          currentTool="/resize"
        />
      )}
    </div>
  );
}
