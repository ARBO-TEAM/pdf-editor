import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Highlighter,
  Loader2,
  Pencil,
  Redo2,
  Save,
  Square,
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
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import type * as pdfjsLib from "pdfjs-dist";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import {
  type ActiveDocument,
  useActiveDocument,
} from "../context/ActiveDocumentContext";
import { loadPdfDocument, renderPageToCanvas } from "../lib/pdf-worker";
import { loadSessionDraft, saveSessionDraft } from "../lib/storage";

type EditTool = "text" | "highlight" | "whiteout" | "rect" | "freehand";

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

type Annotation = TextAnnotation | RectAnnotation | FreehandAnnotation;

interface DraftPreview {
  kind: "highlight" | "whiteout" | "rect" | "freehand";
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
];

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

export function EditPage() {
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

  const [history, setHistory] = useState<Annotation[][]>([[]]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [draftPreview, setDraftPreview] = useState<DraftPreview | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);

  const baseCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const textFieldId = useId();
  const fontSizeId = useId();
  const strokeWidthId = useId();

  const annotations = useMemo(
    () => history[historyIndex] ?? [],
    [history, historyIndex],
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

  const loadDocumentBuffer = useCallback(
    async (
      name: string,
      buffer: ArrayBuffer,
      restoredAnnotations?: Annotation[],
    ) => {
      setIsLoading(true);
      setErrorMsg(null);
      setOutputBytes(null);
      try {
        const proxy = await loadPdfDocument(buffer);
        setPdfProxy(proxy);
        setNumPages(proxy.numPages);
        setCurrentPage(1);
        setDocState({ name, buffer });
        const initial = restoredAnnotations ?? [];
        setHistory([initial]);
        setHistoryIndex(0);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Gagal memuat dokumen PDF.",
        );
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
              parsed = raw as Annotation[];
            }
          } catch {
            parsed = [];
          }
        }
        if (parsed.length > 0) {
          setDraftRestored(true);
        }
        void loadDocumentBuffer(draft.filename, draft.buffer, parsed);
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
        setErrorMsg(
          "Isi teks terlebih dahulu sebelum menempelkannya ke halaman.",
        );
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

  const handleClearPage = () => {
    const remaining = annotations.filter((a) => a.page !== currentPage);
    if (remaining.length !== annotations.length) {
      commitAnnotations(remaining);
    }
  };

  const handleBurnPdf = async () => {
    if (!docState) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const pdfDoc = await PDFDocument.load(docState.buffer);
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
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
        }
      }

      const bytes = await pdfDoc.save();
      setOutputBytes(bytes);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal menyimpan anotasi ke PDF.",
      );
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
                      onClick={() => setTool(item.id)}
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

            {(tool === "rect" || tool === "freehand") && (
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
              onClick={handleClearPage}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 hover:border-rose-500/40 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Hapus anotasi halaman ini</span>
            </button>

            <button
              type="button"
              onClick={handleBurnPdf}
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
          pageCount={numPages}
          currentTool="/edit"
        />
      )}
    </div>
  );
}
