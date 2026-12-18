import {
  ArrowDown,
  ArrowUp,
  Camera,
  FileText,
  Loader2,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { useZodForm } from "../hooks/useZodForm";
import {
  buildLaporanPdf,
  CUACA_OPTIONS,
  defaultLaporanForm,
  JENIS_LAPORAN,
  type LaporanForm,
  laporanFormSchema,
  paginatePhotos,
  parseLaporanDraft,
  photoMetaSchema,
  scaleToMaxSide,
} from "../lib/daily-report";

const DRAFT_KEY = "pdf-studio-laporan-draft";
const ACCEPTED = ["image/png", "image/jpeg", "image/webp"];

interface PreparedImage {
  bytes: Uint8Array;
  mime: "image/png" | "image/jpeg";
  width: number;
  height: number;
}

interface PhotoItem extends PreparedImage {
  id: string;
  name: string;
  url: string;
  caption: string;
  area: string;
  tanggal: string;
}

let photoSeq = 0;

function canvasToBytes(
  canvas: HTMLCanvasElement,
  mime: string,
  quality?: number,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) return reject(new Error("Gagal mengonversi gambar."));
        resolve(new Uint8Array(await blob.arrayBuffer()));
      },
      mime,
      quality,
    );
  });
}

function loadBitmap(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Gambar tidak terbaca."));
    };
    img.src = url;
  });
}

/** Browser-only. Compress (maxSide/quality) -> JPEG; else PNG/JPEG as-is; others -> PNG via canvas. */
async function prepareImage(
  file: File,
  opts: { maxSide: number | null; quality: number },
): Promise<PreparedImage> {
  const img = await loadBitmap(file);
  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;
  const native = file.type === "image/png" || file.type === "image/jpeg";
  if (!opts.maxSide && native) {
    return {
      bytes: new Uint8Array(await file.arrayBuffer()),
      mime: file.type as PreparedImage["mime"],
      width: srcW,
      height: srcH,
    };
  }
  const { width, height } = opts.maxSide
    ? scaleToMaxSide(srcW, srcH, opts.maxSide)
    : { width: srcW, height: srcH };
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas tidak tersedia.");
  const jpeg = Boolean(opts.maxSide);
  if (jpeg) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(img, 0, 0, width, height);
  const bytes = await canvasToBytes(
    canvas,
    jpeg ? "image/jpeg" : "image/png",
    jpeg ? opts.quality : undefined,
  );
  return { bytes, mime: jpeg ? "image/jpeg" : "image/png", width, height };
}

function loadInitialForm(): LaporanForm {
  const base = defaultLaporanForm();
  try {
    return { ...base, ...parseLaporanDraft(localStorage.getItem(DRAFT_KEY)) };
  } catch {
    return base;
  }
}

const inputCls =
  "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none";
const labelCls = "block space-y-1 text-xs font-medium text-slate-300";
const iconBtn =
  "rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40";

function Err({ msg }: { msg?: string }) {
  return msg ? (
    <p role="alert" className="text-xs text-rose-300">
      {msg}
    </p>
  ) : null;
}

