import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  rgb,
  StandardFonts,
} from "pdf-lib";
import { z } from "zod";

export const BAST_TYPES = ["pemeriksaan", "pho", "fho", "opname"] as const;
export type BastType = (typeof BAST_TYPES)[number];

export const BAST_TYPE_META: Record<
  BastType,
  { label: string; title: string; suffix: string }
> = {
  pemeriksaan: {
    label: "BA Pemeriksaan Pekerjaan",
    title: "BERITA ACARA PEMERIKSAAN PEKERJAAN",
    suffix: "bast-pemeriksaan",
  },
  pho: {
    label: "BAST I / PHO (Provisional Hand Over)",
    title: "BERITA ACARA SERAH TERIMA PERTAMA PEKERJAAN (PHO)",
    suffix: "bast-pho",
  },
  fho: {
    label: "BAST II / FHO (Final Hand Over)",
    title: "BERITA ACARA SERAH TERIMA KEDUA PEKERJAAN (FHO)",
    suffix: "bast-fho",
  },
  opname: {
    label: "BA Opname / Pembayaran Termin",
    title: "BERITA ACARA OPNAME PEKERJAAN DAN PEMBAYARAN TERMIN",
    suffix: "bast-opname",
  },
};

const requiredText = (label: string) =>
  z.string().trim().min(1, `${label} wajib diisi.`);

const tanggalField = (label: string) =>
  z.string().refine((v) => parseIsoDate(v) !== null, `${label} tidak valid.`);

export const bastSchema = z.object({
  type: z.enum(BAST_TYPES),
  nomor: requiredText("Nomor BA"),
  tanggal: tanggalField("Tanggal"),
  lokasi: requiredText("Lokasi"),
  namaProyek: requiredText("Nama proyek"),
  paket: requiredText("Paket pekerjaan"),
  nomorKontrak: requiredText("Nomor kontrak"),
  tanggalKontrak: tanggalField("Tanggal kontrak"),
  nilaiKontrak: z
    .number("Nilai kontrak harus berupa angka.")
    .int("Nilai kontrak harus bilangan bulat.")
    .min(0, "Nilai kontrak tidak boleh negatif.")
    .max(999_999_999_999, "Nilai kontrak terlalu besar."),
  progres: z
    .number("Progres harus berupa angka.")
    .min(0, "Progres minimal 0%.")
    .max(100, "Progres maksimal 100%."),
  masaPemeliharaan: z
    .number("Masa pemeliharaan harus berupa angka.")
    .int("Masa pemeliharaan harus bilangan bulat.")
    .min(0, "Masa pemeliharaan minimal 0 bulan.")
    .max(120, "Masa pemeliharaan maksimal 120 bulan."),
  pihak1Nama: requiredText("Nama Pihak Pertama"),
  pihak1Jabatan: requiredText("Jabatan Pihak Pertama"),
  pihak1Instansi: requiredText("Instansi Pihak Pertama"),
  pihak2Nama: requiredText("Nama Pihak Kedua"),
  pihak2Jabatan: requiredText("Jabatan Pihak Kedua"),
  pihak2Perusahaan: requiredText("Perusahaan Pihak Kedua"),
  pengawasNama: z.string(),
  pengawasPerusahaan: z.string(),
  lampiran: z.array(z.string()),
  catatan: z.string(),
});

export type BastValues = z.infer<typeof bastSchema>;

export function defaultBastValues(today: string): BastValues {
  return {
    type: "pho",
    nomor: "",
    tanggal: today,
    lokasi: "",
    namaProyek: "",
    paket: "",
    nomorKontrak: "",
    tanggalKontrak: today,
    nilaiKontrak: 0,
    progres: 100,
    masaPemeliharaan: 6,
    pihak1Nama: "",
    pihak1Jabatan: "Pejabat Pembuat Komitmen (PPK)",
    pihak1Instansi: "",
    pihak2Nama: "",
    pihak2Jabatan: "Direktur",
    pihak2Perusahaan: "",
    pengawasNama: "",
    pengawasPerusahaan: "",
    lampiran: [],
    catatan: "",
  };
}

const SATUAN = [
  "nol",
  "satu",
  "dua",
  "tiga",
  "empat",
  "lima",
  "enam",
  "tujuh",
  "delapan",
  "sembilan",
  "sepuluh",
  "sebelas",
];

