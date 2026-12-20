import { PDFDocument } from "pdf-lib";
import { z } from "zod";
import { loadPdfDocument } from "./pdf-worker";

export type CompressMode = "lossless" | "raster" | "target";

export interface CompressionProfile {
  id: string;
  label: string;
  dpi: number;
  quality: number;
  grayscale: boolean;
}

export const TARGET_SIZE_PRESETS_MB: ReadonlyArray<{
  value: number;
  label: string;
  desc: string;
}> = [
  { value: 0.5, label: "500 KB", desc: "Portal ketat / email kecil" },
  { value: 1, label: "1 MB", desc: "CPNS, beasiswa & form web" },
  { value: 2, label: "2 MB", desc: "Umum portal kampus & HRD" },
  { value: 5, label: "5 MB", desc: "Lampiran & proposal standar" },
  { value: 10, label: "10 MB", desc: "Batas ketat LPSE / SPSE" },
  { value: 20, label: "20 MB", desc: "Batas standar tender besar" },
];

export const AUTO_TARGET_PROFILES: readonly CompressionProfile[] = [
  {
    id: "p-150-82",
    label: "Tajam (150 DPI · 82%)",
    dpi: 150,
    quality: 0.82,
    grayscale: false,
  },
  {
    id: "p-130-72",
    label: "Seimbang (130 DPI · 72%)",
    dpi: 130,
    quality: 0.72,
    grayscale: false,
  },
  {
    id: "p-110-62",
    label: "Kuat (110 DPI · 62%)",
    dpi: 110,
    quality: 0.62,
    grayscale: false,
  },
  {
    id: "p-96-54",
    label: "Ekstra (96 DPI · 54%)",
    dpi: 96,
    quality: 0.54,
    grayscale: false,
  },
  {
    id: "p-82-46",
    label: "Sangat Kuat (82 DPI · 46%)",
    dpi: 82,
    quality: 0.46,
    grayscale: false,
  },
  {
    id: "p-72-38",
    label: "Maksimal Warna (72 DPI · 38%)",
    dpi: 72,
    quality: 0.38,
    grayscale: false,
  },
  {
    id: "p-72-34-gray",
    label: "Maksimal Grayscale (72 DPI · 34%)",
    dpi: 72,
    quality: 0.34,
    grayscale: true,
  },
];

export const compressPageConfigSchema = z.object({
  mode: z.enum(["lossless", "raster", "target"]),
  level: z.enum(["low", "medium", "high"]),
  useQpdf: z.boolean(),
  rasterDpi: z
    .number("DPI harus berupa angka.")
    .finite("DPI harus berupa angka.")
    .min(60, "DPI minimal 60.")
    .max(220, "DPI maksimal 220."),
  rasterQuality: z
    .number("Kualitas harus berupa angka.")
    .finite("Kualitas harus berupa angka.")
    .min(25, "Kualitas minimal 25%.")
    .max(95, "Kualitas maksimal 95%."),
  grayscale: z.boolean(),
  targetMb: z
    .number("Target ukuran harus berupa angka.")
    .finite("Target ukuran harus berupa angka.")
    .min(0.1, "Target minimal 0,1 MB.")
    .max(100, "Target maksimal 100 MB."),
  allowGrayscaleFallback: z.boolean(),
});

export type CompressPageConfig = z.infer<typeof compressPageConfigSchema>;

export const DEFAULT_COMPRESS_PAGE_CONFIG: CompressPageConfig = {
  mode: "lossless",
  level: "medium",
  useQpdf: true,
  rasterDpi: 120,
  rasterQuality: 68,
  grayscale: false,
  targetMb: 10,
  allowGrayscaleFallback: true,
};

export interface AutoTargetAttempt {
  profile: CompressionProfile;
  byteLength: number;
  metTarget: boolean;
}

export interface TargetCompressionSearchResult {
  bestBytes: Uint8Array;
  appliedProfile: CompressionProfile | null;
  metTarget: boolean;
  usedBaseline: boolean;
  attempts: AutoTargetAttempt[];
}

export function mbToBytes(mb: number): number {
  return Math.round(mb * 1024 * 1024);
}

export function formatTargetMbLabel(mb: number): string {
  if (mb < 1) {
    return `${Math.round(mb * 1024)} KB`;
  }
  const rounded = Number.isInteger(mb) ? mb : Number(mb.toFixed(1));
  return `${rounded} MB`;
}

export function applyGrayscaleToRgba(rgba: Uint8ClampedArray): void {
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i] ?? 0;
    const g = rgba[i + 1] ?? 0;
    const b = rgba[i + 2] ?? 0;
    const luma = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    rgba[i] = luma;
    rgba[i + 1] = luma;
    rgba[i + 2] = luma;
  }
}

export async function buildPdfFromJpegPages(
  pages: ReadonlyArray<{
    jpegBytes: Uint8Array;
    widthPt: number;
    heightPt: number;
  }>,
): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new Error("Minimal satu halaman diperlukan untuk membuat PDF.");
  }

  const pdfDoc = await PDFDocument.create();

  for (const item of pages) {
    if (
      !Number.isFinite(item.widthPt) ||
      !Number.isFinite(item.heightPt) ||
      item.widthPt <= 0 ||
      item.heightPt <= 0
    ) {
      throw new Error("Dimensi halaman PDF tidak valid.");
    }
    const image = await pdfDoc.embedJpg(item.jpegBytes);
    const page = pdfDoc.addPage([item.widthPt, item.heightPt]);
    page.drawImage(image, {
      x: 0,
      y: 0,
      width: item.widthPt,
      height: item.heightPt,
    });
  }

  return pdfDoc.save({
    useObjectStreams: true,
    addDefaultPage: false,
  });
}

