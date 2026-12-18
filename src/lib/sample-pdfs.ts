import { zlibSync } from "fflate";
import {
  PDFDocument,
  type PDFFont,
  PDFName,
  type PDFPage,
  PDFString,
  rgb,
  StandardFonts,
} from "pdf-lib";

export type SamplePdfId =
  | "takeoff-denah"
  | "skripsi-draft"
  | "handout-slides"
  | "book-spread"
  | "flashcard-article"
  | "advisor-annotated"
  | "dark-slide"
  | "two-column-journal"
  | "booklet-brochure"
  | "bleed-poster"
  | "print-dpi-check"
  | "form-sample"
  | "redact-letter";

export interface SamplePdfMeta {
  id: SamplePdfId;
  filename: string;
  label: string;
  guide: string;
}

export const SAMPLE_PDF_CATALOG: Record<SamplePdfId, SamplePdfMeta> = {
  "takeoff-denah": {
    id: "takeoff-denah",
    filename: "contoh-denah-precast-a3.pdf",
    label: "Muat Contoh Denah A3",
    guide:
      "Cocok untuk gambar kerja atau denah struktur (A3/A4) dengan garis skala acuan untuk kalibrasi pengukuran.",
  },
  "skripsi-draft": {
    id: "skripsi-draft",
    filename: "contoh-draft-skripsi-6hal.pdf",
    label: "Muat Contoh Draft Skripsi",
    guide:
      "Cocok untuk naskah skripsi atau tesis multi-halaman (sampul, romawi awal, hingga bab isi dan daftar pustaka).",
  },
  "handout-slides": {
    id: "handout-slides",
    filename: "contoh-slide-mekanika-bahan.pdf",
    label: "Muat Contoh Slide Kuliah",
    guide:
      "Cocok untuk file presentasi atau slide kuliah 16:9 yang akan disusun menjadi handout siap catat.",
  },
  "book-spread": {
    id: "book-spread",
    filename: "contoh-scan-buku-spread.pdf",
    label: "Muat Contoh Scan Buku",
    guide:
      "Cocok untuk hasil scan buku 2 halaman berdampingan (landscape spread) dan dokumen yang memiliki halaman kosong.",
  },
  "flashcard-article": {
    id: "flashcard-article",
    filename: "contoh-catatan-kuliah-definisi.pdf",
    label: "Muat Contoh Catatan Kuliah",
    guide:
      "Cocok untuk materi kuliah atau ringkasan teks berisi pasangan istilah dan definisi untuk diekstrak jadi flashcard.",
  },
  "advisor-annotated": {
    id: "advisor-annotated",
    filename: "contoh-revisi-dosen-anotasi.pdf",
    label: "Muat Contoh PDF Anotasi",
    guide:
      "Cocok untuk draft naskah PDF yang memuat komentar sticky note atau sorotan (highlight) dari dosen pembimbing.",
  },
  "dark-slide": {
    id: "dark-slide",
    filename: "contoh-slide-tema-gelap.pdf",
    label: "Muat Contoh Slide Gelap",
    guide:
      "Cocok untuk slide presentasi berlatar gelap yang ingin diubah menjadi hemat tinta cetak atau nyaman dibaca.",
  },
  "two-column-journal": {
    id: "two-column-journal",
    filename: "contoh-jurnal-dua-kolom.pdf",
    label: "Muat Contoh Jurnal 2 Kolom",
    guide:
      "Cocok untuk artikel jurnal ilmiah berformat 2 kolom yang memuat abstrak, DOI, tabel metrik, dan daftar referensi.",
  },
  "booklet-brochure": {
    id: "booklet-brochure",
    filename: "contoh-brosur-booklet-8hal.pdf",
    label: "Muat Contoh Brosur 8 Hal",
    guide:
      "Cocok untuk dokumen buklet atau brosur kelipatan 4 halaman yang akan disusun cetak lipat tengah (saddle-stitch).",
  },
  "bleed-poster": {
    id: "bleed-poster",
    filename: "contoh-poster-full-bleed-a5.pdf",
    label: "Muat Contoh Poster A5",
    guide:
      "Cocok untuk desain poster, pamflet, atau kartu cetak penuh warna yang membutuhkan tambahan area bleed dan crop marks.",
  },
  "print-dpi-check": {
    id: "print-dpi-check",
    filename: "contoh-cek-dpi-gambar-rendah.pdf",
    label: "Muat Contoh Uji DPI",
    guide:
      "Cocok untuk dokumen PDF berisi gambar raster yang perlu diperiksa resolusi DPI serta kesiapan cetak grayscale.",
  },
  "form-sample": {
    id: "form-sample",
    filename: "contoh-formulir-interaktif.pdf",
    label: "Muat Contoh Formulir PDF",
    guide:
      "Cocok untuk formulir PDF interaktif (AcroForm) berisi kolom isian teks dan kotak centang yang siap diisi atau diratakan.",
  },
  "redact-letter": {
    id: "redact-letter",
    filename: "contoh-surat-data-sensitif.pdf",
    label: "Muat Contoh Surat Sensitif",
    guide:
      "Cocok untuk surat resmi atau dokumen teks yang mengandung data pribadi (NIK, email, telepon, rekening) untuk disensor.",
  },
};

const A4 = { w: 595.28, h: 841.89 } as const;
const A4_LANDSCAPE = { w: 841.89, h: 595.28 } as const;
const A3_LANDSCAPE = { w: 1190.55, h: 841.89 } as const;
const A5 = { w: 419.53, h: 595.28 } as const;
const SLIDE_16_9 = { w: 960, h: 540 } as const;
const SPREAD_LANDSCAPE = { w: 842, h: 595 } as const;

interface DocContext {
  doc: PDFDocument;
  font: PDFFont;
  bold: PDFFont;
}

async function createDocWithFonts(): Promise<DocContext> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  return { doc, font, bold };
}

function bytesToPdfFile(bytes: Uint8Array, filename: string): File {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy.buffer], filename, { type: "application/pdf" });
}

function drawWrappedText(
  page: PDFPage,
  text: string,
  options: {
    x: number;
    y: number;
    maxWidth: number;
    size: number;
    lineHeight: number;
    font: PDFFont;
    color: ReturnType<typeof rgb>;
  },
): number {
  const words = text.split(/\s+/).filter(Boolean);
  let line = "";
  let cursorY = options.y;

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (
      options.font.widthOfTextAtSize(candidate, options.size) <=
      options.maxWidth
    ) {
      line = candidate;
    } else {
      if (line) {
        page.drawText(line, {
          x: options.x,
          y: cursorY,
          size: options.size,
          font: options.font,
          color: options.color,
        });
        cursorY -= options.lineHeight;
      }
      line = word;
    }
  }

  if (line) {
    page.drawText(line, {
      x: options.x,
      y: cursorY,
      size: options.size,
      font: options.font,
      color: options.color,
    });
    cursorY -= options.lineHeight;
  }

  return cursorY;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i] ?? 0;
    const entry = CRC_TABLE[(crc ^ byte) & 0xff] ?? 0;
    crc = entry ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeU32BE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeU32BE(out, 0, data.length);
  for (let i = 0; i < 4; i++) {
    out[4 + i] = type.charCodeAt(i);
  }
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  writeU32BE(out, 8 + data.length, crc);
  return out;
}

function createTestPatternPng(width: number, height: number): Uint8Array {
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, width);
  writeU32BE(ihdr, 4, height);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = 1 + width * 3;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const idx = rowStart + 1 + x * 3;
      const checker = ((x >> 3) + (y >> 3)) % 2 === 0;
      raw[idx] = checker ? 38 : 228;
      raw[idx + 1] = Math.round((x / Math.max(1, width - 1)) * 180 + 40);
      raw[idx + 2] = checker ? 166 : 92;
    }
  }

  const compressed = zlibSync(raw);
  const chunks = [
    signature,
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", compressed),
    makePngChunk("IEND", new Uint8Array(0)),
  ];

  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const png = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    png.set(chunk, offset);
    offset += chunk.length;
  }
  return png;
}

