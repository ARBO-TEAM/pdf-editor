import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Diff,
  FileDown,
  Layers,
  Loader2,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { PDFDocument } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import { semanticSearchPages } from "../lib/ai-lazy";
import {
  extractPageText,
  loadPdfDocument,
  renderPageToCanvas,
} from "../lib/pdf-worker";
import { generateSampleComparePair } from "../lib/sample-pdfs";

type CompareMode = "side-by-side" | "pixel-diff" | "overlay-rb";

interface CompareSlot {
  name: string;
  proxy: PDFDocumentProxy;
  numPages: number;
}

interface OffscreenCache {
  slotA: CompareSlot;
  slotB: CompareSlot;
  pageA: number;
  pageB: number;
  zoom: number;
  offA: HTMLCanvasElement;
  offB: HTMLCanvasElement;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.25;
const PIXEL_DIFF_THRESHOLD = 28;
const MIN_NUDGE_PX = -60;
const MAX_NUDGE_PX = 60;
const NOISE_INK_THRESHOLD = 0.06;
const DIFF_INK_THRESHOLD = 0.12;

function clampNudge(value: number): number {
  return Math.max(MIN_NUDGE_PX, Math.min(MAX_NUDGE_PX, Math.round(value)));
}

function computePixelDiffFrame(
  dataA: Uint8ClampedArray,
  dataB: Uint8ClampedArray,
  width: number,
  height: number,
): { out: Uint8ClampedArray<ArrayBuffer>; changedPixels: number } {
  const totalPixels = width * height;
  const out = new Uint8ClampedArray(totalPixels * 4);
  let changedPixels = 0;

  for (let i = 0; i < totalPixels; i++) {
    const offset = i * 4;
    const rA = dataA[offset] ?? 255;
    const gA = dataA[offset + 1] ?? 255;
    const bA = dataA[offset + 2] ?? 255;
    const rB = dataB[offset] ?? 255;
    const gB = dataB[offset + 1] ?? 255;
    const bB = dataB[offset + 2] ?? 255;

    const delta = Math.abs(rA - rB) + Math.abs(gA - gB) + Math.abs(bA - bB);

    if (delta > PIXEL_DIFF_THRESHOLD) {
      changedPixels += 1;
      out[offset] = 239;
      out[offset + 1] = 68;
      out[offset + 2] = 68;
      out[offset + 3] = 255;
    } else {
      const lum = Math.round((rA + gA + bA) / 3);
      const muted = Math.min(255, Math.round(lum * 0.35 + 165));
      out[offset] = muted;
      out[offset + 1] = muted;
      out[offset + 2] = muted;
      out[offset + 3] = 255;
    }
  }

  return { out, changedPixels };
}

function computeOverlayRbFrame(
  dataA: Uint8ClampedArray,
  dataB: Uint8ClampedArray,
  width: number,
  height: number,
): { out: Uint8ClampedArray<ArrayBuffer>; changedPixels: number } {
  const totalPixels = width * height;
  const out = new Uint8ClampedArray(totalPixels * 4);
  let changedPixels = 0;

  for (let i = 0; i < totalPixels; i++) {
    const offset = i * 4;
    const rA = dataA[offset] ?? 255;
    const gA = dataA[offset + 1] ?? 255;
    const bA = dataA[offset + 2] ?? 255;
    const rB = dataB[offset] ?? 255;
    const gB = dataB[offset + 1] ?? 255;
    const bB = dataB[offset + 2] ?? 255;

    const rawInkA = 1 - (0.299 * rA + 0.587 * gA + 0.114 * bA) / 255;
    const rawInkB = 1 - (0.299 * rB + 0.587 * gB + 0.114 * bB) / 255;
    const inkA = rawInkA < NOISE_INK_THRESHOLD ? 0 : Math.min(1, rawInkA);
    const inkB = rawInkB < NOISE_INK_THRESHOLD ? 0 : Math.min(1, rawInkB);

    if (Math.abs(inkA - inkB) > DIFF_INK_THRESHOLD) {
      changedPixels += 1;
    }

    const common = Math.min(inkA, inkB);
    const onlyA = inkA - common;
    const onlyB = inkB - common;

    // Multiplicative tinting over white keeps anti-aliased CAD edges sharp and overlapping lines dark gray.
    const commonT = 1 - common * 0.86;
    const redR = 1 - onlyA * 0.08;
    const redG = 1 - onlyA * 0.86;
    const redB = 1 - onlyA * 0.86;
    const blueR = 1 - onlyB * 0.88;
    const blueG = 1 - onlyB * 0.58;
    const blueB = 1 - onlyB * 0.06;

    out[offset] = Math.round(255 * commonT * redR * blueR);
    out[offset + 1] = Math.round(255 * commonT * redG * blueG);
    out[offset + 2] = Math.round(255 * commonT * redB * blueB);
    out[offset + 3] = 255;
  }

  return { out, changedPixels };
}

async function canvasToPngBytes(
  canvas: HTMLCanvasElement,
): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) {
        resolve(result);
      } else {
        reject(new Error("Gagal mengonversi kanvas perbandingan ke PNG."));
      }
    }, "image/png");
  });
  return new Uint8Array(await blob.arrayBuffer());
}

