import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Eraser,
  Highlighter,
  Loader2,
  MapPin,
  Pencil,
  Redo2,
  Save,
  Square,
  Stamp,
  Trash2,
  Type,
  Undo2,
} from "lucide-react";
import {
  type PointerEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  rgb,
  StandardFonts,
} from "pdf-lib";
import type * as pdfjsLib from "pdfjs-dist";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import {
  type ActiveDocument,
  useActiveDocument,
} from "../context/ActiveDocumentContext";
import {
  ENGINEERING_STAMPS,
  generateRevisionCloudPoints,
} from "../lib/construction-math";
import { loadPdfDocument, renderPageToCanvas } from "../lib/pdf-worker";
import { loadSessionDraft, saveSessionDraft } from "../lib/storage";

type EditTool =
  | "text"
  | "highlight"
  | "whiteout"
  | "rect"
  | "freehand"
  | "cloud"
  | "stamp"
  | "punch";

type PunchSeverity = "Minor" | "Mayor" | "Kritis";
type PunchStatus = "Terbuka" | "Diperbaiki";

interface BaseAnnotation {
  id: string;
  page: number;
  color: string;
}

interface TextAnnotation extends BaseAnnotation {
  kind: "text";
  nx: number;
  ny: number;
  text: string;
  fontSize: number;
}

interface RectAnnotation extends BaseAnnotation {
  kind: "highlight" | "whiteout" | "rect";
  nx: number;
  ny: number;
  nw: number;
  nh: number;
  strokeWidth: number;
}

interface FreehandAnnotation extends BaseAnnotation {
  kind: "freehand";
  points: Array<{ nx: number; ny: number }>;
  strokeWidth: number;
}

interface CloudAnnotation extends BaseAnnotation {
  kind: "cloud";
  nx: number;
  ny: number;
  nw: number;
  nh: number;
  strokeWidth: number;
  tag?: string;
}

interface StampAnnotation extends BaseAnnotation {
  kind: "stamp";
  nx: number;
  ny: number;
  label: string;
  reviewer: string;
  revision: string;
  dateText: string;
}

interface PunchAnnotation extends BaseAnnotation {
  kind: "punch";
  number: number;
  nx: number;
  ny: number;
  severity: PunchSeverity;
  status: PunchStatus;
  category: string;
  note: string;
}

type Annotation =
  | TextAnnotation
  | RectAnnotation
  | FreehandAnnotation
  | CloudAnnotation
  | StampAnnotation
  | PunchAnnotation;

interface DraftPreview {
  kind: "highlight" | "whiteout" | "rect" | "cloud" | "freehand";
  startNx: number;
  startNy: number;
  currentNx: number;
  currentNy: number;
  points: Array<{ nx: number; ny: number }>;
}

const TOOL_OPTIONS: ReadonlyArray<{
  id: EditTool;
  label: string;
  icon: typeof Type;
}> = [
  { id: "text", label: "Teks", icon: Type },
  { id: "highlight", label: "Sorot", icon: Highlighter },
  { id: "whiteout", label: "Whiteout", icon: Eraser },
  { id: "rect", label: "Kotak", icon: Square },
  { id: "freehand", label: "Coretan", icon: Pencil },
  { id: "cloud", label: "Awan Revisi", icon: Cloud },
  { id: "stamp", label: "Cap Teknik", icon: Stamp },
  { id: "punch", label: "Punch List", icon: MapPin },
];

const STAMP_TITLE_PT = 13;
const STAMP_META_PT = 8.5;
const STAMP_PAD_X_PT = 14;
const STAMP_HEIGHT_PT = 46;
const STAMP_MIN_WIDTH_PT = 150;
const STAMP_INSET_PT = 3;
const CLOUD_TAG_FONT_PT = 9;
const CLOUD_TAG_PAD_X_PT = 5;
const CLOUD_TAG_HEIGHT_PT = 15;
const PUNCH_RADIUS_PT = 12;

const PUNCH_SEVERITY_COLORS: Record<PunchSeverity, string> = {
  Minor: "#2563eb",
  Mayor: "#ea580c",
  Kritis: "#ef4444",
};

const PUNCH_SEVERITIES: ReadonlyArray<PunchSeverity> = [
  "Minor",
  "Mayor",
  "Kritis",
];

const PUNCH_STATUSES: ReadonlyArray<PunchStatus> = ["Terbuka", "Diperbaiki"];

const PUNCH_CATEGORIES = [
  "Gompal / Chipping",
  "Keropos / Honeycomb",
  "Embed Melenceng",
  "Grouting Joint",
  "Lainnya",
] as const;

const DEFAULT_STAMP_PRESET = ENGINEERING_STAMPS[0] ?? {
  id: "approved",
  label: "APPROVED",
  colorHex: "#15803d",
};

const COLOR_PRESETS = [
  "#1e293b",
  "#ef4444",
  "#2563eb",
  "#16a34a",
  "#facc15",
] as const;

function hexToRgb01(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace("#", "");
  const r = Number.parseInt(clean.slice(0, 2), 16) || 0;
  const g = Number.parseInt(clean.slice(2, 4), 16) || 0;
  const b = Number.parseInt(clean.slice(4, 6), 16) || 0;
  return { r: r / 255, g: g / 255, b: b / 255 };
}

function createId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function normalizeRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): { nx: number; ny: number; nw: number; nh: number } {
  const nx = Math.min(x1, x2);
  const ny = Math.min(y1, y2);
  const nw = Math.abs(x2 - x1);
  const nh = Math.abs(y2 - y1);
  return { nx, ny, nw, nh };
}

function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatStampMetaLine(
  ann: Pick<StampAnnotation, "revision" | "reviewer" | "dateText">,
): string {
  return [ann.revision, ann.reviewer, ann.dateText]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" · ");
}

function clampPinCenter(
  value: number,
  maxSize: number,
  radius: number,
): number {
  if (maxSize <= radius * 2) return maxSize / 2;
  return Math.min(Math.max(radius, value), maxSize - radius);
}

function sanitizePdfText(value: string): string {
  return value
    .replace(/\u00A0/g, " ")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, "-")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E\xA1-\xAC\xAE-\xFF]/g, "?");
}