export function terbilang(n: number): string {
  if (!Number.isInteger(n) || n < 0) {
    throw new Error("terbilang hanya mendukung bilangan bulat non-negatif.");
  }
  if (n < 12) return SATUAN[n] as string;
  if (n < 20) return `${terbilang(n - 10)} belas`;
  if (n < 100) {
    const rest = n % 10;
    return `${terbilang(Math.floor(n / 10))} puluh${rest ? ` ${terbilang(rest)}` : ""}`;
  }
  if (n < 200) {
    const rest = n - 100;
    return `seratus${rest ? ` ${terbilang(rest)}` : ""}`;
  }
  if (n < 1000) {
    const rest = n % 100;
    return `${terbilang(Math.floor(n / 100))} ratus${rest ? ` ${terbilang(rest)}` : ""}`;
  }
  if (n < 2000) {
    const rest = n - 1000;
    return `seribu${rest ? ` ${terbilang(rest)}` : ""}`;
  }
  const scales: ReadonlyArray<[number, string]> = [
    [1_000_000_000_000, "triliun"],
    [1_000_000_000, "miliar"],
    [1_000_000, "juta"],
    [1000, "ribu"],
  ];
  for (const [size, name] of scales) {
    if (n >= size) {
      const rest = n % size;
      return `${terbilang(Math.floor(n / size))} ${name}${rest ? ` ${terbilang(rest)}` : ""}`;
    }
  }
  return String(n);
}

export const terbilangHari = terbilang;
export const terbilangTanggal = terbilang;
export const terbilangTahun = terbilang;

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

export interface TanggalParts {
  hari: string;
  tanggal: number;
  bulan: string;
  tahun: number;
}

export function parseIsoDate(iso: string): TanggalParts | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return {
    hari: HARI[d.getUTCDay()] as string,
    tanggal: day,
    bulan: BULAN[month - 1] as string,
    tahun: year,
  };
}

export function formatTanggalIndonesia(date: string | Date): string {
  const iso =
    typeof date === "string"
      ? date
      : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const p = parseIsoDate(iso);
  if (!p) return "";
  return `${p.hari}, ${p.tanggal} ${p.bulan} ${p.tahun}`;
}

function formatTanggalPanjang(iso: string): string {
  const p = parseIsoDate(iso);
  return p ? `${p.tanggal} ${p.bulan} ${p.tahun}` : "...";
}

export function formatRupiah(n: number): string {
  return `Rp ${n.toLocaleString("id-ID")},00`;
}

export interface BastParty {
  label: string;
  nama: string;
  jabatan: string;
  organisasi: string;
}

export interface BastModel {
  type: BastType;
  title: string;
  nomorLine: string;
  opening: string;
  parties: BastParty[];
  paragraphs: string[];
  clauses: string[];
  closing: string;
  lampiran: string[];
  catatan: string;
  pengawas: { nama: string; perusahaan: string } | null;
}

type Vars = Record<string, string>;

function fill(template: string, vars: Vars): string {
  return template.replace(/\{([A-Za-z0-9]+)\}/g, (_, key: string) => {
    const v = vars[key];
    return v === undefined ? "..." : v;
  });
}

const noBraces = (s: string) => s.replace(/[{}]/g, "").trim();

const OPENING =
  "Pada hari ini {hari} tanggal {tanggalTerbilang} bulan {bulan} tahun {tahunTerbilang} ({tanggalAngka}), bertempat di {lokasi}, yang bertanda tangan di bawah ini:";

