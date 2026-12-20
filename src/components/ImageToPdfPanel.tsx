import {
  AlertCircle,
  ArrowDown,
  ArrowDownAZ,
  ArrowLeftRight,
  ArrowUp,
  FileImage,
  GripVertical,
  ImagePlus,
  Loader2,
  RotateCw,
  Sparkles,
  Trash2,
  UploadCloud,
} from "lucide-react";
import {
  type ChangeEvent,
  type DragEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { useZodForm } from "../hooks/useZodForm";
import {
  buildPdfFromImages,
  DEFAULT_IMAGE_TO_PDF_CONFIG,
  detectSupportedImageMime,
  generateSampleImageFiles,
  type ImageCompressionMode,
  type ImageFitMode,
  type ImageOrientation,
  type ImageRotation,
  type ImageToPdfInput,
  imageToPdfConfigSchema,
  PAPER_SIZE_OPTIONS,
  rotateImageAngle,
  type SupportedImageMime,
} from "../lib/image-to-pdf";
import { useConfirm } from "./ConfirmDialog";
import { OutputRelayBar } from "./OutputRelayBar";

export interface ImageToPdfPanelProps {
  currentTool?: string;
}

interface ImageQueueItem {
  id: string;
  name: string;
  mime: SupportedImageMime;
  bytes: Uint8Array;
  previewUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
  rotation: ImageRotation;
}

const FORMAT_BADGE_MAP: Record<SupportedImageMime, string> = {
  "image/png": "PNG",
  "image/jpeg": "JPG",
  "image/webp": "WEBP",
};

const ORIENTATION_OPTIONS: ReadonlyArray<{
  value: ImageOrientation;
  label: string;
}> = [
  { value: "auto", label: "Otomatis" },
  { value: "portrait", label: "Portrait" },
  { value: "landscape", label: "Landscape" },
];

const FIT_MODE_OPTIONS: ReadonlyArray<{
  value: ImageFitMode;
  label: string;
}> = [
  { value: "contain", label: "Utuh (Contain)" },
  { value: "cover", label: "Penuh (Cover)" },
];

const COMPRESSION_OPTIONS: ReadonlyArray<{
  value: ImageCompressionMode;
  label: string;
}> = [
  { value: "original", label: "Asli (Tajam)" },
  { value: "jpeg", label: "Kompres JPEG" },
];

function decodeImageElement(
  src: string,
): Promise<{ img: HTMLImageElement; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (width <= 0 || height <= 0) {
        reject(new Error("Dimensi gambar tidak valid."));
        return;
      }
      resolve({ img, width, height });
    };
    img.onerror = () => {
      reject(new Error("Gagal membaca metadata gambar."));
    };
    img.src = src;
  });
}

async function encodeAsJpegBytes(
  previewUrl: string,
  width: number,
  height: number,
  jpegQuality: number,
): Promise<Uint8Array> {
  const { img } = await decodeImageElement(previewUrl);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas tidak tersedia untuk mengolah gambar.");
  }
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) {
          resolve(result);
        } else {
          reject(new Error("Gagal mengonversi gambar ke format JPEG."));
        }
      },
      "image/jpeg",
      jpegQuality / 100,
    );
  });

  return new Uint8Array(await blob.arrayBuffer());
}

async function prepareImageForPdf(
  item: ImageQueueItem,
  compressionMode: ImageCompressionMode,
  jpegQuality: number,
): Promise<ImageToPdfInput> {
  const needsJpegReencode =
    item.mime === "image/webp" || compressionMode === "jpeg";

  if (needsJpegReencode) {
    const jpegBytes = await encodeAsJpegBytes(
      item.previewUrl,
      item.width,
      item.height,
      jpegQuality,
    );
    return {
      name: item.name,
      type: "image/jpeg",
      bytes: jpegBytes,
      width: item.width,
      height: item.height,
      rotation: item.rotation,
    };
  }

  return {
    name: item.name,
    type: item.mime === "image/png" ? "image/png" : "image/jpeg",
    bytes: item.bytes,
    width: item.width,
    height: item.height,
    rotation: item.rotation,
  };
}

