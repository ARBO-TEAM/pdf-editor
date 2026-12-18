import { PDFDocument } from "pdf-lib";
import { z } from "zod";

export type PdfColorMode =
  "dark-night" | "dark-sepia" | "light-sepia" | "slide-dark-to-light";

export const pdfColorModeSchema = z.object({
  mode: z.enum([
    "dark-night",
    "dark-sepia",
    "light-sepia",
    "slide-dark-to-light",
  ]),
  dpi: z
    .number("DPI harus berupa angka.")
    .int("DPI harus bilangan bulat.")
    .min(100, "DPI minimal 100.")
    .max(220, "DPI maksimal 220.")
    .default(150),
  contrast: z
    .number("Kontras harus berupa angka.")
    .int("Kontras harus bilangan bulat.")
    .min(80, "Kontras minimal 80%.")
    .max(150, "Kontras maksimal 150%.")
    .default(105),
  grayscale: z.boolean().default(false),
  preserveLightPages: z.boolean().default(true),
});

export type PdfColorModeConfig = z.infer<typeof pdfColorModeSchema>;

export const DEFAULT_PDF_COLOR_MODE_CONFIG: PdfColorModeConfig = {
  mode: "dark-night",
  dpi: 150,
  contrast: 105,
  grayscale: false,
  preserveLightPages: true,
};

export interface ColorModeOption {
  id: PdfColorMode;
  title: string;
  subtitle: string;
  description: string;
  bgHex: string;
  inkHex: string;
  accentHex: string;
}

export const COLOR_MODE_OPTIONS: ReadonlyArray<ColorModeOption> = [
  {
    id: "dark-night",
    title: "Mode Malam (Slate Gelap)",
    subtitle: "#141821 / #E8EDF5",
    description:
      "Balik halaman putih menjadi latar gelap nyaman untuk membaca jurnal & diktat di malam hari.",
    bgHex: "#141821",
    inkHex: "#E8EDF5",
    accentHex: "#60A5FA",
  },
  {
    id: "dark-sepia",
    title: "Malam Hangat (Dark Sepia)",
    subtitle: "#1E1A15 / #EFE3CE",
    description:
      "Latar gelap bernuansa krem hangat yang mengurangi cahaya biru saat belajar larut malam.",
    bgHex: "#1E1A15",
    inkHex: "#EFE3CE",
    accentHex: "#EAB308",
  },
  {
    id: "light-sepia",
    title: "Kertas Hangat (Light Sepia)",
    subtitle: "#F6EEDB / #262018",
    description:
      "Tanpa pembalikan warna. Mengubah latar putih menyilaukan menjadi warna kertas buku lembut.",
    bgHex: "#F6EEDB",
    inkHex: "#262018",
    accentHex: "#B45309",
  },
  {
    id: "slide-dark-to-light",
    title: "Balik Slide Gelap (Hemat Tinta)",
    subtitle: "#FFFFFF / #181C24",
    description:
      "Ubah slide kuliah berlatar hitam/gelap menjadi kertas putih bersih siap cetak hemat tinta.",
    bgHex: "#FFFFFF",
    inkHex: "#181C24",
    accentHex: "#2B5F5E",
  },
];

interface ColorModeProfile {
  invert: boolean;
  lowRgb: readonly [number, number, number];
  highRgb: readonly [number, number, number];
}

const COLOR_MODE_PROFILES: Readonly<Record<PdfColorMode, ColorModeProfile>> = {
  "dark-night": {
    invert: true,
    lowRgb: [0x14, 0x18, 0x21],
    highRgb: [0xe8, 0xed, 0xf5],
  },
  "dark-sepia": {
    invert: true,
    lowRgb: [0x1e, 0x1a, 0x15],
    highRgb: [0xef, 0xe3, 0xce],
  },
  "light-sepia": {
    invert: false,
    lowRgb: [0x26, 0x20, 0x18],
    highRgb: [0xf6, 0xee, 0xdb],
  },
  "slide-dark-to-light": {
    invert: true,
    lowRgb: [0x18, 0x1c, 0x24],
    highRgb: [0xff, 0xff, 0xff],
  },
};

const DARK_LUMINANCE_THRESHOLD = 115;