const BODY: Record<BastType, { paragraphs: string[]; clauses: string[] }> = {
  pemeriksaan: {
    paragraphs: [
      "Para pihak telah melakukan pemeriksaan bersama atas pekerjaan {paket} pada proyek {namaProyek} berdasarkan Kontrak Nomor {nomorKontrak} tanggal {tanggalKontrak} dengan nilai kontrak {nilaiKontrak} ({nilaiTerbilang} rupiah).",
    ],
    clauses: [
      "Hasil pemeriksaan lapangan menunjukkan bahwa progres fisik pekerjaan mencapai {progres}% (persen) pada tanggal pemeriksaan.",
      "Pemeriksaan dilakukan terhadap mutu, volume, dan kesesuaian pekerjaan dengan dokumen kontrak, gambar kerja, dan spesifikasi teknis.",
      "Apabila terdapat pekerjaan yang belum sesuai, PIHAK KEDUA wajib memperbaikinya atas biaya sendiri dalam jangka waktu yang disepakati bersama.",
    ],
  },
  pho: {
    paragraphs: [
      "PIHAK PERTAMA dan PIHAK KEDUA telah melakukan serah terima pertama pekerjaan {paket} pada proyek {namaProyek} berdasarkan Kontrak Nomor {nomorKontrak} tanggal {tanggalKontrak} dengan nilai kontrak {nilaiKontrak} ({nilaiTerbilang} rupiah).",
    ],
    clauses: [
      "PIHAK KEDUA telah menyelesaikan pekerjaan dengan progres fisik {progres}% (persen) dan hasil pekerjaan telah diperiksa serta dinyatakan dapat diterima oleh PIHAK PERTAMA.",
      "Sejak tanggal berita acara ini, pekerjaan diserahterimakan dari PIHAK KEDUA kepada PIHAK PERTAMA untuk selanjutnya dimulai masa pemeliharaan.",
      "Masa pemeliharaan berlaku selama {masa} ({masaTerbilang}) bulan terhitung sejak tanggal berita acara ini. Selama masa pemeliharaan, PIHAK KEDUA wajib memperbaiki setiap cacat atau kerusakan pekerjaan atas biaya sendiri.",
      "Jaminan pemeliharaan dan penahanan retensi tetap berlaku sampai dengan serah terima kedua (FHO) dilaksanakan sesuai ketentuan kontrak.",
    ],
  },
  fho: {
    paragraphs: [
      "PIHAK PERTAMA dan PIHAK KEDUA telah melakukan serah terima kedua pekerjaan {paket} pada proyek {namaProyek} berdasarkan Kontrak Nomor {nomorKontrak} tanggal {tanggalKontrak} dengan nilai kontrak {nilaiKontrak} ({nilaiTerbilang} rupiah).",
    ],
    clauses: [
      "Masa pemeliharaan pekerjaan telah berakhir dan PIHAK KEDUA telah memperbaiki seluruh cacat atau kerusakan yang timbul selama masa pemeliharaan.",
      "Hasil pemeriksaan akhir menunjukkan progres fisik pekerjaan {progres}% (persen) dalam kondisi baik dan sesuai dengan dokumen kontrak.",
      "Dengan ditandatanganinya berita acara ini, seluruh tanggung jawab pekerjaan beralih kepada PIHAK PERTAMA, dan jaminan pemeliharaan serta retensi dikembalikan kepada PIHAK KEDUA sesuai ketentuan kontrak.",
    ],
  },
  opname: {
    paragraphs: [
      "Para pihak telah melakukan opname (pengukuran bersama) atas pekerjaan {paket} pada proyek {namaProyek} berdasarkan Kontrak Nomor {nomorKontrak} tanggal {tanggalKontrak} dengan nilai kontrak {nilaiKontrak} ({nilaiTerbilang} rupiah).",
    ],
    clauses: [
      "Hasil opname menunjukkan progres fisik pekerjaan yang telah diselesaikan mencapai {progres}% (persen) dari nilai kontrak.",
      "Berdasarkan hasil opname tersebut, PIHAK KEDUA berhak mengajukan pembayaran termin sesuai bobot pekerjaan yang telah diselesaikan dan ketentuan pembayaran dalam kontrak.",
      "Pembayaran termin dilakukan oleh PIHAK PERTAMA setelah dokumen penagihan dinyatakan lengkap dan benar.",
    ],
  },
};

const CLOSING =
  "Demikian berita acara ini dibuat dalam rangkap secukupnya dan ditandatangani oleh para pihak dalam keadaan sadar tanpa paksaan, serta mempunyai kekuatan hukum yang sama.";