async function buildTakeoffDenah(): Promise<Uint8Array> {
  const { doc, font, bold } = await createDocWithFonts();
  const page = doc.addPage([A3_LANDSCAPE.w, A3_LANDSCAPE.h]);
  const ink = rgb(0.1, 0.14, 0.2);
  const grid = rgb(0.55, 0.6, 0.68);
  const wallFill = rgb(0.78, 0.84, 0.92);
  const accent = rgb(0.12, 0.32, 0.56);

  page.drawRectangle({
    x: 28,
    y: 28,
    width: A3_LANDSCAPE.w - 56,
    height: A3_LANDSCAPE.h - 56,
    borderColor: ink,
    borderWidth: 1.5,
  });

  page.drawText("DENAH STRUKTUR PRECAST - SKALA 1:100", {
    x: 52,
    y: A3_LANDSCAPE.h - 62,
    size: 18,
    font: bold,
    color: ink,
  });
  page.drawText(
    "Grid Struktur Utama, Kolom K1-K4, dan Panel Dinding Pracetak P1-P3",
    {
      x: 52,
      y: A3_LANDSCAPE.h - 82,
      size: 10.5,
      font,
      color: rgb(0.32, 0.37, 0.45),
    },
  );

  const gx1 = 180;
  const gx2 = 520;
  const gx3 = 820;
  const gy1 = 230;
  const gy2 = 570;

  for (const [gx, label] of [
    [gx1, "A"],
    [gx2, "B"],
    [gx3, "C"],
  ] as const) {
    page.drawLine({
      start: { x: gx, y: gy1 - 50 },
      end: { x: gx, y: gy2 + 60 },
      thickness: 0.7,
      color: grid,
      dashArray: [6, 4],
    });
    page.drawCircle({
      x: gx,
      y: gy2 + 78,
      size: 14,
      borderColor: ink,
      borderWidth: 1,
    });
    page.drawText(label, {
      x: gx - 4,
      y: gy2 + 73,
      size: 11,
      font: bold,
      color: ink,
    });
  }

  for (const [gy, label] of [
    [gy1, "1"],
    [gy2, "2"],
  ] as const) {
    page.drawLine({
      start: { x: gx1 - 60, y: gy },
      end: { x: gx3 + 50, y: gy },
      thickness: 0.7,
      color: grid,
      dashArray: [6, 4],
    });
    page.drawCircle({
      x: gx1 - 78,
      y: gy,
      size: 14,
      borderColor: ink,
      borderWidth: 1,
    });
    page.drawText(label, {
      x: gx1 - 82,
      y: gy - 4,
      size: 11,
      font: bold,
      color: ink,
    });
  }

  page.drawRectangle({
    x: gx1 + 14,
    y: gy2 - 10,
    width: gx2 - gx1 - 28,
    height: 20,
    color: wallFill,
    borderColor: accent,
    borderWidth: 1.4,
  });
  page.drawText("PANEL P1 (L=12.00 m, t=200 mm)", {
    x: gx1 + 78,
    y: gy2 + 18,
    size: 10,
    font: bold,
    color: accent,
  });

  page.drawRectangle({
    x: gx2 + 14,
    y: gy2 - 10,
    width: gx3 - gx2 - 28,
    height: 20,
    color: wallFill,
    borderColor: accent,
    borderWidth: 1.4,
  });
  page.drawText("PANEL P2 (L=10.50 m, t=200 mm)", {
    x: gx2 + 58,
    y: gy2 + 18,
    size: 10,
    font: bold,
    color: accent,
  });

  page.drawRectangle({
    x: gx1 - 10,
    y: gy1 + 14,
    width: 20,
    height: gy2 - gy1 - 28,
    color: wallFill,
    borderColor: accent,
    borderWidth: 1.4,
  });
  page.drawText("PANEL P3 (L=12.00 m, t=200 mm)", {
    x: gx1 + 22,
    y: (gy1 + gy2) / 2,
    size: 10,
    font: bold,
    color: accent,
  });

  const columns: ReadonlyArray<{ x: number; y: number; code: string }> = [
    { x: gx1, y: gy2, code: "K1" },
    { x: gx2, y: gy2, code: "K2" },
    { x: gx1, y: gy1, code: "K3" },
    { x: gx2, y: gy1, code: "K4" },
  ];
  for (const col of columns) {
    page.drawRectangle({
      x: col.x - 12,
      y: col.y - 12,
      width: 24,
      height: 24,
      color: ink,
    });
    page.drawText(`${col.code} (600x600)`, {
      x: col.x - 24,
      y: col.y - 30,
      size: 9.5,
      font: bold,
      color: ink,
    });
  }

  // At 1:100 scale, 10.00 m = 100 mm = 283.46 pt
  const barX = 120;
  const barY = 96;
  const barLenPt = 283.46;
  page.drawLine({
    start: { x: barX, y: barY },
    end: { x: barX + barLenPt, y: barY },
    thickness: 2.5,
    color: rgb(0.75, 0.14, 0.14),
  });
  for (const tickX of [barX, barX + barLenPt / 2, barX + barLenPt]) {
    page.drawLine({
      start: { x: tickX, y: barY - 10 },
      end: { x: tickX, y: barY + 10 },
      thickness: 1.6,
      color: rgb(0.75, 0.14, 0.14),
    });
  }
  page.drawText("10.00 m (Skala 1:100)", {
    x: barX + 76,
    y: barY + 15,
    size: 11,
    font: bold,
    color: rgb(0.75, 0.14, 0.14),
  });
  page.drawText("0 m", {
    x: barX - 8,
    y: barY - 24,
    size: 9,
    font,
    color: ink,
  });
  page.drawText("5 m", {
    x: barX + barLenPt / 2 - 8,
    y: barY - 24,
    size: 9,
    font,
    color: ink,
  });
  page.drawText("10 m", {
    x: barX + barLenPt - 10,
    y: barY - 24,
    size: 9,
    font,
    color: ink,
  });

  const tbX = A3_LANDSCAPE.w - 370;
  const tbY = 44;
  page.drawRectangle({
    x: tbX,
    y: tbY,
    width: 326,
    height: 112,
    borderColor: ink,
    borderWidth: 1.2,
    color: rgb(0.97, 0.98, 0.99),
  });
  page.drawText("DENAH STRUKTUR PRECAST - SKALA 1:100", {
    x: tbX + 12,
    y: tbY + 86,
    size: 10.5,
    font: bold,
    color: ink,
  });
  page.drawText("PROYEK     : GUDANG PRACETAK BLOK B", {
    x: tbX + 12,
    y: tbY + 64,
    size: 9,
    font,
    color: ink,
  });
  page.drawText("NO. GAMBAR : STR-PC-001", {
    x: tbX + 12,
    y: tbY + 46,
    size: 9,
    font: bold,
    color: ink,
  });
  page.drawText("PIECE MARK : K1-K4 / P1-P3", {
    x: tbX + 12,
    y: tbY + 28,
    size: 9,
    font,
    color: ink,
  });
  page.drawText("REV: A   |   UKURAN KERTAS: A3 LANDSCAPE", {
    x: tbX + 12,
    y: tbY + 11,
    size: 8.5,
    font,
    color: rgb(0.35, 0.4, 0.48),
  });

  return doc.save();
}

async function buildSkripsiDraft(): Promise<Uint8Array> {
  const { doc, font, bold } = await createDocWithFonts();
  const ink = rgb(0.1, 0.1, 0.12);
  const muted = rgb(0.35, 0.38, 0.44);

  const p1 = doc.addPage([A4.w, A4.h]);
  p1.drawText("SKRIPSI", { x: 266, y: 710, size: 18, font: bold, color: ink });
  p1.drawText("ANALISIS KINERJA SAMBUNGAN PANEL DINDING BETON PRACETAK", {
    x: 84,
    y: 650,
    size: 13,
    font: bold,
    color: ink,
  });
  p1.drawText("TERHADAP BEBAN LATERAL SIKLIK PADA BANGUNAN BERTINGKAT", {
    x: 92,
    y: 630,
    size: 13,
    font: bold,
    color: ink,
  });
  p1.drawText("Disusun sebagai syarat memperoleh gelar Sarjana Teknik", {
    x: 158,
    y: 540,
    size: 11,
    font,
    color: muted,
  });
  p1.drawText("Oleh:", { x: 280, y: 460, size: 11, font, color: ink });
  p1.drawText("RAKA PRATAMA PUTRA", {
    x: 222,
    y: 438,
    size: 12,
    font: bold,
    color: ink,
  });
  p1.drawText("NIM: 2106123456", {
    x: 244,
    y: 418,
    size: 11,
    font,
    color: ink,
  });
  p1.drawText("PROGRAM STUDI TEKNIK SIPIL", {
    x: 204,
    y: 170,
    size: 12,
    font: bold,
    color: ink,
  });
  p1.drawText("FAKULTAS TEKNIK - UNIVERSITAS NUSANTARA", {
    x: 154,
    y: 150,
    size: 11.5,
    font: bold,
    color: ink,
  });
  p1.drawText("2026", { x: 282, y: 124, size: 11.5, font: bold, color: ink });

  const p2 = doc.addPage([A4.w, A4.h]);
  p2.drawText("KATA PENGANTAR", {
    x: 230,
    y: 730,
    size: 14,
    font: bold,
    color: ink,
  });
  drawWrappedText(
    p2,
    "Puji syukur penulis panjatkan atas terselesaikannya naskah draft skripsi ini. Penelitian ini membahas perilaku sambungan basah dan sambungan kering pada panel dinding beton pracetak untuk bangunan gedung bertingkat di wilayah rawan gempa.",
    {
      x: 114,
      y: 684,
      maxWidth: 396,
      size: 11,
      lineHeight: 18,
      font,
      color: ink,
    },
  );
  drawWrappedText(
    p2,
    "Penulis menyampaikan terima kasih kepada dosen pembimbing, penguji, serta rekan laboratorium struktur atas masukan selama proses penyusunan laporan ini.",
    {
      x: 114,
      y: 604,
      maxWidth: 396,
      size: 11,
      lineHeight: 18,
      font,
      color: ink,
    },
  );

  const p3 = doc.addPage([A4.w, A4.h]);
  p3.drawText("DAFTAR ISI", {
    x: 256,
    y: 730,
    size: 14,
    font: bold,
    color: ink,
  });
  const tocLines = [
    "KATA PENGANTAR ............................................................... i",
    "DAFTAR ISI ........................................................................ ii",
    "BAB I PENDAHULUAN ....................................................... 1",
    "  1.1 Latar Belakang .......................................................... 1",
    "  1.2 Rumusan Masalah ..................................................... 1",
    "BAB II TINJAUAN PUSTAKA ............................................... 2",
    "  2.1 Sistem Beton Pracetak .............................................. 2",
    "  2.2 Persyaratan SNI 2847 .............................................. 2",
    "DAFTAR PUSTAKA ............................................................ 3",
  ];
  let y = 682;
  for (const line of tocLines) {
    p3.drawText(line, { x: 114, y, size: 11, font, color: ink });
    y -= 22;
  }

  const p4 = doc.addPage([A4.w, A4.h]);
  p4.drawText("BAB I", { x: 278, y: 736, size: 14, font: bold, color: ink });
  p4.drawText("PENDAHULUAN", {
    x: 242,
    y: 716,
    size: 14,
    font: bold,
    color: ink,
  });
  p4.drawText("1.1 Latar Belakang", {
    x: 114,
    y: 676,
    size: 11.5,
    font: bold,
    color: ink,
  });
  drawWrappedText(
    p4,
    "Penggunaan beton pracetak pada konstruksi gedung di Indonesia terus meningkat karena efisiensi waktu pelaksanaan dan konsistensi mutu pabrikasi. Namun, kinerja struktur pracetak sangat bergantung pada kapasitas daktilitas sambungan antar panel saat menerima gaya gempa.",
    {
      x: 114,
      y: 652,
      maxWidth: 396,
      size: 11,
      lineHeight: 18,
      font,
      color: ink,
    },
  );
  p4.drawText("1.2 Rumusan Masalah", {
    x: 114,
    y: 558,
    size: 11.5,
    font: bold,
    color: ink,
  });
  drawWrappedText(
    p4,
    "Bagaimana pengaruh konfigurasi grouting dan detail tulangan dowel terhadap kekakuan awal, kapasitas geser, serta pola retak sambungan panel dinding pracetak?",
    {
      x: 114,
      y: 534,
      maxWidth: 396,
      size: 11,
      lineHeight: 18,
      font,
      color: ink,
    },
  );

  const p5 = doc.addPage([A4.w, A4.h]);
  p5.drawText("BAB II", { x: 274, y: 736, size: 14, font: bold, color: ink });
  p5.drawText("TINJAUAN PUSTAKA", {
    x: 224,
    y: 716,
    size: 14,
    font: bold,
    color: ink,
  });
  p5.drawText("2.1 Beton Pracetak Struktural", {
    x: 114,
    y: 676,
    size: 11.5,
    font: bold,
    color: ink,
  });
  drawWrappedText(
    p5,
    "Menurut SNI 2847:2019, elemen beton pracetak yang digunakan pada sistem rangka pemikul momen khusus harus memenuhi kriteria kuat leleh, deformasi inelastis, dan kontinuitas penyaluran tulangan pada zona sambungan.",
    {
      x: 114,
      y: 652,
      maxWidth: 396,
      size: 11,
      lineHeight: 18,
      font,
      color: ink,
    },
  );
  p5.drawText("2.2 Evaluasi Sambungan Siklik", {
    x: 114,
    y: 558,
    size: 11.5,
    font: bold,
    color: ink,
  });
  drawWrappedText(
    p5,
    "Parameter utama pengujian beban siklik meliputi kurva histeresis, degradasi kekakuan, disipasi energi, serta rasio simpangan antar lantai (inter-story drift ratio).",
    {
      x: 114,
      y: 534,
      maxWidth: 396,
      size: 11,
      lineHeight: 18,
      font,
      color: ink,
    },
  );

  const p6 = doc.addPage([A4.w, A4.h]);
  p6.drawText("DAFTAR PUSTAKA", {
    x: 232,
    y: 730,
    size: 14,
    font: bold,
    color: ink,
  });
  const refs = [
    "Badan Standardisasi Nasional. (2019). SNI 2847:2019 Persyaratan Beton Struktural untuk Bangunan Gedung. Jakarta: BSN.",
    "Badan Standardisasi Nasional. (2019). SNI 1726:2019 Tata Cara Perencanaan Ketahanan Gempa untuk Struktur Bangunan Gedung. Jakarta: BSN.",
    "Elliott, K. S. (2017). Precast Concrete Structures (2nd ed.). Boca Raton: CRC Press.",
    "Park, R., & Paulay, T. (1975). Reinforced Concrete Structures. New York: John Wiley & Sons.",
  ];
  let ry = 684;
  for (const ref of refs) {
    ry = drawWrappedText(p6, ref, {
      x: 114,
      y: ry,
      maxWidth: 396,
      size: 10.5,
      lineHeight: 16,
      font,
      color: ink,
    });
    ry -= 12;
  }

  return doc.save();
}