export function getTargetProfiles(
  allowGrayscaleFallback: boolean,
): CompressionProfile[] {
  if (allowGrayscaleFallback) {
    return [...AUTO_TARGET_PROFILES];
  }
  return AUTO_TARGET_PROFILES.filter((profile) => !profile.grayscale);
}

export async function runTargetCompressionSearch(
  targetBytes: number,
  profiles: readonly CompressionProfile[],
  runProfile: (
    profile: CompressionProfile,
    index: number,
    total: number,
  ) => Promise<Uint8Array>,
  baselineBytes?: Uint8Array,
): Promise<TargetCompressionSearchResult> {
  if (!Number.isFinite(targetBytes) || targetBytes <= 0) {
    throw new Error("Target ukuran harus lebih besar dari 0 byte.");
  }

  if (baselineBytes && baselineBytes.byteLength <= targetBytes) {
    return {
      bestBytes: baselineBytes,
      appliedProfile: null,
      metTarget: true,
      usedBaseline: true,
      attempts: [],
    };
  }

  if (profiles.length === 0) {
    if (baselineBytes) {
      return {
        bestBytes: baselineBytes,
        appliedProfile: null,
        metTarget: false,
        usedBaseline: true,
        attempts: [],
      };
    }
    throw new Error("Tidak ada profil kompresi yang tersedia.");
  }

  const attempts: AutoTargetAttempt[] = [];
  let bestBytes: Uint8Array | undefined = baselineBytes;
  let appliedProfile: CompressionProfile | null = null;
  let usedBaseline = baselineBytes !== undefined;

  for (let i = 0; i < profiles.length; i++) {
    const profile = profiles[i];
    if (!profile) continue;

    const candidate = await runProfile(profile, i, profiles.length);
    const metTarget = candidate.byteLength <= targetBytes;
    attempts.push({
      profile,
      byteLength: candidate.byteLength,
      metTarget,
    });

    if (!bestBytes || candidate.byteLength < bestBytes.byteLength) {
      bestBytes = candidate;
      appliedProfile = profile;
      usedBaseline = false;
    }

    if (metTarget) {
      return {
        bestBytes: candidate,
        appliedProfile: profile,
        metTarget: true,
        usedBaseline: false,
        attempts,
      };
    }
  }

  if (!bestBytes) {
    throw new Error("Kompresi gagal menghasilkan output PDF.");
  }

  return {
    bestBytes,
    appliedProfile,
    metTarget: false,
    usedBaseline,
    attempts,
  };
}

async function encodeCanvasToJpeg(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Uint8Array> {
  const clampedQuality = Math.min(1, Math.max(0.05, quality));
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) {
          resolve(result);
        } else {
          reject(new Error("Gagal mengonversi halaman PDF ke JPEG."));
        }
      },
      "image/jpeg",
      clampedQuality,
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

export async function compressPdfRasterized(
  buffer: ArrayBuffer,
  options: { dpi: number; quality: number; grayscale: boolean },
  onProgress?: (ratio: number) => void,
): Promise<Uint8Array> {
  const proxy = await loadPdfDocument(buffer);
  const scale = options.dpi / 72;
  const pages: Array<{
    jpegBytes: Uint8Array;
    widthPt: number;
    heightPt: number;
  }> = [];

  try {
    const total = proxy.numPages;

    for (let pageNumber = 1; pageNumber <= total; pageNumber++) {
      const page = await proxy.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const scaledViewport = page.getViewport({ scale });
      const widthPx = Math.max(1, Math.ceil(scaledViewport.width));
      const heightPx = Math.max(1, Math.ceil(scaledViewport.height));

      const renderCanvas = document.createElement("canvas");
      renderCanvas.width = widthPx;
      renderCanvas.height = heightPx;

      const outputCanvas = document.createElement("canvas");
      outputCanvas.width = widthPx;
      outputCanvas.height = heightPx;

      try {
        await page.render({ canvas: renderCanvas, viewport: scaledViewport })
          .promise;

        const outCtx = outputCanvas.getContext("2d");
        if (!outCtx) {
          throw new Error("Context canvas 2D tidak tersedia.");
        }

        outCtx.fillStyle = "#FFFFFF";
        outCtx.fillRect(0, 0, widthPx, heightPx);
        outCtx.drawImage(renderCanvas, 0, 0, widthPx, heightPx);

        if (options.grayscale) {
          const imageData = outCtx.getImageData(0, 0, widthPx, heightPx);
          applyGrayscaleToRgba(imageData.data);
          outCtx.putImageData(imageData, 0, 0);
        }

        const jpegBytes = await encodeCanvasToJpeg(
          outputCanvas,
          options.quality,
        );
        pages.push({
          jpegBytes,
          widthPt: baseViewport.width,
          heightPt: baseViewport.height,
        });
      } finally {
        renderCanvas.width = 0;
        renderCanvas.height = 0;
        outputCanvas.width = 0;
        outputCanvas.height = 0;
      }

      onProgress?.((pageNumber / total) * 0.92);
    }
  } finally {
    await proxy.cleanup();
  }

  const output = await buildPdfFromJpegPages(pages);
  onProgress?.(1);
  return output;
}
