import { PDFDocument, type PDFFont, rgb, StandardFonts } from "pdf-lib";
import { z } from "zod";

export const A4_WIDTH = 595.28;
export const A4_HEIGHT = 841.89;

export const JENIS_LAPORAN = ["Harian", "Mingguan"] as const;
export const CUACA_OPTIONS = [
  "Cerah",
  "Berawan",
  "Hujan Ringan",
  "Hujan Deras",
] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal wajib diisi.");
const required = (label: string, max = 200) =>
  z
    .string()
    .trim()
    .min(1, `${label} wajib diisi.`)
    .max(max, `${label} maksimal ${max} karakter.`);

export const laporanBaseSchema = z.object({
  jenis: z.enum(JENIS_LAPORAN),
  namaProyek: required("Nama proyek"),
  paket: required("Paket"),
  lokasi: required("Lokasi"),
  kontraktor: required("Kontraktor"),
  konsultan: required("Konsultan pengawas"),
  tanggal: isoDate,
  tanggalAkhir: z.string(),
  cuaca: z.enum(CUACA_OPTIONS),
  jumlahPekerja: z
    .number("Jumlah pekerja wajib diisi.")
    .int("Jumlah pekerja harus bilangan bulat.")
    .min(0, "Jumlah pekerja minimal 0."),
  alatBerat: z.string().max(200, "Alat berat maksimal 200 karakter."),
  ringkasan: z.string().max(1200, "Ringkasan maksimal 1200 karakter."),
  kendala: z.string().max(1200, "Kendala maksimal 1200 karakter."),
});

export const laporanFormSchema = laporanBaseSchema.superRefine((v, ctx) => {
  if (v.jenis !== "Mingguan") return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.tanggalAkhir)) {
    ctx.addIssue({
      code: "custom",
      path: ["tanggalAkhir"],
      message: "Tanggal akhir wajib diisi.",
    });
  } else if (v.tanggalAkhir < v.tanggal) {
    ctx.addIssue({
      code: "custom",
      path: ["tanggalAkhir"],
      message: "Tanggal akhir tidak boleh sebelum tanggal awal.",
    });
  }
});

export type LaporanForm = z.infer<typeof laporanBaseSchema>;

export const photoMetaSchema = z.object({
  caption: z.string().max(160, "Keterangan maksimal 160 karakter."),
  area: z.string().max(60, "Lokasi/area maksimal 60 karakter."),
  tanggal: z.string(),
});
export type PhotoMeta = z.infer<typeof photoMetaSchema>;