async function buildHandoutSlides(): Promise<Uint8Array> {
  const { doc, font, bold } = await createDocWithFonts();
  const slides: ReadonlyArray<{
    title: string;
    subtitle: string;
    bullets: string[];
    diagramTitle: string;
    diagramNote: string;
  }> = [
    {
      title: "Mekanika Bahan",
      subtitle: "Kuliah 01 - Pengantar Analisis Elemen Struktur",
      bullets: [
        "Mempelajari respons gaya dalam pada batang aksial, lentur, dan torsi.",
        "Hubungan keseimbangan statika, kompatibilitas deformasi, dan hukum material.",
        "Target kuliah: menentukan dimensi penampang aman sesuai faktor keamanan.",
      ],
      diagramTitle: "Peta Konsep Mekanika",
      diagramNote: "Beban Luar -> Gaya Dalam -> Tegangan -> Deformasi",
    },
    {
      title: "Tegangan & Regangan",
      subtitle: "Kuliah 02 - Beban Aksial dan Hukum Hooke",
      bullets: [
        "Tegangan normal: sigma = F / A (satuan MPa atau N/mm2).",
        "Regangan aksial: epsilon = delta L / L0 (tanpa dimensi).",
        "Pada daerah elastis linier berlaku sigma = E x epsilon.",
      ],
      diagramTitle: "Diagram Elastis Linier",
      diagramNote:
        "Gradien kurva = Modulus Elastisitas (E = 200 GPa untuk baja)",
    },
    {
      title: "Momen Inersia",
      subtitle: "Kuliah 03 - Geometri Penampang Balok Lentur",
      bullets: [
        "Momen inersia mengukur ketahanan penampang terhadap lenturan.",
        "Penampang persegi panjang: Ix = (1/12) x b x h^3.",
        "Gunakan teorema sumbu sejajar untuk profil komposit dan I-beam.",
      ],
      diagramTitle: "Skema Penampang Persegi",
      diagramNote: "Lebar b = 300 mm, Tinggi h = 500 mm, Sumbu Netral di h/2",
    },
    {
      title: "Latihan Soal",
      subtitle: "Kuliah 04 - Studi Kasus Balok Tumpuan Sederhana",
      bullets: [
        "Soal 1: Batang baja A = 400 mm2 ditarik gaya 80 kN. Hitung tegangan normal.",
        "Soal 2: Balok L = 6 m memikul beban merata q = 12 kN/m. Hitung momen maksimum.",
        "Diskusikan faktor reduksi kekuatan dan batas lendutan izin L/360.",
      ],
      diagramTitle: "Diagram Benda Bebas",
      diagramNote: "Tumpuan Sendi (A) --- q = 12 kN/m --- Tumpuan Rol (B)",
    },
  ];

  const bg = rgb(0.98, 0.99, 1);
  const headerBg = rgb(0.14, 0.25, 0.44);
  const ink = rgb(0.12, 0.16, 0.22);
  const accent = rgb(0.18, 0.42, 0.68);

  slides.forEach((slide, idx) => {
    const page = doc.addPage([SLIDE_16_9.w, SLIDE_16_9.h]);
    page.drawRectangle({
      x: 0,
      y: 0,
      width: SLIDE_16_9.w,
      height: SLIDE_16_9.h,
      color: bg,
    });
    page.drawRectangle({
      x: 0,
      y: SLIDE_16_9.h - 110,
      width: SLIDE_16_9.w,
      height: 110,
      color: headerBg,
    });

    page.drawText(slide.title, {
      x: 56,
      y: SLIDE_16_9.h - 58,
      size: 30,
      font: bold,
      color: rgb(1, 1, 1),
    });
    page.drawText(slide.subtitle, {
      x: 56,
      y: SLIDE_16_9.h - 88,
      size: 14,
      font,
      color: rgb(0.82, 0.89, 0.98),
    });

    let by = SLIDE_16_9.h - 168;
    for (const bullet of slide.bullets) {
      page.drawCircle({ x: 64, y: by + 5, size: 4, color: accent });
      by = drawWrappedText(page, bullet, {
        x: 80,
        y: by,
        maxWidth: 480,
        size: 16,
        lineHeight: 24,
        font,
        color: ink,
      });
      by -= 16;
    }

    page.drawRectangle({
      x: 590,
      y: 120,
      width: 316,
      height: 266,
      color: rgb(0.93, 0.96, 0.99),
      borderColor: accent,
      borderWidth: 1.5,
    });
    page.drawText(slide.diagramTitle, {
      x: 614,
      y: 350,
      size: 15,
      font: bold,
      color: headerBg,
    });
    page.drawRectangle({
      x: 620,
      y: 220,
      width: 256,
      height: 100,
      color: rgb(1, 1, 1),
      borderColor: rgb(0.7, 0.78, 0.88),
      borderWidth: 1,
    });
    drawWrappedText(page, slide.diagramNote, {
      x: 634,
      y: 282,
      maxWidth: 228,
      size: 13,
      lineHeight: 19,
      font,
      color: ink,
    });

    page.drawText(`Slide ${idx + 1} / ${slides.length} - Teknik Sipil`, {
      x: 56,
      y: 30,
      size: 11,
      font,
      color: rgb(0.45, 0.5, 0.58),
    });
  });

  return doc.save();
}

