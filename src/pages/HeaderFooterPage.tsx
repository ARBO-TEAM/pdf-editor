import { AlertCircle, Check, Loader2 } from "lucide-react";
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
import { headerFooterSchema } from "../lib/schemas";

type ZoneKey =
  | "topLeft"
  | "topCenter"
  | "topRight"
  | "bottomLeft"
  | "bottomCenter"
  | "bottomRight";

const ZONES: ReadonlyArray<{
  key: ZoneKey;
  label: string;
  placeholder: string;
}> = [
  { key: "topLeft", label: "Atas Kiri", placeholder: "Contoh: {filename}" },
  {
    key: "topCenter",
    label: "Atas Tengah",
    placeholder: "Contoh: Dokumen Rahasia",
  },
  { key: "topRight", label: "Atas Kanan", placeholder: "Contoh: {date}" },
  {
    key: "bottomLeft",
    label: "Bawah Kiri",
    placeholder: "Contoh: Dicetak lokal",
  },
  {
    key: "bottomCenter",
    label: "Bawah Tengah",
    placeholder: "Contoh: {page} / {total}",
  },
  {
    key: "bottomRight",
    label: "Bawah Kanan",
    placeholder: "Contoh: Hal. {page}",
  },
];

const TOKENS = ["{page}", "{total}", "{date}", "{filename}"] as const;

const HEADER_FOOTER_PRESETS: ReadonlyArray<{
  label: string;
  zones: Record<ZoneKey, string>;
}> = [
  {
    label: "Kop Halaman Standar",
    zones: {
      topLeft: "{filename}",
      topCenter: "",
      topRight: "{date}",
      bottomLeft: "",
      bottomCenter: "Halaman {page} dari {total}",
      bottomRight: "",
    },
  },
  {
    label: "Dokumen Rahasia",
    zones: {
      topLeft: "RAHASIA",
      topCenter: "{filename}",
      topRight: "{date}",
      bottomLeft: "Hanya untuk keperluan internal",
      bottomCenter: "",
      bottomRight: "{page} / {total}",
    },
  },
  {
    label: "Kosongkan Zona",
    zones: {
      topLeft: "",
      topCenter: "",
      topRight: "",
      bottomLeft: "",
      bottomCenter: "",
      bottomRight: "",
    },
  },
  {
    label: "Paket Lelang / Proyek",
    zones: {
      topLeft: "{filename}",
      topCenter: "",
      topRight: "{date}",
      bottomLeft: "",
      bottomCenter: "Hal {page} dari {total}",
      bottomRight: "",
    },
  },
];

function hexToRgb01(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace("#", "");
  const r = Number.parseInt(clean.slice(0, 2), 16) || 0;
  const g = Number.parseInt(clean.slice(2, 4), 16) || 0;
  const b = Number.parseInt(clean.slice(4, 6), 16) || 0;
  return { r: r / 255, g: g / 255, b: b / 255 };
}