export function todayIso(now = new Date()): string {
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${m}-${d}`;
}

export function defaultLaporanForm(now = new Date()): LaporanForm {
  const t = todayIso(now);
  return {
    jenis: "Harian",
    namaProyek: "",
    paket: "",
    lokasi: "",
    kontraktor: "",
    konsultan: "",
    tanggal: t,
    tanggalAkhir: t,
    cuaca: "Cerah",
    jumlahPekerja: 0,
    alatBerat: "",
    ringkasan: "",
    kendala: "",
  };
}

/** Keep only draft fields that still satisfy their field schema. */
export function parseLaporanDraft(raw: string | null): Partial<LaporanForm> {
  if (!raw) return {};
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof data !== "object" || data === null) return {};
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(laporanBaseSchema.shape) as Array<
    keyof LaporanForm
  >) {
    const value = (data as Record<string, unknown>)[key];
    if (
      value !== undefined &&
      laporanBaseSchema.shape[key].safeParse(value).success
    ) {
      out[key] = value;
    }
  }
  return out as Partial<LaporanForm>;
}

const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const BULAN = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

/** "Jumat, 18 Desember 2026". Accepts Date or "YYYY-MM-DD" (local date). */
export function formatTanggalLaporan(date: Date | string): string {
  let d: Date;
  if (typeof date === "string") {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
    if (!m) return date;
    d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  } else {
    d = date;
  }
  if (Number.isNaN(d.getTime())) return "";
  return `${HARI[d.getDay()]}, ${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}`;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const GRID_GAP = 12;

/**
 * Cell rects in PDF coordinates (origin bottom-left), reading order.
 * 2 per page = stacked, 4 per page = 2x2. headerHeight is reserved below the top margin.
 */
export function computePhotoGrid(
  perPage: 2 | 4,
  pageW: number,
  pageH: number,
  margins: Margins,
  headerHeight = 0,
): Rect[] {
  const areaX = margins.left;
  const areaW = pageW - margins.left - margins.right;
  const areaTop = pageH - margins.top - headerHeight;
  const areaH = areaTop - margins.bottom;
  const cols = perPage === 4 ? 2 : 1;
  const rows = 2;
  const cellW = (areaW - GRID_GAP * (cols - 1)) / cols;
  const cellH = (areaH - GRID_GAP * (rows - 1)) / rows;
  const cells: Rect[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      cells.push({
        x: areaX + c * (cellW + GRID_GAP),
        y: areaTop - (r + 1) * cellH - r * GRID_GAP,
        w: cellW,
        h: cellH,
      });
    }
  }
  return cells;
}

/** Scale to fit inside the cell (never distorts), centered at (0,0)-origin cell. */
export function fitImage(
  imgW: number,
  imgH: number,
  cellW: number,
  cellH: number,
): Rect {
  if (imgW <= 0 || imgH <= 0 || cellW <= 0 || cellH <= 0) {
    return { x: 0, y: 0, w: 0, h: 0 };
  }
  const scale = Math.min(cellW / imgW, cellH / imgH);
  const w = imgW * scale;
  const h = imgH * scale;
  return { x: (cellW - w) / 2, y: (cellH - h) / 2, w, h };
}

export function paginatePhotos(count: number, perPage: number): number {
  if (count <= 0 || perPage <= 0) return 0;
  return Math.ceil(count / perPage);
}

/** Longest side <= maxSide, never upscales. */
export function scaleToMaxSide(
  w: number,
  h: number,
  maxSide: number,
): { width: number; height: number } {
  const longest = Math.max(w, h);
  if (longest <= maxSide) return { width: w, height: h };
  const s = maxSide / longest;
  return {
    width: Math.max(1, Math.round(w * s)),
    height: Math.max(1, Math.round(h * s)),
  };
}

/** Replace characters WinAnsi (Helvetica) cannot encode. */
export function toWinAnsi(text: string): string {
  const map: Record<string, string> = {
    "\u2018": "'",
    "\u2019": "'",
    "\u201C": '"',
    "\u201D": '"',
    "\u2013": "-",
    "\u2014": "-",
    "\u2026": "...",
    "\u2022": "-",
    "\t": " ",
  };
  let out = "";
  for (const ch of text.normalize("NFC")) {
    const mapped = map[ch];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    const code = ch.codePointAt(0) ?? 63;
    out +=
      (code >= 32 && code <= 126) || (code >= 160 && code <= 255)
        ? ch
        : ch === "\n"
          ? "\n"
          : "?";
  }
  return out;
}

export function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
): string[] {
  const lines: string[] = [];
  for (const para of toWinAnsi(text).split(/\r?\n/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      let w = word;
      // Break words that are wider than the line.
      while (font.widthOfTextAtSize(w, size) > maxWidth && w.length > 1) {
        let cut = w.length - 1;
        while (
          cut > 1 &&
          font.widthOfTextAtSize(w.slice(0, cut), size) > maxWidth
        )
          cut--;
        if (line) {
          lines.push(line);
          line = "";
        }
        lines.push(w.slice(0, cut));
        w = w.slice(cut);
      }
      const next = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) <= maxWidth) {
        line = next;
      } else {
        if (line) lines.push(line);
        line = w;
      }
    }
    lines.push(line);
  }
  return lines;
}

export interface ReportPhoto {
  bytes: Uint8Array;
  mime: "image/png" | "image/jpeg";
  width: number;
  height: number;
  caption: string;
  area: string;
  tanggal: string;
}

export interface BuildReportResult {
  bytes: Uint8Array;
  pageCount: number;
  photoCount: number;
}

const MARGINS: Margins = { top: 40, right: 40, bottom: 48, left: 40 };
const CAPTION_H = 42;

export async function buildLaporanPdf(
  form: LaporanForm,
  photos: ReportPhoto[],
  perPage: 2 | 4,
): Promise<BuildReportResult> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.1, 0.1, 0.12);
  const line = rgb(0.35, 0.35, 0.4);
  const contentW = A4_WIDTH - MARGINS.left - MARGINS.right;

  const first = doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const title = `LAPORAN ${form.jenis.toUpperCase()}`;
  first.drawText(title, {
    x: (A4_WIDTH - bold.widthOfTextAtSize(title, 18)) / 2,
    y: A4_HEIGHT - MARGINS.top - 18,
    size: 18,
    font: bold,
    color: ink,
  });

  const periode =
    form.jenis === "Mingguan"
      ? `${formatTanggalLaporan(form.tanggal)} s.d. ${formatTanggalLaporan(form.tanggalAkhir)}`
      : formatTanggalLaporan(form.tanggal);
  const rows: Array<[string, string]> = [
    ["Nama Proyek", form.namaProyek],
    ["Paket", form.paket],
    ["Lokasi", form.lokasi],
    ["Kontraktor", form.kontraktor],
    ["Konsultan Pengawas", form.konsultan],
    [form.jenis === "Mingguan" ? "Periode" : "Tanggal", periode],
    ["Cuaca", form.cuaca],
    ["Jumlah Pekerja", `${form.jumlahPekerja} orang`],
    ["Alat Berat", form.alatBerat || "-"],
  ];
  const labelW = 130;
  const fs = 10;
  const lh = 13;
  let y = A4_HEIGHT - MARGINS.top - 40;
  const tableTop = y;
  for (const [label, value] of rows) {
    const lines = wrapText(value, font, fs, contentW - labelW - 12);
    const rowH = lines.length * lh + 8;
    first.drawLine({
      start: { x: MARGINS.left, y },
      end: { x: MARGINS.left + contentW, y },
      thickness: 0.6,
      color: line,
    });
    first.drawText(toWinAnsi(label), {
      x: MARGINS.left + 6,
      y: y - lh,
      size: fs,
      font: bold,
      color: ink,
    });
    lines.forEach((l, i) => {
      first.drawText(l, {
        x: MARGINS.left + labelW + 6,
        y: y - lh - i * lh,
        size: fs,
        font,
        color: ink,
      });
    });
    y -= rowH;
  }
  first.drawRectangle({
    x: MARGINS.left,
    y,
    width: contentW,
    height: tableTop - y,
    borderColor: line,
    borderWidth: 0.8,
  });
  first.drawLine({
    start: { x: MARGINS.left + labelW, y: tableTop },
    end: { x: MARGINS.left + labelW, y },
    thickness: 0.6,
    color: line,
  });

  // Signature boxes are anchored at the bottom; paragraphs clip above them.
  const sigH = 90;
  const sigTop = MARGINS.bottom + sigH;
  y -= 22;
  const paragraph = (heading: string, text: string) => {
    if (y < sigTop + 30) return;
    first.drawText(heading, {
      x: MARGINS.left,
      y,
      size: 11,
      font: bold,
      color: ink,
    });
    y -= 16;
    const lines = wrapText(text.trim() || "-", font, fs, contentW);
    for (const l of lines) {
      if (y < sigTop + 14) {
        first.drawText("...", {
          x: MARGINS.left,
          y,
          size: fs,
          font,
          color: ink,
        });
        y -= lh;
        break;
      }
      first.drawText(l, { x: MARGINS.left, y, size: fs, font, color: ink });
      y -= lh;
    }
    y -= 10;
  };
  paragraph("Ringkasan Pekerjaan", form.ringkasan);
  paragraph("Kendala", form.kendala);

  const sigW = (contentW - 20) / 2;
  (["Dibuat oleh Kontraktor", "Diperiksa Pengawas"] as const).forEach(
    (label, i) => {
      const x = MARGINS.left + i * (sigW + 20);
      first.drawRectangle({
        x,
        y: MARGINS.bottom,
        width: sigW,
        height: sigH,
        borderColor: line,
        borderWidth: 0.8,
      });
      first.drawText(label, {
        x: x + (sigW - font.widthOfTextAtSize(label, fs)) / 2,
        y: MARGINS.bottom + sigH - 14,
        size: fs,
        font: bold,
        color: ink,
      });
      const name = toWinAnsi(i === 0 ? form.kontraktor : form.konsultan);
      const nameLine = wrapText(name, font, 9, sigW - 12)[0] ?? "";
      first.drawText(nameLine, {
        x: x + (sigW - font.widthOfTextAtSize(nameLine, 9)) / 2,
        y: MARGINS.bottom + 8,
        size: 9,
        font,
        color: ink,
      });
    },
  );

  const photoPages = paginatePhotos(photos.length, perPage);
  const total = 1 + photoPages;
  const cells = computePhotoGrid(perPage, A4_WIDTH, A4_HEIGHT, MARGINS, 0);

  for (let p = 0; p < photoPages; p++) {
    const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
    for (let i = 0; i < perPage; i++) {
      const idx = p * perPage + i;
      const photo = photos[idx];
      const cell = cells[i];
      if (!photo || !cell) break;
      const image =
        photo.mime === "image/png"
          ? await doc.embedPng(photo.bytes)
          : await doc.embedJpg(photo.bytes);
      const fit = fitImage(
        photo.width,
        photo.height,
        cell.w,
        cell.h - CAPTION_H,
      );
      const imgY = cell.y + CAPTION_H + fit.y;
      page.drawImage(image, {
        x: cell.x + fit.x,
        y: imgY,
        width: fit.w,
        height: fit.h,
      });
      page.drawRectangle({
        x: cell.x + fit.x,
        y: imgY,
        width: fit.w,
        height: fit.h,
        borderColor: line,
        borderWidth: 0.5,
      });
      const parts = [
        `Foto ${idx + 1}`,
        photo.area.trim(),
        formatTanggalLaporan(photo.tanggal || form.tanggal),
      ].filter(Boolean);
      const cap = wrapText(parts.join(" - "), bold, 9, cell.w).slice(0, 1);
      page.drawText(cap[0] ?? "", {
        x: cell.x,
        y: cell.y + CAPTION_H - 11,
        size: 9,
        font: bold,
        color: ink,
      });
      if (photo.caption.trim()) {
        wrapText(photo.caption, font, 8.5, cell.w)
          .slice(0, 2)
          .forEach((l, k) => {
            page.drawText(l, {
              x: cell.x,
              y: cell.y + CAPTION_H - 22 - k * 10,
              size: 8.5,
              font,
              color: ink,
            });
          });
      }
    }
  }

  doc.getPages().forEach((page, i) => {
    const text = `Hal ${i + 1} dari ${total}`;
    page.drawText(text, {
      x: A4_WIDTH - MARGINS.right - font.widthOfTextAtSize(text, 9),
      y: 24,
      size: 9,
      font,
      color: line,
    });
  });
  doc.setTitle(toWinAnsi(`${title} - ${form.namaProyek}`));
  doc.setCreator("PDF Studio");

  return {
    bytes: await doc.save(),
    pageCount: total,
    photoCount: photos.length,
  };
}