export function buildBastDocument(values: BastValues): BastModel {
  const meta = BAST_TYPE_META[values.type];
  const t = parseIsoDate(values.tanggal);
  const masa = Math.max(0, Math.trunc(values.masaPemeliharaan));
  const nilai = Math.max(0, Math.trunc(values.nilaiKontrak));
  const vars: Vars = {
    hari: t ? t.hari : "...",
    tanggalTerbilang: t ? terbilangTanggal(t.tanggal) : "...",
    tanggalAngka: formatTanggalPanjang(values.tanggal),
    bulan: t ? t.bulan : "...",
    tahunTerbilang: t ? terbilangTahun(t.tahun) : "...",
    lokasi: noBraces(values.lokasi) || "...",
    namaProyek: noBraces(values.namaProyek) || "...",
    paket: noBraces(values.paket) || "...",
    nomorKontrak: noBraces(values.nomorKontrak) || "...",
    tanggalKontrak: formatTanggalPanjang(values.tanggalKontrak),
    nilaiKontrak: formatRupiah(nilai),
    nilaiTerbilang: terbilang(nilai),
    progres: String(values.progres).replace(".", ","),
    masa: String(masa),
    masaTerbilang: terbilang(masa),
  };

  const parties: BastParty[] = [
    {
      label: "PIHAK PERTAMA",
      nama: noBraces(values.pihak1Nama) || "...",
      jabatan: noBraces(values.pihak1Jabatan) || "...",
      organisasi: noBraces(values.pihak1Instansi) || "...",
    },
    {
      label: "PIHAK KEDUA",
      nama: noBraces(values.pihak2Nama) || "...",
      jabatan: noBraces(values.pihak2Jabatan) || "...",
      organisasi: noBraces(values.pihak2Perusahaan) || "...",
    },
  ];

  const pengawasNama = noBraces(values.pengawasNama);
  const pengawas = pengawasNama
    ? { nama: pengawasNama, perusahaan: noBraces(values.pengawasPerusahaan) }
    : null;

  const body = BODY[values.type];
  const clauses = body.clauses
    .filter((c) => values.type === "pho" || !c.includes("{masa}"))
    .map((c) => fill(c, vars));
  if (pengawas) {
    clauses.push(
      `Pekerjaan ini diawasi oleh ${pengawas.nama}${pengawas.perusahaan ? ` dari ${pengawas.perusahaan}` : ""} selaku Pengawas, yang turut mengetahui isi berita acara ini.`,
    );
  }

  return {
    type: values.type,
    title: meta.title,
    nomorLine: `Nomor: ${noBraces(values.nomor) || "..."}`,
    opening: fill(OPENING, vars),
    parties,
    paragraphs: body.paragraphs.map((p) => fill(p, vars)),
    clauses,
    closing: CLOSING,
    lampiran: values.lampiran.map(noBraces).filter(Boolean),
    catatan: noBraces(values.catatan),
    pengawas,
  };
}

export function toWinAnsiSafe(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .trim();
}

export function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of toWinAnsiSafe(text).split(/\s+/)) {
    if (!word) continue;
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    let rest = word;
    while (font.widthOfTextAtSize(rest, size) > maxWidth && rest.length > 1) {
      let cut = rest.length - 1;
      while (
        cut > 1 &&
        font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth
      ) {
        cut--;
      }
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    line = rest;
  }
  if (line) lines.push(line);
  return lines;
}

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 62;
const MARGIN_TOP = 64;
const MARGIN_BOTTOM = 62;
const BODY_SIZE = 11;
const LEADING = 15;
const INK = rgb(0.1, 0.12, 0.16);
const MUTED = rgb(0.28, 0.33, 0.41);
const STAMP_INK = rgb(0.17, 0.37, 0.36);