async function buildBookSpread(): Promise<Uint8Array> {
  const { doc, font, bold } = await createDocWithFonts();
  const ink = rgb(0.12, 0.14, 0.18);
  const muted = rgb(0.45, 0.48, 0.54);

  const spreads: ReadonlyArray<{
    leftNum: number;
    rightNum: number;
    topic: string;
  }> = [
    { leftNum: 1, rightNum: 2, topic: "Dasar Perencanaan Struktur Bangunan" },
    {
      leftNum: 3,
      rightNum: 4,
      topic: "Kombinasi Pembebanan dan Faktor Reduksi",
    },
    {
      leftNum: 5,
      rightNum: 6,
      topic: "Detailing Tulangan dan Sambungan Lapangan",
    },
  ];

  for (const spread of spreads) {
    const page = doc.addPage([SPREAD_LANDSCAPE.w, SPREAD_LANDSCAPE.h]);
    const midX = SPREAD_LANDSCAPE.w / 2;

    page.drawLine({
      start: { x: midX, y: 24 },
      end: { x: midX, y: SPREAD_LANDSCAPE.h - 24 },
      thickness: 0.8,
      color: rgb(0.75, 0.78, 0.82),
      dashArray: [4, 4],
    });

    for (const side of [
      { x: 48, num: spread.leftNum, label: `Halaman ${spread.leftNum}` },
      {
        x: midX + 48,
        num: spread.rightNum,
        label: `Halaman ${spread.rightNum}`,
      },
    ]) {
      page.drawText(side.label, {
        x: side.x,
        y: SPREAD_LANDSCAPE.h - 68,
        size: 18,
        font: bold,
        color: ink,
      });
      page.drawText(spread.topic, {
        x: side.x,
        y: SPREAD_LANDSCAPE.h - 92,
        size: 10.5,
        font: bold,
        color: muted,
      });
      drawWrappedText(
        page,
        `Ini adalah isi bacaan pada ${side.label} dari buku referensi teknik. Format dua halaman berdampingan ini sering muncul pada hasil pemindaian buku cetak yang perlu dibelah menjadi halaman tunggal agar nyaman dibaca di layar ponsel maupun tablet.`,
        {
          x: side.x,
          y: SPREAD_LANDSCAPE.h - 134,
          maxWidth: midX - 96,
          size: 11,
          lineHeight: 18,
          font,
          color: ink,
        },
      );
      drawWrappedText(
        page,
        "Paragraf kedua memastikan area teks terisi merata di sisi kiri dan kanan lipatan tengah sehingga deteksi lipatan 50% menghasilkan potongan proporsional.",
        {
          x: side.x,
          y: SPREAD_LANDSCAPE.h - 270,
          maxWidth: midX - 96,
          size: 11,
          lineHeight: 18,
          font,
          color: ink,
        },
      );
      page.drawText(`- ${side.num} -`, {
        x: side.x + (midX - 96) / 2 - 14,
        y: 36,
        size: 10,
        font,
        color: muted,
      });
    }
  }

  // Intentionally blank white A4 page so blank-page detection removes it
  doc.addPage([A4.w, A4.h]);

  return doc.save();
}

async function buildFlashcardArticle(): Promise<Uint8Array> {
  const { doc, font, bold } = await createDocWithFonts();
  const ink = rgb(0.11, 0.14, 0.19);
  const accent = rgb(0.14, 0.36, 0.36);

  const page1Notes = [
    "- Beton Pracetak: Elemen beton bertulang yang dicetak dan dirawat di pabrik sebelum dipasang di lokasi proyek.",
    "- Kuat Tekan Karakteristik: Nilai tegangan tekan beton umur 28 hari yang digunakan sebagai acuan perencanaan struktur.",
    "- Grouting Sambungan: Adukan semen non-susut berkekuatan tinggi untuk mengikat sambungan antar panel pracetak.",
    "- Curing Beton: Proses menjaga kelembapan dan suhu beton pasca pengecoran agar hidrasi semen berlangsung sempurna.",
    "- Tulangan Dowel: Batang baja penyalur gaya geser dan tarik yang menghubungkan dua elemen beton pracetak.",
  ];

  const page2Notes = [
    "- Kompleksitas Waktu: Ukuran pertumbuhan jumlah operasi algoritma terhadap pertambahan ukuran data masukan.",
    "- Binary Search: Algoritma pencarian pada larik terurut yang membagi ruang pencarian menjadi dua setiap iterasi.",
    "- Dynamic Programming: Teknik optimasi masalah dengan menyimpan hasil submasalah tumpang tindih agar tidak dihitung ulang.",
    "- Hash Table: Struktur data penyimpan pasangan kunci dan nilai yang menyediakan pencarian rata-rata berwaktu konstan.",
    "- Breadth First Search: Algoritma penelusuran graf yang mengunjungi seluruh simpul tetangga per tingkat kedalaman terlebih dahulu.",
  ];

  const pagesData = [
    {
      heading: "Ringkasan Kuliah: Teknologi Beton Pracetak",
      items: page1Notes,
    },
    {
      heading: "Ringkasan Kuliah: Struktur Data & Algoritma",
      items: page2Notes,
    },
  ];

  pagesData.forEach((section, idx) => {
    const page = doc.addPage([A4.w, A4.h]);
    page.drawText(section.heading, {
      x: 54,
      y: A4.h - 68,
      size: 16,
      font: bold,
      color: accent,
    });
    page.drawLine({
      start: { x: 54, y: A4.h - 78 },
      end: { x: A4.w - 54, y: A4.h - 78 },
      thickness: 1,
      color: accent,
    });

    let y = A4.h - 114;
    for (const item of section.items) {
      y = drawWrappedText(page, item, {
        x: 54,
        y,
        maxWidth: A4.w - 108,
        size: 11.5,
        lineHeight: 18,
        font,
        color: ink,
      });
      y -= 16;
    }

    page.drawText(`Halaman ${idx + 1} dari 2`, {
      x: 54,
      y: 40,
      size: 9.5,
      font,
      color: rgb(0.45, 0.48, 0.54),
    });
  });

  return doc.save();
}

async function buildAdvisorAnnotated(): Promise<Uint8Array> {
  const { doc, font, bold } = await createDocWithFonts();
  const ink = rgb(0.12, 0.14, 0.18);
  const author = "Dr. Budi Santoso";

  const addTextAnnot = (
    rect: [number, number, number, number],
    contents: string,
    modDate: string,
  ) =>
    doc.context.register(
      doc.context.obj({
        Type: PDFName.of("Annot"),
        Subtype: PDFName.of("Text"),
        Rect: rect,
        Contents: PDFString.of(contents),
        T: PDFString.of(author),
        M: PDFString.of(modDate),
        C: [1, 0.84, 0.2],
      }),
    );

  const addHighlightAnnot = (
    rect: [number, number, number, number],
    contents: string,
    modDate: string,
  ) => {
    const [x1, y1, x2, y2] = rect;
    return doc.context.register(
      doc.context.obj({
        Type: PDFName.of("Annot"),
        Subtype: PDFName.of("Highlight"),
        Rect: rect,
        QuadPoints: [x1, y2, x2, y2, x1, y1, x2, y1],
        Contents: PDFString.of(contents),
        T: PDFString.of(author),
        M: PDFString.of(modDate),
        C: [1, 0.94, 0.35],
      }),
    );
  };

  const p1 = doc.addPage([A4.w, A4.h]);
  p1.drawText("BAB I PENDAHULUAN (DRAFT BIMBINGAN 2)", {
    x: 64,
    y: A4.h - 76,
    size: 14,
    font: bold,
    color: ink,
  });
  drawWrappedText(
    p1,
    "Pertumbuhan pembangunan gedung tinggi menuntut metode konstruksi yang lebih cepat dan terkendali. Sistem beton pracetak menjadi pilihan utama pada proyek bangunan komersial maupun rumah susun.",
    {
      x: 64,
      y: A4.h - 122,
      maxWidth: 468,
      size: 11,
      lineHeight: 18,
      font,
      color: ink,
    },
  );
  drawWrappedText(
    p1,
    "Berdasarkan observasi awal, sambungan panel dinding sering mengalami retak rambut pada sudut bukaan akibat konsentrasi tegangan geser.",
    {
      x: 64,
      y: A4.h - 216,
      maxWidth: 468,
      size: 11,
      lineHeight: 18,
      font,
      color: ink,
    },
  );

  const p1Annots = [
    addTextAnnot(
      [496, A4.h - 134, 520, A4.h - 110],
      "Tambahkan data kuantitatif proyek pracetak Indonesia 5 tahun terakhir beserta sitasi resmi.",
      "D:20261215103000+07'00'",
    ),
    addHighlightAnnot(
      [64, A4.h - 238, 412, A4.h - 218],
      "Jelaskan mekanisme retak sudut bukaan ini dengan merujuk literatur uji eksperimental terbaru.",
      "D:20261215103500+07'00'",
    ),
  ];
  p1.node.set(PDFName.of("Annots"), doc.context.obj(p1Annots));

  const p2 = doc.addPage([A4.w, A4.h]);
  p2.drawText("BAB III METODOLOGI PENELITIAN", {
    x: 64,
    y: A4.h - 76,
    size: 14,
    font: bold,
    color: ink,
  });
  drawWrappedText(
    p2,
    "Pemodelan elemen hingga dilakukan menggunakan analisis nonlinier statis dengan tiga variasi mutu beton yaitu fc 30 MPa, 35 MPa, dan 40 MPa.",
    {
      x: 64,
      y: A4.h - 122,
      maxWidth: 468,
      size: 11,
      lineHeight: 18,
      font,
      color: ink,
    },
  );
  drawWrappedText(
    p2,
    "Validasi model numerik dibandingkan terhadap kurva beban-perpindahan dari benda uji laboratorium terdahulu dengan toleransi selisih puncak dibawah 10 persen.",
    {
      x: 64,
      y: A4.h - 216,
      maxWidth: 468,
      size: 11,
      lineHeight: 18,
      font,
      color: ink,
    },
  );

  const p2Annots = [
    addTextAnnot(
      [496, A4.h - 134, 520, A4.h - 110],
      "Lampirkan tabel properti material (modulus elastisitas, rasio Poisson, dan kurva tegangan-regangan).",
      "D:20261215104200+07'00'",
    ),
    addHighlightAnnot(
      [64, A4.h - 238, 456, A4.h - 218],
      "Sertakan nilai galat RMSE selain selisih beban puncak agar validasi lebih kuat.",
      "D:20261215104800+07'00'",
    ),
  ];
  p2.node.set(PDFName.of("Annots"), doc.context.obj(p2Annots));

  return doc.save();
}

