import {
  AlertCircle,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ClipboardList,
  Loader2,
  Save,
  TextCursorInput,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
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
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type * as pdfjsLib from "pdfjs-dist";
import { toast } from "sonner";
import type { z } from "zod";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import {
  type ActiveDocument,
  useActiveDocument,
} from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import { loadPdfDocument, renderPageToCanvas } from "../lib/pdf-worker";
import { formFieldConfigSchema } from "../lib/schemas";

type FieldConfig = z.infer<typeof formFieldConfigSchema>;
type FieldType = FieldConfig["fieldType"];

interface PlacedField {
  id: string;
  page: number;
  name: string;
  type: FieldType;
  options: string[];
  fontSize: number;
  nx: number;
  ny: number;
  nw: number;
  nh: number;
  caption?: string;
}

interface Rect {
  nx: number;
  ny: number;
  nw: number;
  nh: number;
}

interface PresetRow {
  name: string;
  caption: string;
  type: "checkbox" | "text";
}

const MIN_DRAW_PX = 10;
const ZOOM_STEPS = [0.75, 1, 1.25, 1.5, 2] as const;
const PRESET_MARGIN_PT = 36;
const PRESET_ROW_GAP_PT = 28;
const PRESET_CAPTION_W_PT = 190;

const TOOLS: ReadonlyArray<{
  type: FieldType;
  label: string;
  icon: typeof CheckSquare;
}> = [
  { type: "text", label: "Kolom Teks", icon: TextCursorInput },
  { type: "checkbox", label: "Kotak Centang", icon: CheckSquare },
  { type: "dropdown", label: "Dropdown", icon: ChevronDown },
];

const TYPE_LABEL: Record<FieldType, string> = {
  text: "Teks",
  checkbox: "Centang",
  dropdown: "Dropdown",
};

const PRESETS: ReadonlyArray<{ id: string; label: string; rows: PresetRow[] }> =
  [
    {
      id: "prepour",
      label: "Checklist Pre-Pour (ITP)",
      rows: [
        {
          name: "PrePour_Bekisting_OK",
          caption: "Bekisting sesuai gambar",
          type: "checkbox",
        },
        {
          name: "PrePour_Tulangan_OK",
          caption: "Tulangan sesuai gambar",
          type: "checkbox",
        },
        {
          name: "PrePour_Selimut_OK",
          caption: "Selimut beton sesuai",
          type: "checkbox",
        },
        {
          name: "PrePour_Embed_OK",
          caption: "Embed plate terpasang",
          type: "checkbox",
        },
        { name: "PrePour_Inspektur", caption: "Inspektur", type: "text" },
        { name: "PrePour_Tanggal", caption: "Tanggal", type: "text" },
      ],
    },
    {
      id: "crane",
      label: "Log Pengangkatan Crane",
      rows: [
        {
          name: "Crane_Sling_OK",
          caption: "Sling & shackle layak",
          type: "checkbox",
        },
        {
          name: "Crane_Outrigger_OK",
          caption: "Outrigger & tanah stabil",
          type: "checkbox",
        },
        {
          name: "Crane_Rambu_OK",
          caption: "Area dibarikade",
          type: "checkbox",
        },
        {
          name: "Crane_Beban_Ton",
          caption: "Beban angkat (ton)",
          type: "text",
        },
        { name: "Crane_Operator", caption: "Operator", type: "text" },
        { name: "Crane_Tanggal", caption: "Tanggal", type: "text" },
      ],
    },
  ];

function parseOptions(optionsText: string): string[] {
  return optionsText
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
}

function suggestName(taken: ReadonlySet<string>): string {
  let i = 1;
  while (taken.has(`Field_${i}`)) i++;
  return `Field_${i}`;
}

function newId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function FormBuilderPage() {
  const { activeDoc, setActiveDocument, navigate } = useActiveDocument();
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
  const [zoomIdx, setZoomIdx] = useState(1);
  const [renderTick, setRenderTick] = useState(0);

  const [fields, setFields] = useState<PlacedField[]>([]);
  const [history, setHistory] = useState<string[][]>([]);
  const [draft, setDraft] = useState<Rect | null>(null);

  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);

  const pageCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  const nameId = useId();
  const optionsId = useId();
  const fontSizeId = useId();

  const form = useZodForm(formFieldConfigSchema, {
    fieldName: "Field_1",
    fieldType: "text",
    optionsText: "",
    fontSize: 11,
  });
  const { values, fieldErrors, setField, setValues } = form;

  const takenNames = useMemo(
    () => new Set(fields.map((f) => f.name)),
    [fields],
  );
  const trimmedName = values.fieldName.trim();
  const isDuplicate = takenNames.has(trimmedName);
  const options = useMemo(
    () => parseOptions(values.optionsText),
    [values.optionsText],
  );
  const optionsMissing =
    values.fieldType === "dropdown" && options.length === 0;
  const nameError = fieldErrors.fieldName
    ? trimmedName === ""
      ? "Nama kolom wajib diisi."
      : "Nama kolom maksimal 60 karakter."
    : isDuplicate
      ? `Nama "${trimmedName}" sudah dipakai.`
      : null;
  const fontError = fieldErrors.fontSize
    ? "Ukuran font harus 8 sampai 24."
    : null;
  const configValid = form.isValid && !isDuplicate && !optionsMissing;

  const loadPdf = useCallback(async (name: string, buffer: ArrayBuffer) => {
    setIsLoadingDoc(true);
    setErrorMsg(null);
    setOutputBytes(null);
    try {
      const proxy = await loadPdfDocument(buffer);
      setPdfProxy(proxy);
      setNumPages(proxy.numPages);
      setCurrentPage(1);
      setDocState({ name, buffer });
      setFields([]);
      setHistory([]);
      setDraft(null);
      toast.success(`"${name}" berhasil dimuat (${proxy.numPages} halaman).`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal memuat PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsLoadingDoc(false);
    }
  }, []);

  const scale = 1.25 * (ZOOM_STEPS[zoomIdx] ?? 1);

  useEffect(() => {
    if (!pdfProxy || !pageCanvasRef.current) return;
    let cancelled = false;
    const render = async () => {
      try {
        const canvas = pageCanvasRef.current;
        if (!canvas) return;
        await renderPageToCanvas(pdfProxy, currentPage, canvas, scale);
        if (cancelled) return;
        const overlay = overlayRef.current;
        if (overlay) {
          overlay.width = canvas.width;
          overlay.height = canvas.height;
        }
        setRenderTick((t) => t + 1);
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
  }, [pdfProxy, currentPage, scale]);

  useEffect(() => {
    void renderTick;
    const overlay = overlayRef.current;
    const ctx = overlay?.getContext("2d");
    if (!overlay || !ctx) return;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    ctx.font = "bold 12px sans-serif";
    ctx.textBaseline = "top";
    for (const f of fields) {
      if (f.page !== currentPage) continue;
      const x = f.nx * overlay.width;
      const y = f.ny * overlay.height;
      const w = f.nw * overlay.width;
      const h = f.nh * overlay.height;
      ctx.fillStyle = "rgba(99,102,241,0.15)";
      ctx.strokeStyle = "#6366f1";
      ctx.lineWidth = 1.5;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = "#312e81";
      ctx.fillText(`${f.name} (${TYPE_LABEL[f.type]})`, x + 2, y + h + 2);
    }
    if (draft) {
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(
        draft.nx * overlay.width,
        draft.ny * overlay.height,
        draft.nw * overlay.width,
        draft.nh * overlay.height,
      );
      ctx.setLineDash([]);
    }
  }, [fields, draft, currentPage, renderTick]);

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setActiveDocument({ name: file.name, buffer, lastTool: "/form-builder" });
    await loadPdf(file.name, buffer);
  };

  const handleUseActiveDoc = async (doc: ActiveDocument) => {
    await loadPdf(doc.name, doc.buffer);
  };

  const pointerPos = (e: PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
      rect,
    };
  };

  const rectFrom = (
    a: { x: number; y: number },
    b: { x: number; y: number },
  ): Rect => ({
    nx: Math.min(a.x, b.x),
    ny: Math.min(a.y, b.y),
    nw: Math.abs(a.x - b.x),
    nh: Math.abs(a.y - b.y),
  });

  const addFields = (added: PlacedField[]) => {
    setFields((prev) => [...prev, ...added]);
    setHistory((prev) => [...prev, added.map((f) => f.id)]);
    setOutputBytes(null);
  };

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!configValid) {
      toast.error(
        nameError ??
          (optionsMissing
            ? "Isi pilihan dropdown (pisahkan dengan koma)."
            : "Perbaiki konfigurasi kolom terlebih dahulu."),
      );
      return;
    }
    const { x, y } = pointerPos(e);
    dragStartRef.current = { x, y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const start = dragStartRef.current;
    if (!start) return;
    const { x, y } = pointerPos(e);
    setDraft(rectFrom(start, { x, y }));
  };

  const handlePointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    const start = dragStartRef.current;
    if (!start) return;
    dragStartRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const { x, y, rect } = pointerPos(e);
    const r = rectFrom(start, { x, y });
    setDraft(null);
    if (r.nw * rect.width < MIN_DRAW_PX || r.nh * rect.height < MIN_DRAW_PX) {
      toast.error("Area terlalu kecil. Seret untuk menggambar kolom.");
      return;
    }
    if (takenNames.has(trimmedName)) {
      toast.error(`Nama kolom "${trimmedName}" sudah dipakai.`);
      return;
    }
    addFields([
      {
        id: newId(),
        page: currentPage,
        name: trimmedName,
        type: values.fieldType,
        options: values.fieldType === "dropdown" ? options : [],
        fontSize: values.fontSize,
        ...r,
      },
    ]);
    setField("fieldName", suggestName(new Set([...takenNames, trimmedName])));
  };

  const handleUndo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setFields((prev) => prev.filter((f) => !last.includes(f.id)));
    setHistory((prev) => prev.slice(0, -1));
    setOutputBytes(null);
  };

  const handleDelete = async (field: PlacedField) => {
    const ok = await confirm({
      title: `Hapus kolom "${field.name}"?`,
      description: "Kolom ini akan dihapus dari rancangan formulir.",
      confirmLabel: "Hapus",
      tone: "danger",
    });
    if (!ok) return;
    setFields((prev) => prev.filter((f) => f.id !== field.id));
    setHistory((prev) =>
      prev
        .map((ids) => ids.filter((id) => id !== field.id))
        .filter((g) => g.length > 0),
    );
    setOutputBytes(null);
  };

  const handlePreset = async (presetId: string) => {
    const preset = PRESETS.find((p) => p.id === presetId);
    if (!preset || !pdfProxy) return;
    const clash = preset.rows.find((r) => takenNames.has(r.name));
    if (clash) {
      toast.error(`Nama kolom "${clash.name}" sudah dipakai.`);
      return;
    }
    try {
      const page = await pdfProxy.getPage(currentPage);
      const { width, height } = page.getViewport({ scale: 1 });
      const fieldX = PRESET_MARGIN_PT + PRESET_CAPTION_W_PT + 8;
      const added: PlacedField[] = preset.rows.map((row, i) => {
        const isBox = row.type === "checkbox";
        const w = isBox ? 14 : 200;
        const h = isBox ? 14 : 18;
        const top = PRESET_MARGIN_PT + i * PRESET_ROW_GAP_PT;
        return {
          id: newId(),
          page: currentPage,
          name: row.name,
          type: row.type,
          options: [],
          fontSize: 11,
          caption: row.caption,
          nx: fieldX / width,
          ny: top / height,
          nw: w / width,
          nh: h / height,
        };
      });
      addFields(added);
      toast.success(`${preset.label}: ${added.length} kolom ditambahkan.`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal menambahkan preset.",
      );
    }
  };

  const handleSave = async () => {
    if (!docState || fields.length === 0) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const pdfDoc = await PDFDocument.load(docState.buffer);
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      const pdfForm = pdfDoc.getForm();
      const pages = pdfDoc.getPages();
      for (const f of fields) {
        const page = pages[f.page - 1];
        if (!page) throw new Error(`Halaman ${f.page} tidak ditemukan.`);
        const { width, height } = page.getSize();
        const x = f.nx * width;
        const w = f.nw * width;
        const h = f.nh * height;
        const y = height - (f.ny + f.nh) * height;
        const widget = { x, y, width: w, height: h, borderWidth: 1 };

        if (f.caption) {
          page.drawText(f.caption, {
            x: PRESET_MARGIN_PT,
            y: y + Math.max(0, (h - 10) / 2) + 1,
            size: 10,
            font,
            color: rgb(0.1, 0.1, 0.15),
          });
        }

        if (f.type === "text") {
          const tf = pdfForm.createTextField(f.name);
          tf.addToPage(page, widget);
          tf.setFontSize(f.fontSize);
        } else if (f.type === "checkbox") {
          pdfForm.createCheckBox(f.name).addToPage(page, widget);
        } else {
          const dd = pdfForm.createDropdown(f.name);
          dd.addOptions(f.options);
          dd.addToPage(page, widget);
          dd.setFontSize(f.fontSize);
        }
      }
      const saved = await pdfDoc.save();
      setOutputBytes(saved);
      toast.success(`Formulir tersimpan dengan ${fields.length} kolom.`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal membuat formulir.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleRelayToFill = () => {
    if (!outputBytes || !docState) return;
    setActiveDocument({
      name: `${docState.name.replace(/\.pdf$/i, "")}-formulir.pdf`,
      buffer: new Uint8Array(outputBytes).slice().buffer,
      pageCount: numPages,
      lastTool: "/form-builder",
    });
    navigate("/fill-form");
  };

  const pageFieldCount = fields.filter((f) => f.page === currentPage).length;
  const inputCls =
    "w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none";

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Pembuat Formulir QC
        </h1>
        <p className="text-sm text-slate-400">
          Ubah PDF datar menjadi formulir yang bisa diisi. Pilih jenis kolom,
          lalu seret pada halaman untuk menempatkannya.
        </p>
      </header>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      <PdfDropzone
        allowActiveDoc={Boolean(activeDoc) && !docState}
        onFilesSelected={handleFilesSelected}
        onUseActiveDoc={handleUseActiveDoc}
        label="Unggah PDF datar untuk dijadikan formulir"
      />

      {isLoadingDoc && (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-12 text-sm text-slate-300">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
          <span>Memuat halaman PDF...</span>
        </div>
      )}

      {docState && !isLoadingDoc && (
        <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
          <section className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-400 uppercase">
                Alat
              </p>
              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-950 p-1">
                {TOOLS.map((tool) => {
                  const Icon = tool.icon;
                  const active = values.fieldType === tool.type;
                  return (
                    <button
                      key={tool.type}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setField("fieldType", tool.type)}
                      className={`flex flex-col items-center gap-1 rounded-lg px-1.5 py-2 text-[11px] font-medium transition-colors ${
                        active
                          ? "bg-indigo-500 text-white"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{tool.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor={nameId}
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Nama kolom
                </label>
                <input
                  id={nameId}
                  type="text"
                  value={values.fieldName}
                  onChange={(e) => setField("fieldName", e.target.value)}
                  aria-invalid={Boolean(nameError)}
                  className={inputCls}
                />
                {nameError && (
                  <p role="alert" className="mt-1 text-xs text-rose-400">
                    {nameError}
                  </p>
                )}
              </div>
              {values.fieldType === "dropdown" && (
                <div>
                  <label
                    htmlFor={optionsId}
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
                    Pilihan (pisahkan dengan koma)
                  </label>
                  <input
                    id={optionsId}
                    type="text"
                    value={values.optionsText}
                    onChange={(e) => setField("optionsText", e.target.value)}
                    placeholder="OK, Tidak OK, N/A"
                    className={inputCls}
                  />
                  {(optionsMissing || fieldErrors.optionsText) && (
                    <p role="alert" className="mt-1 text-xs text-rose-400">
                      {fieldErrors.optionsText
                        ? "Pilihan maksimal 240 karakter."
                        : "Minimal satu pilihan."}
                    </p>
                  )}
                </div>
              )}
              <div>
                <label
                  htmlFor={fontSizeId}
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Ukuran font (pt)
                </label>
                <input
                  id={fontSizeId}
                  type="number"
                  min={8}
                  max={24}
                  value={values.fontSize}
                  onChange={(e) => setField("fontSize", Number(e.target.value))}
                  className={inputCls}
                />
                {fontError && (
                  <p role="alert" className="mt-1 text-xs text-rose-400">
                    {fontError}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() =>
                  setValues((prev) => ({
                    ...prev,
                    fieldName: suggestName(takenNames),
                  }))
                }
                className="text-xs font-medium text-indigo-300 hover:text-indigo-200"
              >
                Sarankan nama unik
              </button>
            </div>

            <div className="space-y-2 border-t border-slate-800 pt-4">
              <p className="text-xs font-semibold text-slate-400 uppercase">
                Preset Checklist QC
              </p>
              {PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => void handlePreset(preset.id)}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700"
                >
                  <ClipboardList className="h-3.5 w-3.5 text-indigo-400" />
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>

            <div className="space-y-2 border-t border-slate-800 pt-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-400 uppercase">
                  Kolom ({fields.length})
                </p>
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={history.length === 0}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  <span>Urungkan</span>
                </button>
              </div>
              {fields.length === 0 ? (
                <p className="text-xs text-slate-500">Belum ada kolom.</p>
              ) : (
                <ul className="grid max-h-60 gap-1.5 overflow-y-auto pr-1">
                  {fields.map((f) => (
                    <li
                      key={f.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-2.5 py-1.5"
                    >
                      <button
                        type="button"
                        onClick={() => setCurrentPage(f.page)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-xs font-medium text-slate-200">
                          {f.name}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {TYPE_LABEL[f.type]} · hal. {f.page}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(f)}
                        aria-label={`Hapus kolom ${f.name}`}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={fields.length === 0 || isSaving}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isSaving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>Simpan Formulir</span>
            </button>
          </section>

          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-2.5">
              <span className="text-xs text-slate-300">
                {pageFieldCount} kolom di halaman ini
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setZoomIdx((z) => Math.max(0, z - 1))}
                  disabled={zoomIdx <= 0}
                  aria-label="Perkecil"
                  className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <span className="w-10 text-center text-xs text-slate-300">
                  {Math.round((ZOOM_STEPS[zoomIdx] ?? 1) * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setZoomIdx((z) => Math.min(ZOOM_STEPS.length - 1, z + 1))
                  }
                  disabled={zoomIdx >= ZOOM_STEPS.length - 1}
                  aria-label="Perbesar"
                  className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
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
                  {currentPage} / {numPages}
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
                  ref={pageCanvasRef}
                  className="block max-w-full rounded bg-white"
                />
                <canvas
                  ref={overlayRef}
                  aria-label="Lapisan penempatan kolom formulir"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
                />
              </div>
            </div>
          </section>
        </div>
      )}

      {outputBytes && docState && (
        <div className="space-y-3">
          <OutputRelayBar
            outputBytes={outputBytes}
            sourceName={docState.name}
            defaultSuffix="formulir"
            pageCount={numPages}
            currentTool="/form-builder"
          />
          <div className="flex items-center justify-between gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-2.5 text-xs text-indigo-200">
            <span>Formulir siap diisi. Coba langsung di Isi Formulir.</span>
            <button
              type="button"
              onClick={handleRelayToFill}
              className="rounded-lg bg-indigo-500 px-3 py-1.5 font-semibold text-white hover:bg-indigo-600"
            >
              Lanjut ke Isi Formulir
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