export async function renderBastPdf(model: BastModel): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(toWinAnsiSafe(model.title));
  const regular = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);

  const contentW = PAGE_W - MARGIN_X * 2;
  let page: PDFPage = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN_TOP;

  const ensure = (height: number) => {
    if (y - height < MARGIN_BOTTOM) {
      page = doc.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - MARGIN_TOP;
    }
  };

  const drawCentered = (text: string, font: PDFFont, size: number) => {
    const clean = toWinAnsiSafe(text);
    ensure(size + 4);
    const w = font.widthOfTextAtSize(clean, size);
    page.drawText(clean, {
      x: (PAGE_W - w) / 2,
      y: y - size,
      size,
      font,
      color: INK,
    });
    y -= size + 4;
  };

  const drawBlock = (
    text: string,
    opts: {
      label?: string;
      indent?: number;
      font?: PDFFont;
      gap?: number;
    } = {},
  ) => {
    const font = opts.font ?? regular;
    const indent = opts.indent ?? 0;
    const lines = wrapText(text, font, BODY_SIZE, contentW - indent);
    lines.forEach((line, i) => {
      ensure(LEADING);
      if (i === 0 && opts.label) {
        page.drawText(toWinAnsiSafe(opts.label), {
          x: MARGIN_X + indent - 18,
          y: y - BODY_SIZE,
          size: BODY_SIZE,
          font,
          color: INK,
        });
      }
      page.drawText(line, {
        x: MARGIN_X + indent,
        y: y - BODY_SIZE,
        size: BODY_SIZE,
        font,
        color: INK,
      });
      y -= LEADING;
    });
    y -= opts.gap ?? 6;
  };

  drawCentered(model.title, bold, 13);
  drawCentered(model.nomorLine, regular, BODY_SIZE);
  y -= 12;

  drawBlock(model.opening);

  model.parties.forEach((p, i) => {
    drawBlock(
      `${p.nama}, ${p.jabatan} pada ${p.organisasi}, selanjutnya disebut ${p.label}.`,
      { label: `${i + 1}.`, indent: 22, gap: 4 },
    );
  });
  y -= 4;

  for (const para of model.paragraphs) drawBlock(para);

  if (model.clauses.length > 0) {
    drawBlock("Adapun hal-hal yang disepakati adalah sebagai berikut:", {
      gap: 4,
    });
    model.clauses.forEach((c, i) => {
      drawBlock(c, { label: `${i + 1}.`, indent: 22, gap: 4 });
    });
    y -= 4;
  }

  if (model.lampiran.length > 0) {
    drawBlock("Daftar lampiran:", { font: bold, gap: 3 });
    model.lampiran.forEach((l, i) => {
      drawBlock(l, { label: `${i + 1}.`, indent: 22, gap: 2 });
    });
    y -= 4;
  }

  if (model.catatan) {
    drawBlock("Catatan:", { font: bold, gap: 3 });
    drawBlock(model.catatan);
  }

  drawBlock(model.closing);

  const sigHeight = model.pengawas ? 300 : 170;
  ensure(sigHeight);
  y -= 6;

  const colW = contentW / 2;
  const colCenter = (col: 0 | 1) => MARGIN_X + colW * col + colW / 2;

  const centeredAt = (
    text: string,
    cx: number,
    yy: number,
    font: PDFFont,
    size = BODY_SIZE,
    color = INK,
  ) => {
    const clean = toWinAnsiSafe(text);
    const w = font.widthOfTextAtSize(clean, size);
    page.drawText(clean, { x: cx - w / 2, y: yy, size, font, color });
    return { x: cx - w / 2, w };
  };

  const sigColumn = (
    col: 0 | 1,
    label: string,
    nama: string,
    jabatan: string,
    withMaterai: boolean,
  ) => {
    const cx = colCenter(col);
    centeredAt(label, cx, y - BODY_SIZE, bold);
    if (withMaterai) {
      const bw = 60;
      const bh = 40;
      page.drawRectangle({
        x: cx - bw / 2,
        y: y - BODY_SIZE - 8 - bh,
        width: bw,
        height: bh,
        borderColor: MUTED,
        borderWidth: 0.8,
        borderDashArray: [3, 2],
      });
      centeredAt(
        "Materai",
        cx,
        y - BODY_SIZE - 8 - bh / 2 - 3,
        regular,
        9,
        MUTED,
      );
    }
    const nameY = y - BODY_SIZE - 8 - 40 - 40;
    const { x, w } = centeredAt(nama, cx, nameY, bold);
    page.drawLine({
      start: { x, y: nameY - 2 },
      end: { x: x + w, y: nameY - 2 },
      thickness: 0.6,
      color: INK,
    });
    const lines = wrapText(jabatan, regular, 10, colW - 16);
    lines.forEach((ln, i) => {
      centeredAt(ln, cx, nameY - 15 - i * 12, regular, 10);
    });
    return lines.length;
  };

  const n1 = sigColumn(
    0,
    "PIHAK PERTAMA",
    model.parties[0]?.nama ?? "",
    `${model.parties[0]?.jabatan ?? ""}, ${model.parties[0]?.organisasi ?? ""}`,
    false,
  );
  const n2 = sigColumn(
    1,
    "PIHAK KEDUA",
    model.parties[1]?.nama ?? "",
    `${model.parties[1]?.jabatan ?? ""}, ${model.parties[1]?.organisasi ?? ""}`,
    true,
  );
  y -= BODY_SIZE + 8 + 40 + 40 + 15 + Math.max(n1, n2) * 12 + 10;

  if (model.pengawas) {
    const cx = PAGE_W / 2;
    centeredAt("Mengetahui,", cx, y - BODY_SIZE, regular);
    centeredAt("Pengawas", cx, y - BODY_SIZE - 14, bold);
    const boxY = y - BODY_SIZE - 14 - 8 - 56;
    page.drawRectangle({
      x: cx - 90,
      y: boxY,
      width: 180,
      height: 56,
      borderColor: STAMP_INK,
      borderWidth: 0.8,
    });
    const nameY = boxY - 16;
    const { x, w } = centeredAt(model.pengawas.nama, cx, nameY, bold);
    page.drawLine({
      start: { x, y: nameY - 2 },
      end: { x: x + w, y: nameY - 2 },
      thickness: 0.6,
      color: INK,
    });
    if (model.pengawas.perusahaan) {
      centeredAt(model.pengawas.perusahaan, cx, nameY - 14, regular, 10);
    }
  }

  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const text = `Hal ${i + 1} dari ${pages.length}`;
    const w = regular.widthOfTextAtSize(text, 9);
    p.drawText(text, {
      x: (PAGE_W - w) / 2,
      y: 30,
      size: 9,
      font: regular,
      color: MUTED,
    });
  });

  return doc.save();
}
