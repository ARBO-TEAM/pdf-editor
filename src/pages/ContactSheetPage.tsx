import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  FileImage,
  FileText,
  ImagePlus,
  LayoutGrid,
  Loader2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { type ChangeEvent, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import type { ActiveDocument } from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import { computeScaleAndPlacement, mmToPt } from "../lib/pdf-math";
import { loadPdfDocument, renderPageToCanvas } from "../lib/pdf-worker";
import {
  CONTACT_SHEET_TONES,
  type ContactSheetConfig,
  computeContactSheetGrid,
  contactSheetConfigSchema,
  getContactSheetDimensionsPt,
  sanitizeWinAnsi,
  truncateWinAnsiToWidth,
} from "../lib/print-media";
import { generateSampleContactSheetSet } from "../lib/sample-pdfs";

interface ContactSheetItem {
  id: string;
  caption: string;
  sourceLabel: string;
  mime: "image/png" | "image/jpeg";
  bytes: Uint8Array;
  width: number;
  height: number;
  previewUrl: string;
}

const DEFAULT_CONFIG: ContactSheetConfig = {
  paperPreset: "A4",
  orientation: "portrait",
  cols: 3,
  rows: 3,
  marginMm: 12,
  gapMm: 6,
  headerTitle: "Portofolio & Moodboard",
  showCaptions: true,
  showBorder: true,
  bgTone: "white",
};

const QUICK_GRID_PRESETS: ReadonlyArray<{
  label: string;
  cols: number;
  rows: number;
}> = [
  { label: "2x2", cols: 2, rows: 2 },
  { label: "3x3", cols: 3, rows: 3 },
  { label: "4x3", cols: 4, rows: 3 },
];

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Gagal mendekode berkas gambar."));
    img.src = url;
  });
}

async function decodeUploadedImage(file: File): Promise<ContactSheetItem> {
  const lower = file.name.toLowerCase();
  const isPng = file.type === "image/png" || lower.endsWith(".png");
  const isJpg =
    file.type === "image/jpeg" ||
    lower.endsWith(".jpg") ||
    lower.endsWith(".jpeg");
  const isWebp = file.type === "image/webp" || lower.endsWith(".webp");

  if (!isPng && !isJpg && !isWebp) {
    throw new Error(
      `Format "${file.name}" tidak didukung. Gunakan PNG, JPG, atau WebP.`,
    );
  }

  const rawUrl = URL.createObjectURL(file);
  try {
    const img = await loadHtmlImage(rawUrl);
    const width = Math.max(1, img.naturalWidth);
    const height = Math.max(1, img.naturalHeight);

    if (isWebp) {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("Kanvas 2D tidak tersedia untuk konversi WebP.");
      }
      ctx.drawImage(img, 0, 0, width, height);
      const pngBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error(`Gagal mengonversi WebP "${file.name}".`));
        }, "image/png");
      });
      const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
      const previewUrl = URL.createObjectURL(pngBlob);
      URL.revokeObjectURL(rawUrl);

      return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        caption: file.name,
        sourceLabel: "WebP -> PNG",
        mime: "image/png",
        bytes: pngBytes,
        width,
        height,
        previewUrl,
      };
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      caption: file.name,
      sourceLabel: isPng ? "PNG" : "JPG",
      mime: isPng ? "image/png" : "image/jpeg",
      bytes,
      width,
      height,
      previewUrl: rawUrl,
    };
  } catch (err) {
    URL.revokeObjectURL(rawUrl);
    throw err;
  }
}