export function DailyReportPage() {
  const { confirm } = useConfirm();
  const { values, fieldErrors, isValid, setField, reset } = useZodForm(
    laporanFormSchema,
    loadInitialForm(),
  );
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [perPage, setPerPage] = useState<2 | 4>(2);
  const [compress, setCompress] = useState(true);
  const [busy, setBusy] = useState(false);
  const [output, setOutput] = useState<{
    bytes: Uint8Array;
    pageCount: number;
  } | null>(null);
  const urlsRef = useRef<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(values));
    } catch {
      /* storage full or unavailable */
    }
  }, [values]);

  useEffect(() => {
    const urls = urlsRef;
    return () => {
      for (const u of urls.current) URL.revokeObjectURL(u);
    };
  }, []);

  const photoErrors = useMemo(
    () =>
      photos.map((p) => {
        const r = photoMetaSchema.safeParse(p);
        const out: Partial<Record<"caption" | "area", string>> = {};
        if (!r.success) {
          for (const i of r.error.issues) {
            const k = i.path[0];
            if (k === "caption" || k === "area") out[k] ??= i.message;
          }
        }
        return out;
      }),
    [photos],
  );
  const photosValid = photoErrors.every((e) => !e.caption && !e.area);

  const handleFiles = async (files: File[]) => {
    const accepted = files.filter((f) => ACCEPTED.includes(f.type));
    const rejected = files.length - accepted.length;
    if (rejected > 0) {
      toast.error(`${rejected} file ditolak. Hanya PNG, JPG, atau WebP.`);
    }
    if (accepted.length === 0) return;
    setBusy(true);
    const added: PhotoItem[] = [];
    for (const file of accepted) {
      try {
        const prepared = await prepareImage(file, {
          maxSide: compress ? 1600 : null,
          quality: 0.82,
        });
        const blob = new Blob([prepared.bytes.slice()], {
          type: prepared.mime,
        });
        const url = URL.createObjectURL(blob);
        urlsRef.current.push(url);
        photoSeq += 1;
        added.push({
          ...prepared,
          id: `foto-${photoSeq}`,
          name: file.name,
          url,
          caption: "",
          area: "",
          tanggal: values.tanggal,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Gagal memproses.";
        toast.error(`${file.name}: ${msg}`);
      }
    }
    setBusy(false);
    if (added.length > 0) {
      setPhotos((prev) => [...prev, ...added]);
      setOutput(null);
      toast.success(`${added.length} foto ditambahkan`);
    }
  };

  const updatePhoto = (id: string, patch: Partial<PhotoItem>) =>
    setPhotos((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    );

  const movePhoto = (index: number, dir: -1 | 1) =>
    setPhotos((prev) => {
      const j = index + dir;
      const a = prev[index];
      const b = prev[j];
      if (!a || !b) return prev;
      const next = prev.slice();
      next[index] = b;
      next[j] = a;
      return next;
    });

  const removePhoto = (id: string) => {
    const p = photos.find((x) => x.id === id);
    if (p) {
      URL.revokeObjectURL(p.url);
      urlsRef.current = urlsRef.current.filter((u) => u !== p.url);
    }
    setPhotos((prev) => prev.filter((x) => x.id !== id));
    setOutput(null);
  };

  const handleClear = async () => {
    const ok = await confirm({
      title: "Bersihkan laporan?",
      description: "Isian formulir, foto, dan hasil PDF akan dihapus.",
      confirmLabel: "Bersihkan",
      tone: "danger",
    });
    if (!ok) return;
    for (const u of urlsRef.current) URL.revokeObjectURL(u);
    urlsRef.current = [];
    setPhotos([]);
    setOutput(null);
    reset(defaultLaporanForm());
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      /* ignore */
    }
  };

  const handleGenerate = async () => {
    setBusy(true);
    try {
      const res = await buildLaporanPdf(values, photos, perPage);
      setOutput({ bytes: res.bytes, pageCount: res.pageCount });
      toast.success(`Laporan ${res.pageCount} halaman, ${res.photoCount} foto`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal membuat laporan.";
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const pages = 1 + paginatePhotos(photos.length, perPage);
  const text = (
    field: "namaProyek" | "paket" | "lokasi" | "kontraktor" | "konsultan",
    label: string,
  ) => (
    <label className={labelCls}>
      {label}
      <input
        className={inputCls}
        value={values[field]}
        onChange={(e) => setField(field, e.target.value)}
      />
      <Err msg={fieldErrors[field]} />
    </label>
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-start justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <Camera className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Laporan Foto Harian / Mingguan
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Susun laporan lapangan dengan foto dokumentasi menjadi PDF A4.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleClear}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Bersihkan
        </button>
      </div>

      <section className="grid gap-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 sm:grid-cols-2">
        <label className={labelCls}>
          Jenis laporan
          <select
            className={inputCls}
            value={values.jenis}
            onChange={(e) =>
              setField("jenis", e.target.value as LaporanForm["jenis"])
            }
          >
            {JENIS_LAPORAN.map((j) => (
              <option key={j}>{j}</option>
            ))}
          </select>
        </label>
        <label className={labelCls}>
          Cuaca
          <select
            className={inputCls}
            value={values.cuaca}
            onChange={(e) =>
              setField("cuaca", e.target.value as LaporanForm["cuaca"])
            }
          >
            {CUACA_OPTIONS.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        {text("namaProyek", "Nama proyek")}
        {text("paket", "Paket")}
        {text("lokasi", "Lokasi")}
        {text("kontraktor", "Kontraktor")}
        {text("konsultan", "Konsultan pengawas")}
        <label className={labelCls}>
          {values.jenis === "Mingguan" ? "Tanggal awal" : "Tanggal"}
          <input
            type="date"
            className={inputCls}
            value={values.tanggal}
            onChange={(e) => setField("tanggal", e.target.value)}
          />
          <Err msg={fieldErrors.tanggal} />
        </label>
        {values.jenis === "Mingguan" && (
          <label className={labelCls}>
            Tanggal akhir
            <input
              type="date"
              className={inputCls}
              value={values.tanggalAkhir}
              onChange={(e) => setField("tanggalAkhir", e.target.value)}
            />
            <Err msg={fieldErrors.tanggalAkhir} />
          </label>
        )}
        <label className={labelCls}>
          Jumlah pekerja
          <input
            type="number"
            min={0}
            step={1}
            className={inputCls}
            value={
              Number.isNaN(values.jumlahPekerja) ? "" : values.jumlahPekerja
            }
            onChange={(e) =>
              setField(
                "jumlahPekerja",
                e.target.value === "" ? Number.NaN : Number(e.target.value),
              )
            }
          />
          <Err msg={fieldErrors.jumlahPekerja} />
        </label>
        <label className={labelCls}>
          Alat berat
          <input
            className={inputCls}
            value={values.alatBerat}
            onChange={(e) => setField("alatBerat", e.target.value)}
          />
          <Err msg={fieldErrors.alatBerat} />
        </label>
        <label className={`${labelCls} sm:col-span-2`}>
          Ringkasan pekerjaan ({values.ringkasan.length}/1200)
          <textarea
            rows={4}
            className={inputCls}
            value={values.ringkasan}
            onChange={(e) => setField("ringkasan", e.target.value)}
          />
          <Err msg={fieldErrors.ringkasan} />
        </label>
        <label className={`${labelCls} sm:col-span-2`}>
          Kendala
          <textarea
            rows={3}
            className={inputCls}
            value={values.kendala}
            onChange={(e) => setField("kendala", e.target.value)}
          />
          <Err msg={fieldErrors.kendala} />
        </label>
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            Tambah Foto
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              void handleFiles(files);
            }}
          />
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input
              type="checkbox"
              checked={compress}
              onChange={(e) => setCompress(e.target.checked)}
            />
            Kompres foto (disarankan untuk LPSE)
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-300">
            Tata letak
            <select
              className={`${inputCls} w-auto`}
              value={perPage}
              onChange={(e) => {
                setPerPage(e.target.value === "4" ? 4 : 2);
                setOutput(null);
              }}
            >
              <option value={2}>2 foto per halaman</option>
              <option value={4}>4 foto per halaman (2x2)</option>
            </select>
          </label>
        </div>

        {photos.length === 0 ? (
          <p className="text-sm text-slate-500">Belum ada foto.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {photos.map((p, i) => (
              <div
                key={p.id}
                className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/70 p-3"
              >
                <img
                  src={p.url}
                  alt={`Foto ${i + 1}`}
                  className="h-40 w-full rounded-lg bg-slate-950 object-contain"
                />
                <label className={labelCls}>
                  Keterangan
                  <input
                    className={inputCls}
                    value={p.caption}
                    onChange={(e) =>
                      updatePhoto(p.id, { caption: e.target.value })
                    }
                  />
                  <Err msg={photoErrors[i]?.caption} />
                </label>
                <label className={labelCls}>
                  Lokasi / area
                  <input
                    className={inputCls}
                    value={p.area}
                    onChange={(e) =>
                      updatePhoto(p.id, { area: e.target.value })
                    }
                  />
                  <Err msg={photoErrors[i]?.area} />
                </label>
                <div className="flex items-end justify-between gap-2">
                  <label className={labelCls}>
                    Tanggal ambil
                    <input
                      type="date"
                      className={inputCls}
                      value={p.tanggal}
                      onChange={(e) =>
                        updatePhoto(p.id, { tanggal: e.target.value })
                      }
                    />
                  </label>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      aria-label="Naikkan"
                      className={iconBtn}
                      disabled={i === 0}
                      onClick={() => movePhoto(i, -1)}
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Turunkan"
                      className={iconBtn}
                      disabled={i === photos.length - 1}
                      onClick={() => movePhoto(i, 1)}
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Hapus foto"
                      className={iconBtn}
                      onClick={() => removePhoto(p.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={handleGenerate}
          disabled={busy || !isValid || !photosValid}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <FileText className="h-4 w-4" />
          )}
          Buat Laporan PDF
        </button>
        <span className="text-xs text-slate-400">
          {photos.length} foto, perkiraan {pages} halaman
        </span>
      </div>

      {output && (
        <OutputRelayBar
          outputBytes={output.bytes}
          sourceName={`Laporan ${values.jenis}.pdf`}
          defaultSuffix="laporan"
          pageCount={output.pageCount}
          currentTool="/laporan"
        />
      )}
    </div>
  );
}