type SummaryStatus =
  "Sama" | "Berubah" | "Banyak Berubah" | "Hanya di A" | "Hanya di B";

interface SummaryRow {
  page: number;
  diffPercent: number | null;
  status: SummaryStatus;
}

const SUMMARY_ZOOM = 0.5;

function classifyDiff(percent: number): SummaryStatus {
  if (percent < 0.1) return "Sama";
  if (percent <= 2) return "Berubah";
  return "Banyak Berubah";
}

function computeInkDiffRatio(
  dataA: Uint8ClampedArray,
  dataB: Uint8ClampedArray,
  totalPixels: number,
): number {
  let changed = 0;
  for (let i = 0; i < totalPixels; i++) {
    const o = i * 4;
    const rawA =
      1 -
      (0.299 * (dataA[o] ?? 255) +
        0.587 * (dataA[o + 1] ?? 255) +
        0.114 * (dataA[o + 2] ?? 255)) /
        255;
    const rawB =
      1 -
      (0.299 * (dataB[o] ?? 255) +
        0.587 * (dataB[o + 1] ?? 255) +
        0.114 * (dataB[o + 2] ?? 255)) /
        255;
    const inkA = rawA < NOISE_INK_THRESHOLD ? 0 : Math.min(1, rawA);
    const inkB = rawB < NOISE_INK_THRESHOLD ? 0 : Math.min(1, rawB);
    if (Math.abs(inkA - inkB) > DIFF_INK_THRESHOLD) changed += 1;
  }
  return (changed / Math.max(1, totalPixels)) * 100;
}