export function ContactSheetPage() {
  const { confirm } = useConfirm();
  const { values, fieldErrors, isValid, setField, setValues } = useZodForm(
    contactSheetConfigSchema,
    DEFAULT_CONFIG,
  );

  const imageInputRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef<ContactSheetItem[]>([]);
  const colsId = useId();
  const rowsId = useId();
  const marginId = useId();
  const gapId = useId();
  const headerId = useId();

  const [items, setItems] = useState<ContactSheetItem[]>([]);
  const [sourceName, setSourceName] = useState<string>("moodboard.pdf");
  const [isImportingPdf, setIsImportingPdf] = useState(false);
  const [isLoadingSample, setIsLoadingSample] = useState(false);
  const [pdfImportProgress, setPdfImportProgress] = useState(0);
  const [isBuilding, setIsBuilding] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputPdf, setOutputPdf] = useState<{
    bytes: Uint8Array;
    pageCount: number;
  } | null>(null);

  itemsRef.current = items;

  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    setErrorMsg(null);
    setOutputPdf(null);
    const added: ContactSheetItem[] = [];
    const files = Array.from(fileList);

    for (const file of files) {
      try {
        const decoded = await decodeUploadedImage(file);
        added.push(decoded);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : `Gagal membaca gambar "${file.name}".`;
        setErrorMsg(msg);
        toast.error(msg);
      }
    }

    if (added.length > 0) {
      if (items.length === 0 && files[0]) {
        setSourceName(files[0].name);
      }
      setItems((prev) => [...prev, ...added]);
      toast.success(`${added.length} gambar ditambahkan ke daftar.`);
    }
    e.target.value = "";
  };

  const handleImportPdfPages = async (name: string, rawBuffer: ArrayBuffer) => {
    setErrorMsg(null);
    setOutputPdf(null);
    setIsImportingPdf(true);
    setPdfImportProgress(0);

    try {
      const proxy = await loadPdfDocument(rawBuffer.slice(0));
      const extracted: ContactSheetItem[] = [];

      try {
        for (let pageNum = 1; pageNum <= proxy.numPages; pageNum++) {
          const canvas = document.createElement("canvas");
          const { width, height } = await renderPageToCanvas(
            proxy,
            pageNum,
            canvas,
            1.5,
          );
          const blob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob(
              (result) => {
                if (result) resolve(result);
                else reject(new Error("Gagal merender halaman PDF ke frame."));
              },
              "image/jpeg",
              0.9,
            );
          });
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const previewUrl = URL.createObjectURL(blob);
          extracted.push({
            id: `${Date.now()}-p${pageNum}-${Math.random().toString(36).slice(2, 7)}`,
            caption: `Hal ${pageNum}`,
            sourceLabel: `PDF Hal ${pageNum}`,
            mime: "image/jpeg",
            bytes,
            width,
            height,
            previewUrl,
          });
          setPdfImportProgress(Math.round((pageNum / proxy.numPages) * 100));
        }
      } finally {
        await proxy.cleanup();
      }

      if (items.length === 0) {
        setSourceName(name);
      }
      setItems((prev) => [...prev, ...extracted]);
      toast.success(
        `${extracted.length} halaman dari "${name}" ditambahkan ke grid.`,
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Gagal mengekstrak halaman PDF menjadi frame.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setIsImportingPdf(false);
    }
  };

  const handleLoadSampleCards = async () => {
    if (isLoadingSample || isImportingPdf) {
      return;
    }
    setErrorMsg(null);
    setOutputPdf(null);
    setIsLoadingSample(true);
    const extracted: ContactSheetItem[] = [];
    try {
      const sampleFiles = await generateSampleContactSheetSet();

      for (const file of sampleFiles) {
        const buffer = await file.arrayBuffer();
        const proxy = await loadPdfDocument(buffer);
        try {
          const canvas = document.createElement("canvas");
          const { width, height } = await renderPageToCanvas(
            proxy,
            1,
            canvas,
            1.5,
          );
          const blob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob(
              (result) => {
                if (result) resolve(result);
                else reject(new Error("Gagal merender kartu contoh ke frame."));
              },
              "image/jpeg",
              0.9,
            );
          });
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const previewUrl = URL.createObjectURL(blob);
          const label = file.name.replace(/\.pdf$/i, "");
          extracted.push({
            id: `${Date.now()}-${label}-${Math.random().toString(36).slice(2, 7)}`,
            caption: label,
            sourceLabel: "Contoh PDF",
            mime: "image/jpeg",
            bytes,
            width,
            height,
            previewUrl,
          });
        } finally {
          await proxy.cleanup();
        }
      }

      if (items.length === 0) {
        setSourceName("contoh-kartu-desain.pdf");
      }
      setItems((prev) => [...prev, ...extracted]);
      toast.success(
        `${extracted.length} kartu desain contoh berhasil dimuat ke grid.`,
      );
    } catch (err) {
      for (const item of extracted) {
        URL.revokeObjectURL(item.previewUrl);
      }
      const msg =
        err instanceof Error
          ? err.message
          : "Gagal memuat contoh kartu desain.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setIsLoadingSample(false);
    }
  };

  const updateCaption = (id: string, caption: string) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, caption } : item)),
    );
    setOutputPdf(null);
  };

  const moveItem = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    setItems((prev) => {
      const next = [...prev];
      const currentItem = next[index];
      const targetItem = next[target];
      if (!currentItem || !targetItem) return prev;
      next[index] = targetItem;
      next[target] = currentItem;
      return next;
    });
    setOutputPdf(null);
  };

  const removeItem = (id: string) => {
    setItems((prev) => {
      const found = prev.find((item) => item.id === id);
      if (found) URL.revokeObjectURL(found.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
    setOutputPdf(null);
  };

  const handleClearAll = async () => {
    if (items.length === 0) return;
    const confirmed = await confirm({
      title: "Bersihkan semua item?",
      description: `Hapus seluruh ${items.length} gambar/halaman dari daftar Contact Sheet?`,
      confirmLabel: "Bersihkan",
      tone: "danger",
    });
    if (!confirmed) return;

    for (const item of items) {
      URL.revokeObjectURL(item.previewUrl);
    }
    setItems([]);
    setOutputPdf(null);
    setErrorMsg(null);
    toast.info("Daftar Contact Sheet dibersihkan.");
  };

  const perPage = Math.max(1, values.cols * values.rows);
  const estimatedPages =
    items.length > 0 ? Math.ceil(items.length / perPage) : 0;

  const handleBuildContactSheet = async () => {
    if (items.length === 0 || !isValid) return;

    setIsBuilding(true);
    setErrorMsg(null);
    setOutputPdf(null);

    try {
      const outPdf = await PDFDocument.create();
      const font = await outPdf.embedFont(StandardFonts.Helvetica);
      const boldFont = await outPdf.embedFont(StandardFonts.HelveticaBold);
      const sheet = getContactSheetDimensionsPt(
        values.paperPreset,
        values.orientation,
      );
      const marginPt = mmToPt(values.marginMm);
      const gapPt = mmToPt(values.gapMm);
      const cleanHeader = sanitizeWinAnsi(values.headerTitle).trim();
      const headerHeightPt = cleanHeader ? 26 : 0;
      const captionHeightPt = values.showCaptions ? 16 : 0;
      const palette = CONTACT_SHEET_TONES[values.bgTone];

      const cells = computeContactSheetGrid({
        sheetW: sheet.width,
        sheetH: sheet.height,
        cols: values.cols,
        rows: values.rows,
        marginPt,
        gapPt,
        headerHeightPt,
        captionHeightPt,
      });

      const pageCount = Math.ceil(items.length / cells.length);

      for (let p = 0; p < pageCount; p++) {
        const page = outPdf.addPage([sheet.width, sheet.height]);

        page.drawRectangle({
          x: 0,
          y: 0,
          width: sheet.width,
          height: sheet.height,
          color: rgb(palette.bg[0], palette.bg[1], palette.bg[2]),
        });

        if (cleanHeader) {
          const pageCounter =
            pageCount > 1 ? `Hal ${p + 1} / ${pageCount}` : "";
          const counterW = pageCounter
            ? font.widthOfTextAtSize(pageCounter, 9)
            : 0;
          const usableHeaderW =
            sheet.width - marginPt * 2 - (counterW > 0 ? counterW + 12 : 0);
          const fittedTitle = truncateWinAnsiToWidth(
            cleanHeader,
            boldFont,
            12,
            usableHeaderW,
          );
          const headerY = sheet.height - marginPt - 13;

          if (fittedTitle) {
            page.drawText(fittedTitle, {
              x: marginPt,
              y: headerY,
              size: 12,
              font: boldFont,
              color: rgb(palette.ink[0], palette.ink[1], palette.ink[2]),
            });
          }

          if (pageCounter) {
            page.drawText(pageCounter, {
              x: sheet.width - marginPt - counterW,
              y: headerY + 1,
              size: 9,
              font,
              color: rgb(palette.muted[0], palette.muted[1], palette.muted[2]),
            });
          }

          page.drawLine({
            start: { x: marginPt, y: sheet.height - marginPt - 20 },
            end: {
              x: sheet.width - marginPt,
              y: sheet.height - marginPt - 20,
            },
            thickness: 0.6,
            color: rgb(palette.border[0], palette.border[1], palette.border[2]),
          });
        }

        for (let slotIdx = 0; slotIdx < cells.length; slotIdx++) {
          const item = items[p * cells.length + slotIdx];
          const cell = cells[slotIdx];
          if (!item || !cell) break;

          const embedded =
            item.mime === "image/png"
              ? await outPdf.embedPng(item.bytes)
              : await outPdf.embedJpg(item.bytes);

          const frameY = cell.y + (cell.height - cell.imageHeight);
          const frameW = cell.width;
          const frameH = cell.imageHeight;

          if (frameW > 0 && frameH > 0) {
            page.drawRectangle({
              x: cell.x,
              y: frameY,
              width: frameW,
              height: frameH,
              color: rgb(
                palette.cellBg[0],
                palette.cellBg[1],
                palette.cellBg[2],
              ),
              borderColor: values.showBorder
                ? rgb(palette.border[0], palette.border[1], palette.border[2])
                : undefined,
              borderWidth: values.showBorder ? 0.7 : 0,
            });

            const pad = values.showBorder && frameW > 12 && frameH > 12 ? 3 : 0;
            const fit = computeScaleAndPlacement(
              embedded.width,
              embedded.height,
              Math.max(1, frameW - pad * 2),
              Math.max(1, frameH - pad * 2),
              "fit",
            );

            page.drawImage(embedded, {
              x: cell.x + pad + fit.x,
              y: frameY + pad + fit.y,
              width: fit.width,
              height: fit.height,
            });
          }

          if (values.showCaptions) {
            const fittedCaption = truncateWinAnsiToWidth(
              item.caption,
              font,
              8.5,
              cell.width,
            );
            if (fittedCaption) {
              const capWidth = font.widthOfTextAtSize(fittedCaption, 8.5);
              page.drawText(fittedCaption, {
                x: cell.x + Math.max(0, (cell.width - capWidth) / 2),
                y: cell.captionY,
                size: 8.5,
                font,
                color: rgb(
                  palette.muted[0],
                  palette.muted[1],
                  palette.muted[2],
                ),
              });
            }
          }
        }
      }

      outPdf.setTitle(cleanHeader || "Contact Sheet & Moodboard");
      outPdf.setCreator("PDF Studio");
      const saved = await outPdf.save();
      setOutputPdf({ bytes: saved, pageCount });
      toast.success(
        `Berhasil membuat PDF Contact Sheet (${pageCount} halaman, ${items.length} item).`,
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Gagal membuat PDF Contact Sheet.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setIsBuilding(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <LayoutGrid className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Contact Sheet &amp; Moodboard
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Susun banyak gambar (PNG, JPG, WebP) maupun halaman PDF ke dalam
              grid portofolio, katalog, atau moodboard multi-halaman yang rapi.
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col justify-center rounded-2xl border-2 border-dashed border-[var(--c-border-strong)] bg-[var(--c-surface)] p-6 text-center transition-colors hover:border-[var(--c-accent)]">
          <input
            ref={imageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
            multiple
            onChange={(e) => void handleImageUpload(e)}
            className="sr-only"
          />
          <div className="mx-auto flex max-w-sm flex-col items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--c-surface-alt)] text-[var(--c-accent-ink)]">
              <ImagePlus className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-medium text-[var(--c-ink)]">
                Unggah Gambar (PNG, JPG, WebP)
              </p>
              <p className="mt-1 text-xs text-[var(--c-ink-muted)]">
                Bisa pilih banyak file sekaligus. WebP otomatis dikonversi ke
                PNG secara lokal.
              </p>
            </div>
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              className="mt-1 rounded-xl border border-[var(--c-border-strong)] bg-[var(--c-surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--c-ink)] transition-colors hover:border-[var(--c-accent)] hover:bg-[var(--c-surface)]"
            >
              Pilih Gambar
            </button>
          </div>
        </div>

        <PdfDropzone
          onFilesSelected={async (files) => {
            const file = files[0];
            if (!file) return;
            await handleImportPdfPages(file.name, await file.arrayBuffer());
          }}
          onUseActiveDoc={async (doc: ActiveDocument) => {
            await handleImportPdfPages(doc.name, doc.buffer);
          }}
          label="Atau ekstrak halaman PDF ke dalam grid"
          hint="Setiap halaman PDF akan menjadi satu frame yang bisa diurutkan dan diberi keterangan."
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--c-border-strong)] bg-[var(--c-surface-alt)] px-4 py-3">
        <p className="min-w-0 flex-1 text-xs leading-relaxed text-[var(--c-ink-muted)]">
          Belum punya berkas desain? Muat 4 kartu desain A5 contoh langsung ke
          grid contact sheet untuk mencoba tata letak dan ekspor PDF.
        </p>
        <button
          type="button"
          onClick={() => void handleLoadSampleCards()}
          disabled={isLoadingSample || isImportingPdf}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--c-accent)]/40 bg-[var(--c-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--c-accent-ink)] transition-colors hover:border-[var(--c-accent)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isLoadingSample ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          <span>Muat Contoh 4 Kartu Desain</span>
        </button>
      </div>

      {isImportingPdf && (
        <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
              Mengekstrak halaman PDF menjadi frame grid...
            </span>
            <span className="font-mono">{pdfImportProgress}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-indigo-500 transition-all"
              style={{ width: `${pdfImportProgress}%` }}
            />
          </div>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      <section
        aria-label="Pengaturan Grid Contact Sheet"
        className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">
            Pengaturan Tata Letak &amp; Kertas
          </h3>
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-400">Preset Grid:</span>
            {QUICK_GRID_PRESETS.map((preset) => {
              const active =
                values.cols === preset.cols && values.rows === preset.rows;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    setValues((prev) => ({
                      ...prev,
                      cols: preset.cols,
                      rows: preset.rows,
                    }))
                  }
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    active
                      ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                      : "border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="mb-1.5 text-xs font-medium text-slate-300">Kertas</p>
            <div className="flex gap-1.5">
              {(["A4", "A3", "Letter"] as const).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setField("paperPreset", preset)}
                  className={`flex-1 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                    values.paperPreset === preset
                      ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                      : "border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium text-slate-300">
              Orientasi
            </p>
            <div className="flex gap-1.5">
              {(
                [
                  { value: "portrait", label: "Portrait" },
                  { value: "landscape", label: "Landscape" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setField("orientation", opt.value)}
                  className={`flex-1 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                    values.orientation === opt.value
                      ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                      : "border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor={colsId}
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Kolom (1-6)
            </label>
            <input
              id={colsId}
              type="number"
              min={1}
              max={6}
              step={1}
              value={values.cols}
              onChange={(e) => setField("cols", Number(e.target.value))}
              aria-invalid={Boolean(fieldErrors.cols)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
            {fieldErrors.cols && (
              <p role="alert" className="mt-1 text-xs text-rose-400">
                {fieldErrors.cols}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor={rowsId}
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Baris (1-6)
            </label>
            <input
              id={rowsId}
              type="number"
              min={1}
              max={6}
              step={1}
              value={values.rows}
              onChange={(e) => setField("rows", Number(e.target.value))}
              aria-invalid={Boolean(fieldErrors.rows)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
            {fieldErrors.rows && (
              <p role="alert" className="mt-1 text-xs text-rose-400">
                {fieldErrors.rows}
              </p>
            )}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor={marginId}
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Margin (mm, 5-30)
            </label>
            <input
              id={marginId}
              type="number"
              min={5}
              max={30}
              step={1}
              value={values.marginMm}
              onChange={(e) => setField("marginMm", Number(e.target.value))}
              aria-invalid={Boolean(fieldErrors.marginMm)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
            {fieldErrors.marginMm && (
              <p role="alert" className="mt-1 text-xs text-rose-400">
                {fieldErrors.marginMm}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor={gapId}
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Jarak Antar Sel (mm, 2-20)
            </label>
            <input
              id={gapId}
              type="number"
              min={2}
              max={20}
              step={1}
              value={values.gapMm}
              onChange={(e) => setField("gapMm", Number(e.target.value))}
              aria-invalid={Boolean(fieldErrors.gapMm)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
            {fieldErrors.gapMm && (
              <p role="alert" className="mt-1 text-xs text-rose-400">
                {fieldErrors.gapMm}
              </p>
            )}
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor={headerId}
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Judul Header Halaman (opsional)
            </label>
            <input
              id={headerId}
              type="text"
              maxLength={100}
              placeholder="Portofolio & Moodboard"
              value={values.headerTitle}
              onChange={(e) => setField("headerTitle", e.target.value)}
              aria-invalid={Boolean(fieldErrors.headerTitle)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
            {fieldErrors.headerTitle && (
              <p role="alert" className="mt-1 text-xs text-rose-400">
                {fieldErrors.headerTitle}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-800 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-300">
              Latar Belakang:
            </span>
            {(["white", "paper", "dark"] as const).map((tone) => (
              <button
                key={tone}
                type="button"
                onClick={() => setField("bgTone", tone)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  values.bgTone === tone
                    ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                    : "border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800"
                }`}
              >
                {CONTACT_SHEET_TONES[tone].label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-200">
              <input
                type="checkbox"
                checked={values.showCaptions}
                onChange={(e) => setField("showCaptions", e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
              />
              <span>Tampilkan keterangan</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-200">
              <input
                type="checkbox"
                checked={values.showBorder}
                onChange={(e) => setField("showBorder", e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
              />
              <span>Bingkai tipis</span>
            </label>
          </div>
        </div>
      </section>

      {items.length > 0 && (
        <section
          aria-label="Daftar Frame Contact Sheet"
          className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Daftar Item ({items.length})
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Estimasi {estimatedPages} halaman {values.paperPreset}{" "}
                {values.orientation} ({values.cols}&times;{values.rows} per
                halaman).
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleClearAll()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-rose-500/40 hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Bersihkan</span>
            </button>
          </div>

          <ul className="space-y-2.5">
            {items.map((item, idx) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3"
              >
                <img
                  src={item.previewUrl}
                  alt={item.caption || `Item ${idx + 1}`}
                  className="h-14 w-14 shrink-0 rounded-lg border border-slate-800 bg-slate-900 object-contain"
                />

                <div className="min-w-[180px] flex-1 space-y-1">
                  <input
                    type="text"
                    value={item.caption}
                    onChange={(e) => updateCaption(item.id, e.target.value)}
                    aria-label={`Keterangan item ${idx + 1}`}
                    placeholder={`Keterangan item #${idx + 1}`}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                  />
                  <p className="flex items-center gap-2 text-[11px] text-slate-400">
                    <span className="font-mono">#{idx + 1}</span>
                    <span>&middot;</span>
                    <span>{item.sourceLabel}</span>
                    <span>&middot;</span>
                    <span className="font-mono">
                      {item.width}&times;{item.height} px
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveItem(idx, -1)}
                    aria-label={`Naikkan ${item.caption || idx + 1}`}
                    className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 disabled:opacity-40"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === items.length - 1}
                    onClick={() => moveItem(idx, 1)}
                    aria-label={`Turunkan ${item.caption || idx + 1}`}
                    className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 disabled:opacity-40"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeItem(item.id)}
                    aria-label={`Hapus ${item.caption || idx + 1}`}
                    className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:border-rose-500/40 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="pt-1">
            <button
              type="button"
              disabled={isBuilding || !isValid}
              onClick={() => void handleBuildContactSheet()}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:opacity-50"
            >
              {isBuilding ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Menyusun PDF Contact Sheet...</span>
                </>
              ) : (
                <>
                  <FileImage className="h-4 w-4" />
                  <span>Buat PDF Contact Sheet</span>
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {items.length === 0 && (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/40 p-6 text-xs text-slate-400">
          <FileText className="h-4 w-4 shrink-0 text-slate-500" />
          <span>
            Tambahkan gambar atau halaman PDF di atas untuk mulai menyusun
            Contact Sheet.
          </span>
        </div>
      )}

      {outputPdf && (
        <OutputRelayBar
          outputBytes={outputPdf.bytes}
          sourceName={sourceName}
          defaultSuffix="contact-sheet"
          pageCount={outputPdf.pageCount}
          currentTool="/contact-sheet"
        />
      )}
    </div>
  );
}