export function detectDarkBackground(rgba: Uint8ClampedArray): {
  isDark: boolean;
  avgLuminance: number;
} {
  const pixelCount = Math.floor(rgba.length / 4);
  if (pixelCount <= 0) {
    return { isDark: false, avgLuminance: 255 };
  }

  const stride = pixelCount > 4096 ? Math.floor(pixelCount / 4096) : 1;
  let sumLuminance = 0;
  let sampled = 0;

  for (let i = 0; i < pixelCount; i += stride) {
    const offset = i * 4;
    const r = rgba[offset] ?? 255;
    const g = rgba[offset + 1] ?? 255;
    const b = rgba[offset + 2] ?? 255;
    const a = rgba[offset + 3] ?? 255;
    const alpha = a / 255;
    const rawLum = 0.299 * r + 0.587 * g + 0.114 * b;
    sumLuminance += rawLum * alpha + 255 * (1 - alpha);
    sampled += 1;
  }

  const avgLuminance = sampled > 0 ? sumLuminance / sampled : 255;
  return {
    isDark: avgLuminance < DARK_LUMINANCE_THRESHOLD,
    avgLuminance,
  };
}

function clamp01(value: number): number {
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

export interface TransformColorOptions {
  contrast?: number;
  grayscale?: boolean;
}

export function transformRgbaForColorMode(
  rgba: Uint8ClampedArray,
  mode: PdfColorMode,
  options?: TransformColorOptions,
): Uint8ClampedArray {
  const profile = COLOR_MODE_PROFILES[mode];
  const contrastPct = Math.min(150, Math.max(80, options?.contrast ?? 105));
  const contrastFactor = contrastPct / 100;
  const grayscale = options?.grayscale ?? false;

  const out = new Uint8ClampedArray(rgba.length);
  const pixelCount = Math.floor(rgba.length / 4);

  const [lowR, lowG, lowB] = profile.lowRgb;
  const [highR, highG, highB] = profile.highRgb;
  const spanR = highR - lowR;
  const spanG = highG - lowG;
  const spanB = highB - lowB;

  for (let i = 0; i < pixelCount; i++) {
    const o = i * 4;
    let r = (rgba[o] ?? 0) / 255;
    let g = (rgba[o + 1] ?? 0) / 255;
    let b = (rgba[o + 2] ?? 0) / 255;
    const a = rgba[o + 3] ?? 255;

    if (grayscale) {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      r = lum;
      g = lum;
      b = lum;
    }

    if (profile.invert) {
      if (r === g && g === b) {
        const inv = 1 - r;
        r = inv;
        g = inv;
        b = inv;
      } else {
        const max = r > g ? (r > b ? r : b) : g > b ? g : b;
        const min = r < g ? (r < b ? r : b) : g < b ? g : b;
        const delta = 1 - (max + min);
        r = clamp01(r + delta);
        g = clamp01(g + delta);
        b = clamp01(b + delta);
      }
    }

    if (contrastFactor !== 1) {
      r = clamp01((r - 0.5) * contrastFactor + 0.5);
      g = clamp01((g - 0.5) * contrastFactor + 0.5);
      b = clamp01((b - 0.5) * contrastFactor + 0.5);
    }

    let outR = Math.round(lowR + r * spanR);
    let outG = Math.round(lowG + g * spanG);
    let outB = Math.round(lowB + b * spanB);

    if (grayscale) {
      const gray = Math.round(0.299 * outR + 0.587 * outG + 0.114 * outB);
      outR = gray;
      outG = gray;
      outB = gray;
    }

    out[o] = outR;
    out[o + 1] = outG;
    out[o + 2] = outB;
    out[o + 3] = a;
  }

  return out;
}

export interface RenderedColorPage {
  pngBytes: Uint8Array;
  widthPt: number;
  heightPt: number;
}

export async function buildColorModePdf(
  pages: ReadonlyArray<RenderedColorPage>,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  if (pages.length === 0) {
    throw new Error("Minimal 1 halaman diperlukan untuk membuat PDF.");
  }

  const outDoc = await PDFDocument.create();

  for (let i = 0; i < pages.length; i++) {
    const item = pages[i];
    if (!item) {
      continue;
    }
    if (item.widthPt <= 0 || item.heightPt <= 0) {
      throw new Error(`Dimensi halaman ${i + 1} tidak valid.`);
    }
    const embedded = await outDoc.embedPng(item.pngBytes);
    const page = outDoc.addPage([item.widthPt, item.heightPt]);
    page.drawImage(embedded, {
      x: 0,
      y: 0,
      width: item.widthPt,
      height: item.heightPt,
    });
  }

  const bytes = await outDoc.save();
  return {
    bytes,
    pageCount: outDoc.getPageCount(),
  };
}