async function buildDarkSlide(): Promise<Uint8Array> {
  const { doc, font, bold } = await createDocWithFonts();
  const bg = rgb(0.08, 0.1, 0.16);
  const cardBg = rgb(0.13, 0.16, 0.24);
  const amber = rgb(0.96, 0.68, 0.18);
  const white = rgb(0.95, 0.96, 0.98);
  const soft = rgb(0.72, 0.78, 0.88);

  const slides: ReadonlyArray<{
    heading: string;
    kicker: string;
    points: string[];
  }> = [
    {
      kicker: "ARSITEKTUR SISTEM TERDISTRIBUSI",
      heading: "Replikasi Data & Konsistensi Eventual",
      points: [
        "Replikasi multi-zona menjaga ketersediaan layanan saat terjadi kegagalan node.",
        "Quorum baca/tulis (R + W > N) menyeimbangkan latensi dan konsistensi data.",
        "Gunakan idempotency key agar pengiriman ulang transaksi tetap aman.",
      ],
    },
    {
      kicker: "OBSERVABILITAS PRODUKSI",
      heading: "Tiga Pilar Monitoring: Metrics, Logs, Traces",
      points: [
        "Metrics memantau latensi p95, throughput permintaan, dan tingkat galat secara agregat.",
        "Structured logs membantu penelusuran konteks permintaan tanpa parsing manual.",
        "Distributed tracing memetakan bottleneck lintas layanan mikro secara end-to-end.",
      ],
    },
    {
      kicker: "OPTIMASI KINERJA",
      heading: "Strategi Caching Berlapis & Invalidation",
      points: [
        "Cache-aside cocok untuk beban baca tinggi dengan toleransi stale singkat.",
        "Tetapkan TTL terukur plus jitter agar tidak terjadi cache stampede serentak.",
        "Pantau rasio cache hit dan ukuran memori secara berkala.",
      ],
    },
  ];

  slides.forEach((slide, idx) => {
    const page = doc.addPage([SLIDE_16_9.w, SLIDE_16_9.h]);
    page.drawRectangle({
      x: 0,
      y: 0,
      width: SLIDE_16_9.w,
      height: SLIDE_16_9.h,
      color: bg,
    });
    page.drawRectangle({
      x: 56,
      y: SLIDE_16_9.h - 76,
      width: 72,
      height: 4,
      color: amber,
    });

    page.drawText(slide.kicker, {
      x: 56,
      y: SLIDE_16_9.h - 102,
      size: 12,
      font: bold,
      color: amber,
    });
    page.drawText(slide.heading, {
      x: 56,
      y: SLIDE_16_9.h - 144,
      size: 28,
      font: bold,
      color: white,
    });

    page.drawRectangle({
      x: 56,
      y: 96,
      width: SLIDE_16_9.w - 112,
      height: 268,
      color: cardBg,
      borderColor: rgb(0.24, 0.29, 0.4),
      borderWidth: 1,
    });

    let py = 324;
    for (const point of slide.points) {
      page.drawRectangle({
        x: 84,
        y: py + 4,
        width: 8,
        height: 8,
        color: amber,
      });
      py = drawWrappedText(page, point, {
        x: 106,
        y: py,
        maxWidth: SLIDE_16_9.w - 196,
        size: 16,
        lineHeight: 24,
        font,
        color: white,
      });
      py -= 20;
    }

    page.drawText(
      `Mode Slide Gelap  |  Halaman ${idx + 1} dari ${slides.length}`,
      {
        x: 56,
        y: 40,
        size: 11,
        font,
        color: soft,
      },
    );
  });

  return doc.save();
}

async function buildTwoColumnJournal(): Promise<Uint8Array> {
  const { doc, font, bold } = await createDocWithFonts();
  const ink = rgb(0.1, 0.12, 0.16);
  const muted = rgb(0.36, 0.4, 0.46);
  const leftX = 48;
  const rightX = 310;
  const colW = 236;

  const p1 = doc.addPage([A4.w, A4.h]);
  p1.drawText(
    "Edge-Based Crack Detection on Precast Concrete Panels Using Lightweight CNN",
    {
      x: 48,
      y: A4.h - 60,
      size: 13.5,
      font: bold,
      color: ink,
    },
  );
  p1.drawText(
    "A. Wijaya, R. Kusuma, and D. Prasetyo - Department of Civil Engineering",
    {
      x: 48,
      y: A4.h - 80,
      size: 9.5,
      font,
      color: muted,
    },
  );
  p1.drawText("DOI: 10.1109/JSEN.2025.004218   |   ISBN: 978-602-1234-56-7", {
    x: 48,
    y: A4.h - 96,
    size: 9,
    font: bold,
    color: rgb(0.12, 0.32, 0.56),
  });
  p1.drawLine({
    start: { x: 48, y: A4.h - 108 },
    end: { x: A4.w - 48, y: A4.h - 108 },
    thickness: 0.8,
    color: rgb(0.72, 0.76, 0.82),
  });

  let ly = A4.h - 134;
  p1.drawText("Abstract", {
    x: leftX,
    y: ly,
    size: 11,
    font: bold,
    color: ink,
  });
  ly -= 16;
  ly = drawWrappedText(
    p1,
    "Visual inspection of precast concrete wall panels is time-consuming and prone to operator subjectivity. This paper presents a quantized convolutional network capable of detecting surface hairline cracks in real time on low-power edge cameras with 94.8 percent accuracy.",
    {
      x: leftX,
      y: ly,
      maxWidth: colW,
      size: 9.5,
      lineHeight: 14,
      font,
      color: ink,
    },
  );
  ly -= 16;
  p1.drawText("1. Introduction", {
    x: leftX,
    y: ly,
    size: 11,
    font: bold,
    color: ink,
  });
  ly -= 16;
  ly = drawWrappedText(
    p1,
    "Precast concrete elements require strict quality control prior to site erection. Hairline cracks wider than 0.20 mm can accelerate steel reinforcement corrosion and reduce long-term durability.",
    {
      x: leftX,
      y: ly,
      maxWidth: colW,
      size: 9.5,
      lineHeight: 14,
      font,
      color: ink,
    },
  );
  ly -= 10;
  drawWrappedText(
    p1,
    "Recent deep learning detectors achieve high precision but demand heavy GPU hardware. We design a compact two-stage pipeline tailored for factory floor inspection.",
    {
      x: leftX,
      y: ly,
      maxWidth: colW,
      size: 9.5,
      lineHeight: 14,
      font,
      color: ink,
    },
  );

  let ry = A4.h - 134;
  p1.drawText("2. Methodology", {
    x: rightX,
    y: ry,
    size: 11,
    font: bold,
    color: ink,
  });
  ry -= 16;
  ry = drawWrappedText(
    p1,
    "A dataset of 4,200 annotated concrete surface patches was collected under varied factory lighting. Images were normalized using CLAHE contrast enhancement before training.",
    {
      x: rightX,
      y: ry,
      maxWidth: colW,
      size: 9.5,
      lineHeight: 14,
      font,
      color: ink,
    },
  );
  ry -= 10;
  ry = drawWrappedText(
    p1,
    "Our architecture combines depthwise separable convolutions with a multi-scale attention head, reducing parameter count to 1.4 million while preserving thin-edge localization.",
    {
      x: rightX,
      y: ry,
      maxWidth: colW,
      size: 9.5,
      lineHeight: 14,
      font,
      color: ink,
    },
  );
  ry -= 16;
  p1.drawText("3. Results", {
    x: rightX,
    y: ry,
    size: 11,
    font: bold,
    color: ink,
  });
  ry -= 16;
  drawWrappedText(
    p1,
    "Evaluation on a held-out set of 840 precast panels demonstrates consistent gains in both F1-score and inference latency compared against baseline vision models. Detailed metrics are reported in Table 1 on page 2.",
    {
      x: rightX,
      y: ry,
      maxWidth: colW,
      size: 9.5,
      lineHeight: 14,
      font,
      color: ink,
    },
  );

  const p2 = doc.addPage([A4.w, A4.h]);
  p2.drawText("Table 1. Experimental Performance Comparison", {
    x: leftX,
    y: A4.h - 66,
    size: 10,
    font: bold,
    color: ink,
  });

  const tableRows: ReadonlyArray<readonly [string, string, string, string]> = [
    ["Model", "Acc (%)", "Lat (ms)", "F1"],
    ["ResNet-50", "93.1", "48.2", "0.91"],
    ["MobileNetV3", "91.4", "19.5", "0.89"],
    ["CrackNet-S", "93.8", "14.1", "0.93"],
    ["Proposed-Q8", "94.8", "11.4", "0.95"],
  ];

  const colOffsets = [0, 86, 134, 190] as const;
  let ty = A4.h - 86;
  tableRows.forEach((row, rIdx) => {
    if (rIdx === 0) {
      p2.drawRectangle({
        x: leftX,
        y: ty - 4,
        width: colW,
        height: 16,
        color: rgb(0.92, 0.94, 0.97),
      });
    }
    row.forEach((cell, cIdx) => {
      const offset = colOffsets[cIdx] ?? 0;
      p2.drawText(cell, {
        x: leftX + offset + 4,
        y: ty,
        size: 8.5,
        font: rIdx === 0 ? bold : font,
        color: ink,
      });
    });
    p2.drawLine({
      start: { x: leftX, y: ty - 4 },
      end: { x: leftX + colW, y: ty - 4 },
      thickness: 0.4,
      color: rgb(0.75, 0.78, 0.82),
    });
    ty -= 18;
  });

  let l2y = ty - 18;
  p2.drawText("4. Conclusion", {
    x: leftX,
    y: l2y,
    size: 11,
    font: bold,
    color: ink,
  });
  l2y -= 16;
  drawWrappedText(
    p2,
    "The proposed lightweight CNN achieves 94.8 percent crack detection accuracy at 11.4 ms per frame, enabling automated precast panel inspection directly on production lines without cloud dependency.",
    {
      x: leftX,
      y: l2y,
      maxWidth: colW,
      size: 9.5,
      lineHeight: 14,
      font,
      color: ink,
    },
  );

  let r2y = A4.h - 66;
  p2.drawText("References", {
    x: rightX,
    y: r2y,
    size: 11,
    font: bold,
    color: ink,
  });
  r2y -= 18;
  const citations = [
    "[1] Y. Cha, W. Choi, and O. Buyukozturk, Deep learning-based crack damage detection using convolutional neural networks, Comput.-Aided Civ. Infrastruct. Eng., 2017.",
    "[2] A. Howard et al., Searching for MobileNetV3, Proc. IEEE/CVF ICCV, pp. 1314-1324, 2019.",
    "[3] K. S. Elliott, Precast Concrete Structures, 2nd ed., CRC Press, 2017.",
    "[4] B. Santoso and D. Putra, Automated surface quality grading of precast wall elements, J. Civil Eng. Tech., vol. 14, pp. 42-51, 2024.",
  ];
  for (const cite of citations) {
    r2y = drawWrappedText(p2, cite, {
      x: rightX,
      y: r2y,
      maxWidth: colW,
      size: 8.8,
      lineHeight: 13,
      font,
      color: ink,
    });
    r2y -= 10;
  }

  return doc.save();
}

