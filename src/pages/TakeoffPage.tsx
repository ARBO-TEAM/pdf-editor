import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileUp,
  Loader2,
  MapPin,
  Pentagon,
  Redo2,
  Ruler,
  Save,
  Spline,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import type * as pdfjsLib from "pdfjs-dist";
import {
  type PointerEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import {
  type ActiveDocument,
  useActiveDocument,
} from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import {
  calibratePtPerMm,
  calibratePtPerMmByRatio,
  computeConcreteVolumeM3,
  computePrecastWeightTons,
  formatTakeoffCsv,
  measurePolygonAreaSqM,
  measurePolylineMm,
  measureSegmentMm,
  summarizeTakeoffByCategory,
  TAKEOFF_RAB_CATEGORIES,
  type NormPoint,
  type TakeoffUnitItem,
  type TakeoffUnitKind,
} from "../lib/construction-math";
import { formatOutputFilename, mmToPt } from "../lib/pdf-math";
import { loadPdfDocument, renderPageToCanvas } from "../lib/pdf-worker";
import {
  scaleCalibrationSchema,
  takeoffMeasurementConfigSchema,
} from "../lib/schemas";

type TakeoffTool = "calibrate" | "length" | "area" | "count";
type LengthInputUnit = "mm" | "m";

interface TakeoffCanvasItem extends TakeoffUnitItem {
  points: NormPoint[];
  colorHex: string;
}

interface ActiveCalibration {
  ptPerMm: number;
  source: "two-point" | "ratio";
  scaleDenominator?: number;
  knownLengthMm?: number;
  referencePage?: number;
  referencePoints?: [NormPoint, NormPoint];
}

const MIN_ZOOM = 0.75;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.25;
const SCALE_PRESETS = [50, 100, 200, 250] as const;

const TOOL_COLORS = {
  calibrate: "#d97706",
  length: "#2563eb",
  area: "#0d9488",
  count: "#dc2626",
} as const;

const TOOL_OPTIONS: ReadonlyArray<{
  id: TakeoffTool;
  label: string;
  hint: string;
  icon: typeof Ruler;
}> = [
  {
    id: "calibrate",
    label: "Kalibrasi Skala",
    hint: "Klik 2 titik acuan",
    icon: Ruler,
  },
  {
    id: "length",
    label: "Panjang",
    hint: "Polyline multi-titik",
    icon: Spline,
  },
  {
    id: "area",
    label: "Luas & Volume",
    hint: "Poligon min. 3 titik",
    icon: Pentagon,
  },
  {
    id: "count",
    label: "Hitung Unit",
    hint: "Klik pin bernomor",
    icon: MapPin,
  },
];

function createId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function hexToRgb01(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace("#", "");
  const r = Number.parseInt(clean.slice(0, 2), 16) || 0;
  const g = Number.parseInt(clean.slice(2, 4), 16) || 0;
  const b = Number.parseInt(clean.slice(4, 6), 16) || 0;
  return { r: r / 255, g: g / 255, b: b / 255 };
}

function getCentroid(points: ReadonlyArray<NormPoint>): NormPoint {
  if (points.length === 0) return { nx: 0.5, ny: 0.5 };
  let sx = 0;
  let sy = 0;
  for (const pt of points) {
    sx += pt.nx;
    sy += pt.ny;
  }
  return { nx: sx / points.length, ny: sy / points.length };
}

function getMidpoint(points: ReadonlyArray<NormPoint>): NormPoint {
  if (points.length === 0) return { nx: 0.5, ny: 0.5 };
  if (points.length === 1 && points[0]) return points[0];
  const midIdx = Math.floor((points.length - 1) / 2);
  const a = points[midIdx];
  const b = points[midIdx + 1] ?? a;
  if (!a || !b) return { nx: 0.5, ny: 0.5 };
  return { nx: (a.nx + b.nx) / 2, ny: (a.ny + b.ny) / 2 };
}

function formatCalibrationBadge(
  calibration: ActiveCalibration,
  zoom: number,
): string {
  const pxPerMm = calibration.ptPerMm * zoom;
  if (calibration.source === "ratio" && calibration.scaleDenominator) {
    return `Skala aktif: 1:${calibration.scaleDenominator} (${pxPerMm.toFixed(2)} px/mm)`;
  }
  const approxRatio = Math.max(1, Math.round(mmToPt(1) / calibration.ptPerMm));
  return `Skala aktif: ~1:${approxRatio} · 2 Titik (${pxPerMm.toFixed(2)} px/mm)`;
}

function formatCalibrationPdfTag(calibration: ActiveCalibration): string {
  if (calibration.source === "ratio" && calibration.scaleDenominator) {
    return `SKALA: 1:${calibration.scaleDenominator}`;
  }
  const approxRatio = Math.max(1, Math.round(mmToPt(1) / calibration.ptPerMm));
  return `SKALA: ~1:${approxRatio} (KALIBRASI 2 TITIK)`;
}

function drawCanvasPill(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  text: string,
  borderColor: string,
): void {
  ctx.save();
  ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
  const metrics = ctx.measureText(text);
  const padX = 6;
  const w = metrics.width + padX * 2;
  const h = 18;
  const x = Math.max(4, Math.min(ctx.canvas.width - w - 4, cx - w / 2));
  const y = Math.max(4, Math.min(ctx.canvas.height - h - 4, cy - h / 2));

  ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 4);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#1c1f23";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(text, x + padX, y + h / 2);
  ctx.restore();
}