function formatSizeKb(bytes: number): string {
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${kb.toLocaleString("id-ID")} KB`;
}

export function ImageToPdfPanel({
  currentTool = "/image-to-pdf",
}: ImageToPdfPanelProps) {
  const { confirm } = useConfirm();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileInputId = useId();
  const marginInputId = useId();
  const qualityInputId = useId();
  const objectUrlsRef = useRef<Set<string>>(new Set());

  const [items, setItems] = useState<ImageQueueItem[]>([]);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [isReadingFiles, setIsReadingFiles] = useState(false);
  const [isBuilding, setIsBuilding] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [builtPdfBytes, setBuiltPdfBytes] = useState<Uint8Array | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const { values, fieldErrors, isValid, setField } = useZodForm(
    imageToPdfConfigSchema,
    DEFAULT_IMAGE_TO_PDF_CONFIG,
  );

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  const revokeUrl = (url: string) => {
    URL.revokeObjectURL(url);
    objectUrlsRef.current.delete(url);
  };

  const resetOutput = () => {
    setBuiltPdfBytes(null);
  };

  const ingestFiles = async (files: File[]): Promise<number> => {
    if (files.length === 0) {
      return 0;
    }

    setErrorMsg(null);
    setBuiltPdfBytes(null);
    setIsReadingFiles(true);

    const added: ImageQueueItem[] = [];
    const rejectedNames: string[] = [];

    try {
      for (const file of files) {
        const mime = detectSupportedImageMime(file.name, file.type);
        if (!mime) {
          rejectedNames.push(file.name);
          continue;
        }

        const previewUrl = URL.createObjectURL(file);
        objectUrlsRef.current.add(previewUrl);

        try {
          const [buffer, dimensions] = await Promise.all([
            file.arrayBuffer(),
            decodeImageElement(previewUrl),
          ]);
          added.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
            name: file.name,
            mime,
            bytes: new Uint8Array(buffer),
            previewUrl,
            width: dimensions.width,
            height: dimensions.height,
            sizeBytes: file.size,
            rotation: 0,
          });
        } catch (err) {
          revokeUrl(previewUrl);
          const msg =
            err instanceof Error
              ? err.message
              : `Gagal membaca gambar "${file.name}".`;
          setErrorMsg(msg);
          toast.error(msg);
        }
      }

      if (rejectedNames.length > 0) {
        const msg = `Format tidak didukung untuk: ${rejectedNames.join(", ")}. Gunakan PNG, JPG, atau WebP.`;
        setErrorMsg(msg);
        toast.error(msg);
      }

      if (added.length > 0) {
        setItems((prev) => [...prev, ...added]);
      }

      return added.length;
    } finally {
      setIsReadingFiles(false);
    }
  };

  const handleFileInputChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    const count = await ingestFiles(selected);
    if (count > 0) {
      toast.success(`${count} gambar ditambahkan.`);
    }
  };

  const handleDropzoneDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDraggingFiles) {
      setIsDraggingFiles(true);
    }
  };

  const handleDropzoneDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFiles(false);
  };

  const handleDropzoneDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFiles(false);
    const dropped = Array.from(e.dataTransfer.files);
    const count = await ingestFiles(dropped);
    if (count > 0) {
      toast.success(`${count} gambar ditambahkan.`);
    }
  };

  const handleLoadSamples = async () => {
    if (isReadingFiles || isBuilding) {
      return;
    }
    try {
      const sampleFiles = generateSampleImageFiles();
      const count = await ingestFiles(sampleFiles);
      if (count > 0) {
        toast.success(`${count} contoh gambar berhasil dimuat.`);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Gagal memuat contoh gambar.";
      setErrorMsg(msg);
      toast.error(msg);
    }
  };

  const moveItem = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    setItems((prev) => {
      if (target < 0 || target >= prev.length) {
        return prev;
      }
      const next = [...prev];
      const current = next[index];
      const other = next[target];
      if (!current || !other) {
        return prev;
      }
      next[index] = other;
      next[target] = current;
      return next;
    });
    resetOutput();
  };

  const reorderItem = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) {
      return;
    }
    setItems((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      if (!moved) {
        return prev;
      }
      next.splice(toIndex, 0, moved);
      return next;
    });
    resetOutput();
  };

  const rotateItem = (id: string) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, rotation: rotateImageAngle(item.rotation, 90) }
          : item,
      ),
    );
    resetOutput();
  };

  const removeItem = (id: string) => {
    setItems((prev) => {
      const found = prev.find((item) => item.id === id);
      if (found) {
        revokeUrl(found.previewUrl);
      }
      return prev.filter((item) => item.id !== id);
    });
    resetOutput();
  };

  const handleSortAZ = () => {
    setItems((prev) =>
      [...prev].sort((a, b) =>
        a.name.localeCompare(b.name, "id", {
          numeric: true,
          sensitivity: "base",
        }),
      ),
    );
    resetOutput();
    toast.success("Urutan gambar diatur A–Z.");
  };

  const handleReverseOrder = () => {
    setItems((prev) => [...prev].reverse());
    resetOutput();
    toast.success("Urutan gambar dibalik.");
  };

  const handleClearAll = async () => {
    if (items.length === 0) {
      return;
    }
    const confirmed = await confirm({
      title: "Hapus semua gambar?",
      description: `Hapus ${items.length} gambar dari daftar konversi saat ini? File asli di perangkat Anda tidak ikut terhapus.`,
      confirmLabel: "Hapus Semua",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }
    for (const item of items) {
      revokeUrl(item.previewUrl);
    }
    setItems([]);
    setErrorMsg(null);
    resetOutput();
    toast.success("Daftar gambar dikosongkan.");
  };

  const handleItemDragStart = (e: DragEvent<HTMLLIElement>, index: number) => {
    setDragIndex(index);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(index));
  };

  const handleItemDragOver = (e: DragEvent<HTMLLIElement>, index: number) => {
    if (dragIndex === null) {
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleItemDrop = (e: DragEvent<HTMLLIElement>, index: number) => {
    if (dragIndex === null) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    reorderItem(dragIndex, index);
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const handleItemDragEnd = () => {
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const handleConvert = async () => {
    if (items.length === 0 || !isValid || isBuilding) {
      return;
    }

    setIsBuilding(true);
    setErrorMsg(null);
    setBuiltPdfBytes(null);

    try {
      const prepared = await Promise.all(
        items.map((item) =>
          prepareImageForPdf(item, values.compressionMode, values.jpegQuality),
        ),
      );
      const result = await buildPdfFromImages(prepared, values);
      setBuiltPdfBytes(result.bytes);
      toast.success(
        `Berhasil mengonversi ${result.pageCount} gambar menjadi PDF.`,
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Gagal membuat PDF dari gambar.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setIsBuilding(false);
    }
  };

  const isOriginalPaper = values.paperSize === "original";

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div
          onDragOver={handleDropzoneDragOver}
          onDragLeave={handleDropzoneDragLeave}
          onDrop={(e) => void handleDropzoneDrop(e)}
          className={`rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
            isDraggingFiles
              ? "border-[var(--c-accent)] bg-[var(--c-accent-soft)]"
              : "border-[var(--c-border-strong)] bg-[var(--c-surface)] hover:border-[var(--c-accent)]"
          }`}
        >
          <input
            id={fileInputId}
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
            multiple
            onChange={(e) => void handleFileInputChange(e)}
            className="sr-only"
          />

          <div className="mx-auto flex max-w-md flex-col items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--c-surface-alt)] text-[var(--c-accent-ink)]">
              {isReadingFiles ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <UploadCloud className="h-5 w-5" />
              )}
            </span>

            <div>
              <p className="text-sm font-medium text-[var(--c-ink)]">
                Seret &amp; lepas gambar PNG, JPG, atau WebP di sini
              </p>
              <p className="mt-1 text-xs text-[var(--c-ink-muted)]">
                Diproses 100% lokal di browser Anda tanpa unggah ke server.
              </p>
            </div>

            <button
              type="button"
              disabled={isReadingFiles}
              onClick={() => fileInputRef.current?.click()}
              className="mt-1 inline-flex items-center gap-2 rounded-xl border border-[var(--c-border-strong)] bg-[var(--c-surface-alt)] px-4 py-2 text-xs font-semibold text-[var(--c-ink)] transition-colors hover:border-[var(--c-accent)] hover:bg-[var(--c-surface)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <ImagePlus className="h-4 w-4" />
              <span>Pilih Gambar (PNG / JPG / WebP)</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--c-border-strong)] bg-[var(--c-surface-alt)] px-4 py-3">
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-[var(--c-ink-muted)]">
            Mendukung banyak gambar PNG, JPG, dan WebP sekaligus. Atur urutan,
            rotasi, dan ukuran kertas sebelum mengonversi.
          </p>
          <button
            type="button"
            disabled={isReadingFiles || isBuilding}
            onClick={() => void handleLoadSamples()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--c-accent)]/40 bg-[var(--c-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--c-accent-ink)] transition-colors hover:border-[var(--c-accent)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Muat Contoh 4 Gambar</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[var(--c-err-ink)]/30 bg-[var(--c-err-bg)] px-4 py-3 text-sm text-[var(--c-err-ink)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {items.length > 0 && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <section
            aria-label="Daftar gambar"
            className="space-y-4 rounded-2xl border border-[var(--c-border)] bg-[var(--c-surface)] p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--c-border)] pb-3">
              <p className="text-sm font-semibold text-[var(--c-ink)]">
                {items.length} gambar siap dikonversi
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--c-border-strong)] bg-[var(--c-surface-alt)] px-2.5 py-1.5 text-xs font-medium text-[var(--c-ink)] transition-colors hover:border-[var(--c-accent)]"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  <span>Tambah Gambar</span>
                </button>
                <button
                  type="button"
                  onClick={handleSortAZ}
                  disabled={items.length < 2}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--c-border-strong)] bg-[var(--c-surface-alt)] px-2.5 py-1.5 text-xs font-medium text-[var(--c-ink)] transition-colors hover:border-[var(--c-accent)] disabled:opacity-40"
                >
                  <ArrowDownAZ className="h-3.5 w-3.5" />
                  <span>Urutkan A-Z</span>
                </button>
                <button
                  type="button"
                  onClick={handleReverseOrder}
                  disabled={items.length < 2}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--c-border-strong)] bg-[var(--c-surface-alt)] px-2.5 py-1.5 text-xs font-medium text-[var(--c-ink)] transition-colors hover:border-[var(--c-accent)] disabled:opacity-40"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  <span>Balik Urutan</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleClearAll()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--c-err-ink)]/30 bg-[var(--c-err-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--c-err-ink)] transition-colors hover:border-[var(--c-err-ink)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Hapus Semua</span>
                </button>
              </div>
            </div>

            <ul className="space-y-2.5">
              {items.map((item, idx) => {
                const isDragTarget =
                  dragOverIndex === idx &&
                  dragIndex !== null &&
                  dragIndex !== idx;
                return (
                  <li
                    key={item.id}
                    draggable
                    onDragStart={(e) => handleItemDragStart(e, idx)}
                    onDragOver={(e) => handleItemDragOver(e, idx)}
                    onDrop={(e) => handleItemDrop(e, idx)}
                    onDragEnd={handleItemDragEnd}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 transition-colors sm:flex-nowrap ${
                      isDragTarget
                        ? "border-[var(--c-accent)] bg-[var(--c-accent-soft)]"
                        : dragIndex === idx
                          ? "border-[var(--c-accent)]/50 bg-[var(--c-surface-alt)] opacity-70"
                          : "border-[var(--c-border)] bg-[var(--c-surface-alt)]/50 hover:border-[var(--c-border-strong)]"
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span
                        title="Seret untuk mengurutkan"
                        className="hidden shrink-0 cursor-grab text-[var(--c-ink-muted)] active:cursor-grabbing sm:inline-flex"
                      >
                        <GripVertical className="h-4 w-4" aria-hidden="true" />
                      </span>

                      <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--c-border)] bg-[var(--c-surface)]">
                        <img
                          src={item.previewUrl}
                          alt={item.name}
                          className="h-full w-full object-contain transition-transform duration-150"
                          style={{ transform: `rotate(${item.rotation}deg)` }}
                        />
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="truncate text-sm font-semibold text-[var(--c-ink)]">
                          {item.name}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--c-ink-muted)]">
                          <span className="rounded-md bg-[var(--c-accent-soft)] px-1.5 py-0.5 font-semibold text-[var(--c-accent-ink)]">
                            Halaman #{idx + 1}
                          </span>
                          <span className="rounded-md border border-[var(--c-border-strong)] bg-[var(--c-surface)] px-1.5 py-0.5 font-medium text-[var(--c-ink)]">
                            {FORMAT_BADGE_MAP[item.mime]}
                          </span>
                          <span>
                            {item.width} × {item.height} px
                          </span>
                          <span aria-hidden="true">•</span>
                          <span>{formatSizeKb(item.sizeBytes)}</span>
                          {item.rotation !== 0 && (
                            <>
                              <span aria-hidden="true">•</span>
                              <span>{item.rotation}°</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveItem(idx, -1)}
                        aria-label={`Naikkan ${item.name}`}
                        title={`Naikkan ${item.name}`}
                        className="rounded-lg border border-[var(--c-border-strong)] bg-[var(--c-surface)] p-1.5 text-[var(--c-ink)] transition-colors hover:border-[var(--c-accent)] disabled:opacity-40"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === items.length - 1}
                        onClick={() => moveItem(idx, 1)}
                        aria-label={`Turunkan ${item.name}`}
                        title={`Turunkan ${item.name}`}
                        className="rounded-lg border border-[var(--c-border-strong)] bg-[var(--c-surface)] p-1.5 text-[var(--c-ink)] transition-colors hover:border-[var(--c-accent)] disabled:opacity-40"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => rotateItem(item.id)}
                        aria-label={`Putar ${item.name}`}
                        title={`Putar ${item.name} 90°`}
                        className="rounded-lg border border-[var(--c-border-strong)] bg-[var(--c-surface)] p-1.5 text-[var(--c-ink)] transition-colors hover:border-[var(--c-accent)] hover:text-[var(--c-accent-ink)]"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        aria-label={`Hapus ${item.name}`}
                        title={`Hapus ${item.name}`}
                        className="rounded-lg border border-[var(--c-border-strong)] bg-[var(--c-surface)] p-1.5 text-[var(--c-ink-muted)] transition-colors hover:border-[var(--c-err-ink)]/40 hover:bg-[var(--c-err-bg)] hover:text-[var(--c-err-ink)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <aside
            aria-label="Pengaturan konversi PDF"
            className="space-y-5 rounded-2xl border border-[var(--c-border)] bg-[var(--c-surface)] p-5 self-start"
          >
            <h2 className="text-sm font-semibold text-[var(--c-ink)]">
              Pengaturan Halaman &amp; Kualitas
            </h2>

            <div className="space-y-2">
              <p className="text-xs font-medium text-[var(--c-ink-muted)]">
                Ukuran Kertas
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {PAPER_SIZE_OPTIONS.map((option) => {
                  const active = values.paperSize === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => {
                        setField("paperSize", option.value);
                        resetOutput();
                      }}
                      className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                        active
                          ? "border-[var(--c-accent)] bg-[var(--c-accent-soft)] text-[var(--c-accent-ink)]"
                          : "border-[var(--c-border-strong)] bg-[var(--c-surface-alt)]/50 text-[var(--c-ink)] hover:border-[var(--c-accent)]"
                      }`}
                    >
                      <span className="block text-xs font-semibold">
                        {option.label}
                      </span>
                      <span className="block text-[10px] text-[var(--c-ink-muted)]">
                        {option.dimensionsLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-[var(--c-ink-muted)]">
                Orientasi
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {ORIENTATION_OPTIONS.map((option) => {
                  const active = values.orientation === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      disabled={isOriginalPaper}
                      onClick={() => {
                        setField("orientation", option.value);
                        resetOutput();
                      }}
                      className={`rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors disabled:opacity-45 ${
                        active && !isOriginalPaper
                          ? "border-[var(--c-accent)] bg-[var(--c-accent-soft)] text-[var(--c-accent-ink)]"
                          : "border-[var(--c-border-strong)] bg-[var(--c-surface-alt)]/50 text-[var(--c-ink)] hover:border-[var(--c-accent)]"
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              {isOriginalPaper && (
                <p className="text-[11px] text-[var(--c-ink-muted)]">
                  Mengikuti dimensi asli masing-masing gambar.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={marginInputId}
                className="block text-xs font-medium text-[var(--c-ink-muted)]"
              >
                Margin (mm)
              </label>
              <input
                id={marginInputId}
                type="number"
                min={0}
                max={40}
                step={1}
                value={Number.isNaN(values.marginMm) ? "" : values.marginMm}
                onChange={(e) => {
                  const raw = e.target.value;
                  setField("marginMm", raw === "" ? Number.NaN : Number(raw));
                  resetOutput();
                }}
                aria-invalid={Boolean(fieldErrors.marginMm)}
                className={`w-full rounded-xl border bg-[var(--c-surface-alt)]/40 px-3 py-2 text-sm text-[var(--c-ink)] ${
                  fieldErrors.marginMm
                    ? "border-[var(--c-err-ink)]"
                    : "border-[var(--c-border-strong)] focus:border-[var(--c-accent)]"
                }`}
              />
              {fieldErrors.marginMm && (
                <p
                  role="alert"
                  className="text-xs font-medium text-[var(--c-err-ink)]"
                >
                  {fieldErrors.marginMm}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-[var(--c-ink-muted)]">
                Mode Penyesuaian
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {FIT_MODE_OPTIONS.map((option) => {
                  const active = values.fitMode === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      disabled={isOriginalPaper}
                      onClick={() => {
                        setField("fitMode", option.value);
                        resetOutput();
                      }}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-45 ${
                        active && !isOriginalPaper
                          ? "border-[var(--c-accent)] bg-[var(--c-accent-soft)] text-[var(--c-accent-ink)]"
                          : "border-[var(--c-border-strong)] bg-[var(--c-surface-alt)]/50 text-[var(--c-ink)] hover:border-[var(--c-accent)]"
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              {isOriginalPaper && (
                <p className="text-[11px] text-[var(--c-ink-muted)]">
                  Mode penyesuaian aktif untuk ukuran kertas standar.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-[var(--c-ink-muted)]">
                Kompresi Gambar
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {COMPRESSION_OPTIONS.map((option) => {
                  const active = values.compressionMode === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => {
                        setField("compressionMode", option.value);
                        resetOutput();
                      }}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? "border-[var(--c-accent)] bg-[var(--c-accent-soft)] text-[var(--c-accent-ink)]"
                          : "border-[var(--c-border-strong)] bg-[var(--c-surface-alt)]/50 text-[var(--c-ink)] hover:border-[var(--c-accent)]"
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>

              {values.compressionMode === "jpeg" && (
                <div className="space-y-1.5 rounded-xl border border-[var(--c-border)] bg-[var(--c-surface-alt)]/50 p-3">
                  <div className="flex items-center justify-between text-xs">
                    <label
                      htmlFor={qualityInputId}
                      className="font-medium text-[var(--c-ink)]"
                    >
                      Kualitas JPEG
                    </label>
                    <span className="font-semibold text-[var(--c-accent-ink)]">
                      {values.jpegQuality}%
                    </span>
                  </div>
                  <input
                    id={qualityInputId}
                    type="range"
                    min={50}
                    max={100}
                    step={1}
                    value={values.jpegQuality}
                    onChange={(e) => {
                      setField("jpegQuality", Number(e.target.value));
                      resetOutput();
                    }}
                    className="w-full accent-[var(--c-accent)]"
                  />
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={isBuilding || !isValid}
              onClick={() => void handleConvert()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--c-accent)] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--c-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isBuilding ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Membuat PDF...</span>
                </>
              ) : (
                <>
                  <FileImage className="h-4 w-4" />
                  <span>Konversi ke PDF ({items.length} gambar)</span>
                </>
              )}
            </button>
          </aside>
        </div>
      )}

      {builtPdfBytes && (
        <OutputRelayBar
          outputBytes={builtPdfBytes}
          sourceName={items[0]?.name ?? "gambar.pdf"}
          defaultSuffix="gambar-pdf"
          pageCount={items.length}
          currentTool={currentTool}
        />
      )}
    </div>
  );
}