async function buildBookletBrochure(): Promise<Uint8Array> {
  const { doc, font, bold } = await createDocWithFonts();
  const titles = [
    "Sampul Depan",
    "Profil Singkat",
    "Keunggulan Produk",
    "Spesifikasi Teknis",
    "Alur Pemasangan",
    "Portofolio Proyek",
    "Pertanyaan Umum",
    "Sampul Belakang",
  ];
  const palette = [
    rgb(0.14, 0.34, 0.58),
    rgb(0.15, 0.45, 0.42),
    rgb(0.42, 0.25, 0.56),
    rgb(0.62, 0.34, 0.14),
    rgb(0.18, 0.4, 0.32),
    rgb(0.22, 0.3, 0.52),
    rgb(0.55, 0.22, 0.32),
    rgb(0.18, 0.22, 0.28),
  ];

  titles.forEach((label, idx) => {
    const pageNum = idx + 1;
    const bannerColor = palette[idx] ?? rgb(0.14, 0.34, 0.58);
    const page = doc.addPage([A5.w, A5.h]);

    page.drawRectangle({
      x: 0,
      y: A5.h - 92,
      width: A5.w,
      height: 92,
      color: bannerColor,
    });
    page.drawText(`BROSUR BOOKLET - HALAMAN ${pageNum}`, {
      x: 28,
      y: A5.h - 42,
      size: 11,
      font: bold,
      color: rgb(0.9, 0.94, 1),
    });
    page.drawText(label, {
      x: 28,
      y: A5.h - 70,
      size: 19,
      font: bold,
      color: rgb(1, 1, 1),
    });

    page.drawRectangle({
      x: 118,
      y: 230,
      width: 184,
      height: 184,
      color: rgb(0.96, 0.97, 0.99),
      borderColor: bannerColor,
      borderWidth: 2,
    });
    const numStr = String(pageNum);
    const numW = bold.widthOfTextAtSize(numStr, 96);
    page.drawText(numStr, {
      x: (A5.w - numW) / 2,
      y: 288,
      size: 96,
      font: bold,
      color: bannerColor,
    });

    drawWrappedText(
      page,
      `Halaman ${pageNum} dari 8 untuk pengujian susunan cetak lipat tengah (saddle-stitch booklet imposition).`,
      {
        x: 36,
        y: 164,
        maxWidth: A5.w - 72,
        size: 11,
        lineHeight: 17,
        font,
        color: rgb(0.2, 0.24, 0.3),
      },
    );
  });

  return doc.save();
}

async function buildBleedPoster(): Promise<Uint8Array> {
  const { doc, font, bold } = await createDocWithFonts();
  const page = doc.addPage([A5.w, A5.h]);

  page.drawRectangle({
    x: 0,
    y: 0,
    width: A5.w,
    height: A5.h,
    color: rgb(0.09, 0.22, 0.38),
  });
  page.drawRectangle({
    x: 0,
    y: A5.h - 140,
    width: A5.w,
    height: 140,
    color: rgb(0.92, 0.42, 0.16),
  });
  page.drawRectangle({
    x: 0,
    y: 0,
    width: A5.w,
    height: 76,
    color: rgb(0.95, 0.72, 0.18),
  });
  page.drawCircle({
    x: A5.w,
    y: A5.h - 140,
    size: 84,
    color: rgb(0.14, 0.56, 0.54),
  });

  page.drawText("SEMINAR NASIONAL", {
    x: 32,
    y: A5.h - 58,
    size: 24,
    font: bold,
    color: rgb(1, 1, 1),
  });
  page.drawText("TEKNIK SIPIL & PRACETAK 2026", {
    x: 32,
    y: A5.h - 90,
    size: 16,
    font: bold,
    color: rgb(1, 0.96, 0.9),
  });
  page.drawText("POSTER FULL-BLEED A5", {
    x: 32,
    y: A5.h - 118,
    size: 10,
    font,
    color: rgb(1, 0.92, 0.85),
  });

  drawWrappedText(
    page,
    "Inovasi Desain Modular, Otomasi Pabrikasi Beton, dan Kendali Mutu Digital untuk Infrastruktur Berkelanjutan.",
    {
      x: 32,
      y: A5.h - 210,
      maxWidth: A5.w - 64,
      size: 14,
      lineHeight: 22,
      font,
      color: rgb(0.94, 0.96, 1),
    },
  );

  page.drawRectangle({
    x: 32,
    y: 132,
    width: A5.w - 64,
    height: 112,
    color: rgb(0.14, 0.3, 0.49),
    borderColor: rgb(0.95, 0.72, 0.18),
    borderWidth: 1.5,
  });
  page.drawText("Sabtu, 18 April 2026  |  08.30 - 16.00 WIB", {
    x: 48,
    y: 206,
    size: 12,
    font: bold,
    color: rgb(0.98, 0.82, 0.34),
  });
  page.drawText("Auditorium Utama Fakultas Teknik", {
    x: 48,
    y: 178,
    size: 11.5,
    font,
    color: rgb(1, 1, 1),
  });
  page.drawText("Pendaftaran: seminar.contoh.id", {
    x: 48,
    y: 152,
    size: 10.5,
    font,
    color: rgb(0.84, 0.9, 0.98),
  });

  page.drawText("GRATIS SERTIFIKAT & MODUL DIGITAL", {
    x: 78,
    y: 34,
    size: 12,
    font: bold,
    color: rgb(0.1, 0.14, 0.2),
  });

  return doc.save();
}

async function buildPrintDpiCheck(): Promise<Uint8Array> {
  const { doc, font, bold } = await createDocWithFonts();
  const page = doc.addPage([A4.w, A4.h]);
  const ink = rgb(0.12, 0.15, 0.2);

  // Small 64x48 PNG stretched to 480x360 pt so DPI analyzer flags < 150 DPI
  const pngBytes = createTestPatternPng(64, 48);
  const embeddedPng = await doc.embedPng(pngBytes);

  page.drawText("LEMBAR UJI RESOLUSI CETAK (DPI CHECK)", {
    x: 56,
    y: A4.h - 66,
    size: 16,
    font: bold,
    color: ink,
  });
  drawWrappedText(
    page,
    "Halaman ini menggabungkan teks vektor tajam dengan satu gambar raster beresolusi rendah (64 x 48 piksel) yang direntangkan besar agar pemeriksa DPI mendeteksi peringatan kualitas cetak di bawah 150 DPI.",
    {
      x: 56,
      y: A4.h - 96,
      maxWidth: A4.w - 112,
      size: 11,
      lineHeight: 17,
      font,
      color: rgb(0.28, 0.33, 0.4),
    },
  );

  const imgX = (A4.w - 480) / 2;
  const imgY = 250;
  page.drawImage(embeddedPng, {
    x: imgX,
    y: imgY,
    width: 480,
    height: 360,
  });
  page.drawRectangle({
    x: imgX,
    y: imgY,
    width: 480,
    height: 360,
    borderColor: rgb(0.75, 0.18, 0.18),
    borderWidth: 1.2,
  });

  page.drawText(
    "Gambar Raster 64 x 48 px direntangkan ke 480 x 360 pt (~10 DPI efektif)",
    {
      x: 56,
      y: 220,
      size: 10.5,
      font: bold,
      color: rgb(0.75, 0.18, 0.18),
    },
  );
  page.drawText(
    "Teks vektor di bawah ini tetap tajam saat dicetak pada mode grayscale maupun B&W.",
    {
      x: 56,
      y: 196,
      size: 10.5,
      font,
      color: ink,
    },
  );

  return doc.save();
}

async function buildFormSample(): Promise<Uint8Array> {
  const { doc, font, bold } = await createDocWithFonts();
  const page = doc.addPage([A4.w, A4.h]);
  const form = doc.getForm();
  const ink = rgb(0.12, 0.15, 0.2);

  page.drawText("FORMULIR PENDAFTARAN PRAKTIKUM LAB", {
    x: 56,
    y: A4.h - 72,
    size: 16,
    font: bold,
    color: ink,
  });
  page.drawText(
    "Isi kolom formulir interaktif di bawah ini, lalu simpan atau ratakan (flatten).",
    {
      x: 56,
      y: A4.h - 94,
      size: 10.5,
      font,
      color: rgb(0.35, 0.4, 0.46),
    },
  );

  const fields: ReadonlyArray<{
    name: string;
    label: string;
    y: number;
    placeholder: string;
  }> = [
    {
      name: "Nama Lengkap",
      label: "Nama Lengkap",
      y: A4.h - 168,
      placeholder: "Budi Santoso",
    },
    {
      name: "NIM / NIP",
      label: "NIM / NIP",
      y: A4.h - 238,
      placeholder: "2106123456",
    },
    {
      name: "Program Studi",
      label: "Program Studi",
      y: A4.h - 308,
      placeholder: "Teknik Sipil",
    },
  ];

  for (const spec of fields) {
    page.drawText(spec.label, {
      x: 56,
      y: spec.y + 34,
      size: 11,
      font: bold,
      color: ink,
    });
    const tf = form.createTextField(spec.name);
    tf.setText(spec.placeholder);
    tf.addToPage(page, {
      x: 56,
      y: spec.y,
      width: 420,
      height: 26,
      borderColor: rgb(0.35, 0.42, 0.55),
      borderWidth: 1,
    });
  }

  const checkboxes: ReadonlyArray<{
    name: string;
    label: string;
    y: number;
    checked: boolean;
  }> = [
    {
      name: "Setuju Syarat",
      label: "Setuju Syarat dan Tata Tertib Laboratorium",
      y: A4.h - 386,
      checked: true,
    },
    {
      name: "Lampirkan KTP",
      label: "Lampirkan KTP / Kartu Tanda Mahasiswa",
      y: A4.h - 422,
      checked: false,
    },
  ];

  for (const spec of checkboxes) {
    const cb = form.createCheckBox(spec.name);
    if (spec.checked) {
      cb.check();
    }
    cb.addToPage(page, {
      x: 56,
      y: spec.y,
      width: 18,
      height: 18,
      borderColor: rgb(0.35, 0.42, 0.55),
      borderWidth: 1,
    });
    page.drawText(spec.label, {
      x: 84,
      y: spec.y + 4,
      size: 11,
      font,
      color: ink,
    });
  }

  return doc.save();
}