function drawTakeoffOverlay(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  currentPage: number;
  pageSizePt: { width: number; height: number };
  items: ReadonlyArray<TakeoffCanvasItem>;
  activeCalibration: ActiveCalibration | null;
  tool: TakeoffTool;
  calPoints: ReadonlyArray<NormPoint>;
  calPage: number | null;
  knownLengthMm: number;
  draftPoints: ReadonlyArray<NormPoint>;
  hoverPoint: NormPoint | null;
  thicknessMm: number;
}): void {
  const {
    ctx,
    width,
    height,
    currentPage,
    pageSizePt,
    items,
    activeCalibration,
    tool,
    calPoints,
    calPage,
    knownLengthMm,
    draftPoints,
    hoverPoint,
    thicknessMm,
  } = params;

  ctx.clearRect(0, 0, width, height);

  const visibleCalPoints =
    calPoints.length > 0 && calPage === currentPage
      ? calPoints
      : activeCalibration?.referencePage === currentPage &&
          activeCalibration.referencePoints
        ? activeCalibration.referencePoints
        : [];

  if (visibleCalPoints.length > 0) {
    const p0 = visibleCalPoints[0];
    const p1 =
      visibleCalPoints[1] ?? (tool === "calibrate" ? hoverPoint : null);

    if (p0) {
      ctx.save();
      ctx.strokeStyle = TOOL_COLORS.calibrate;
      ctx.lineWidth = 2.5;
      if (!visibleCalPoints[1]) {
        ctx.setLineDash([6, 4]);
      }
      if (p1) {
        ctx.beginPath();
        ctx.moveTo(p0.nx * width, p0.ny * height);
        ctx.lineTo(p1.nx * width, p1.ny * height);
        ctx.stroke();

        if (Number.isFinite(knownLengthMm) && knownLengthMm > 0) {
          const midX = ((p0.nx + p1.nx) / 2) * width;
          const midY = ((p0.ny + p1.ny) / 2) * height - 14;
          drawCanvasPill(
            ctx,
            midX,
            midY,
            `Acuan: ${(knownLengthMm / 1000).toFixed(2)} m`,
            TOOL_COLORS.calibrate,
          );
        }
      }

      for (const pt of p1 ? [p0, p1] : [p0]) {
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = TOOL_COLORS.calibrate;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(pt.nx * width, pt.ny * height, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  const countOrdinalsByMark = new Map<string, number>();

  for (const item of items) {
    if (item.page !== currentPage) continue;

    if (item.kind === "length" && item.points.length >= 2) {
      ctx.save();
      ctx.strokeStyle = item.colorHex;
      ctx.lineWidth = 2.5;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      const first = item.points[0];
      if (first) {
        ctx.moveTo(first.nx * width, first.ny * height);
        for (let i = 1; i < item.points.length; i++) {
          const pt = item.points[i];
          if (pt) ctx.lineTo(pt.nx * width, pt.ny * height);
        }
      }
      ctx.stroke();

      ctx.fillStyle = item.colorHex;
      for (const pt of item.points) {
        ctx.beginPath();
        ctx.arc(pt.nx * width, pt.ny * height, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      const mid = getMidpoint(item.points);
      const lengthM = ((item.lengthMm ?? 0) / 1000).toFixed(2);
      const tag = item.pieceMark
        ? `${item.pieceMark}: ${lengthM} m`
        : `${lengthM} m`;
      drawCanvasPill(
        ctx,
        mid.nx * width,
        mid.ny * height - 12,
        tag,
        item.colorHex,
      );
      ctx.restore();
      continue;
    }

    if (item.kind === "area" && item.points.length >= 3) {
      ctx.save();
      ctx.beginPath();
      const first = item.points[0];
      if (first) {
        ctx.moveTo(first.nx * width, first.ny * height);
        for (let i = 1; i < item.points.length; i++) {
          const pt = item.points[i];
          if (pt) ctx.lineTo(pt.nx * width, pt.ny * height);
        }
      }
      ctx.closePath();
      ctx.fillStyle = "rgba(13, 148, 136, 0.2)";
      ctx.fill();
      ctx.strokeStyle = item.colorHex;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = item.colorHex;
      for (const pt of item.points) {
        ctx.beginPath();
        ctx.arc(pt.nx * width, pt.ny * height, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      const center = getCentroid(item.points);
      const areaText = `${(item.areaSqM ?? 0).toFixed(2)} m2`;
      const volText = `${(item.volumeM3 ?? 0).toFixed(2)} m3`;
      const tag = item.pieceMark
        ? `${item.pieceMark}: ${areaText} · ${volText}`
        : `${areaText} · ${volText}`;
      drawCanvasPill(
        ctx,
        center.nx * width,
        center.ny * height,
        tag,
        item.colorHex,
      );
      ctx.restore();
      continue;
    }

    if (item.kind === "count" && item.points[0]) {
      const pt = item.points[0];
      const nextOrd = (countOrdinalsByMark.get(item.pieceMark) ?? 0) + 1;
      countOrdinalsByMark.set(item.pieceMark, nextOrd);

      const x = pt.nx * width;
      const y = pt.ny * height;
      ctx.save();
      ctx.fillStyle = item.colorHex;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.font = "700 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(nextOrd), x, y);

      drawCanvasPill(
        ctx,
        x + 28,
        y - 14,
        `${item.pieceMark} #${nextOrd}`,
        item.colorHex,
      );
      ctx.restore();
    }
  }

  if (draftPoints.length > 0 && (tool === "length" || tool === "area")) {
    const previewPts = hoverPoint
      ? [...draftPoints, hoverPoint]
      : [...draftPoints];
    const color = tool === "length" ? TOOL_COLORS.length : TOOL_COLORS.area;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    const first = previewPts[0];
    if (first) {
      ctx.moveTo(first.nx * width, first.ny * height);
      for (let i = 1; i < previewPts.length; i++) {
        const pt = previewPts[i];
        if (pt) ctx.lineTo(pt.nx * width, pt.ny * height);
      }
      if (tool === "area" && previewPts.length >= 3) {
        ctx.closePath();
        ctx.fillStyle = "rgba(13, 148, 136, 0.14)";
        ctx.fill();
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    for (const pt of draftPoints) {
      ctx.beginPath();
      ctx.arc(pt.nx * width, pt.ny * height, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    if (activeCalibration && previewPts.length >= 2) {
      const anchor = hoverPoint ?? previewPts[previewPts.length - 1];
      if (anchor) {
        if (tool === "length") {
          const totalMm = measurePolylineMm(
            previewPts,
            pageSizePt.width,
            pageSizePt.height,
            activeCalibration.ptPerMm,
          );
          const last = draftPoints[draftPoints.length - 1];
          const segMm =
            last && hoverPoint
              ? measureSegmentMm(
                  last,
                  hoverPoint,
                  pageSizePt.width,
                  pageSizePt.height,
                  activeCalibration.ptPerMm,
                )
              : 0;
          const label =
            draftPoints.length >= 2
              ? `Seg: ${(segMm / 1000).toFixed(2)} m · Total: ${(totalMm / 1000).toFixed(2)} m`
              : `${(totalMm / 1000).toFixed(2)} m`;
          drawCanvasPill(
            ctx,
            anchor.nx * width,
            anchor.ny * height - 18,
            label,
            color,
          );
        } else if (tool === "area" && previewPts.length >= 3) {
          const areaSqM = measurePolygonAreaSqM(
            previewPts,
            pageSizePt.width,
            pageSizePt.height,
            activeCalibration.ptPerMm,
          );
          const vol =
            Number.isFinite(thicknessMm) && thicknessMm > 0
              ? computeConcreteVolumeM3(areaSqM, thicknessMm)
              : 0;
          drawCanvasPill(
            ctx,
            anchor.nx * width,
            anchor.ny * height - 18,
            `${areaSqM.toFixed(2)} m2 · ${vol.toFixed(2)} m3`,
            color,
          );
        }
      }
    }
    ctx.restore();
  }
}

export function TakeoffPage() {
  const { activeDoc, setActiveDocument } = useActiveDocument();
  const { confirm } = useConfirm();
  const [docState, setDocState] = useState<{
    name: string;
    buffer: ArrayBuffer;
  } | null>(null);
  const [pdfProxy, setPdfProxy] = useState<pdfjsLib.PDFDocumentProxy | null>(
    null,
  );
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1.25);
  const [pageSizePt, setPageSizePt] = useState<{
    width: number;
    height: number;
  }>({ width: 595, height: 842 });

  const [tool, setTool] = useState<TakeoffTool>("calibrate");
  const [lengthUnit, setLengthUnit] = useState<LengthInputUnit>("mm");
  const [calPoints, setCalPoints] = useState<NormPoint[]>([]);
  const [calPage, setCalPage] = useState<number | null>(null);
  const [activeCalibration, setActiveCalibration] =
    useState<ActiveCalibration | null>(null);

  const [history, setHistory] = useState<TakeoffCanvasItem[][]>([[]]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [draftPoints, setDraftPoints] = useState<NormPoint[]>([]);
  const [hoverPoint, setHoverPoint] = useState<NormPoint | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);

  const baseCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const proxyRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const renderTicketRef = useRef(0);

  const knownLengthId = useId();
  const ratioDenomId = useId();
  const thicknessId = useId();
  const densityId = useId();
  const pieceMarkId = useId();
  const categoryId = useId();
  const [rabCategory, setRabCategory] = useState<string>("Umum");

  const calibrationForm = useZodForm(scaleCalibrationSchema, {
    mode: "two-point",
    knownLengthMm: 6000,
    scaleDenominator: 100,
  });

  const configForm = useZodForm(takeoffMeasurementConfigSchema, {
    thicknessMm: 150,
    densityTonPerM3: 2.4,
    pieceMark: "W-01",
  });

  const items = useMemo(
    () => history[historyIndex] ?? [],
    [history, historyIndex],
  );
  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;

  const commitItems = useCallback(
    (next: TakeoffCanvasItem[]) => {
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIndex + 1);
        return [...sliced, next];
      });
      setHistoryIndex((prev) => prev + 1);
      setOutputBytes(null);
    },
    [historyIndex],
  );

  const handleUndo = useCallback(() => {
    setHistoryIndex((prev) => Math.max(0, prev - 1));
    setOutputBytes(null);
  }, []);

  const handleRedo = useCallback(() => {
    setHistoryIndex((prev) => Math.min(history.length - 1, prev + 1));
    setOutputBytes(null);
  }, [history.length]);

  useEffect(() => {
    return () => {
      proxyRef.current?.cleanup().catch(() => {});
    };
  }, []);

  const loadDocumentBuffer = useCallback(
    async (name: string, buffer: ArrayBuffer): Promise<number | undefined> => {
      setIsLoading(true);
      setErrorMsg(null);
      setOutputBytes(null);
      try {
        const proxy = await loadPdfDocument(buffer);
        if (proxyRef.current) {
          await proxyRef.current.cleanup();
        }
        proxyRef.current = proxy;
        setPdfProxy(proxy);
        setNumPages(proxy.numPages);
        setCurrentPage(1);
        setZoom(1.25);
        setDocState({ name, buffer });
        setHistory([[]]);
        setHistoryIndex(0);
        setDraftPoints([]);
        setHoverPoint(null);
        setCalPoints([]);
        setCalPage(null);
        setActiveCalibration(null);
        return proxy.numPages;
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Gagal memuat dokumen PDF.",
        );
        return undefined;
      } finally {
        setIsLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!pdfProxy || !baseCanvasRef.current || !overlayCanvasRef.current) {
      return;
    }
    let cancelled = false;
    const ticket = ++renderTicketRef.current;

    const render = async () => {
      try {
        const baseCanvas = baseCanvasRef.current;
        const overlayCanvas = overlayCanvasRef.current;
        if (!baseCanvas || !overlayCanvas) return;

        const page = await pdfProxy.getPage(currentPage);
        const vp1 = page.getViewport({ scale: 1 });
        if (!cancelled && ticket === renderTicketRef.current) {
          setPageSizePt({ width: vp1.width, height: vp1.height });
        }

        const dims = await renderPageToCanvas(
          pdfProxy,
          currentPage,
          baseCanvas,
          zoom,
        );
        if (!cancelled && ticket === renderTicketRef.current) {
          overlayCanvas.width = dims.width;
          overlayCanvas.height = dims.height;
        }
      } catch (err) {
        if (!cancelled && ticket === renderTicketRef.current) {
          setErrorMsg(
            err instanceof Error ? err.message : "Gagal merender halaman PDF.",
          );
        }
      }
    };

    void render();
    return () => {
      cancelled = true;
    };
  }, [pdfProxy, currentPage, zoom]);

  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    drawTakeoffOverlay({
      ctx,
      width: canvas.width,
      height: canvas.height,
      currentPage,
      pageSizePt,
      items,
      activeCalibration,
      tool,
      calPoints,
      calPage,
      knownLengthMm: calibrationForm.values.knownLengthMm,
      draftPoints,
      hoverPoint,
      thicknessMm: configForm.values.thicknessMm,
    });
  }, [
    currentPage,
    pageSizePt,
    items,
    activeCalibration,
    tool,
    calPoints,
    calPage,
    calibrationForm.values.knownLengthMm,
    draftPoints,
    hoverPoint,
    configForm.values.thicknessMm,
    zoom,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextTarget =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT");

      if (e.key === "Escape") {
        setDraftPoints([]);
        setHoverPoint(null);
        if (calPoints.length === 1) {
          setCalPoints([]);
          setCalPage(null);
        }
        return;
      }

      if (isTextTarget) return;

      if (e.key === "Backspace" && draftPoints.length > 0) {
        e.preventDefault();
        setDraftPoints((prev) => prev.slice(0, -1));
        return;
      }

      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        e.key.toLowerCase() === "y" ||
        (e.key.toLowerCase() === "z" && e.shiftKey)
      ) {
        e.preventDefault();
        handleRedo();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, handleRedo, draftPoints.length, calPoints.length]);

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    const pageCount = await loadDocumentBuffer(file.name, buffer);
    setActiveDocument({
      name: file.name,
      buffer,
      pageCount,
      lastTool: "/takeoff",
    });
  };

  const handleUseActiveDoc = async (doc: ActiveDocument) => {
    await loadDocumentBuffer(doc.name, doc.buffer);
  };

  const applyTwoPointCalibration = useCallback(
    (p1: NormPoint, p2: NormPoint, refPage: number) => {
      if (!calibrationForm.isValid) {
        const message = "Periksa panjang acuan kalibrasi terlebih dahulu.";
        setErrorMsg(message);
        toast.error(message);
        return false;
      }
      try {
        const ptPerMm = calibratePtPerMm(
          p1,
          p2,
          pageSizePt.width,
          pageSizePt.height,
          calibrationForm.values.knownLengthMm,
        );
        setActiveCalibration({
          ptPerMm,
          source: "two-point",
          knownLengthMm: calibrationForm.values.knownLengthMm,
          referencePage: refPage,
          referencePoints: [p1, p2],
        });
        setErrorMsg(null);
        setOutputBytes(null);
        toast.success("Kalibrasi skala 2 titik diterapkan.");
        return true;
      } catch {
        const message =
          "Pilih dua titik yang berbeda pada gambar untuk kalibrasi skala.";
        setErrorMsg(message);
        toast.error(message);
        return false;
      }
    },
    [
      calibrationForm.isValid,
      calibrationForm.values.knownLengthMm,
      pageSizePt.width,
      pageSizePt.height,
    ],
  );

  const applyRatioCalibration = useCallback((denominator: number) => {
    try {
      const ptPerMm = calibratePtPerMmByRatio(denominator);
      setActiveCalibration({
        ptPerMm,
        source: "ratio",
        scaleDenominator: denominator,
      });
      setErrorMsg(null);
      setOutputBytes(null);
      toast.success(`Skala 1:${denominator} diterapkan.`);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Rasio skala harus bilangan bulat positif.";
      setErrorMsg(message);
      toast.error(message);
    }
  }, []);

  const handleSelectRatioPreset = (denominator: number) => {
    calibrationForm.setValues((prev) => ({
      ...prev,
      mode: "ratio",
      scaleDenominator: denominator,
    }));
    applyRatioCalibration(denominator);
    if (tool === "calibrate") {
      setTool("length");
    }
  };

  const commitLengthItem = useCallback(
    (points: ReadonlyArray<NormPoint>) => {
      if (!activeCalibration) {
        setErrorMsg(
          "Kalibrasi skala terlebih dahulu sebelum mengukur panjang.",
        );
        return;
      }
      if (!configForm.isValid) {
        setErrorMsg(
          "Periksa parameter precast / Piece Mark sebelum menyimpan.",
        );
        return;
      }
      const cleanPoints = points.filter((pt, idx) => {
        if (idx === 0) return true;
        const prev = points[idx - 1];
        if (!prev) return true;
        return Math.hypot(pt.nx - prev.nx, pt.ny - prev.ny) > 1e-5;
      });
      if (cleanPoints.length < 2) {
        setErrorMsg("Pilih minimal 2 titik berbeda untuk mengukur panjang.");
        return;
      }

      const lengthMm = measurePolylineMm(
        cleanPoints,
        pageSizePt.width,
        pageSizePt.height,
        activeCalibration.ptPerMm,
      );
      const pieceMark = configForm.values.pieceMark.trim();
      const seq = items.filter((i) => i.kind === "length").length + 1;

      const nextItem: TakeoffCanvasItem = {
        id: createId(),
        page: currentPage,
        kind: "length",
        label: `Garis #${seq}`,
        pieceMark,
        category: rabCategory,
        lengthMm,
        points: cleanPoints,
        colorHex: TOOL_COLORS.length,
      };
      commitItems([...items, nextItem]);
      setDraftPoints([]);
      setHoverPoint(null);
      setErrorMsg(null);
    },
    [
      activeCalibration,
      configForm.isValid,
      configForm.values.pieceMark,
      rabCategory,
      pageSizePt.width,
      pageSizePt.height,
      items,
      currentPage,
      commitItems,
    ],
  );

  const commitAreaItem = useCallback(
    (points: ReadonlyArray<NormPoint>) => {
      if (!activeCalibration) {
        setErrorMsg("Kalibrasi skala terlebih dahulu sebelum mengukur luas.");
        return;
      }
      if (!configForm.isValid) {
        setErrorMsg(
          "Periksa tebal, berat jenis, dan Piece Mark sebelum menutup poligon.",
        );
        return;
      }
      const cleanPoints = points.filter((pt, idx) => {
        if (idx === 0) return true;
        const prev = points[idx - 1];
        if (!prev) return true;
        return Math.hypot(pt.nx - prev.nx, pt.ny - prev.ny) > 1e-5;
      });
      if (cleanPoints.length < 3) {
        setErrorMsg("Poligon luas memerlukan minimal 3 titik.");
        return;
      }

      const areaSqM = measurePolygonAreaSqM(
        cleanPoints,
        pageSizePt.width,
        pageSizePt.height,
        activeCalibration.ptPerMm,
      );
      const thicknessMm = configForm.values.thicknessMm;
      const volumeM3 = computeConcreteVolumeM3(areaSqM, thicknessMm);
      const weightTons = computePrecastWeightTons(
        volumeM3,
        configForm.values.densityTonPerM3,
      );
      const pieceMark = configForm.values.pieceMark.trim();
      const seq = items.filter((i) => i.kind === "area").length + 1;

      const nextItem: TakeoffCanvasItem = {
        id: createId(),
        page: currentPage,
        kind: "area",
        label: `Area #${seq}`,
        pieceMark,
        category: rabCategory,
        areaSqM,
        thicknessMm,
        volumeM3,
        weightTons,
        points: cleanPoints,
        colorHex: TOOL_COLORS.area,
      };
      commitItems([...items, nextItem]);
      setDraftPoints([]);
      setHoverPoint(null);
      setErrorMsg(null);
    },
    [
      activeCalibration,
      configForm.isValid,
      configForm.values.thicknessMm,
      configForm.values.densityTonPerM3,
      configForm.values.pieceMark,
      rabCategory,
      pageSizePt.width,
      pageSizePt.height,
      items,
      currentPage,
      commitItems,
    ],
  );

  const getNormalizedCoords = (
    e: PointerEvent<HTMLCanvasElement>,
  ): NormPoint => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return { nx: 0, ny: 0 };
    const rect = canvas.getBoundingClientRect();
    const nx = Math.min(
      1,
      Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)),
    );
    const ny = Math.min(
      1,
      Math.max(0, (e.clientY - rect.top) / Math.max(1, rect.height)),
    );
    return { nx, ny };
  };

  const handleCanvasPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!docState || e.button !== 0) return;
    const pt = getNormalizedCoords(e);

    if (tool === "calibrate") {
      calibrationForm.setField("mode", "two-point");
      if (
        calPoints.length === 0 ||
        calPoints.length >= 2 ||
        calPage !== currentPage
      ) {
        setCalPoints([pt]);
        setCalPage(currentPage);
        setErrorMsg(null);
        return;
      }
      const p1 = calPoints[0];
      if (!p1) return;
      const dxPx =
        Math.abs(pt.nx - p1.nx) * (overlayCanvasRef.current?.width ?? 1);
      const dyPx =
        Math.abs(pt.ny - p1.ny) * (overlayCanvasRef.current?.height ?? 1);
      if (Math.hypot(dxPx, dyPx) < 3) {
        setErrorMsg("Pilih titik ke-2 yang berjarak dari titik pertama.");
        return;
      }
      setCalPoints([p1, pt]);
      applyTwoPointCalibration(p1, pt, currentPage);
      return;
    }

    if (tool === "count") {
      if (!configForm.isValid) {
        setErrorMsg("Isi Piece Mark / Label yang valid sebelum menandai unit.");
        return;
      }
      const pieceMark = configForm.values.pieceMark.trim();
      const sameMarkCount =
        items.filter((i) => i.kind === "count" && i.pieceMark === pieceMark)
          .length + 1;
      const nextItem: TakeoffCanvasItem = {
        id: createId(),
        page: currentPage,
        kind: "count",
        label: `Unit #${sameMarkCount}`,
        pieceMark,
        category: rabCategory,
        count: 1,
        points: [pt],
        colorHex: TOOL_COLORS.count,
      };
      commitItems([...items, nextItem]);
      setErrorMsg(null);
      return;
    }

    if (!activeCalibration) {
      setErrorMsg(
        "Kalibrasi skala terlebih dahulu menggunakan 2 titik atau pilih Rasio Gambar (mis. 1:100).",
      );
      return;
    }

    const lastPt = draftPoints[draftPoints.length - 1];
    if (lastPt && overlayCanvasRef.current) {
      const dxPx = (pt.nx - lastPt.nx) * overlayCanvasRef.current.width;
      const dyPx = (pt.ny - lastPt.ny) * overlayCanvasRef.current.height;
      if (Math.hypot(dxPx, dyPx) < 3) {
        return;
      }
    }

    setErrorMsg(null);
    setDraftPoints((prev) => [...prev, pt]);
  };

  const handleCanvasPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!docState) return;
    if (
      (tool === "calibrate" && calPoints.length === 1) ||
      ((tool === "length" || tool === "area") && draftPoints.length > 0)
    ) {
      setHoverPoint(getNormalizedCoords(e));
    }
  };

  const handleCanvasDoubleClick = () => {
    if (tool === "length" && draftPoints.length >= 2) {
      commitLengthItem(draftPoints);
    } else if (tool === "area" && draftPoints.length >= 3) {
      commitAreaItem(draftPoints);
    }
  };

  const handleToolChange = (nextTool: TakeoffTool) => {
    setTool(nextTool);
    setDraftPoints([]);
    setHoverPoint(null);
    setErrorMsg(null);
    if (nextTool === "calibrate") {
      calibrationForm.setField("mode", "two-point");
    }
  };

  const handleClearCurrentPage = async () => {
    const pageItems = items.filter((item) => item.page === currentPage);
    if (pageItems.length > 0) {
      const confirmed = await confirm({
        title: `Hapus ${pageItems.length} pengukuran di halaman ${currentPage}?`,
        description:
          "Semua pengukuran panjang, luas, dan unit pada halaman ini akan dihapus.",
        confirmLabel: "Hapus",
        tone: "danger",
      });
      if (!confirmed) {
        return;
      }
      commitItems(items.filter((item) => item.page !== currentPage));
      setDraftPoints([]);
      toast.info(`Pengukuran halaman ${currentPage} dihapus.`);
      return;
    }
    setDraftPoints([]);
  };

  const handleDeleteItem = (id: string) => {
    commitItems(items.filter((item) => item.id !== id));
  };

  const summary = useMemo(() => {
    let totalLengthM = 0;
    let totalAreaSqM = 0;
    let totalVolumeM3 = 0;
    let totalWeightTons = 0;
    let totalUnits = 0;
    const unitCountsByMark = new Map<string, number>();

    for (const item of items) {
      if (item.lengthMm !== undefined) totalLengthM += item.lengthMm / 1000;
      if (item.areaSqM !== undefined) totalAreaSqM += item.areaSqM;
      if (item.volumeM3 !== undefined) totalVolumeM3 += item.volumeM3;
      if (item.weightTons !== undefined) totalWeightTons += item.weightTons;
      if (item.kind === "count") {
        const qty = item.count ?? 1;
        totalUnits += qty;
        unitCountsByMark.set(
          item.pieceMark,
          (unitCountsByMark.get(item.pieceMark) ?? 0) + qty,
        );
      }
    }

    return {
      totalItems: items.length,
      totalLengthM,
      totalAreaSqM,
      totalVolumeM3,
      totalWeightTons,
      totalUnits,
      unitCounts: Array.from(unitCountsByMark.entries()),
    };
  }, [items]);

  const handleDownloadCsv = () => {
    if (!docState || items.length === 0) return;
    const csv = formatTakeoffCsv(items, docState.name);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = formatOutputFilename(docState.name, "takeoff", "csv");
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success("Rekap takeoff CSV berhasil diunduh");
  };

  const handleBurnPdf = async () => {
    if (!docState) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const pdfDoc = await PDFDocument.load(docState.buffer);
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      const pages = pdfDoc.getPages();

      const pagesWithItems = new Set(items.map((item) => item.page));
      if (activeCalibration) {
        const badgeText = formatCalibrationPdfTag(activeCalibration);
        const badgeWidth = boldFont.widthOfTextAtSize(badgeText, 8.5) + 14;
        for (let idx = 0; idx < pages.length; idx++) {
          const pageNum = idx + 1;
          if (
            pageNum !== currentPage &&
            pageNum !== activeCalibration.referencePage &&
            !pagesWithItems.has(pageNum)
          ) {
            continue;
          }
          const page = pages[idx];
          if (!page) continue;
          const { height } = page.getSize();
          page.drawRectangle({
            x: 16,
            y: Math.max(12, height - 34),
            width: badgeWidth,
            height: 18,
            color: rgb(0.95, 0.98, 0.98),
            borderColor: rgb(0.17, 0.37, 0.37),
            borderWidth: 0.9,
          });
          page.drawText(badgeText, {
            x: 23,
            y: Math.max(17, height - 28),
            size: 8.5,
            font: boldFont,
            color: rgb(0.11, 0.25, 0.25),
          });
        }
      }

      const drawPdfPill = (
        page: (typeof pages)[number],
        centerX: number,
        centerY: number,
        text: string,
        borderColor: ReturnType<typeof rgb>,
      ) => {
        const { width, height } = page.getSize();
        const fontSize = 8;
        const textWidth = font.widthOfTextAtSize(text, fontSize);
        const boxW = textWidth + 10;
        const boxH = 14;
        const x = Math.max(8, Math.min(width - boxW - 8, centerX - boxW / 2));
        const y = Math.max(8, Math.min(height - boxH - 8, centerY - boxH / 2));
        page.drawRectangle({
          x,
          y,
          width: boxW,
          height: boxH,
          color: rgb(1, 1, 1),
          opacity: 0.92,
          borderColor,
          borderWidth: 0.75,
        });
        page.drawText(text, {
          x: x + 5,
          y: y + 4,
          size: fontSize,
          font: boldFont,
          color: rgb(0.11, 0.12, 0.14),
        });
      };

      const countOrdinalsByMark = new Map<string, number>();

      for (const item of items) {
        const page = pages[item.page - 1];
        if (!page) continue;
        const { width, height } = page.getSize();
        const c = hexToRgb01(item.colorHex);
        const strokeColor = rgb(c.r, c.g, c.b);

        if (item.kind === "length" && item.points.length >= 2) {
          for (let i = 1; i < item.points.length; i++) {
            const p0 = item.points[i - 1];
            const p1 = item.points[i];
            if (!p0 || !p1) continue;
            page.drawLine({
              start: { x: p0.nx * width, y: height - p0.ny * height },
              end: { x: p1.nx * width, y: height - p1.ny * height },
              thickness: 2,
              color: strokeColor,
            });
          }
          for (const pt of item.points) {
            page.drawCircle({
              x: pt.nx * width,
              y: height - pt.ny * height,
              size: 2.5,
              color: strokeColor,
            });
          }
          const mid = getMidpoint(item.points);
          const text = `${item.pieceMark}: ${((item.lengthMm ?? 0) / 1000).toFixed(2)} m`;
          drawPdfPill(
            page,
            mid.nx * width,
            height - mid.ny * height + 12,
            text,
            strokeColor,
          );
        } else if (item.kind === "area" && item.points.length >= 3) {
          const pathParts = item.points.map((pt, idx) => {
            const cmd = idx === 0 ? "M" : "L";
            return `${cmd} ${(pt.nx * width).toFixed(2)},${(pt.ny * height).toFixed(2)}`;
          });
          const svgPath = `${pathParts.join(" ")} Z`;

          // drawSvgPath translates to (0, height) and flips Y, matching top-left normalized points.
          page.drawSvgPath(svgPath, {
            x: 0,
            y: height,
            color: strokeColor,
            opacity: 0.2,
          });
          page.drawSvgPath(svgPath, {
            x: 0,
            y: height,
            borderColor: strokeColor,
            borderWidth: 1.8,
          });

          const center = getCentroid(item.points);
          const text = `${item.pieceMark}: ${(item.areaSqM ?? 0).toFixed(2)} m2 (${(item.volumeM3 ?? 0).toFixed(2)} m3)`;
          drawPdfPill(
            page,
            center.nx * width,
            height - center.ny * height,
            text,
            strokeColor,
          );
        } else if (item.kind === "count" && item.points[0]) {
          const pt = item.points[0];
          const ord = (countOrdinalsByMark.get(item.pieceMark) ?? 0) + 1;
          countOrdinalsByMark.set(item.pieceMark, ord);
          const cx = pt.nx * width;
          const cy = height - pt.ny * height;
          page.drawCircle({
            x: cx,
            y: cy,
            size: 8,
            color: strokeColor,
            borderColor: rgb(1, 1, 1),
            borderWidth: 1.2,
          });
          const numText = String(ord);
          const numW = boldFont.widthOfTextAtSize(numText, 7.5);
          page.drawText(numText, {
            x: cx - numW / 2,
            y: cy - 2.7,
            size: 7.5,
            font: boldFont,
            color: rgb(1, 1, 1),
          });
          drawPdfPill(
            page,
            cx + 26,
            cy + 13,
            `${item.pieceMark} #${ord}`,
            strokeColor,
          );
        }
      }

      const bytes = await pdfDoc.save();
      setOutputBytes(bytes);
      toast.success("PDF terukur berhasil disimpan.");
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal menyimpan hasil takeoff ke PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  };

  const knownLengthDisplayValue = useMemo(() => {
    const val = calibrationForm.values.knownLengthMm;
    if (Number.isNaN(val)) return "";
    if (lengthUnit === "mm") return val;
    return Math.round((val / 1000) * 10000) / 10000;
  }, [calibrationForm.values.knownLengthMm, lengthUnit]);

  const kindLabel = (kind: TakeoffUnitKind): string => {
    if (kind === "length") return "Panjang";
    if (kind === "area") return "Luas";
    return "Unit";
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--c-ink)]">
          Ukur &amp; Quantity Takeoff
        </h1>
        <p className="text-sm text-[var(--c-ink-muted)]">
          Kalibrasi skala gambar kerja, ukur panjang, luas pelat, volume beton,
          estimasi berat precast, dan ekspor rekap CSV atau PDF terukur.
        </p>
      </header>

      <PdfDropzone
        allowActiveDoc={Boolean(activeDoc) && !docState}
        onFilesSelected={handleFilesSelected}
        onUseActiveDoc={handleUseActiveDoc}
        label="Unggah gambar kerja / denah PDF untuk mulai takeoff"
        sampleId="takeoff-denah"
      />

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[var(--c-err-ink)]/30 bg-[var(--c-err-bg)] px-4 py-3 text-sm text-[var(--c-err-ink)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {isLoading && (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-[var(--c-border)] bg-[var(--c-surface)] p-12 text-sm text-[var(--c-ink-soft)]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--c-accent-ink)]" />
          <span>Memuat gambar kerja PDF...</span>
        </div>
      )}

      {docState && !isLoading && (
        <div className="space-y-5">
          {/* Calibration Bar */}
          <section
            aria-label="Kalibrasi skala gambar"
            className="space-y-4 rounded-2xl border border-[var(--c-border)] bg-[var(--c-surface)] p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold tracking-wider text-[var(--c-ink-muted)] uppercase">
                  Kalibrasi Skala
                </span>
                <div className="inline-flex rounded-lg border border-[var(--c-border)] bg-[var(--c-rail)] p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      calibrationForm.setField("mode", "two-point");
                      setTool("calibrate");
                    }}
                    className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                      calibrationForm.values.mode === "two-point"
                        ? "bg-[var(--c-surface)] text-[var(--c-ink)] shadow-xs"
                        : "text-[var(--c-ink-muted)] hover:text-[var(--c-ink)]"
                    }`}
                  >
                    Kalibrasi 2 Titik
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      calibrationForm.setField("mode", "ratio");
                      if (tool === "calibrate") setTool("length");
                    }}
                    className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                      calibrationForm.values.mode === "ratio"
                        ? "bg-[var(--c-surface)] text-[var(--c-ink)] shadow-xs"
                        : "text-[var(--c-ink-muted)] hover:text-[var(--c-ink)]"
                    }`}
                  >
                    Rasio Gambar
                  </button>
                </div>
              </div>

              {activeCalibration ? (
                <div
                  role="status"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--c-ok-ink)]/30 bg-[var(--c-ok-bg)] px-3 py-1 font-mono text-xs font-medium text-[var(--c-ok-ink)]"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{formatCalibrationBadge(activeCalibration, zoom)}</span>
                </div>
              ) : (
                <div
                  role="status"
                  className="inline-flex items-center gap-1.5 rounded-full border border-amber-600/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-700 dark:text-amber-300"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Belum dikalibrasi — pilih 2 titik atau rasio (mis. 1:100)
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-end justify-between gap-4 border-t border-[var(--c-border)] pt-3.5">
              {calibrationForm.values.mode === "two-point" ? (
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label
                        htmlFor={knownLengthId}
                        className="text-xs font-medium text-[var(--c-ink-soft)]"
                      >
                        Panjang Acuan ({lengthUnit})
                      </label>
                      <div className="inline-flex rounded border border-[var(--c-border)] bg-[var(--c-rail)] p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setLengthUnit("mm")}
                          className={`rounded px-1.5 py-0.5 font-mono ${
                            lengthUnit === "mm"
                              ? "bg-[var(--c-surface)] font-semibold text-[var(--c-ink)]"
                              : "text-[var(--c-ink-muted)]"
                          }`}
                        >
                          mm
                        </button>
                        <button
                          type="button"
                          onClick={() => setLengthUnit("m")}
                          className={`rounded px-1.5 py-0.5 font-mono ${
                            lengthUnit === "m"
                              ? "bg-[var(--c-surface)] font-semibold text-[var(--c-ink)]"
                              : "text-[var(--c-ink-muted)]"
                          }`}
                        >
                          m
                        </button>
                      </div>
                    </div>
                    <input
                      id={knownLengthId}
                      type="number"
                      min={lengthUnit === "mm" ? 1 : 0.001}
                      max={lengthUnit === "mm" ? 1_000_000 : 1000}
                      step={lengthUnit === "mm" ? 10 : 0.1}
                      value={knownLengthDisplayValue}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === "") {
                          calibrationForm.setField("knownLengthMm", Number.NaN);
                          return;
                        }
                        const num = Number(raw);
                        calibrationForm.setField(
                          "knownLengthMm",
                          lengthUnit === "m" ? num * 1000 : num,
                        );
                      }}
                      aria-invalid={Boolean(
                        calibrationForm.fieldErrors.knownLengthMm,
                      )}
                      className={`w-40 rounded-xl border bg-[var(--c-bg)] px-3 py-1.5 font-mono text-sm text-[var(--c-ink)] ${
                        calibrationForm.fieldErrors.knownLengthMm
                          ? "border-[var(--c-err-ink)]"
                          : "border-[var(--c-border-strong)]"
                      }`}
                    />
                    {calibrationForm.fieldErrors.knownLengthMm && (
                      <p
                        role="alert"
                        className="mt-1 text-xs text-[var(--c-err-ink)]"
                      >
                        {calibrationForm.fieldErrors.knownLengthMm}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (
                        calPoints.length === 2 &&
                        calPoints[0] &&
                        calPoints[1]
                      ) {
                        applyTwoPointCalibration(
                          calPoints[0],
                          calPoints[1],
                          calPage ?? currentPage,
                        );
                      }
                    }}
                    disabled={
                      calPoints.length !== 2 || !calibrationForm.isValid
                    }
                    className="rounded-xl bg-[var(--c-accent)] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[var(--c-accent-hover)] disabled:opacity-45"
                  >
                    Terapkan Kalibrasi
                  </button>

                  <span className="pb-2 text-xs text-[var(--c-ink-muted)]">
                    {calPoints.length === 0
                      ? "Pilih alat Kalibrasi Skala lalu klik 2 titik pada gambar."
                      : calPoints.length === 1
                        ? "Klik titik ke-2 pada gambar."
                        : "2 titik dipilih."}
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label
                      htmlFor={ratioDenomId}
                      className="mb-1 block text-xs font-medium text-[var(--c-ink-soft)]"
                    >
                      Rasio Skala (1 : N)
                    </label>
                    <input
                      id={ratioDenomId}
                      type="number"
                      min={1}
                      max={5000}
                      step={1}
                      value={
                        Number.isNaN(calibrationForm.values.scaleDenominator)
                          ? ""
                          : calibrationForm.values.scaleDenominator
                      }
                      onChange={(e) => {
                        const num =
                          e.target.value === ""
                            ? Number.NaN
                            : Number(e.target.value);
                        calibrationForm.setField("scaleDenominator", num);
                      }}
                      aria-invalid={Boolean(
                        calibrationForm.fieldErrors.scaleDenominator,
                      )}
                      className={`w-36 rounded-xl border bg-[var(--c-bg)] px-3 py-1.5 font-mono text-sm text-[var(--c-ink)] ${
                        calibrationForm.fieldErrors.scaleDenominator
                          ? "border-[var(--c-err-ink)]"
                          : "border-[var(--c-border-strong)]"
                      }`}
                    />
                    {calibrationForm.fieldErrors.scaleDenominator && (
                      <p
                        role="alert"
                        className="mt-1 text-xs text-[var(--c-err-ink)]"
                      >
                        {calibrationForm.fieldErrors.scaleDenominator}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      applyRatioCalibration(
                        calibrationForm.values.scaleDenominator,
                      )
                    }
                    disabled={!calibrationForm.isValid}
                    className="rounded-xl bg-[var(--c-accent)] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[var(--c-accent-hover)] disabled:opacity-45"
                  >
                    Terapkan Rasio
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs text-[var(--c-ink-muted)]">
                  Preset cepat:
                </span>
                {SCALE_PRESETS.map((denom) => {
                  const isActivePreset =
                    activeCalibration?.source === "ratio" &&
                    activeCalibration.scaleDenominator === denom;
                  return (
                    <button
                      key={denom}
                      type="button"
                      onClick={() => handleSelectRatioPreset(denom)}
                      className={`rounded-lg border px-2.5 py-1 font-mono text-xs font-medium transition-colors ${
                        isActivePreset
                          ? "border-[var(--c-accent)] bg-[var(--c-accent-soft)] text-[var(--c-accent-ink)]"
                          : "border-[var(--c-border)] bg-[var(--c-surface-alt)] text-[var(--c-ink-soft)] hover:border-[var(--c-border-strong)] hover:text-[var(--c-ink)]"
                      }`}
                    >
                      1:{denom}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Precast Parameters Bar */}
          <section
            aria-label="Parameter elemen precast dan label"
            className="grid gap-4 rounded-2xl border border-[var(--c-border)] bg-[var(--c-surface)] p-4 sm:grid-cols-3 sm:p-5"
          >
            <div>
              <label
                htmlFor={thicknessId}
                className="mb-1 block text-xs font-medium text-[var(--c-ink-soft)]"
              >
                Tebal / Tinggi (mm)
              </label>
              <input
                id={thicknessId}
                type="number"
                min={10}
                max={5000}
                step={5}
                value={
                  Number.isNaN(configForm.values.thicknessMm)
                    ? ""
                    : configForm.values.thicknessMm
                }
                onChange={(e) => {
                  const num =
                    e.target.value === "" ? Number.NaN : Number(e.target.value);
                  configForm.setField("thicknessMm", num);
                }}
                aria-invalid={Boolean(configForm.fieldErrors.thicknessMm)}
                className={`w-full rounded-xl border bg-[var(--c-bg)] px-3 py-2 font-mono text-sm text-[var(--c-ink)] ${
                  configForm.fieldErrors.thicknessMm
                    ? "border-[var(--c-err-ink)]"
                    : "border-[var(--c-border-strong)]"
                }`}
              />
              {configForm.fieldErrors.thicknessMm && (
                <p
                  role="alert"
                  className="mt-1 text-xs text-[var(--c-err-ink)]"
                >
                  {configForm.fieldErrors.thicknessMm}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor={densityId}
                className="mb-1 block text-xs font-medium text-[var(--c-ink-soft)]"
              >
                Berat Jenis (ton/m3)
              </label>
              <input
                id={densityId}
                type="number"
                min={0.5}
                max={5}
                step={0.05}
                value={
                  Number.isNaN(configForm.values.densityTonPerM3)
                    ? ""
                    : configForm.values.densityTonPerM3
                }
                onChange={(e) => {
                  const num =
                    e.target.value === "" ? Number.NaN : Number(e.target.value);
                  configForm.setField("densityTonPerM3", num);
                }}
                aria-invalid={Boolean(configForm.fieldErrors.densityTonPerM3)}
                className={`w-full rounded-xl border bg-[var(--c-bg)] px-3 py-2 font-mono text-sm text-[var(--c-ink)] ${
                  configForm.fieldErrors.densityTonPerM3
                    ? "border-[var(--c-err-ink)]"
                    : "border-[var(--c-border-strong)]"
                }`}
              />
              {configForm.fieldErrors.densityTonPerM3 && (
                <p
                  role="alert"
                  className="mt-1 text-xs text-[var(--c-err-ink)]"
                >
                  {configForm.fieldErrors.densityTonPerM3}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor={pieceMarkId}
                className="mb-1 block text-xs font-medium text-[var(--c-ink-soft)]"
              >
                Piece Mark / Label
              </label>
              <input
                id={pieceMarkId}
                type="text"
                maxLength={40}
                value={configForm.values.pieceMark}
                onChange={(e) =>
                  configForm.setField("pieceMark", e.target.value)
                }
                placeholder="Mis. W-01, C-02, HC-04"
                aria-invalid={Boolean(configForm.fieldErrors.pieceMark)}
                className={`w-full rounded-xl border bg-[var(--c-bg)] px-3 py-2 text-sm text-[var(--c-ink)] ${
                  configForm.fieldErrors.pieceMark
                    ? "border-[var(--c-err-ink)]"
                    : "border-[var(--c-border-strong)]"
                }`}
              />
              {configForm.fieldErrors.pieceMark && (
                <p
                  role="alert"
                  className="mt-1 text-xs text-[var(--c-err-ink)]"
                >
                  {configForm.fieldErrors.pieceMark}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor={categoryId}
                className="mb-1 block text-xs font-medium text-[var(--c-ink-soft)]"
              >
                Kategori RAB
              </label>
              <select
                id={categoryId}
                value={rabCategory}
                onChange={(e) => setRabCategory(e.target.value)}
                className="w-full rounded-xl border border-[var(--c-border-strong)] bg-[var(--c-bg)] px-3 py-2 text-sm text-[var(--c-ink)]"
              >
                {TAKEOFF_RAB_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </section>

          {/* Main Workbench: Tools Sidebar + Canvas */}
          <div className="grid gap-6 lg:grid-cols-[270px_1fr]">
            <aside className="space-y-4 rounded-2xl border border-[var(--c-border)] bg-[var(--c-surface)] p-4">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--c-border)] pb-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--c-ink)]">
                    {docState.name}
                  </p>
                  <p className="text-xs text-[var(--c-ink-muted)]">
                    {numPages} halaman
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDocState(null);
                    setPdfProxy(null);
                    setOutputBytes(null);
                    setErrorMsg(null);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--c-border)] bg-[var(--c-surface-alt)] px-2.5 py-1.5 text-xs font-medium text-[var(--c-ink)] hover:border-[var(--c-border-strong)]"
                >
                  <FileUp className="h-3.5 w-3.5" />
                  <span>Ganti</span>
                </button>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold tracking-wider text-[var(--c-ink-muted)] uppercase">
                  Alat Ukur
                </p>
                <div className="space-y-1.5">
                  {TOOL_OPTIONS.map((item) => {
                    const Icon = item.icon;
                    const isActive = tool === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleToolChange(item.id)}
                        className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors ${
                          isActive
                            ? "border-[var(--c-accent)] bg-[var(--c-accent-soft)] text-[var(--c-accent-ink)]"
                            : "border-[var(--c-border)] bg-[var(--c-bg)] text-[var(--c-ink-soft)] hover:border-[var(--c-border-strong)] hover:text-[var(--c-ink)]"
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <div className="min-w-0">
                          <span className="block text-xs font-semibold">
                            {item.label}
                          </span>
                          <span className="block text-[11px] opacity-80">
                            {item.hint}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {(tool === "length" || tool === "area") &&
                draftPoints.length > 0 && (
                  <div className="space-y-2 rounded-xl border border-[var(--c-accent)]/30 bg-[var(--c-accent-soft)] p-3">
                    <p className="text-xs font-medium text-[var(--c-accent-ink)]">
                      {draftPoints.length} titik aktif · Klik ganda atau
                      selesaikan:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {tool === "length" && (
                        <button
                          type="button"
                          onClick={() => commitLengthItem(draftPoints)}
                          disabled={draftPoints.length < 2}
                          className="flex-1 rounded-lg bg-[var(--c-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--c-accent-hover)] disabled:opacity-45"
                        >
                          Selesai Garis
                        </button>
                      )}
                      {tool === "area" && (
                        <button
                          type="button"
                          onClick={() => commitAreaItem(draftPoints)}
                          disabled={draftPoints.length < 3}
                          className="flex-1 rounded-lg bg-[var(--c-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--c-accent-hover)] disabled:opacity-45"
                        >
                          Tutup Poligon
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setDraftPoints([]);
                          setHoverPoint(null);
                        }}
                        aria-label="Batalkan gambar draf"
                        className="rounded-lg border border-[var(--c-border-strong)] bg-[var(--c-surface)] p-1.5 text-[var(--c-ink-soft)] hover:text-[var(--c-ink)]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

              <div className="flex gap-2 border-t border-[var(--c-border)] pt-3">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={!canUndo}
                  title="Undo (Ctrl+Z)"
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--c-border)] bg-[var(--c-surface-alt)] px-3 py-2 text-xs font-medium text-[var(--c-ink)] hover:border-[var(--c-border-strong)] disabled:opacity-40"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  <span>Undo</span>
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={!canRedo}
                  title="Redo (Ctrl+Y)"
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--c-border)] bg-[var(--c-surface-alt)] px-3 py-2 text-xs font-medium text-[var(--c-ink)] hover:border-[var(--c-border-strong)] disabled:opacity-40"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                  <span>Redo</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleClearCurrentPage()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--c-border)] bg-[var(--c-bg)] px-3 py-2 text-xs font-medium text-[var(--c-ink-soft)] hover:border-[var(--c-err-ink)]/40 hover:text-[var(--c-err-ink)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Hapus halaman ini</span>
              </button>

              <div className="space-y-2 border-t border-[var(--c-border)] pt-3">
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  disabled={items.length === 0}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--c-border-strong)] bg-[var(--c-surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--c-ink)] transition-colors hover:border-[var(--c-accent)] disabled:opacity-45"
                >
                  <Download className="h-4 w-4" />
                  <span>Unduh Rekap CSV</span>
                </button>

                <button
                  type="button"
                  onClick={handleBurnPdf}
                  disabled={
                    isSaving || (items.length === 0 && !activeCalibration)
                  }
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--c-accent)] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--c-accent-hover)] disabled:opacity-45"
                >
                  {isSaving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  <span>Simpan PDF Terukur</span>
                </button>
              </div>
            </aside>

            {/* Canvas Workspace */}
            <div className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--c-border)] bg-[var(--c-surface)] px-4 py-2.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setZoom((z) =>
                        Math.max(MIN_ZOOM, +(z - ZOOM_STEP).toFixed(2)),
                      )
                    }
                    disabled={zoom <= MIN_ZOOM}
                    aria-label="Perkecil zoom"
                    className="rounded-lg border border-[var(--c-border)] bg-[var(--c-surface-alt)] p-1.5 text-[var(--c-ink)] disabled:opacity-40"
                  >
                    <ZoomOut className="h-4 w-4" />
                  </button>
                  <span className="min-w-12 text-center font-mono text-xs font-medium text-[var(--c-ink)]">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setZoom((z) =>
                        Math.min(MAX_ZOOM, +(z + ZOOM_STEP).toFixed(2)),
                      )
                    }
                    disabled={zoom >= MAX_ZOOM}
                    aria-label="Perbesar zoom"
                    className="rounded-lg border border-[var(--c-border)] bg-[var(--c-surface-alt)] p-1.5 text-[var(--c-ink)] disabled:opacity-40"
                  >
                    <ZoomIn className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentPage((p) => Math.max(1, p - 1));
                      setDraftPoints([]);
                      setHoverPoint(null);
                    }}
                    disabled={currentPage <= 1}
                    aria-label="Halaman sebelumnya"
                    className="rounded-lg border border-[var(--c-border)] bg-[var(--c-surface-alt)] p-1.5 text-[var(--c-ink)] disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="font-mono text-xs text-[var(--c-ink-soft)]">
                    Halaman {currentPage} / {numPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentPage((p) => Math.min(numPages, p + 1));
                      setDraftPoints([]);
                      setHoverPoint(null);
                    }}
                    disabled={currentPage >= numPages}
                    aria-label="Halaman berikutnya"
                    className="rounded-lg border border-[var(--c-border)] bg-[var(--c-surface-alt)] p-1.5 text-[var(--c-ink)] disabled:opacity-40"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="overflow-auto rounded-2xl border border-[var(--c-border)] bg-[var(--c-rail)] p-4">
                <div className="relative mx-auto w-fit shadow-md">
                  <canvas
                    ref={baseCanvasRef}
                    className="block rounded bg-white"
                  />
                  <canvas
                    ref={overlayCanvasRef}
                    onPointerDown={handleCanvasPointerDown}
                    onPointerMove={handleCanvasPointerMove}
                    onPointerLeave={() => setHoverPoint(null)}
                    onDoubleClick={handleCanvasDoubleClick}
                    className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Summary KPI & Breakdown Table */}
          <section
            aria-label="Ringkasan dan rincian quantity takeoff"
            className="space-y-4 rounded-2xl border border-[var(--c-border)] bg-[var(--c-surface)] p-4 sm:p-5"
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-xl border border-[var(--c-border)] bg-[var(--c-bg)] p-3">
                <p className="text-xs text-[var(--c-ink-muted)]">Total Item</p>
                <p className="mt-1 font-mono text-lg font-semibold text-[var(--c-ink)]">
                  {summary.totalItems}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--c-border)] bg-[var(--c-bg)] p-3">
                <p className="text-xs text-[var(--c-ink-muted)]">
                  Total Panjang
                </p>
                <p className="mt-1 font-mono text-lg font-semibold text-[var(--c-ink)]">
                  {summary.totalLengthM.toFixed(2)} m
                </p>
              </div>
              <div className="rounded-xl border border-[var(--c-border)] bg-[var(--c-bg)] p-3">
                <p className="text-xs text-[var(--c-ink-muted)]">Total Luas</p>
                <p className="mt-1 font-mono text-lg font-semibold text-[var(--c-ink)]">
                  {summary.totalAreaSqM.toFixed(2)} m2
                </p>
              </div>
              <div className="rounded-xl border border-[var(--c-border)] bg-[var(--c-bg)] p-3">
                <p className="text-xs text-[var(--c-ink-muted)]">
                  Volume Beton
                </p>
                <p className="mt-1 font-mono text-lg font-semibold text-[var(--c-ink)]">
                  {summary.totalVolumeM3.toFixed(3)} m3
                </p>
              </div>
              <div className="rounded-xl border border-[var(--c-border)] bg-[var(--c-bg)] p-3">
                <p className="text-xs text-[var(--c-ink-muted)]">
                  Berat Precast
                </p>
                <p className="mt-1 font-mono text-lg font-semibold text-[var(--c-ink)]">
                  {summary.totalWeightTons.toFixed(3)} ton
                </p>
              </div>
            </div>

            {summary.unitCounts.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--c-border)] pt-3">
                <span className="text-xs font-medium text-[var(--c-ink-muted)]">
                  Rekap Unit per Piece Mark ({summary.totalUnits} total):
                </span>
                {summary.unitCounts.map(([mark, qty]) => (
                  <span
                    key={mark}
                    className="rounded-full border border-[var(--c-border)] bg-[var(--c-surface-alt)] px-2.5 py-0.5 font-mono text-xs font-medium text-[var(--c-ink)]"
                  >
                    {mark}: {qty} unit
                  </span>
                ))}
              </div>
            )}

            {items.length > 0 && (
              <div className="overflow-x-auto border-t border-[var(--c-border)] pt-3">
                <h3 className="mb-2 text-xs font-semibold text-[var(--c-ink)]">
                  Rekap per Kategori
                </h3>
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--c-border)] text-[var(--c-ink-muted)]">
                      <th className="py-2 pr-3 font-medium">Kategori</th>
                      <th className="py-2 pr-3 font-medium">Item</th>
                      <th className="py-2 pr-3 font-medium">Panjang (m)</th>
                      <th className="py-2 pr-3 font-medium">Luas (m2)</th>
                      <th className="py-2 pr-3 font-medium">Volume (m3)</th>
                      <th className="py-2 pr-3 font-medium">Berat (ton)</th>
                      <th className="py-2 pr-3 font-medium">Unit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summarizeTakeoffByCategory(items).map((row) => (
                      <tr
                        key={row.category}
                        className="border-b border-[var(--c-border)] text-[var(--c-ink)]"
                      >
                        <td className="py-1.5 pr-3">{row.category}</td>
                        <td className="py-1.5 pr-3">{row.items}</td>
                        <td className="py-1.5 pr-3">
                          {row.lengthM.toFixed(2)}
                        </td>
                        <td className="py-1.5 pr-3">
                          {row.areaSqM.toFixed(2)}
                        </td>
                        <td className="py-1.5 pr-3">
                          {row.volumeM3.toFixed(3)}
                        </td>
                        <td className="py-1.5 pr-3">
                          {row.weightTons.toFixed(3)}
                        </td>
                        <td className="py-1.5 pr-3">{row.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {items.length === 0 ? (
              <p className="py-4 text-center text-sm text-[var(--c-ink-muted)]">
                Belum ada pengukuran. Kalibrasi skala lalu klik pada gambar
                untuk mengukur panjang, luas, atau menandai unit precast.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--c-border)] text-[var(--c-ink-muted)]">
                      <th className="py-2 pr-3 font-medium">No</th>
                      <th className="py-2 pr-3 font-medium">Hal</th>
                      <th className="py-2 pr-3 font-medium">Tipe</th>
                      <th className="py-2 pr-3 font-medium">
                        Piece Mark / Label
                      </th>
                      <th className="py-2 pr-3 font-medium">Hasil Ukur</th>
                      <th className="py-2 text-right font-medium">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--c-border)]">
                    {items.map((item, idx) => (
                      <tr key={item.id} className="text-[var(--c-ink)]">
                        <td className="py-2 pr-3 font-mono">{idx + 1}</td>
                        <td className="py-2 pr-3 font-mono">{item.page}</td>
                        <td className="py-2 pr-3">{kindLabel(item.kind)}</td>
                        <td className="py-2 pr-3 font-medium">
                          {item.pieceMark} ·{" "}
                          <span className="text-[var(--c-ink-muted)]">
                            {item.label}
                          </span>
                        </td>
                        <td className="py-2 pr-3 font-mono">
                          {item.kind === "length" &&
                            item.lengthMm !== undefined &&
                            `${(item.lengthMm / 1000).toFixed(3)} m`}
                          {item.kind === "area" &&
                            item.areaSqM !== undefined &&
                            `${item.areaSqM.toFixed(3)} m2 · ${(item.volumeM3 ?? 0).toFixed(3)} m3 · ${(item.weightTons ?? 0).toFixed(3)} ton`}
                          {item.kind === "count" && `${item.count ?? 1} unit`}
                        </td>
                        <td className="py-2 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(item.id)}
                            aria-label={`Hapus item ${idx + 1}`}
                            className="inline-flex rounded-lg p-1 text-[var(--c-ink-muted)] hover:bg-[var(--c-err-bg)] hover:text-[var(--c-err-ink)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {outputBytes && docState && (
        <OutputRelayBar
          outputBytes={outputBytes}
          sourceName={docState.name}
          defaultSuffix="takeoff"
          pageCount={numPages}
          currentTool="/takeoff"
        />
      )}
    </div>
  );
}