function wrapPdfText(
  rawText: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string[] {
  const clean = sanitizePdfText(rawText).trim();
  if (!clean) return ["-"];

  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  const pushWrappedWord = (word: string) => {
    let chunk = "";
    for (const ch of word) {
      const candidate = chunk + ch;
      if (chunk && font.widthOfTextAtSize(candidate, fontSize) > maxWidth) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk = candidate;
      }
    }
    if (chunk) {
      current = chunk;
    }
  };

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = "";
      }
      if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
        current = word;
      } else {
        pushWrappedWord(word);
      }
    }
  }

  if (current) {
    lines.push(current);
  }
  return lines.length > 0 ? lines : ["-"];
}

function appendPunchSummaryPages(
  pdfDoc: PDFDocument,
  docName: string,
  punchItems: PunchAnnotation[],
  font: PDFFont,
  fontBold: PDFFont,
) {
  const A4_WIDTH = 595.28;
  const A4_HEIGHT = 841.89;
  const marginX = 36;
  const bottomMargin = 42;
  const tableWidth = A4_WIDTH - marginX * 2;
  const cellPadX = 6;
  const cellFontSize = 8.5;
  const lineHeight = 11;
  const headerRowH = 22;

  const columns = [
    { label: "No", width: 34 },
    { label: "Hal", width: 32 },
    { label: "Kategori", width: 115 },
    { label: "Tingkat", width: 56 },
    { label: "Status", width: 64 },
    { label: "Catatan", width: tableWidth - 34 - 32 - 115 - 56 - 64 },
  ] as const;

  const subtitleText = sanitizePdfText(
    `Dokumen: ${docName} | Tanggal: ${getTodayDateString()} | Total Temuan: ${punchItems.length}`,
  );
  const subtitleLines = wrapPdfText(subtitleText, font, 9, tableWidth);

  const startSummaryPage = (
    isContinuation: boolean,
  ): {
    page: PDFPage;
    cursorY: number;
  } => {
    const page = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
    let y = A4_HEIGHT - 42;

    const title = isContinuation
      ? "REKAP DAFTAR CACAT / PUNCH LIST PHO (LANJUTAN)"
      : "REKAP DAFTAR CACAT / PUNCH LIST PHO";
    page.drawText(title, {
      x: marginX,
      y,
      size: 14,
      font: fontBold,
      color: rgb(0.12, 0.16, 0.23),
    });
    y -= 16;

    for (const subLine of subtitleLines) {
      page.drawText(subLine, {
        x: marginX,
        y,
        size: 9,
        font,
        color: rgb(0.35, 0.4, 0.48),
      });
      y -= 12;
    }

    y -= 6;
    const headerBottomY = y - headerRowH;
    page.drawRectangle({
      x: marginX,
      y: headerBottomY,
      width: tableWidth,
      height: headerRowH,
      color: rgb(0.92, 0.94, 0.97),
      borderColor: rgb(0.76, 0.8, 0.86),
      borderWidth: 0.75,
    });

    let colX = marginX;
    for (const col of columns) {
      page.drawText(col.label, {
        x: colX + cellPadX,
        y: headerBottomY + 7.5,
        size: 9,
        font: fontBold,
        color: rgb(0.12, 0.16, 0.23),
      });
      colX += col.width;
    }

    return { page, cursorY: headerBottomY };
  };

  let { page, cursorY } = startSummaryPage(false);

  for (let idx = 0; idx < punchItems.length; idx++) {
    const item = punchItems[idx];
    if (!item) continue;

    const cellLines: string[][] = [
      [`#${item.number}`],
      [`${item.page}`],
      wrapPdfText(
        item.category,
        font,
        cellFontSize,
        columns[2].width - cellPadX * 2,
      ),
      wrapPdfText(
        item.severity,
        fontBold,
        cellFontSize,
        columns[3].width - cellPadX * 2,
      ),
      wrapPdfText(
        item.status,
        font,
        cellFontSize,
        columns[4].width - cellPadX * 2,
      ),
      wrapPdfText(
        item.note.trim() || "-",
        font,
        cellFontSize,
        columns[5].width - cellPadX * 2,
      ),
    ];

    const maxLines = Math.max(...cellLines.map((lines) => lines.length));
    const rowH = Math.max(22, maxLines * lineHeight + 10);

    if (cursorY - rowH < bottomMargin) {
      const next = startSummaryPage(true);
      page = next.page;
      cursorY = next.cursorY;
    }

    const rowBottomY = cursorY - rowH;
    page.drawRectangle({
      x: marginX,
      y: rowBottomY,
      width: tableWidth,
      height: rowH,
      color: idx % 2 === 1 ? rgb(0.98, 0.99, 1) : rgb(1, 1, 1),
      borderColor: rgb(0.84, 0.87, 0.91),
      borderWidth: 0.5,
    });

    const sevHex = PUNCH_SEVERITY_COLORS[item.severity];
    const sevRgb = hexToRgb01(sevHex);

    let colX = marginX;
    for (let colIdx = 0; colIdx < columns.length; colIdx++) {
      const col = columns[colIdx];
      const lines = cellLines[colIdx] ?? ["-"];
      if (!col) continue;

      if (colIdx > 0) {
        page.drawLine({
          start: { x: colX, y: rowBottomY },
          end: { x: colX, y: cursorY },
          thickness: 0.5,
          color: rgb(0.88, 0.9, 0.94),
        });
      }

      const useBold = colIdx === 0 || colIdx === 3;
      const textColor =
        colIdx === 3
          ? rgb(sevRgb.r, sevRgb.g, sevRgb.b)
          : rgb(0.15, 0.19, 0.25);

      for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
        const lineText = lines[lineIdx];
        if (!lineText) continue;
        page.drawText(lineText, {
          x: colX + cellPadX,
          y: cursorY - 13 - lineIdx * lineHeight,
          size: cellFontSize,
          font: useBold ? fontBold : font,
          color: textColor,
        });
      }
      colX += col.width;
    }

    cursorY = rowBottomY;
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isValidAnnotation(value: unknown): value is Annotation {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  if (
    typeof item.id !== "string" ||
    !isFiniteNumber(item.page) ||
    typeof item.color !== "string" ||
    typeof item.kind !== "string"
  ) {
    return false;
  }

  switch (item.kind) {
    case "text":
      return (
        isFiniteNumber(item.nx) &&
        isFiniteNumber(item.ny) &&
        isFiniteNumber(item.fontSize) &&
        typeof item.text === "string"
      );
    case "highlight":
    case "whiteout":
    case "rect":
      return (
        isFiniteNumber(item.nx) &&
        isFiniteNumber(item.ny) &&
        isFiniteNumber(item.nw) &&
        isFiniteNumber(item.nh) &&
        isFiniteNumber(item.strokeWidth)
      );
    case "freehand":
      return (
        isFiniteNumber(item.strokeWidth) &&
        Array.isArray(item.points) &&
        item.points.every(
          (pt) =>
            Boolean(pt) &&
            typeof pt === "object" &&
            isFiniteNumber((pt as Record<string, unknown>).nx) &&
            isFiniteNumber((pt as Record<string, unknown>).ny),
        )
      );
    case "cloud":
      return (
        isFiniteNumber(item.nx) &&
        isFiniteNumber(item.ny) &&
        isFiniteNumber(item.nw) &&
        isFiniteNumber(item.nh) &&
        isFiniteNumber(item.strokeWidth) &&
        (item.tag === undefined || typeof item.tag === "string")
      );
    case "stamp":
      return (
        isFiniteNumber(item.nx) &&
        isFiniteNumber(item.ny) &&
        typeof item.label === "string" &&
        typeof item.reviewer === "string" &&
        typeof item.revision === "string" &&
        typeof item.dateText === "string"
      );
    case "punch":
      return (
        isFiniteNumber(item.number) &&
        Number.isInteger(item.number) &&
        item.number >= 1 &&
        isFiniteNumber(item.nx) &&
        isFiniteNumber(item.ny) &&
        (item.severity === "Minor" ||
          item.severity === "Mayor" ||
          item.severity === "Kritis") &&
        (item.status === "Terbuka" || item.status === "Diperbaiki") &&
        typeof item.category === "string" &&
        typeof item.note === "string"
      );
    default:
      return false;
  }
}

export function EditPage() {
  const { confirm } = useConfirm();
  const { activeDoc, setActiveDocument } = useActiveDocument();
  const [docState, setDocState] = useState<{
    name: string;
    buffer: ArrayBuffer;
  } | null>(null);
  const [pdfProxy, setPdfProxy] = useState<pdfjsLib.PDFDocumentProxy | null>(
    null,
  );
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSizePt, setPageSizePt] = useState<{
    width: number;
    height: number;
  }>({
    width: 595,
    height: 842,
  });

  const [tool, setTool] = useState<EditTool>("text");
  const [color, setColor] = useState("#1e293b");
  const [fontSize, setFontSize] = useState(14);
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [textInput, setTextInput] = useState("Catatan baru");
  const [cloudTag, setCloudTag] = useState("R1");
  const [stampPresetId, setStampPresetId] = useState(DEFAULT_STAMP_PRESET.id);
  const [stampReviewer, setStampReviewer] = useState("QA/QC");
  const [stampRevision, setStampRevision] = useState("Rev 0");
  const [stampDate] = useState(() => getTodayDateString());
  const [punchSeverity, setPunchSeverity] = useState<PunchSeverity>("Mayor");
  const [punchStatus, setPunchStatus] = useState<PunchStatus>("Terbuka");
  const [punchCategory, setPunchCategory] = useState<string>(
    PUNCH_CATEGORIES[0],
  );
  const [punchNote, setPunchNote] = useState("");
  const [appendPunchSummary, setAppendPunchSummary] = useState(true);

  const [history, setHistory] = useState<Annotation[][]>([[]]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [draftPreview, setDraftPreview] = useState<DraftPreview | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);
  const [outputPageCount, setOutputPageCount] = useState<number | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);

  const baseCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const textFieldId = useId();
  const fontSizeId = useId();
  const strokeWidthId = useId();
  const cloudTagId = useId();
  const stampReviewerId = useId();
  const stampRevisionId = useId();
  const punchCategoryId = useId();
  const punchNoteId = useId();
  const punchSummaryId = useId();

  const selectedStampPreset = useMemo(
    () =>
      ENGINEERING_STAMPS.find((preset) => preset.id === stampPresetId) ??
      DEFAULT_STAMP_PRESET,
    [stampPresetId],
  );

  const annotations = useMemo(
    () => history[historyIndex] ?? [],
    [history, historyIndex],
  );
  const punchItems = useMemo(
    () =>
      annotations
        .filter((ann): ann is PunchAnnotation => ann.kind === "punch")
        .sort((a, b) => a.number - b.number),
    [annotations],
  );
  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;

  const commitAnnotations = useCallback(
    (next: Annotation[]) => {
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIndex + 1);
        return [...sliced, next];
      });
      setHistoryIndex((prev) => prev + 1);
      setOutputBytes(null);
      setOutputPageCount(null);
    },
    [historyIndex],
  );

  const handleUndo = useCallback(() => {
    setHistoryIndex((prev) => Math.max(0, prev - 1));
    setOutputBytes(null);
    setOutputPageCount(null);
  }, []);

  const handleRedo = useCallback(() => {
    setHistoryIndex((prev) => Math.min(history.length - 1, prev + 1));
    setOutputBytes(null);
    setOutputPageCount(null);
  }, [history.length]);

  const loadDocumentBuffer = useCallback(
    async (
      name: string,
      buffer: ArrayBuffer,
      restoredAnnotations?: Annotation[],
      isDraftRestore = false,
    ) => {
      setIsLoading(true);
      setErrorMsg(null);
      setOutputBytes(null);
      setOutputPageCount(null);
      try {
        const proxy = await loadPdfDocument(buffer);
        setPdfProxy(proxy);
        setNumPages(proxy.numPages);
        setCurrentPage(1);
        setDocState({ name, buffer });
        const initial = restoredAnnotations ?? [];
        setHistory([initial]);
        setHistoryIndex(0);
        if (
          isDraftRestore &&
          restoredAnnotations &&
          restoredAnnotations.length > 0
        ) {
          toast.info(
            `Draf "${name}" dipulihkan (${restoredAnnotations.length} anotasi).`,
          );
        } else if (!isDraftRestore) {
          toast.success(
            `"${name}" berhasil dimuat (${proxy.numPages} halaman).`,
          );
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Gagal memuat dokumen PDF.";
        setErrorMsg(message);
        toast.error(message);
      } finally {
        setIsLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    loadSessionDraft()
      .then((draft) => {
        if (cancelled || !draft) return;
        if (docState) return;
        let parsed: Annotation[] = [];
        if (draft.annotationsJson) {
          try {
            const raw = JSON.parse(draft.annotationsJson);
            if (Array.isArray(raw)) {
              parsed = raw.filter(isValidAnnotation);
            }
          } catch {
            parsed = [];
          }
        }
        if (parsed.length > 0) {
          setDraftRestored(true);
        }
        void loadDocumentBuffer(draft.filename, draft.buffer, parsed, true);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [docState, loadDocumentBuffer]);

  useEffect(() => {
    if (!docState) return;
    const timer = window.setTimeout(() => {
      saveSessionDraft({
        id: "active-session",
        filename: docState.name,
        buffer: docState.buffer,
        annotationsJson: JSON.stringify(annotations),
        updatedAt: Date.now(),
      }).catch(() => {});
    }, 250);
    return () => window.clearTimeout(timer);
  }, [annotations, docState]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA")
      ) {
        return;
      }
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
  }, [handleUndo, handleRedo]);

  useEffect(() => {
    if (!pdfProxy || !baseCanvasRef.current || !overlayCanvasRef.current)
      return;
    let cancelled = false;
    const render = async () => {
      try {
        const baseCanvas = baseCanvasRef.current;
        const overlayCanvas = overlayCanvasRef.current;
        if (!baseCanvas || !overlayCanvas) return;

        const page = await pdfProxy.getPage(currentPage);
        const vp1 = page.getViewport({ scale: 1 });
        if (!cancelled) {
          setPageSizePt({ width: vp1.width, height: vp1.height });
        }

        const dims = await renderPageToCanvas(
          pdfProxy,
          currentPage,
          baseCanvas,
          1.35,
        );
        if (!cancelled) {
          overlayCanvas.width = dims.width;
          overlayCanvas.height = dims.height;
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : "Gagal merender halaman.",
          );
        }
      }
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [pdfProxy, currentPage]);

  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const scaleX = canvas.width / Math.max(1, pageSizePt.width);

    const drawAnnotation = (ann: Annotation) => {
      if (ann.kind === "text") {
        const x = ann.nx * canvas.width;
        const y = ann.ny * canvas.height;
        ctx.fillStyle = ann.color;
        ctx.font = `${ann.fontSize * scaleX}px Helvetica, Arial, sans-serif`;
        ctx.textBaseline = "top";
        ctx.fillText(ann.text, x, y);
        return;
      }

      if (ann.kind === "highlight") {
        ctx.save();
        ctx.fillStyle = ann.color === "#1e293b" ? "#facc15" : ann.color;
        ctx.globalAlpha = 0.35;
        ctx.fillRect(
          ann.nx * canvas.width,
          ann.ny * canvas.height,
          ann.nw * canvas.width,
          ann.nh * canvas.height,
        );
        ctx.restore();
        return;
      }

      if (ann.kind === "whiteout") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(
          ann.nx * canvas.width,
          ann.ny * canvas.height,
          ann.nw * canvas.width,
          ann.nh * canvas.height,
        );
        return;
      }

      if (ann.kind === "rect") {
        ctx.strokeStyle = ann.color;
        ctx.lineWidth = ann.strokeWidth * scaleX;
        ctx.strokeRect(
          ann.nx * canvas.width,
          ann.ny * canvas.height,
          ann.nw * canvas.width,
          ann.nh * canvas.height,
        );
        return;
      }

      if (ann.kind === "freehand" && ann.points.length > 1) {
        ctx.strokeStyle = ann.color;
        ctx.lineWidth = ann.strokeWidth * scaleX;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        const first = ann.points[0];
        if (!first) return;
        ctx.moveTo(first.nx * canvas.width, first.ny * canvas.height);
        for (let i = 1; i < ann.points.length; i++) {
          const pt = ann.points[i];
          if (pt) {
            ctx.lineTo(pt.nx * canvas.width, pt.ny * canvas.height);
          }
        }
        ctx.stroke();
        return;
      }

      if (ann.kind === "cloud") {
        const points = generateRevisionCloudPoints(
          ann.nx,
          ann.ny,
          ann.nw,
          ann.nh,
        );
        if (points.length < 2) return;
        ctx.save();
        ctx.strokeStyle = ann.color;
        ctx.lineWidth = ann.strokeWidth * scaleX;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        const first = points[0];
        if (first) {
          ctx.moveTo(first.nx * canvas.width, first.ny * canvas.height);
          for (let i = 1; i < points.length; i++) {
            const pt = points[i];
            if (pt) {
              ctx.lineTo(pt.nx * canvas.width, pt.ny * canvas.height);
            }
          }
        }
        ctx.closePath();
        ctx.stroke();

        const tag = ann.tag?.trim();
        if (tag) {
          const tagFontPx = CLOUD_TAG_FONT_PT * scaleX;
          const padX = CLOUD_TAG_PAD_X_PT * scaleX;
          const pillH = CLOUD_TAG_HEIGHT_PT * scaleX;
          ctx.font = `700 ${tagFontPx}px Helvetica, Arial, sans-serif`;
          const textW = ctx.measureText(tag).width;
          const pillW = textW + padX * 2;
          const pillX = Math.min(
            canvas.width - pillW,
            Math.max(0, (ann.nx + ann.nw) * canvas.width - pillW),
          );
          const pillY = Math.max(0, ann.ny * canvas.height - pillH * 0.5);
          ctx.fillStyle = ann.color;
          ctx.fillRect(pillX, pillY, pillW, pillH);
          ctx.fillStyle = "#ffffff";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(tag, pillX + pillW / 2, pillY + pillH / 2);
        }
        ctx.restore();
        return;
      }

      if (ann.kind === "stamp") {
        const titleText = ann.label.toUpperCase();
        const metaText = formatStampMetaLine(ann);
        const titleFontPx = STAMP_TITLE_PT * scaleX;
        const metaFontPx = STAMP_META_PT * scaleX;
        const padX = STAMP_PAD_X_PT * scaleX;
        const boxH = STAMP_HEIGHT_PT * scaleX;
        const inset = STAMP_INSET_PT * scaleX;

        ctx.save();
        ctx.font = `700 ${titleFontPx}px Helvetica, Arial, sans-serif`;
        const titleW = ctx.measureText(titleText).width;
        ctx.font = `${metaFontPx}px Helvetica, Arial, sans-serif`;
        const metaW = metaText ? ctx.measureText(metaText).width : 0;

        const boxW = Math.max(
          STAMP_MIN_WIDTH_PT * scaleX,
          Math.max(titleW, metaW) + padX * 2,
        );
        const boxX = Math.min(
          Math.max(0, ann.nx * canvas.width),
          Math.max(0, canvas.width - boxW),
        );
        const boxY = Math.min(
          Math.max(0, ann.ny * canvas.height),
          Math.max(0, canvas.height - boxH),
        );

        ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
        ctx.fillRect(boxX, boxY, boxW, boxH);

        ctx.save();
        ctx.globalAlpha = 0.08;
        ctx.fillStyle = ann.color;
        ctx.fillRect(boxX, boxY, boxW, boxH);
        ctx.restore();

        ctx.strokeStyle = ann.color;
        ctx.lineWidth = 2 * scaleX;
        ctx.strokeRect(boxX, boxY, boxW, boxH);

        ctx.lineWidth = 0.75 * scaleX;
        ctx.strokeRect(
          boxX + inset,
          boxY + inset,
          Math.max(0, boxW - inset * 2),
          Math.max(0, boxH - inset * 2),
        );

        ctx.fillStyle = ann.color;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `700 ${titleFontPx}px Helvetica, Arial, sans-serif`;
        ctx.fillText(titleText, boxX + boxW / 2, boxY + 16.3 * scaleX);

        if (metaText) {
          ctx.font = `${metaFontPx}px Helvetica, Arial, sans-serif`;
          ctx.fillText(metaText, boxX + boxW / 2, boxY + 32 * scaleX);
        }
        ctx.restore();
        return;
      }

      if (ann.kind === "punch") {
        const radius = PUNCH_RADIUS_PT * scaleX;
        const cx = clampPinCenter(ann.nx * canvas.width, canvas.width, radius);
        const cy = clampPinCenter(
          ann.ny * canvas.height,
          canvas.height,
          radius,
        );
        const label = `#${ann.number}`;
        const labelFontPx = (ann.number >= 100 ? 7.5 : 9) * scaleX;

        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fillStyle = ann.color;
        ctx.fill();
        ctx.lineWidth = 2 * scaleX;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();

        ctx.font = `700 ${labelFontPx}px Helvetica, Arial, sans-serif`;
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, cx, cy);
        ctx.restore();
      }
    };

    for (const ann of annotations) {
      if (ann.page === currentPage) {
        drawAnnotation(ann);
      }
    }

    if (draftPreview) {
      if (draftPreview.kind === "freehand" && draftPreview.points.length > 1) {
        drawAnnotation({
          id: "draft",
          page: currentPage,
          kind: "freehand",
          color,
          strokeWidth,
          points: draftPreview.points,
        });
      } else if (draftPreview.kind === "cloud") {
        const rect = normalizeRect(
          draftPreview.startNx,
          draftPreview.startNy,
          draftPreview.currentNx,
          draftPreview.currentNy,
        );
        const trimmedTag = cloudTag.trim().slice(0, 12);
        drawAnnotation({
          id: "draft",
          page: currentPage,
          kind: "cloud",
          color,
          strokeWidth,
          ...rect,
          ...(trimmedTag ? { tag: trimmedTag } : {}),
        });
      } else if (draftPreview.kind !== "freehand") {
        const rect = normalizeRect(
          draftPreview.startNx,
          draftPreview.startNy,
          draftPreview.currentNx,
          draftPreview.currentNy,
        );
        drawAnnotation({
          id: "draft",
          page: currentPage,
          kind: draftPreview.kind,
          color,
          strokeWidth,
          ...rect,
        });
      }
    }
  }, [
    annotations,
    currentPage,
    draftPreview,
    color,
    strokeWidth,
    cloudTag,
    pageSizePt.width,
  ]);

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setActiveDocument({ name: file.name, buffer, lastTool: "/edit" });
    setDraftRestored(false);
    await loadDocumentBuffer(file.name, buffer, []);
  };

  const handleUseActiveDoc = async (doc: ActiveDocument) => {
    setDraftRestored(false);
    await loadDocumentBuffer(doc.name, doc.buffer, []);
  };

  const getNormalizedCoords = (
    e: PointerEvent<HTMLCanvasElement>,
  ): { nx: number; ny: number } => {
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

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!docState) return;
    const { nx, ny } = getNormalizedCoords(e);

    if (tool === "text") {
      const trimmed = textInput.trim();
      if (!trimmed) {
        const message =
          "Isi teks terlebih dahulu sebelum menempelkannya ke halaman.";
        setErrorMsg(message);
        toast.error(message);
        return;
      }
      setErrorMsg(null);
      const nextAnn: TextAnnotation = {
        id: createId(),
        page: currentPage,
        kind: "text",
        nx,
        ny,
        text: trimmed,
        color,
        fontSize,
      };
      commitAnnotations([...annotations, nextAnn]);
      return;
    }

    if (tool === "stamp") {
      setErrorMsg(null);
      const nextAnn: StampAnnotation = {
        id: createId(),
        page: currentPage,
        kind: "stamp",
        color,
        nx,
        ny,
        label: selectedStampPreset.label,
        reviewer: stampReviewer.trim() || "QA/QC",
        revision: stampRevision.trim() || "Rev 0",
        dateText: stampDate,
      };
      commitAnnotations([...annotations, nextAnn]);
      return;
    }

    if (tool === "punch") {
      setErrorMsg(null);
      const maxNumber = annotations.reduce(
        (max, ann) => (ann.kind === "punch" ? Math.max(max, ann.number) : max),
        0,
      );
      const nextAnn: PunchAnnotation = {
        id: createId(),
        page: currentPage,
        kind: "punch",
        number: maxNumber + 1,
        nx,
        ny,
        severity: punchSeverity,
        status: punchStatus,
        category: punchCategory,
        note: punchNote.trim().slice(0, 80),
        color,
      };
      commitAnnotations([...annotations, nextAnn]);
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    setDraftPreview({
      kind: tool,
      startNx: nx,
      startNy: ny,
      currentNx: nx,
      currentNy: ny,
      points: [{ nx, ny }],
    });
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!draftPreview) return;
    const { nx, ny } = getNormalizedCoords(e);
    setDraftPreview((prev) => {
      if (!prev) return null;
      if (prev.kind === "freehand") {
        return {
          ...prev,
          currentNx: nx,
          currentNy: ny,
          points: [...prev.points, { nx, ny }],
        };
      }
      return {
        ...prev,
        currentNx: nx,
        currentNy: ny,
      };
    });
  };

  const handlePointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!draftPreview) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (draftPreview.kind === "freehand") {
      if (draftPreview.points.length > 1) {
        const nextAnn: FreehandAnnotation = {
          id: createId(),
          page: currentPage,
          kind: "freehand",
          color,
          strokeWidth,
          points: draftPreview.points,
        };
        commitAnnotations([...annotations, nextAnn]);
      }
    } else if (draftPreview.kind === "cloud") {
      const rect = normalizeRect(
        draftPreview.startNx,
        draftPreview.startNy,
        draftPreview.currentNx,
        draftPreview.currentNy,
      );
      if (rect.nw > 0.004 && rect.nh > 0.004) {
        const trimmedTag = cloudTag.trim().slice(0, 12);
        const nextAnn: CloudAnnotation = {
          id: createId(),
          page: currentPage,
          kind: "cloud",
          color,
          strokeWidth,
          ...rect,
          ...(trimmedTag ? { tag: trimmedTag } : {}),
        };
        commitAnnotations([...annotations, nextAnn]);
      }
    } else {
      const rect = normalizeRect(
        draftPreview.startNx,
        draftPreview.startNy,
        draftPreview.currentNx,
        draftPreview.currentNy,
      );
      if (rect.nw > 0.004 && rect.nh > 0.004) {
        const nextAnn: RectAnnotation = {
          id: createId(),
          page: currentPage,
          kind: draftPreview.kind,
          color,
          strokeWidth,
          ...rect,
        };
        commitAnnotations([...annotations, nextAnn]);
      }
    }

    setDraftPreview(null);
  };

  const handleClearPage = async () => {
    const pageAnnotations = annotations.filter((a) => a.page === currentPage);
    if (pageAnnotations.length === 0) {
      toast.info(`Belum ada anotasi di halaman ${currentPage}.`);
      return;
    }

    const confirmed = await confirm({
      title: "Hapus anotasi halaman ini?",
      description: `Semua ${pageAnnotations.length} anotasi pada halaman ${currentPage} akan dihapus dari kanvas.`,
      confirmLabel: "Hapus",
      tone: "danger",
    });
    if (!confirmed) return;

    const remaining = annotations.filter((a) => a.page !== currentPage);
    commitAnnotations(remaining);
    toast.success(`Anotasi halaman ${currentPage} dihapus.`);
  };

  const handleBurnPdf = async () => {
    if (!docState) return;
    setIsSaving(true);
    setErrorMsg(null);
    setOutputPageCount(null);
    try {
      const pdfDoc = await PDFDocument.load(docState.buffer);
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      const pages = pdfDoc.getPages();

      for (const ann of annotations) {
        const page = pages[ann.page - 1];
        if (!page) continue;
        const { width, height } = page.getSize();

        if (ann.kind === "text") {
          const c = hexToRgb01(ann.color);
          page.drawText(ann.text, {
            x: ann.nx * width,
            y: Math.max(0, height - ann.ny * height - ann.fontSize * 0.85),
            size: ann.fontSize,
            font,
            color: rgb(c.r, c.g, c.b),
          });
        } else if (ann.kind === "highlight") {
          const highlightHex = ann.color === "#1e293b" ? "#facc15" : ann.color;
          const c = hexToRgb01(highlightHex);
          page.drawRectangle({
            x: ann.nx * width,
            y: height - (ann.ny + ann.nh) * height,
            width: ann.nw * width,
            height: ann.nh * height,
            color: rgb(c.r, c.g, c.b),
            opacity: 0.35,
          });
        } else if (ann.kind === "whiteout") {
          page.drawRectangle({
            x: ann.nx * width,
            y: height - (ann.ny + ann.nh) * height,
            width: ann.nw * width,
            height: ann.nh * height,
            color: rgb(1, 1, 1),
          });
        } else if (ann.kind === "rect") {
          const c = hexToRgb01(ann.color);
          page.drawRectangle({
            x: ann.nx * width,
            y: height - (ann.ny + ann.nh) * height,
            width: ann.nw * width,
            height: ann.nh * height,
            borderColor: rgb(c.r, c.g, c.b),
            borderWidth: ann.strokeWidth,
          });
        } else if (ann.kind === "freehand" && ann.points.length > 1) {
          const c = hexToRgb01(ann.color);
          const strokeColor = rgb(c.r, c.g, c.b);
          for (let i = 1; i < ann.points.length; i++) {
            const p0 = ann.points[i - 1];
            const p1 = ann.points[i];
            if (!p0 || !p1) continue;
            page.drawLine({
              start: { x: p0.nx * width, y: height - p0.ny * height },
              end: { x: p1.nx * width, y: height - p1.ny * height },
              thickness: ann.strokeWidth,
              color: strokeColor,
            });
          }
        } else if (ann.kind === "cloud") {
          const points = generateRevisionCloudPoints(
            ann.nx,
            ann.ny,
            ann.nw,
            ann.nh,
          );
          if (points.length < 2) continue;
          const c = hexToRgb01(ann.color);
          const strokeColor = rgb(c.r, c.g, c.b);
          for (let i = 1; i < points.length; i++) {
            const p0 = points[i - 1];
            const p1 = points[i];
            if (!p0 || !p1) continue;
            page.drawLine({
              start: { x: p0.nx * width, y: height - p0.ny * height },
              end: { x: p1.nx * width, y: height - p1.ny * height },
              thickness: ann.strokeWidth,
              color: strokeColor,
            });
          }

          const tag = ann.tag?.trim();
          if (tag) {
            const tagTextWidth = fontBold.widthOfTextAtSize(
              tag,
              CLOUD_TAG_FONT_PT,
            );
            const pillW = tagTextWidth + CLOUD_TAG_PAD_X_PT * 2;
            const pillH = CLOUD_TAG_HEIGHT_PT;
            const pillX = Math.min(
              width - pillW,
              Math.max(0, (ann.nx + ann.nw) * width - pillW),
            );
            const pillTopY = Math.max(0, ann.ny * height - pillH * 0.5);
            const pillY = Math.max(0, height - pillTopY - pillH);
            page.drawRectangle({
              x: pillX,
              y: pillY,
              width: pillW,
              height: pillH,
              color: strokeColor,
            });
            page.drawText(tag, {
              x: pillX + CLOUD_TAG_PAD_X_PT,
              y: pillY + (pillH - CLOUD_TAG_FONT_PT * 0.72) / 2,
              size: CLOUD_TAG_FONT_PT,
              font: fontBold,
              color: rgb(1, 1, 1),
            });
          }
        } else if (ann.kind === "stamp") {
          const c = hexToRgb01(ann.color);
          const stampColor = rgb(c.r, c.g, c.b);
          const titleText = ann.label.toUpperCase();
          const metaText = formatStampMetaLine(ann);

          const titleWidth = fontBold.widthOfTextAtSize(
            titleText,
            STAMP_TITLE_PT,
          );
          const metaWidth = metaText
            ? font.widthOfTextAtSize(metaText, STAMP_META_PT)
            : 0;
          const boxW = Math.max(
            STAMP_MIN_WIDTH_PT,
            Math.max(titleWidth, metaWidth) + STAMP_PAD_X_PT * 2,
          );
          const boxH = STAMP_HEIGHT_PT;

          const boxX = Math.min(
            Math.max(0, ann.nx * width),
            Math.max(0, width - boxW),
          );
          const boxTopY = Math.min(
            Math.max(0, ann.ny * height),
            Math.max(0, height - boxH),
          );
          const boxY = Math.max(0, height - boxTopY - boxH);

          page.drawRectangle({
            x: boxX,
            y: boxY,
            width: boxW,
            height: boxH,
            color: rgb(1, 1, 1),
            opacity: 0.92,
            borderColor: stampColor,
            borderWidth: 2,
          });
          page.drawRectangle({
            x: boxX,
            y: boxY,
            width: boxW,
            height: boxH,
            color: stampColor,
            opacity: 0.08,
          });
          page.drawRectangle({
            x: boxX + STAMP_INSET_PT,
            y: boxY + STAMP_INSET_PT,
            width: Math.max(0, boxW - STAMP_INSET_PT * 2),
            height: Math.max(0, boxH - STAMP_INSET_PT * 2),
            borderColor: stampColor,
            borderWidth: 0.75,
          });

          page.drawText(titleText, {
            x: boxX + (boxW - titleWidth) / 2,
            y: boxY + 25,
            size: STAMP_TITLE_PT,
            font: fontBold,
            color: stampColor,
          });

          if (metaText) {
            page.drawText(metaText, {
              x: boxX + (boxW - metaWidth) / 2,
              y: boxY + 11,
              size: STAMP_META_PT,
              font,
              color: stampColor,
            });
          }
        } else if (ann.kind === "punch") {
          const c = hexToRgb01(ann.color);
          const cx = clampPinCenter(ann.nx * width, width, PUNCH_RADIUS_PT);
          const cy = clampPinCenter(
            height - ann.ny * height,
            height,
            PUNCH_RADIUS_PT,
          );
          const label = `#${ann.number}`;
          const labelFontPt = ann.number >= 100 ? 7.5 : 9;
          const labelWidth = fontBold.widthOfTextAtSize(label, labelFontPt);

          page.drawCircle({
            x: cx,
            y: cy,
            size: PUNCH_RADIUS_PT,
            color: rgb(c.r, c.g, c.b),
            borderColor: rgb(1, 1, 1),
            borderWidth: 1.5,
          });
          page.drawText(label, {
            x: cx - labelWidth / 2,
            y: cy - labelFontPt * 0.35,
            size: labelFontPt,
            font: fontBold,
            color: rgb(1, 1, 1),
          });
        }
      }

      if (appendPunchSummary && punchItems.length > 0) {
        appendPunchSummaryPages(
          pdfDoc,
          docState.name,
          punchItems,
          font,
          fontBold,
        );
      }

      setOutputPageCount(pdfDoc.getPageCount());
      const bytes = await pdfDoc.save();
      setOutputBytes(bytes);
      toast.success("Anotasi berhasil diterapkan ke PDF");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal menyimpan anotasi ke PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Edit PDF
        </h1>
        <p className="text-sm text-slate-400">
          Tambahkan teks, sorotan, whiteout, kotak, atau coretan bebas lalu
          simpan permanen ke PDF.
        </p>
      </header>

      <PdfDropzone
        allowActiveDoc={Boolean(activeDoc) && !docState}
        onFilesSelected={handleFilesSelected}
        onUseActiveDoc={handleUseActiveDoc}
        label="Unggah PDF untuk mulai mengedit"
      />

      {draftRestored && (
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-2.5 text-xs text-indigo-200">
          Draf anotasi terakhir dipulihkan otomatis dari penyimpanan lokal.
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

      {isLoading && (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-12 text-sm text-slate-300">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
          <span>Memuat halaman PDF...</span>
        </div>
      )}

      {docState && !isLoading && (
        <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
          <aside className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                Alat
              </p>
              <div className="grid grid-cols-2 gap-2">
                {TOOL_OPTIONS.map((item) => {
                  const Icon = item.icon;
                  const active = tool === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setTool(item.id);
                        if (item.id === "cloud") {
                          setColor("#ef4444");
                        } else if (item.id === "stamp") {
                          setColor(selectedStampPreset.colorHex);
                        } else if (item.id === "punch") {
                          setColor(PUNCH_SEVERITY_COLORS[punchSeverity]);
                        }
                      }}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                        active
                          ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                          : "border-slate-700/80 bg-slate-800/60 text-slate-300 hover:border-slate-600"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {tool === "text" && (
              <div className="space-y-2">
                <label
                  htmlFor={textFieldId}
                  className="block text-xs font-medium text-slate-300"
                >
                  Isi teks
                </label>
                <input
                  id={textFieldId}
                  type="text"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Ketik teks lalu klik halaman"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
                <label
                  htmlFor={fontSizeId}
                  className="block text-xs font-medium text-slate-300"
                >
                  Ukuran font ({fontSize} pt)
                </label>
                <input
                  id={fontSizeId}
                  type="range"
                  min={8}
                  max={48}
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                  className="w-full accent-indigo-500"
                />
              </div>
            )}

            {tool === "cloud" && (
              <div className="space-y-2">
                <label
                  htmlFor={cloudTagId}
                  className="block text-xs font-medium text-slate-300"
                >
                  Tag Revisi (opsional)
                </label>
                <input
                  id={cloudTagId}
                  type="text"
                  maxLength={12}
                  value={cloudTag}
                  onChange={(e) => setCloudTag(e.target.value.slice(0, 12))}
                  placeholder="Contoh: R1"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
                <p className="text-[11px] text-slate-400">
                  Tarik kotak pada halaman untuk menggambar awan revisi (maks.
                  12 karakter tag).
                </p>
              </div>
            )}

            {tool === "stamp" && (
              <div className="space-y-2.5">
                <p className="text-xs font-medium text-slate-300">
                  Status Cap Teknik
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  {ENGINEERING_STAMPS.map((preset) => {
                    const active = stampPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setStampPresetId(preset.id);
                          setColor(preset.colorHex);
                        }}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                          active
                            ? "border-indigo-500 bg-indigo-500/20 text-slate-100"
                            : "border-slate-700/80 bg-slate-800/60 text-slate-300 hover:border-slate-600"
                        }`}
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: preset.colorHex }}
                        />
                        <span className="truncate">{preset.label}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="space-y-1.5 pt-1">
                  <label
                    htmlFor={stampReviewerId}
                    className="block text-xs font-medium text-slate-300"
                  >
                    Nama Pemeriksa
                  </label>
                  <input
                    id={stampReviewerId}
                    type="text"
                    value={stampReviewer}
                    onChange={(e) => setStampReviewer(e.target.value)}
                    placeholder="QA/QC"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor={stampRevisionId}
                    className="block text-xs font-medium text-slate-300"
                  >
                    No. Revisi
                  </label>
                  <input
                    id={stampRevisionId}
                    type="text"
                    value={stampRevision}
                    onChange={(e) => setStampRevision(e.target.value)}
                    placeholder="Rev 0"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-[11px] text-slate-400">
                  <p>Tanggal: {stampDate}</p>
                  <p className="mt-1 text-slate-300">
                    Klik di mana saja pada halaman untuk menempelkan cap teknik.
                  </p>
                </div>
              </div>
            )}

            {tool === "punch" && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-slate-300">
                    Tingkat Temuan
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {PUNCH_SEVERITIES.map((sev) => {
                      const active = punchSeverity === sev;
                      return (
                        <button
                          key={sev}
                          type="button"
                          onClick={() => {
                            setPunchSeverity(sev);
                            setColor(PUNCH_SEVERITY_COLORS[sev]);
                          }}
                          className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-semibold transition-colors ${
                            active
                              ? "border-indigo-500 bg-indigo-500/20 text-slate-100"
                              : "border-slate-700/80 bg-slate-800/60 text-slate-300 hover:border-slate-600"
                          }`}
                        >
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor: PUNCH_SEVERITY_COLORS[sev],
                            }}
                          />
                          <span>{sev}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-slate-300">
                    Status Temuan
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {PUNCH_STATUSES.map((status) => {
                      const active = punchStatus === status;
                      return (
                        <button
                          key={status}
                          type="button"
                          onClick={() => setPunchStatus(status)}
                          className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                            active
                              ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                              : "border-slate-700/80 bg-slate-800/60 text-slate-300 hover:border-slate-600"
                          }`}
                        >
                          {status}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor={punchCategoryId}
                    className="block text-xs font-medium text-slate-300"
                  >
                    Kategori Temuan
                  </label>
                  <select
                    id={punchCategoryId}
                    value={punchCategory}
                    onChange={(e) => setPunchCategory(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    {PUNCH_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor={punchNoteId}
                    className="block text-xs font-medium text-slate-300"
                  >
                    Catatan temuan (maks. 80 karakter)
                  </label>
                  <input
                    id={punchNoteId}
                    type="text"
                    maxLength={80}
                    value={punchNote}
                    onChange={(e) => setPunchNote(e.target.value.slice(0, 80))}
                    placeholder="Contoh: Kolom K2 retak rambut"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <label
                  htmlFor={punchSummaryId}
                  className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs text-slate-300"
                >
                  <input
                    id={punchSummaryId}
                    type="checkbox"
                    checked={appendPunchSummary}
                    onChange={(e) => setAppendPunchSummary(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-600 accent-indigo-500"
                  />
                  <span>
                    Tambahkan halaman Rekap Punch List PHO saat simpan
                  </span>
                </label>

                <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-[11px] text-slate-400">
                  <p className="font-medium text-slate-200">
                    Total temuan Punch List: {punchItems.length}
                  </p>
                  <p className="mt-1">
                    Klik pada halaman untuk menempatkan pin cacat berikutnya.
                  </p>
                </div>
              </div>
            )}

            {(tool === "rect" || tool === "freehand" || tool === "cloud") && (
              <div className="space-y-2">
                <label
                  htmlFor={strokeWidthId}
                  className="block text-xs font-medium text-slate-300"
                >
                  Ketebalan garis ({strokeWidth} pt)
                </label>
                <input
                  id={strokeWidthId}
                  type="range"
                  min={1}
                  max={12}
                  value={strokeWidth}
                  onChange={(e) => setStrokeWidth(Number(e.target.value))}
                  className="w-full accent-indigo-500"
                />
              </div>
            )}

            {tool !== "whiteout" && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-300">Warna</p>
                <div className="flex items-center gap-2">
                  {COLOR_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      aria-label={`Pilih warna ${preset}`}
                      onClick={() => setColor(preset)}
                      style={{ backgroundColor: preset }}
                      className={`h-7 w-7 rounded-full border-2 transition-transform ${
                        color === preset
                          ? "scale-110 border-white"
                          : "border-slate-700"
                      }`}
                    />
                  ))}
                </div>
              </div>
            )}

            <div className="flex gap-2 border-t border-slate-800 pt-4">
              <button
                type="button"
                onClick={handleUndo}
                disabled={!canUndo}
                title="Undo (Ctrl+Z)"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span>Undo</span>
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={!canRedo}
                title="Redo (Ctrl+Y)"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Redo2 className="h-3.5 w-3.5" />
                <span>Redo</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleClearPage()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 hover:border-rose-500/40 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Hapus anotasi halaman ini</span>
            </button>

            <button
              type="button"
              onClick={() => void handleBurnPdf()}
              disabled={isSaving}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:opacity-50"
            >
              {isSaving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>Terapkan ke PDF</span>
            </button>
          </aside>

          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-2.5">
              <span className="truncate text-xs font-medium text-slate-300">
                {docState.name}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  aria-label="Halaman sebelumnya"
                  className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="text-xs text-slate-300">
                  Halaman {currentPage} / {numPages}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setCurrentPage((p) => Math.min(numPages, p + 1))
                  }
                  disabled={currentPage >= numPages}
                  aria-label="Halaman berikutnya"
                  className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-4">
              <div className="relative mx-auto w-fit shadow-xl">
                <canvas
                  ref={baseCanvasRef}
                  className="block max-w-full rounded bg-white"
                />
                <canvas
                  ref={overlayCanvasRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {outputBytes && docState && (
        <OutputRelayBar
          outputBytes={outputBytes}
          sourceName={docState.name}
          defaultSuffix="edited"
          pageCount={outputPageCount ?? numPages}
          currentTool="/edit"
        />
      )}
    </div>
  );
}