async function buildRedactLetter(): Promise<Uint8Array> {
  const { doc, font, bold } = await createDocWithFonts();
  const page = doc.addPage([A4.w, A4.h]);
  const ink = rgb(0.11, 0.13, 0.17);

  page.drawText("PT NUSANTARA KONSTRUKSI MANDIRI", {
    x: 56,
    y: A4.h - 68,
    size: 15,
    font: bold,
    color: ink,
  });
  page.drawText(
    "Jl. Jend. Sudirman Kav. 45, Jakarta Selatan  |  Telp. (021) 555-0192",
    {
      x: 56,
      y: A4.h - 86,
      size: 9.5,
      font,
      color: rgb(0.38, 0.42, 0.48),
    },
  );
  page.drawLine({
    start: { x: 56, y: A4.h - 96 },
    end: { x: A4.w - 56, y: A4.h - 96 },
    thickness: 1.5,
    color: ink,
  });

  page.drawText("SURAT KETERANGAN KARYAWAN", {
    x: 186,
    y: A4.h - 134,
    size: 13.5,
    font: bold,
    color: ink,
  });
  page.drawText("Nomor: 042/HRD-NKM/XII/2026", {
    x: 214,
    y: A4.h - 152,
    size: 10,
    font,
    color: ink,
  });

  drawWrappedText(
    page,
    "Yang bertanda tangan di bawah ini menerangkan bahwa data karyawan berikut tercatat aktif di divisi rekayasa struktur:",
    {
      x: 56,
      y: A4.h - 194,
      maxWidth: A4.w - 112,
      size: 11,
      lineHeight: 18,
      font,
      color: ink,
    },
  );

  const lines = [
    "Nama Lengkap     : Budi Santoso",
    "NIK              : 3273011205980004",
    "Email Pribadi    : budi.santoso@contoh.id",
    "Nomor Telepon    : 0812-3456-7890",
    "No. Rekening     : 1234-5678-9012-3456 (Bank Nusantara)",
    "Jabatan          : Senior Structural Engineer",
  ];
  let y = A4.h - 252;
  for (const line of lines) {
    page.drawText(line, { x: 72, y, size: 11, font, color: ink });
    y -= 24;
  }

  drawWrappedText(
    page,
    "Dokumen contoh ini memuat data pribadi fiktif untuk menguji fitur deteksi otomatis dan redaksi permanen sebelum dokumen dibagikan ke pihak eksternal.",
    {
      x: 56,
      y: y - 16,
      maxWidth: A4.w - 112,
      size: 11,
      lineHeight: 18,
      font,
      color: ink,
    },
  );

  page.drawText("Jakarta, 18 Desember 2026", {
    x: 380,
    y: 210,
    size: 10.5,
    font,
    color: ink,
  });
  page.drawText("Kepala Bagian SDM", {
    x: 380,
    y: 192,
    size: 10.5,
    font: bold,
    color: ink,
  });
  page.drawText("Rina Kartika", {
    x: 380,
    y: 126,
    size: 10.5,
    font: bold,
    color: ink,
  });

  return doc.save();
}

const SAMPLE_GENERATORS: Record<SamplePdfId, () => Promise<Uint8Array>> = {
  "takeoff-denah": buildTakeoffDenah,
  "skripsi-draft": buildSkripsiDraft,
  "handout-slides": buildHandoutSlides,
  "book-spread": buildBookSpread,
  "flashcard-article": buildFlashcardArticle,
  "advisor-annotated": buildAdvisorAnnotated,
  "dark-slide": buildDarkSlide,
  "two-column-journal": buildTwoColumnJournal,
  "booklet-brochure": buildBookletBrochure,
  "bleed-poster": buildBleedPoster,
  "print-dpi-check": buildPrintDpiCheck,
  "form-sample": buildFormSample,
  "redact-letter": buildRedactLetter,
};

export async function generateSamplePdfBytes(
  id: SamplePdfId,
): Promise<Uint8Array> {
  return SAMPLE_GENERATORS[id]();
}

export async function generateSamplePdfFile(id: SamplePdfId): Promise<File> {
  const bytes = await generateSamplePdfBytes(id);
  return bytesToPdfFile(bytes, SAMPLE_PDF_CATALOG[id].filename);
}

async function buildCompareFloorPlan(rev: "A" | "B"): Promise<Uint8Array> {
  const { doc, font, bold } = await createDocWithFonts();
  const page = doc.addPage([A4_LANDSCAPE.w, A4_LANDSCAPE.h]);
  const ink = rgb(0.12, 0.15, 0.2);

  page.drawRectangle({
    x: 28,
    y: 28,
    width: A4_LANDSCAPE.w - 56,
    height: A4_LANDSCAPE.h - 56,
    borderColor: ink,
    borderWidth: 1.5,
  });

  page.drawText(`DENAH LANTAI 1 - REVISI ${rev}`, {
    x: 48,
    y: A4_LANDSCAPE.h - 62,
    size: 16,
    font: bold,
    color: ink,
  });

  const rx = 110;
  const ry = 160;
  const rw = 520;
  const rh = 310;
  page.drawRectangle({
    x: rx,
    y: ry,
    width: rw,
    height: rh,
    borderColor: ink,
    borderWidth: 2,
  });

  page.drawLine({
    start: { x: rx + 260, y: ry },
    end: { x: rx + 260, y: ry + rh },
    thickness: 1.5,
    color: ink,
  });

  const doorX = rev === "A" ? rx + 80 : rx + 165;
  page.drawRectangle({
    x: doorX,
    y: ry - 4,
    width: 56,
    height: 8,
    color: rgb(1, 1, 1),
  });
  page.drawLine({
    start: { x: doorX, y: ry },
    end: { x: doorX, y: ry + 52 },
    thickness: 1.8,
    color: rgb(0.15, 0.42, 0.72),
  });
  page.drawText("PINTU D1", {
    x: doorX + 4,
    y: ry + 20,
    size: 9,
    font: bold,
    color: rgb(0.15, 0.42, 0.72),
  });

  for (const [bx, label] of [
    [rx + 120, "B-01"],
    [rx + 260, "B-02"],
    [rx + 400, "B-03"],
  ] as const) {
    page.drawLine({
      start: { x: bx, y: ry + 12 },
      end: { x: bx, y: ry + rh - 12 },
      thickness: 1.2,
      color: rgb(0.4, 0.46, 0.54),
      dashArray: [5, 3],
    });
    page.drawText(label, {
      x: bx + 4,
      y: ry + rh - 28,
      size: 9,
      font,
      color: ink,
    });
  }

  if (rev === "B") {
    page.drawLine({
      start: { x: rx + 260, y: ry + 155 },
      end: { x: rx + rw, y: ry + 155 },
      thickness: 3,
      color: rgb(0.8, 0.16, 0.16),
    });
    page.drawText("BALOK BARU B-04 (300x500)", {
      x: rx + 300,
      y: ry + 164,
      size: 10,
      font: bold,
      color: rgb(0.8, 0.16, 0.16),
    });
  }

  const dimText = rev === "A" ? "BENTANG: 6.00 m" : "BENTANG: 6.50 m";
  page.drawLine({
    start: { x: rx, y: ry + rh + 24 },
    end: { x: rx + rw, y: ry + rh + 24 },
    thickness: 1,
    color: ink,
  });
  page.drawText(dimText, {
    x: rx + rw / 2 - 46,
    y: ry + rh + 32,
    size: 11,
    font: bold,
    color: rev === "B" ? rgb(0.8, 0.16, 0.16) : ink,
  });

  page.drawRectangle({
    x: A4_LANDSCAPE.w - 250,
    y: 44,
    width: 206,
    height: 76,
    borderColor: ink,
    borderWidth: 1,
    color: rgb(0.97, 0.98, 0.99),
  });
  page.drawText("NO. GAMBAR: AR-101", {
    x: A4_LANDSCAPE.w - 238,
    y: 96,
    size: 9.5,
    font: bold,
    color: ink,
  });
  page.drawText(`REVISI: REV ${rev}`, {
    x: A4_LANDSCAPE.w - 238,
    y: 78,
    size: 9.5,
    font: bold,
    color: rev === "B" ? rgb(0.8, 0.16, 0.16) : ink,
  });
  page.drawText(
    rev === "A" ? "Status: Terbit Awal" : "Status: Tambah B-04 & Geser D1",
    {
      x: A4_LANDSCAPE.w - 238,
      y: 58,
      size: 8.5,
      font,
      color: rgb(0.35, 0.4, 0.48),
    },
  );

  return doc.save();
}