export function HeaderFooterPage() {
  const { activeDoc, setActiveDocument } = useActiveDocument();
  const [docState, setDocState] = useState<{
    name: string;
    buffer: ArrayBuffer;
    pageCount: number;
  } | null>(null);
  const [focusedZone, setFocusedZone] = useState<ZoneKey>("bottomCenter");
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);

  const fontSizeId = useId();
  const marginId = useId();
  const colorId = useId();

  const { values, fieldErrors, isValid, setField, setValues } = useZodForm(
    headerFooterSchema,
    {
      topLeft: "",
      topCenter: "",
      topRight: "{date}",
      bottomLeft: "{filename}",
      bottomCenter: "Halaman {page} dari {total}",
      bottomRight: "",
      fontSize: 10,
      marginPt: 24,
      colorHex: "#334155",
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

  const previewVars = useMemo(
    () => ({
      page: 1,
      total: docState?.pageCount ?? 5,
      date: todayStr,
      filename: docState?.name ?? "dokumen.pdf",
    }),
    [docState, todayStr],
  );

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
        err instanceof Error ? err.message : "Gagal membaca file PDF.";
      setErrorMsg(message);
      toast.error(message);
    }
  };

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setActiveDocument({ name: file.name, buffer, lastTool: "/header-footer" });
    await loadDoc(file.name, buffer);
  };

  const handleUseActiveDoc = async (doc: ActiveDocument) => {
    await loadDoc(doc.name, doc.buffer);
  };

  const insertToken = (token: string) => {
    setField(focusedZone, `${values[focusedZone]}${token}`);
    setOutputBytes(null);
  };

  const applyPreset = (zones: Record<ZoneKey, string>) => {
    setValues((prev) => ({
      ...prev,
      ...zones,
    }));
    setOutputBytes(null);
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
      const c = hexToRgb01(values.colorHex);
      const textColor = rgb(c.r, c.g, c.b);

      pages.forEach((page, idx) => {
        const { width, height } = page.getSize();
        const vars = {
          page: idx + 1,
          total,
          date: todayStr,
          filename: docState.name,
        };

        const topY = Math.max(
          values.marginPt,
          height - values.marginPt - values.fontSize,
        );
        const bottomY = values.marginPt;

        const drawZone = (
          template: string,
          align: "left" | "center" | "right",
          y: number,
        ) => {
          const text = parseHeaderFooterTemplate(template, vars).trim();
          if (!text) return;
          const textWidth = font.widthOfTextAtSize(text, values.fontSize);
          let x = values.marginPt;
          if (align === "center") {
            x = (width - textWidth) / 2;
          } else if (align === "right") {
            x = Math.max(values.marginPt, width - values.marginPt - textWidth);
          }
          page.drawText(text, {
            x,
            y,
            size: values.fontSize,
            font,
            color: textColor,
          });
        };

        drawZone(values.topLeft, "left", topY);
        drawZone(values.topCenter, "center", topY);
        drawZone(values.topRight, "right", topY);
        drawZone(values.bottomLeft, "left", bottomY);
        drawZone(values.bottomCenter, "center", bottomY);
        drawZone(values.bottomRight, "right", bottomY);
      });

      const saved = await pdfDoc.save();
      setOutputBytes(saved);
      toast.success("Header & footer berhasil diterapkan ke PDF.");
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal menerapkan header & footer.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Header &amp; Footer
        </h1>
        <p className="text-sm text-slate-400">
          Atur 6 zona teks atas dan bawah dengan variabel otomatis {"{page}"},{" "}
          {"{total}"}, {"{date}"}, dan {"{filename}"}.
        </p>
      </header>

      <PdfDropzone
        allowActiveDoc={Boolean(activeDoc) && !docState}
        onFilesSelected={handleFilesSelected}
        onUseActiveDoc={handleUseActiveDoc}
        label="Unggah PDF untuk menambahkan header & footer"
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

      <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
        <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-300 uppercase">
              Sisipkan Variabel
            </span>
            <div className="flex flex-wrap gap-1.5">
              {TOKENS.map((token) => (
                <button
                  key={token}
                  type="button"
                  onClick={() => insertToken(token)}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-mono text-indigo-300 hover:border-indigo-500/60 hover:bg-indigo-500/15"
                >
                  {token}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
            <span className="text-xs font-semibold text-slate-300 uppercase">
              Preset Tata Letak
            </span>
            <div className="flex flex-wrap gap-1.5">
              {HEADER_FOOTER_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyPreset(preset.zones)}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-indigo-500/60 hover:bg-indigo-500/15"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {ZONES.map((zone) => {
              const err = fieldErrors[zone.key];
              return (
                <div key={zone.key} className="space-y-1">
                  <label
                    htmlFor={`zone-${zone.key}`}
                    className="block text-xs font-medium text-slate-300"
                  >
                    {zone.label}
                  </label>
                  <input
                    id={`zone-${zone.key}`}
                    type="text"
                    value={values[zone.key]}
                    onFocus={() => setFocusedZone(zone.key)}
                    onChange={(e) => {
                      setField(zone.key, e.target.value);
                      setOutputBytes(null);
                    }}
                    placeholder={zone.placeholder}
                    aria-invalid={Boolean(err)}
                    className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:outline-none ${
                      err
                        ? "border-rose-500 focus:border-rose-400"
                        : "border-slate-700 focus:border-indigo-500"
                    }`}
                  />
                  {err && (
                    <p role="alert" className="text-[11px] text-rose-400">
                      {err}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="grid gap-4 border-t border-slate-800 pt-4 sm:grid-cols-3">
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

            <div className="space-y-1">
              <label
                htmlFor={colorId}
                className="block text-xs font-medium text-slate-300"
              >
                Warna Teks (Hex)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={
                    /^#[0-9a-fA-F]{6}$/.test(values.colorHex)
                      ? values.colorHex
                      : "#334155"
                  }
                  onChange={(e) => setField("colorHex", e.target.value)}
                  aria-label="Pilih warna header footer"
                  className="h-9 w-10 cursor-pointer rounded-lg border border-slate-700 bg-slate-950"
                />
                <input
                  id={colorId}
                  type="text"
                  value={values.colorHex}
                  onChange={(e) => setField("colorHex", e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              {fieldErrors.colorHex && (
                <p role="alert" className="text-xs text-rose-400">
                  {fieldErrors.colorHex}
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
            <span>Terapkan Header &amp; Footer</span>
          </button>
        </section>

        <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-300 uppercase">
              Pratinjau Halaman 1
            </h2>
            <span className="text-xs text-slate-400">
              {docState
                ? `${docState.name} (${docState.pageCount} hal.)`
                : "Simulasi halaman"}
            </span>
          </div>

          <div className="flex aspect-[210/297] flex-col justify-between rounded-xl border border-slate-700 bg-white p-5 text-slate-700 shadow-inner">
            <div
              style={{
                color: values.colorHex,
                fontSize: `${Math.max(9, values.fontSize)}px`,
              }}
              className="grid grid-cols-3 gap-2 border-b border-dashed border-slate-200 pb-2"
            >
              <span className="truncate text-left">
                {parseHeaderFooterTemplate(values.topLeft, previewVars)}
              </span>
              <span className="truncate text-center">
                {parseHeaderFooterTemplate(values.topCenter, previewVars)}
              </span>
              <span className="truncate text-right">
                {parseHeaderFooterTemplate(values.topRight, previewVars)}
              </span>
            </div>

            <div className="my-auto space-y-2 px-4 opacity-25">
              <div className="h-2.5 w-3/4 rounded bg-slate-400" />
              <div className="h-2.5 w-full rounded bg-slate-300" />
              <div className="h-2.5 w-5/6 rounded bg-slate-300" />
              <div className="h-2.5 w-2/3 rounded bg-slate-300" />
            </div>

            <div
              style={{
                color: values.colorHex,
                fontSize: `${Math.max(9, values.fontSize)}px`,
              }}
              className="grid grid-cols-3 gap-2 border-t border-dashed border-slate-200 pt-2"
            >
              <span className="truncate text-left">
                {parseHeaderFooterTemplate(values.bottomLeft, previewVars)}
              </span>
              <span className="truncate text-center">
                {parseHeaderFooterTemplate(values.bottomCenter, previewVars)}
              </span>
              <span className="truncate text-right">
                {parseHeaderFooterTemplate(values.bottomRight, previewVars)}
              </span>
            </div>
          </div>
        </section>
      </div>

      {outputBytes && docState && (
        <OutputRelayBar
          outputBytes={outputBytes}
          sourceName={docState.name}
          defaultSuffix="header_footer"
          pageCount={docState.pageCount}
          currentTool="/header-footer"
        />
      )}
    </div>
  );
}