async function diffPagePair(
  a: PDFDocumentProxy,
  b: PDFDocumentProxy,
  page: number,
): Promise<number> {
  const offA = document.createElement("canvas");
  const offB = document.createElement("canvas");
  await renderPageToCanvas(a, page, offA, SUMMARY_ZOOM);
  await renderPageToCanvas(b, page, offB, SUMMARY_ZOOM);
  const width = Math.max(offA.width, offB.width);
  const height = Math.max(offA.height, offB.height);
  const norm = (src: HTMLCanvasElement) => {
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("Kanvas 2D tidak tersedia.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(src, 0, 0);
    return ctx.getImageData(0, 0, width, height).data;
  };
  return computeInkDiffRatio(norm(offA), norm(offB), width * height);
}

function summaryToCsv(rows: SummaryRow[]): string {
  const lines = ["Halaman,Perbedaan (%),Status"];
  for (const r of rows) {
    lines.push(
      `${r.page},${r.diffPercent === null ? "" : r.diffPercent.toFixed(2)},${r.status}`,
    );
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function ComparePage() {
  const [slotA, setSlotA] = useState<CompareSlot | null>(null);
  const [slotB, setSlotB] = useState<CompareSlot | null>(null);
  const [mode, setMode] = useState<CompareMode>("side-by-side");
  const [pageA, setPageA] = useState(1);
  const [pageB, setPageB] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingSample, setIsLoadingSample] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isAligning, setIsAligning] = useState(false);
  const [alignStatus, setAlignStatus] = useState("");
  const [matchBadge, setMatchBadge] = useState<string | null>(null);
  const [matchMessage, setMatchMessage] = useState<string | null>(null);
  const [diffRatio, setDiffRatio] = useState<number | null>(null);
  const [overlayPdfBytes, setOverlayPdfBytes] = useState<Uint8Array | null>(
    null,
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canvasARef = useRef<HTMLCanvasElement>(null);
  const canvasBRef = useRef<HTMLCanvasElement>(null);
  const diffCanvasRef = useRef<HTMLCanvasElement>(null);
  const scrollARef = useRef<HTMLDivElement>(null);
  const scrollBRef = useRef<HTMLDivElement>(null);
  const syncingScrollRef = useRef(false);
  const proxyARef = useRef<PDFDocumentProxy | null>(null);
  const proxyBRef = useRef<PDFDocumentProxy | null>(null);
  const offscreenCacheRef = useRef<OffscreenCache | null>(null);
  const renderTicketRef = useRef(0);
  const alignTicketRef = useRef(0);
  const exportTicketRef = useRef(0);
  const summaryTicketRef = useRef(0);
  const [summaryRows, setSummaryRows] = useState<SummaryRow[] | null>(null);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [summaryProgress, setSummaryProgress] = useState(0);

  useEffect(() => {
    setSummaryRows(null);
    setIsSummarizing(false);
    setSummaryProgress(0);
    return () => {
      summaryTicketRef.current += 1;
    };
  }, [slotA, slotB]);

  useEffect(() => {
    return () => {
      offscreenCacheRef.current = null;
      proxyARef.current?.cleanup().catch(() => {});
      proxyBRef.current?.cleanup().catch(() => {});
    };
  }, []);

  const loadSlot = async (
    side: "A" | "B",
    name: string,
    buffer: ArrayBuffer,
  ): Promise<boolean> => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const proxy = await loadPdfDocument(buffer);
      if (side === "A") {
        if (proxyARef.current) {
          await proxyARef.current.cleanup();
        }
        proxyARef.current = proxy;
        setSlotA({ name, proxy, numPages: proxy.numPages });
      } else {
        if (proxyBRef.current) {
          await proxyBRef.current.cleanup();
        }
        proxyBRef.current = proxy;
        setSlotB({ name, proxy, numPages: proxy.numPages });
      }
      alignTicketRef.current += 1;
      exportTicketRef.current += 1;
      offscreenCacheRef.current = null;
      setPageA(1);
      setPageB(1);
      setOffsetX(0);
      setOffsetY(0);
      setMatchBadge(null);
      setMatchMessage(null);
      setOverlayPdfBytes(null);
      return true;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : `Gagal memuat dokumen ${side}.`;
      setErrorMsg(message);
      toast.error(message);
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const handleLoadSamplePair = async () => {
    if (isLoadingSample || isLoading) {
      return;
    }
    setIsLoadingSample(true);
    setErrorMsg(null);
    try {
      const [revA, revB] = await generateSampleComparePair();
      const [bufA, bufB] = await Promise.all([
        revA.arrayBuffer(),
        revB.arrayBuffer(),
      ]);
      const okA = await loadSlot("A", revA.name, bufA);
      const okB = await loadSlot("B", revB.name, bufB);
      if (okA && okB) {
        toast.success("Contoh Rev A & Rev B berhasil dimuat.");
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal membuat contoh Rev A & Rev B.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsLoadingSample(false);
    }
  };

  const clearSlot = async (side: "A" | "B") => {
    if (side === "A") {
      if (proxyARef.current) {
        await proxyARef.current.cleanup();
        proxyARef.current = null;
      }
      setSlotA(null);
    } else {
      if (proxyBRef.current) {
        await proxyBRef.current.cleanup();
        proxyBRef.current = null;
      }
      setSlotB(null);
    }
    alignTicketRef.current += 1;
    exportTicketRef.current += 1;
    offscreenCacheRef.current = null;
    setPageA(1);
    setPageB(1);
    setOffsetX(0);
    setOffsetY(0);
    setMatchBadge(null);
    setMatchMessage(null);
    setDiffRatio(null);
    setOverlayPdfBytes(null);
  };

  const maxPages = Math.max(slotA?.numPages ?? 0, slotB?.numPages ?? 0);

  useEffect(() => {
    exportTicketRef.current += 1;
    setOverlayPdfBytes(null);

    if (!slotA || !slotB) {
      return;
    }

    const ticket = ++renderTicketRef.current;
    setIsRendering(true);
    setErrorMsg(null);

    const run = async () => {
      if (mode === "side-by-side") {
        setDiffRatio(null);
        if (canvasARef.current && pageA <= slotA.numPages) {
          await renderPageToCanvas(
            slotA.proxy,
            pageA,
            canvasARef.current,
            zoom,
          );
        }
        if (canvasBRef.current && pageB <= slotB.numPages) {
          await renderPageToCanvas(
            slotB.proxy,
            pageB,
            canvasBRef.current,
            zoom,
          );
        }
        return;
      }

      const cached = offscreenCacheRef.current;
      let offA: HTMLCanvasElement;
      let offB: HTMLCanvasElement;

      if (
        cached &&
        cached.slotA === slotA &&
        cached.slotB === slotB &&
        cached.pageA === pageA &&
        cached.pageB === pageB &&
        cached.zoom === zoom
      ) {
        offA = cached.offA;
        offB = cached.offB;
      } else {
        offA = document.createElement("canvas");
        offB = document.createElement("canvas");

        if (pageA <= slotA.numPages) {
          await renderPageToCanvas(slotA.proxy, pageA, offA, zoom);
        } else {
          offA.width = 1;
          offA.height = 1;
        }

        if (pageB <= slotB.numPages) {
          await renderPageToCanvas(slotB.proxy, pageB, offB, zoom);
        } else {
          offB.width = 1;
          offB.height = 1;
        }

        if (ticket !== renderTicketRef.current) {
          return;
        }

        offscreenCacheRef.current = {
          slotA,
          slotB,
          pageA,
          pageB,
          zoom,
          offA,
          offB,
        };
      }

      if (ticket !== renderTicketRef.current || !diffCanvasRef.current) {
        return;
      }

      const width = Math.max(offA.width, offB.width);
      const height = Math.max(offA.height, offB.height);
      const normA = document.createElement("canvas");
      const normB = document.createElement("canvas");
      normA.width = width;
      normA.height = height;
      normB.width = width;
      normB.height = height;

      const ctxA = normA.getContext("2d");
      const ctxB = normB.getContext("2d");
      const diffCtx = diffCanvasRef.current.getContext("2d");
      if (!ctxA || !ctxB || !diffCtx) {
        return;
      }

      ctxA.fillStyle = "#ffffff";
      ctxA.fillRect(0, 0, width, height);
      ctxA.drawImage(offA, 0, 0);

      ctxB.fillStyle = "#ffffff";
      ctxB.fillRect(0, 0, width, height);
      ctxB.drawImage(
        offB,
        mode === "overlay-rb" ? offsetX : 0,
        mode === "overlay-rb" ? offsetY : 0,
      );

      const dataA = ctxA.getImageData(0, 0, width, height).data;
      const dataB = ctxB.getImageData(0, 0, width, height).data;
      const { out, changedPixels } =
        mode === "overlay-rb"
          ? computeOverlayRbFrame(dataA, dataB, width, height)
          : computePixelDiffFrame(dataA, dataB, width, height);

      diffCanvasRef.current.width = width;
      diffCanvasRef.current.height = height;
      diffCtx.putImageData(new ImageData(out, width, height), 0, 0);
      setDiffRatio((changedPixels / Math.max(1, width * height)) * 100);
    };

    run()
      .catch((err) => {
        if (ticket === renderTicketRef.current) {
          setErrorMsg(
            err instanceof Error ? err.message : "Gagal membandingkan halaman.",
          );
        }
      })
      .finally(() => {
        if (ticket === renderTicketRef.current) {
          setIsRendering(false);
        }
      });
  }, [slotA, slotB, mode, pageA, pageB, zoom, offsetX, offsetY]);

  const handleExportOverlayPdf = async () => {
    const canvas = diffCanvasRef.current;
    if (
      !slotA ||
      !slotB ||
      mode === "side-by-side" ||
      !canvas ||
      canvas.width <= 0 ||
      canvas.height <= 0 ||
      isRendering ||
      isExporting
    ) {
      return;
    }

    const ticket = ++exportTicketRef.current;
    setIsExporting(true);
    setErrorMsg(null);

    try {
      const pngBytes = await canvasToPngBytes(canvas);
      if (ticket !== exportTicketRef.current) return;

      let pageWidth = Math.max(1, canvas.width / zoom);
      let pageHeight = Math.max(1, canvas.height / zoom);

      if (pageA <= slotA.numPages) {
        const sourcePage = await slotA.proxy.getPage(pageA);
        if (ticket !== exportTicketRef.current) return;
        const baseViewport = sourcePage.getViewport({ scale: 1 });
        if (baseViewport.width > 0) {
          const aspect = canvas.height / canvas.width;
          pageWidth = Math.max(baseViewport.width, canvas.width / zoom);
          pageHeight = pageWidth * aspect;
        }
      }

      const pdfDoc = await PDFDocument.create();
      const pngImage = await pdfDoc.embedPng(pngBytes);
      const pdfPage = pdfDoc.addPage([pageWidth, pageHeight]);
      pdfPage.drawImage(pngImage, {
        x: 0,
        y: 0,
        width: pageWidth,
        height: pageHeight,
      });

      const savedBytes = await pdfDoc.save();
      if (ticket !== exportTicketRef.current) return;
      setOverlayPdfBytes(savedBytes);
      toast.success("PDF overlay perbandingan siap diunduh.");
    } catch (err) {
      if (ticket === exportTicketRef.current) {
        const message =
          err instanceof Error
            ? err.message
            : "Gagal mengekspor PDF overlay perbandingan.";
        setErrorMsg(message);
        toast.error(message);
      }
    } finally {
      if (ticket === exportTicketRef.current) {
        setIsExporting(false);
      }
    }
  };

  const handleSummarize = async () => {
    if (!slotA || !slotB || isSummarizing) return;
    const ticket = ++summaryTicketRef.current;
    const total = Math.max(slotA.numPages, slotB.numPages);
    const rows: SummaryRow[] = [];
    setIsSummarizing(true);
    setSummaryRows(null);
    setSummaryProgress(0);
    try {
      for (let page = 1; page <= total; page++) {
        if (ticket !== summaryTicketRef.current) return;
        if (page > slotA.numPages) {
          rows.push({ page, diffPercent: null, status: "Hanya di B" });
        } else if (page > slotB.numPages) {
          rows.push({ page, diffPercent: null, status: "Hanya di A" });
        } else {
          const percent = await diffPagePair(slotA.proxy, slotB.proxy, page);
          rows.push({
            page,
            diffPercent: percent,
            status: classifyDiff(percent),
          });
        }
        if (ticket !== summaryTicketRef.current) return;
        setSummaryProgress(page / total);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      if (ticket !== summaryTicketRef.current) return;
      setSummaryRows(rows);
      const count = (s: SummaryStatus) =>
        rows.filter((r) => r.status === s).length;
      toast.success(
        `Ringkasan selesai: ${count("Sama")} sama, ${count("Berubah")} berubah, ${count("Banyak Berubah")} banyak berubah, ${count("Hanya di A") + count("Hanya di B")} hanya di satu dokumen.`,
      );
    } catch (err) {
      if (ticket === summaryTicketRef.current) {
        toast.error(
          err instanceof Error ? err.message : "Gagal membuat ringkasan.",
        );
      }
    } finally {
      if (ticket === summaryTicketRef.current) {
        setIsSummarizing(false);
      }
    }
  };

  const handleCancelSummary = () => {
    summaryTicketRef.current += 1;
    setIsSummarizing(false);
    setSummaryProgress(0);
  };

  const handleDownloadSummary = () => {
    if (!summaryRows) return;
    const blob = new Blob([summaryToCsv(summaryRows)], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ringkasan-perubahan.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const goToSyncedPage = (nextPage: number) => {
    if (!slotA || !slotB) return;
    const clamped = Math.max(1, Math.min(maxPages, nextPage));
    setPageA(clamped);
    setPageB(Math.min(slotB.numPages, clamped));
    setMatchBadge(null);
    setMatchMessage(null);
  };

  const handleAlignWithAi = async () => {
    if (!slotA || !slotB || isAligning || pageA > slotA.numPages) {
      return;
    }

    const ticket = ++alignTicketRef.current;
    setIsAligning(true);
    setMatchBadge(null);
    setMatchMessage(null);
    setAlignStatus("Mengekstrak teks halaman...");

    try {
      const textA = await extractPageText(slotA.proxy, pageA);
      if (ticket !== alignTicketRef.current) return;

      if (!textA.trim()) {
        const message = `Halaman ${pageA} Dokumen A tidak memiliki teks yang dapat diekstrak.`;
        setMatchMessage(message);
        toast.info(message);
        return;
      }

      const pagesB: Array<{ page: number; text: string }> = [];
      for (let p = 1; p <= slotB.numPages; p++) {
        const text = await extractPageText(slotB.proxy, p);
        if (ticket !== alignTicketRef.current) return;
        pagesB.push({ page: p, text });
      }

      const ranked = await semanticSearchPages(textA, pagesB, (_p, status) => {
        if (ticket !== alignTicketRef.current) return;
        setAlignStatus(
          status === "running"
            ? "Mencocokkan halaman (AI)..."
            : "Memuat model semantik AI...",
        );
      });
      if (ticket !== alignTicketRef.current) return;

      const bestMatch = ranked[0];
      if (!bestMatch) {
        const message =
          "Tidak ditemukan teks yang cocok pada Dokumen B untuk dicocokkan.";
        setMatchMessage(message);
        toast.info(message);
        return;
      }

      setPageB(bestMatch.page);
      const badgeText = `Cocok dengan Hal. ${bestMatch.page} (${Math.round(bestMatch.score * 100)}%)`;
      setMatchBadge(badgeText);
      toast.success(badgeText);
    } catch (err) {
      if (ticket === alignTicketRef.current) {
        const message =
          err instanceof Error
            ? err.message
            : "Gagal mencocokkan halaman dengan AI.";
        setMatchMessage(message);
        toast.error(message);
      }
    } finally {
      if (ticket === alignTicketRef.current) {
        setIsAligning(false);
        setAlignStatus("");
      }
    }
  };

  const handleSyncScroll = useCallback((source: "A" | "B") => {
    if (syncingScrollRef.current) {
      return;
    }
    const srcEl = source === "A" ? scrollARef.current : scrollBRef.current;
    const dstEl = source === "A" ? scrollBRef.current : scrollARef.current;
    if (!srcEl || !dstEl) {
      return;
    }

    syncingScrollRef.current = true;
    dstEl.scrollTop = srcEl.scrollTop;
    dstEl.scrollLeft = srcEl.scrollLeft;
    requestAnimationFrame(() => {
      syncingScrollRef.current = false;
    });
  }, []);

  const clampZoom = (next: number) =>
    Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(next * 100) / 100));

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold text-slate-100">Bandingkan PDF</h2>
        <p className="text-sm text-slate-400">
          Muat dua dokumen PDF untuk membandingkan berdampingan, mendeteksi
          selisih piksel, atau overlay revisi gambar teknik Merah/Biru.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--c-border-strong)] bg-[var(--c-surface-alt)] px-4 py-3">
        <p className="min-w-0 flex-1 text-xs leading-relaxed text-[var(--c-ink-muted)]">
          Cocok untuk membandingkan dua revisi gambar kerja atau dokumen PDF
          (Rev A vs Rev B) secara berdampingan, selisih piksel, atau overlay
          Merah/Biru.
        </p>
        <button
          type="button"
          onClick={() => void handleLoadSamplePair()}
          disabled={isLoadingSample || isLoading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--c-accent)]/40 bg-[var(--c-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--c-accent-ink)] transition-colors hover:border-[var(--c-accent)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isLoadingSample ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          <span>Muat Contoh Rev A &amp; Rev B</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-200">
              Dokumen A (Asli)
            </h3>
            {slotA && (
              <button
                type="button"
                onClick={() => void clearSlot("A")}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-rose-500/50 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Ganti</span>
              </button>
            )}
          </div>

          {slotA ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
              <p className="truncate text-sm font-medium text-slate-100">
                {slotA.name}
              </p>
              <p className="text-xs text-slate-400">{slotA.numPages} halaman</p>
            </div>
          ) : (
            <PdfDropzone
              allowActiveDoc={true}
              label="Pilih Dokumen A"
              onFilesSelected={async (files) => {
                const file = files[0];
                if (file) {
                  await loadSlot("A", file.name, await file.arrayBuffer());
                }
              }}
              onUseActiveDoc={(doc) => {
                void loadSlot("A", doc.name, doc.buffer);
              }}
            />
          )}
        </div>

        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-200">
              Dokumen B (Pembanding)
            </h3>
            {slotB && (
              <button
                type="button"
                onClick={() => void clearSlot("B")}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-rose-500/50 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Ganti</span>
              </button>
            )}
          </div>

          {slotB ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
              <p className="truncate text-sm font-medium text-slate-100">
                {slotB.name}
              </p>
              <p className="text-xs text-slate-400">{slotB.numPages} halaman</p>
            </div>
          ) : (
            <PdfDropzone
              allowActiveDoc={true}
              label="Pilih Dokumen B"
              onFilesSelected={async (files) => {
                const file = files[0];
                if (file) {
                  await loadSlot("B", file.name, await file.arrayBuffer());
                }
              }}
              onUseActiveDoc={(doc) => {
                void loadSlot("B", doc.name, doc.buffer);
              }}
            />
          )}
        </div>
      </div>

      {isLoading && (
        <div className="flex items-center gap-2 text-sm text-indigo-300">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Memuat dokumen...</span>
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

      {slotA && slotB && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/80 p-3.5">
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
              <button
                type="button"
                onClick={() => setMode("side-by-side")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  mode === "side-by-side"
                    ? "bg-indigo-500 text-white"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                <span>Berdampingan</span>
              </button>
              <button
                type="button"
                onClick={() => setMode("pixel-diff")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  mode === "pixel-diff"
                    ? "bg-indigo-500 text-white"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                <Diff className="h-3.5 w-3.5" />
                <span>Selisih Piksel</span>
              </button>
              <button
                type="button"
                onClick={() => setMode("overlay-rb")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  mode === "overlay-rb"
                    ? "bg-indigo-500 text-white"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Overlay Merah/Biru</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {diffRatio !== null && (
                <span className="rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-medium text-rose-300">
                  Perbedaan piksel: {diffRatio.toFixed(2)}%
                </span>
              )}

              {matchBadge && (
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
                  {matchBadge}
                </span>
              )}

              <button
                type="button"
                onClick={() => void handleAlignWithAi()}
                disabled={isAligning || pageA > slotA.numPages}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isAligning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Search className="h-3.5 w-3.5" />
                )}
                <span>
                  {isAligning
                    ? alignStatus || "Mencocokkan..."
                    : "Cocokkan Halaman Terdekat (AI)"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleExportOverlayPdf()}
                disabled={
                  mode === "side-by-side" ||
                  isRendering ||
                  isExporting ||
                  diffRatio === null
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isExporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileDown className="h-3.5 w-3.5" />
                )}
                <span>
                  {isExporting ? "Menyimpan PDF..." : "Simpan Overlay PDF"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleSummarize()}
                disabled={isSummarizing}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isSummarizing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Diff className="h-3.5 w-3.5" />
                )}
                <span>Ringkasan Perubahan</span>
              </button>

              <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
                <button
                  type="button"
                  aria-label="Halaman sebelumnya"
                  onClick={() => goToSyncedPage(pageA - 1)}
                  disabled={pageA <= 1}
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="px-2 text-xs text-slate-300">
                  {pageA === pageB
                    ? `Hal ${pageA} / ${maxPages}`
                    : `Hal A:${pageA} | B:${pageB}`}
                </span>
                <button
                  type="button"
                  aria-label="Halaman berikutnya"
                  onClick={() => goToSyncedPage(pageA + 1)}
                  disabled={pageA >= maxPages}
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
                <button
                  type="button"
                  aria-label="Perkecil"
                  onClick={() => setZoom((z) => clampZoom(z - ZOOM_STEP))}
                  disabled={zoom <= MIN_ZOOM}
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <span className="min-w-12 text-center text-xs text-slate-300">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  aria-label="Perbesar"
                  onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))}
                  disabled={zoom >= MAX_ZOOM}
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {(isSummarizing || summaryRows) && (
            <div className="space-y-3 rounded-2xl border border-slate-800/80 bg-slate-900/70 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100">
                  Tabel Ringkasan Perubahan
                </h3>
                {summaryRows && (
                  <button
                    type="button"
                    onClick={handleDownloadSummary}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    Unduh Ringkasan (.csv)
                  </button>
                )}
              </div>
              {isSummarizing && (
                <div className="flex items-center gap-3">
                  <progress
                    aria-label="Kemajuan ringkasan"
                    value={Math.round(summaryProgress * 100)}
                    max={100}
                    className="h-2 flex-1"
                  />
                  <span className="text-xs text-slate-300">
                    {Math.round(summaryProgress * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelSummary}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
                  >
                    Batal
                  </button>
                </div>
              )}
              {summaryRows && (
                <div className="max-h-72 overflow-auto">
                  <table className="w-full text-left text-xs text-slate-200">
                    <thead className="sticky top-0 bg-slate-900 text-slate-400">
                      <tr>
                        <th className="px-2 py-1.5 font-medium">Halaman</th>
                        <th className="px-2 py-1.5 font-medium">
                          Perbedaan (%)
                        </th>
                        <th className="px-2 py-1.5 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summaryRows.map((row) => (
                        <tr
                          key={row.page}
                          className="cursor-pointer border-t border-slate-800 hover:bg-slate-800/60"
                          onClick={() => goToSyncedPage(row.page)}
                        >
                          <td className="px-2 py-1.5">
                            <button
                              type="button"
                              aria-label={`Buka halaman ${row.page}`}
                              className="font-medium text-indigo-300 hover:underline"
                              onClick={(e) => {
                                e.stopPropagation();
                                goToSyncedPage(row.page);
                              }}
                            >
                              {row.page}
                            </button>
                          </td>
                          <td className="px-2 py-1.5 font-mono">
                            {row.diffPercent === null
                              ? "-"
                              : row.diffPercent.toFixed(2)}
                          </td>
                          <td className="px-2 py-1.5">{row.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {mode === "overlay-rb" && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/70 px-4 py-3">
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <span className="font-medium text-slate-200">Geser X</span>
                  <button
                    type="button"
                    aria-label="Geser kiri 1 piksel"
                    onClick={() => setOffsetX((x) => clampNudge(x - 1))}
                    disabled={offsetX <= MIN_NUDGE_PX}
                    className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                  >
                    -
                  </button>
                  <input
                    type="range"
                    min={MIN_NUDGE_PX}
                    max={MAX_NUDGE_PX}
                    step={1}
                    value={offsetX}
                    onChange={(e) =>
                      setOffsetX(clampNudge(Number(e.target.value)))
                    }
                    aria-label="Geser horizontal Dokumen B"
                    className="w-28 accent-indigo-500"
                  />
                  <button
                    type="button"
                    aria-label="Geser kanan 1 piksel"
                    onClick={() => setOffsetX((x) => clampNudge(x + 1))}
                    disabled={offsetX >= MAX_NUDGE_PX}
                    className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                  >
                    +
                  </button>
                  <span className="min-w-12 text-right font-mono text-slate-200">
                    {offsetX > 0 ? `+${offsetX}` : offsetX} px
                  </span>
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <span className="font-medium text-slate-200">Geser Y</span>
                  <button
                    type="button"
                    aria-label="Geser atas 1 piksel"
                    onClick={() => setOffsetY((y) => clampNudge(y - 1))}
                    disabled={offsetY <= MIN_NUDGE_PX}
                    className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                  >
                    -
                  </button>
                  <input
                    type="range"
                    min={MIN_NUDGE_PX}
                    max={MAX_NUDGE_PX}
                    step={1}
                    value={offsetY}
                    onChange={(e) =>
                      setOffsetY(clampNudge(Number(e.target.value)))
                    }
                    aria-label="Geser vertikal Dokumen B"
                    className="w-28 accent-indigo-500"
                  />
                  <button
                    type="button"
                    aria-label="Geser bawah 1 piksel"
                    onClick={() => setOffsetY((y) => clampNudge(y + 1))}
                    disabled={offsetY >= MAX_NUDGE_PX}
                    className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                  >
                    +
                  </button>
                  <span className="min-w-12 text-right font-mono text-slate-200">
                    {offsetY > 0 ? `+${offsetY}` : offsetY} px
                  </span>
                </label>
              </div>

              <button
                type="button"
                onClick={() => {
                  setOffsetX(0);
                  setOffsetY(0);
                  toast.info("Posisi overlay direset.");
                }}
                disabled={offsetX === 0 && offsetY === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Posisi</span>
              </button>
            </div>
          )}

          {matchMessage && (
            <p
              role="status"
              className="rounded-xl border border-slate-700 bg-slate-900/70 px-4 py-2.5 text-xs text-slate-300"
            >
              {matchMessage}
            </p>
          )}

          {isRendering && (
            <div className="flex items-center gap-2 text-xs text-indigo-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Memproses tampilan perbandingan...</span>
            </div>
          )}

          {mode === "side-by-side" ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-400">
                  A: {slotA.name} (
                  {pageA <= slotA.numPages
                    ? `Hal ${pageA}`
                    : "Tidak ada halaman"}
                  )
                </p>
                <div
                  ref={scrollARef}
                  onScroll={() => handleSyncScroll("A")}
                  className="max-h-[65vh] overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-4"
                >
                  {pageA <= slotA.numPages ? (
                    <canvas
                      ref={canvasARef}
                      className="mx-auto rounded bg-white shadow-lg"
                    />
                  ) : (
                    <div className="flex h-64 items-center justify-center text-xs text-slate-500">
                      Dokumen A hanya memiliki {slotA.numPages} halaman.
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-400">
                  B: {slotB.name} (
                  {pageB <= slotB.numPages
                    ? `Hal ${pageB}`
                    : "Tidak ada halaman"}
                  )
                </p>
                <div
                  ref={scrollBRef}
                  onScroll={() => handleSyncScroll("B")}
                  className="max-h-[65vh] overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-4"
                >
                  {pageB <= slotB.numPages ? (
                    <canvas
                      ref={canvasBRef}
                      className="mx-auto rounded bg-white shadow-lg"
                    />
                  ) : (
                    <div className="flex h-64 items-center justify-center text-xs text-slate-500">
                      Dokumen B hanya memiliki {slotB.numPages} halaman.
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {mode === "overlay-rb" ? (
                <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-800/80 bg-slate-900/60 px-3.5 py-2 text-xs text-slate-300">
                  <span className="inline-flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-3 w-3 rounded-sm bg-[#eb2424]"
                    />
                    <span>Hanya di Dokumen A (Lama / Dihapus)</span>
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-3 w-3 rounded-sm bg-[#1f6bf0]"
                    />
                    <span>Hanya di Dokumen B (Baru / Ditambah)</span>
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-3 w-3 rounded-sm border border-slate-600 bg-[#242424]"
                    />
                    <span>Garis Cocok / Tidak Berubah</span>
                  </span>
                </div>
              ) : (
                <p className="text-xs text-slate-400">
                  Piksel yang berbeda antara Dokumen A dan B ditandai dengan
                  warna merah.
                </p>
              )}
              <div className="max-h-[70vh] overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-4">
                <canvas
                  ref={diffCanvasRef}
                  className="mx-auto rounded bg-white shadow-xl"
                />
              </div>
              {overlayPdfBytes && (
                <OutputRelayBar
                  outputBytes={overlayPdfBytes}
                  sourceName={slotA.name}
                  defaultSuffix="overlay-diff"
                  pageCount={1}
                  currentTool="/compare"
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