export async function generateSampleComparePair(): Promise<[File, File]> {
  const [revABytes, revBBytes] = await Promise.all([
    buildCompareFloorPlan("A"),
    buildCompareFloorPlan("B"),
  ]);
  return [
    bytesToPdfFile(revABytes, "denah-lantai-1-rev-a.pdf"),
    bytesToPdfFile(revBBytes, "denah-lantai-1-rev-b.pdf"),
  ];
}

export async function generateSampleRevisionSet(): Promise<File[]> {
  const revisions: ReadonlyArray<{
    rev: string;
    note: string;
    filename: string;
  }> = [
    {
      rev: "A",
      note: "Terbit untuk Persetujuan",
      filename: "STR-PC-101-Rev-A.pdf",
    },
    {
      rev: "B",
      note: "Revisi Tebal Panel 200 mm",
      filename: "STR-PC-101-Rev-B.pdf",
    },
    {
      rev: "C",
      note: "Disetujui untuk Pelaksanaan (IFC)",
      filename: "STR-PC-101-Rev-C.pdf",
    },
  ];

  const files: File[] = [];
  for (const item of revisions) {
    const { doc, font, bold } = await createDocWithFonts();
    const page = doc.addPage([A4_LANDSCAPE.w, A4_LANDSCAPE.h]);
    const ink = rgb(0.12, 0.15, 0.2);

    page.drawRectangle({
      x: 24,
      y: 24,
      width: A4_LANDSCAPE.w - 48,
      height: A4_LANDSCAPE.h - 48,
      borderColor: ink,
      borderWidth: 1.4,
    });
    page.drawText(`SHOP DRAWING PANEL DINDING - REV ${item.rev}`, {
      x: 48,
      y: A4_LANDSCAPE.h - 66,
      size: 16,
      font: bold,
      color: ink,
    });
    page.drawRectangle({
      x: 80,
      y: 220,
      width: 360,
      height: 240,
      color: rgb(0.94, 0.96, 0.99),
      borderColor: rgb(0.2, 0.35, 0.56),
      borderWidth: 1.4,
    });
    page.drawText(`PANEL W-101 (Revisi ${item.rev})`, {
      x: 170,
      y: 340,
      size: 14,
      font: bold,
      color: rgb(0.2, 0.35, 0.56),
    });

    // Placed inside the default bottom-right title-block preset (nx:0.55..1, ny:0.72..1 top-down)
    const tbX = Math.round(A4_LANDSCAPE.w * 0.58);
    const tbY = 34;
    const tbW = A4_LANDSCAPE.w - tbX - 34;
    const tbH = 122;
    page.drawRectangle({
      x: tbX,
      y: tbY,
      width: tbW,
      height: tbH,
      color: rgb(0.98, 0.99, 1),
      borderColor: ink,
      borderWidth: 1.2,
    });
    page.drawText("NO. GAMBAR: STR-PC-101", {
      x: tbX + 12,
      y: tbY + 96,
      size: 10.5,
      font: bold,
      color: ink,
    });
    page.drawText(`REV: ${item.rev}`, {
      x: tbX + 12,
      y: tbY + 76,
      size: 10.5,
      font: bold,
      color: rgb(0.14, 0.34, 0.6),
    });
    page.drawText("PIECE MARK: W-101", {
      x: tbX + 12,
      y: tbY + 56,
      size: 10,
      font,
      color: ink,
    });
    page.drawText("JUDUL: Dinding Pracetak Lantai 1", {
      x: tbX + 12,
      y: tbY + 36,
      size: 9.5,
      font,
      color: ink,
    });
    page.drawText(`Catatan: ${item.note}`, {
      x: tbX + 12,
      y: tbY + 16,
      size: 8.5,
      font,
      color: rgb(0.36, 0.4, 0.46),
    });

    files.push(bytesToPdfFile(await doc.save(), item.filename));
  }

  return files;
}

export async function generateSampleAuditSet(): Promise<File[]> {
  const cleanCtx = await createDocWithFonts();
  cleanCtx.doc.setAuthor("");
  cleanCtx.doc.setCreator("");
  cleanCtx.doc.setProducer("");
  const cleanPage = cleanCtx.doc.addPage([A4.w, A4.h]);
  cleanPage.drawText("DOKUMEN PENAWARAN TEKNIS - BERSIH & SIAP UNGGAH", {
    x: 54,
    y: A4.h - 72,
    size: 13.5,
    font: cleanCtx.bold,
    color: rgb(0.1, 0.14, 0.2),
  });
  drawWrappedText(
    cleanPage,
    "Dokumen ini memiliki lapisan teks digital yang dapat dicari, ukuran ringkas di bawah batas LPSE, tidak terkunci kata sandi, serta bersih dari metadata identitas penulis maupun pembuat dokumen.",
    {
      x: 54,
      y: A4.h - 112,
      maxWidth: A4.w - 108,
      size: 11,
      lineHeight: 18,
      font: cleanCtx.font,
      color: rgb(0.15, 0.18, 0.22),
    },
  );
  const cleanFile = bytesToPdfFile(
    await cleanCtx.doc.save(),
    "01-dokumen-penawaran-bersih.pdf",
  );

  const scanDoc = await PDFDocument.create();
  scanDoc.setAuthor("");
  scanDoc.setCreator("");
  scanDoc.setProducer("");
  const scanPage = scanDoc.addPage([A4.w, A4.h]);
  const scanPng = await scanDoc.embedPng(createTestPatternPng(48, 36));
  scanPage.drawImage(scanPng, { x: 80, y: 300, width: 435, height: 320 });
  const scanFile = bytesToPdfFile(
    await scanDoc.save(),
    "02-lampiran-scan-tanpa-ocr.pdf",
  );

  const dirtyCtx = await createDocWithFonts();
  dirtyCtx.doc.setAuthor("Budi Santoso - Laptop Pribadi");
  dirtyCtx.doc.setCreator("Microsoft Word 2019 (Draft Internal)");
  const dirtyPage = dirtyCtx.doc.addPage([A4.w, A4.h]);
  dirtyPage.drawText("METODE PELAKSANAAN - METADATA BELUM DIBERSIHKAN", {
    x: 54,
    y: A4.h - 72,
    size: 13.5,
    font: dirtyCtx.bold,
    color: rgb(0.1, 0.14, 0.2),
  });
  drawWrappedText(
    dirtyPage,
    "Dokumen ini sudah memiliki teks digital lengkap, namun masih menyimpan metadata Author dan Creator internal sehingga alat audit akan menandainya untuk pembersihan metadata.",
    {
      x: 54,
      y: A4.h - 112,
      maxWidth: A4.w - 108,
      size: 11,
      lineHeight: 18,
      font: dirtyCtx.font,
      color: rgb(0.15, 0.18, 0.22),
    },
  );
  const dirtyFile = bytesToPdfFile(
    await dirtyCtx.doc.save(),
    "03-metode-metadata-kotor.pdf",
  );

  return [cleanFile, scanFile, dirtyFile];
}

export async function generateSampleContactSheetSet(): Promise<File[]> {
  const cards: ReadonlyArray<{
    filename: string;
    code: string;
    title: string;
    subtitle: string;
    bg: readonly [number, number, number];
    accent: readonly [number, number, number];
  }> = [
    {
      filename: "kartu-01-poster.pdf",
      code: "01",
      title: "Poster Kampanye",
      subtitle: "Palet Samudra",
      bg: [0.1, 0.28, 0.48],
      accent: [0.95, 0.72, 0.18],
    },
    {
      filename: "kartu-02-brosur.pdf",
      code: "02",
      title: "Brosur Produk",
      subtitle: "Palet Zamrud",
      bg: [0.1, 0.42, 0.36],
      accent: [0.92, 0.86, 0.45],
    },
    {
      filename: "kartu-03-katalog.pdf",
      code: "03",
      title: "Katalog Musim",
      subtitle: "Palet Terakota",
      bg: [0.64, 0.24, 0.18],
      accent: [0.98, 0.82, 0.56],
    },
    {
      filename: "kartu-04-undangan.pdf",
      code: "04",
      title: "Undangan Pameran",
      subtitle: "Palet Lembayung",
      bg: [0.32, 0.18, 0.46],
      accent: [0.82, 0.74, 0.98],
    },
  ];

  const files: File[] = [];
  for (const card of cards) {
    const { doc, font, bold } = await createDocWithFonts();
    const page = doc.addPage([A5.w, A5.h]);
    const bgColor = rgb(card.bg[0], card.bg[1], card.bg[2]);
    const accentColor = rgb(card.accent[0], card.accent[1], card.accent[2]);

    page.drawRectangle({
      x: 0,
      y: 0,
      width: A5.w,
      height: A5.h,
      color: bgColor,
    });
    page.drawCircle({
      x: A5.w - 60,
      y: A5.h - 70,
      size: 110,
      color: accentColor,
    });
    page.drawRectangle({
      x: 32,
      y: 44,
      width: A5.w - 64,
      height: 196,
      color: rgb(1, 1, 1),
    });

    page.drawText(`DESAIN ${card.code}`, {
      x: 36,
      y: A5.h - 72,
      size: 14,
      font: bold,
      color: accentColor,
    });
    page.drawText(card.code, {
      x: 36,
      y: A5.h - 172,
      size: 88,
      font: bold,
      color: rgb(1, 1, 1),
    });

    page.drawText(card.title, {
      x: 52,
      y: 184,
      size: 20,
      font: bold,
      color: bgColor,
    });
    page.drawText(card.subtitle, {
      x: 52,
      y: 156,
      size: 12,
      font,
      color: rgb(0.35, 0.4, 0.48),
    });
    page.drawText("Kartu contoh A5 untuk contact sheet / moodboard PDF.", {
      x: 52,
      y: 84,
      size: 10.5,
      font,
      color: rgb(0.25, 0.3, 0.36),
    });

    files.push(bytesToPdfFile(await doc.save(), card.filename));
  }

  return files;
}
