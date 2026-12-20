import { PDFDocument, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import { z } from "zod";
import { toWinAnsiSafe, wrapText } from "./bast";
import { formatFileSizeMb } from "./indonesian-standards";

export const thesisAuditConfigSchema = z.object({
  maxFileSizeMb: z
    .number()
    .positive("Batas ukuran harus lebih dari 0 MB.")
    .max(200),
  minWordsPerPage: z
    .number()
    .int("Minimal kata harus bilangan bulat.")
    .min(1, "Minimal 1 kata per halaman.")
    .max(500, "Maksimal 500 kata per halaman."),
});

export type ThesisAuditConfig = z.infer<typeof thesisAuditConfigSchema>;

export const DEFAULT_THESIS_AUDIT_CONFIG: ThesisAuditConfig = {
  maxFileSizeMb: 5,
  minWordsPerPage: 15,
};

export interface ThesisAuditPageStat {
  page: number;
  widthMm: number;
  heightMm: number;
  isA4: boolean;
  wordCount: number;
  isBlank: boolean;
  isLowText: boolean;
}

export type ThesisCheckStatus = "pass" | "warn" | "fail";

export interface ThesisAuditCheck {
  id: string;
  label: string;
  status: ThesisCheckStatus;
  detail: string;
}

export interface ThesisAuditReport {
  filename: string;
  fileSizeBytes: number;
  pageCount: number;
  totalWords: number;
  a4CompliantPages: number;
  nonA4Pages: number[];
  blankPages: number[];
  lowTextPages: number[];
  encrypted: boolean;
  hasDirtyMetadata: boolean;
  metadataFields: string[];
  checks: ThesisAuditCheck[];
  readyForUpload: boolean;
  pages: ThesisAuditPageStat[];
}

export interface ThesisAuditInput {
  filename: string;
  fileSizeBytes: number;
  encrypted: boolean;
  pageSizesPt: Array<{ width: number; height: number }>;
  pageTexts: string[];
  metadata: {
    title?: string;
    author?: string;
    subject?: string;
    creator?: string;
    producer?: string;
  };
}

const PT_TO_MM = 25.4 / 72;
const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const A4_TOLERANCE_MM = 4;
const BYTES_PER_MIB = 1024 * 1024;

function isA4SizeMm(widthMm: number, heightMm: number): boolean {
  const portrait =
    Math.abs(widthMm - A4_WIDTH_MM) <= A4_TOLERANCE_MM &&
    Math.abs(heightMm - A4_HEIGHT_MM) <= A4_TOLERANCE_MM;
  const landscape =
    Math.abs(widthMm - A4_HEIGHT_MM) <= A4_TOLERANCE_MM &&
    Math.abs(heightMm - A4_WIDTH_MM) <= A4_TOLERANCE_MM;
  return portrait || landscape;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

function formatPageList(pages: number[], limit = 10): string {
  if (pages.length <= limit) {
    return pages.join(", ");
  }
  return `${pages.slice(0, limit).join(", ")}, +${pages.length - limit} lainnya`;
}

export function evaluateThesisAudit(
  input: ThesisAuditInput,
  config: ThesisAuditConfig = DEFAULT_THESIS_AUDIT_CONFIG,
): ThesisAuditReport {
  const pageCount = input.encrypted ? 0 : input.pageSizesPt.length;
  const pages: ThesisAuditPageStat[] = [];
  const nonA4Pages: number[] = [];
  const blankPages: number[] = [];
  const lowTextPages: number[] = [];
  let totalWords = 0;
  let a4CompliantPages = 0;

  for (let i = 0; i < pageCount; i++) {
    const sizePt = input.pageSizesPt[i] ?? { width: 0, height: 0 };
    const widthMm = Number((sizePt.width * PT_TO_MM).toFixed(1));
    const heightMm = Number((sizePt.height * PT_TO_MM).toFixed(1));
    const isA4 = isA4SizeMm(widthMm, heightMm);
    const wordCount = countWords(input.pageTexts[i] ?? "");
    const isBlank = wordCount === 0;
    const isLowText = wordCount > 0 && wordCount < config.minWordsPerPage;

    if (isA4) {
      a4CompliantPages += 1;
    } else {
      nonA4Pages.push(i + 1);
    }
    if (isBlank) {
      blankPages.push(i + 1);
    } else if (isLowText) {
      lowTextPages.push(i + 1);
    }
    totalWords += wordCount;

    pages.push({
      page: i + 1,
      widthMm,
      heightMm,
      isA4,
      wordCount,
      isBlank,
      isLowText,
    });
  }

  const metadataEntries: Array<[string, string | undefined]> = [
    ["Title", input.metadata.title],
    ["Author", input.metadata.author],
    ["Subject", input.metadata.subject],
    ["Creator", input.metadata.creator],
    ["Producer", input.metadata.producer],
  ];
  const metadataFields = metadataEntries
    .filter(([, value]) => Boolean(value && value.trim()))
    .map(([label, value]) => `${label}: ${value?.trim()}`);

  const creatorVal = input.metadata.creator?.trim() ?? "";
  const producerVal = input.metadata.producer?.trim() ?? "";
  const hasDirtyMetadata = Boolean(creatorVal || producerVal);

  const sizeMb = input.fileSizeBytes / BYTES_PER_MIB;
  const sizeOk = sizeMb <= config.maxFileSizeMb;

  const checks: ThesisAuditCheck[] = [];

  checks.push({
    id: "encryption",
    label: "Enkripsi / Kata Sandi",
    status: input.encrypted ? "fail" : "pass",
    detail: input.encrypted
      ? "File terkunci kata sandi. Turnitin dan repositori kampus menolak PDF terenkripsi."
      : "Tidak ada kata sandi pembuka. Siap dibaca oleh sistem pengecekan.",
  });

  checks.push({
    id: "file-size",
    label: `Batas Ukuran File (<= ${config.maxFileSizeMb} MB)`,
    status: sizeOk ? "pass" : "fail",
    detail: sizeOk
      ? `Ukuran ${formatFileSizeMb(input.fileSizeBytes)} masih dalam batas unggah ${config.maxFileSizeMb} MB.`
      : `Ukuran ${formatFileSizeMb(input.fileSizeBytes)} melebihi batas ${config.maxFileSizeMb} MB. Kompres PDF sebelum unggah.`,
  });

  checks.push({
    id: "page-size",
    label: "Ukuran Kertas A4 (210 x 297 mm, ±4 mm)",
    status:
      input.encrypted || pageCount === 0
        ? "fail"
        : nonA4Pages.length === 0
          ? "pass"
          : "warn",
    detail: input.encrypted
      ? "Tidak dapat memeriksa ukuran halaman karena file terkunci."
      : pageCount === 0
        ? "Dokumen tidak memiliki halaman yang dapat dibaca."
        : nonA4Pages.length === 0
          ? `Seluruh ${pageCount} halaman sesuai ukuran A4.`
          : `${nonA4Pages.length} halaman bukan A4: hal. ${formatPageList(nonA4Pages)}.`,
  });

  checks.push({
    id: "blank-pages",
    label: "Halaman Kosong (0 kata)",
    status: input.encrypted
      ? "warn"
      : blankPages.length === 0
        ? "pass"
        : "warn",
    detail: input.encrypted
      ? "Tidak dapat memindai teks halaman karena file terkunci."
      : blankPages.length === 0
        ? "Tidak ditemukan halaman tanpa teks."
        : `Ditemukan ${blankPages.length} halaman tanpa teks: hal. ${formatPageList(blankPages)}.`,
  });

  checks.push({
    id: "low-text-pages",
    label: `Halaman Minim Teks (< ${config.minWordsPerPage} kata)`,
    status: input.encrypted
      ? "warn"
      : lowTextPages.length === 0
        ? "pass"
        : "warn",
    detail: input.encrypted
      ? "Tidak dapat memindai kepadatan teks karena file terkunci."
      : lowTextPages.length === 0
        ? "Seluruh halaman berteks memenuhi ambang minimal kata."
        : `${lowTextPages.length} halaman minim teks / mirip hasil scan: hal. ${formatPageList(lowTextPages)}.`,
  });

  checks.push({
    id: "metadata",
    label: "Kebersihan Metadata (Creator/Producer)",
    status: hasDirtyMetadata ? "warn" : "pass",
    detail: hasDirtyMetadata
      ? `Terdeteksi metadata pembuat tersisa (${[creatorVal, producerVal].filter(Boolean).join(" / ")}). Bersihkan jika portal meminta anonimitas.`
      : "Metadata Creator dan Producer bersih.",
  });

  const readyForUpload = !checks.some((c) => c.status === "fail");

  return {
    filename: input.filename,
    fileSizeBytes: input.fileSizeBytes,
    pageCount,
    totalWords,
    a4CompliantPages,
    nonA4Pages,
    blankPages,
    lowTextPages,
    encrypted: input.encrypted,
    hasDirtyMetadata,
    metadataFields,
    checks,
    readyForUpload,
    pages,
  };
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function toCsvLines(rows: ReadonlyArray<ReadonlyArray<string>>): string {
  return rows.map((row) => row.map(escapeCsvCell).join(",")).join("\n");
}

function pageNoteLabel(p: ThesisAuditPageStat): string {
  const notes: string[] = [];
  if (!p.isA4) notes.push("Non-A4");
  if (p.isBlank) notes.push("Kosong");
  else if (p.isLowText) notes.push("Minim Teks");
  return notes.length > 0 ? notes.join("; ") : "OK";
}

function statusBadgeText(status: ThesisCheckStatus): string {
  if (status === "pass") return "[LOLOS]";
  if (status === "warn") return "[PERINGATAN]";
  return "[GAGAL]";
}

export function buildThesisAuditCsv(report: ThesisAuditReport): string {
  const rows: string[][] = [
    ["Ringkasan Audit Skripsi & Turnitin", report.filename],
    [
      "Status Unggah",
      report.readyForUpload ? "Siap Unggah" : "Perlu Perbaikan",
    ],
    ["Ukuran File", formatFileSizeMb(report.fileSizeBytes)],
    ["Jumlah Halaman", String(report.pageCount)],
    ["Total Kata", String(report.totalWords)],
    ["Halaman A4", `${report.a4CompliantPages}/${report.pageCount}`],
    ["Terenkripsi", report.encrypted ? "Ya" : "Tidak"],
    [],
    ["ID Cek", "Pemeriksaan", "Status", "Detail"],
  ];

  for (const check of report.checks) {
    rows.push([
      check.id,
      check.label,
      statusBadgeText(check.status),
      check.detail,
    ]);
  }

  rows.push([]);
  rows.push([
    "Halaman",
    "Lebar (mm)",
    "Tinggi (mm)",
    "A4",
    "Jumlah Kata",
    "Catatan",
  ]);

  for (const p of report.pages) {
    rows.push([
      String(p.page),
      p.widthMm.toFixed(1),
      p.heightMm.toFixed(1),
      p.isA4 ? "Ya" : "Tidak",
      String(p.wordCount),
      pageNoteLabel(p),
    ]);
  }

  return `\uFEFF${toCsvLines(rows)}`;
}

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 48;
const MARGIN_TOP = 48;
const MARGIN_BOTTOM = 48;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

const INK = rgb(0.1, 0.12, 0.16);
const MUTED = rgb(0.36, 0.4, 0.47);
const BORDER = rgb(0.82, 0.84, 0.88);
const SURFACE = rgb(0.95, 0.96, 0.97);
const PASS_COLOR = rgb(0.12, 0.42, 0.25);
const WARN_COLOR = rgb(0.65, 0.39, 0.04);
const FAIL_COLOR = rgb(0.66, 0.12, 0.12);

function statusColor(status: ThesisCheckStatus) {
  if (status === "pass") return PASS_COLOR;
  if (status === "warn") return WARN_COLOR;
  return FAIL_COLOR;
}

export async function buildThesisAuditPdf(
  report: ThesisAuditReport,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const doc = await PDFDocument.create();
  doc.setTitle(toWinAnsiSafe(`Laporan Audit Skripsi - ${report.filename}`));
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  let page: PDFPage = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN_TOP;

  const ensure = (height: number, onNewPage?: () => void) => {
    if (y - height < MARGIN_BOTTOM) {
      page = doc.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - MARGIN_TOP;
      onNewPage?.();
    }
  };

  page.drawText("LAPORAN AUDIT KESIAPAN SKRIPSI & TURNITIN", {
    x: MARGIN_X,
    y: y - 14,
    size: 13.5,
    font: bold,
    color: INK,
  });
  y -= 24;

  const fileLines = wrapText(
    `Dokumen: ${report.filename}`,
    regular,
    10,
    CONTENT_W - 140,
  );
  for (const line of fileLines) {
    page.drawText(line, {
      x: MARGIN_X,
      y: y - 10,
      size: 10,
      font: regular,
      color: MUTED,
    });
    y -= 13;
  }

  const badgeLabel = report.readyForUpload
    ? "[SIAP UNGGAH]"
    : "[PERLU PERBAIKAN]";
  const badgeColor = report.readyForUpload ? PASS_COLOR : FAIL_COLOR;
  const badgeW = bold.widthOfTextAtSize(badgeLabel, 9.5);
  page.drawText(badgeLabel, {
    x: PAGE_W - MARGIN_X - badgeW,
    y: PAGE_H - MARGIN_TOP - 13,
    size: 9.5,
    font: bold,
    color: badgeColor,
  });

  y -= 8;
  page.drawLine({
    start: { x: MARGIN_X, y },
    end: { x: PAGE_W - MARGIN_X, y },
    thickness: 0.8,
    color: BORDER,
  });
  y -= 16;

  const stats: Array<[string, string]> = [
    ["Halaman", String(report.pageCount)],
    ["Total Kata", report.totalWords.toLocaleString("id-ID")],
    ["Ukuran File", formatFileSizeMb(report.fileSizeBytes)],
    ["Halaman A4", `${report.a4CompliantPages}/${report.pageCount}`],
  ];
  const cardGap = 8;
  const cardW = (CONTENT_W - cardGap * (stats.length - 1)) / stats.length;
  const cardH = 44;
  stats.forEach(([label, val], idx) => {
    const cx = MARGIN_X + idx * (cardW + cardGap);
    page.drawRectangle({
      x: cx,
      y: y - cardH,
      width: cardW,
      height: cardH,
      color: SURFACE,
      borderColor: BORDER,
      borderWidth: 0.6,
    });
    page.drawText(toWinAnsiSafe(label), {
      x: cx + 8,
      y: y - 15,
      size: 8.5,
      font: regular,
      color: MUTED,
    });
    page.drawText(toWinAnsiSafe(val), {
      x: cx + 8,
      y: y - 33,
      size: 13,
      font: bold,
      color: INK,
    });
  });
  y -= cardH + 22;

  page.drawText("Daftar Pemeriksaan", {
    x: MARGIN_X,
    y: y - 11,
    size: 11,
    font: bold,
    color: INK,
  });
  y -= 20;

  for (const check of report.checks) {
    const detailLines = wrapText(check.detail, regular, 9, CONTENT_W - 96);
    const rowH = Math.max(28, 16 + detailLines.length * 12);
    ensure(rowH + 6);

    const badge = statusBadgeText(check.status);
    page.drawText(badge, {
      x: MARGIN_X,
      y: y - 11,
      size: 8.5,
      font: bold,
      color: statusColor(check.status),
    });
    page.drawText(toWinAnsiSafe(check.label), {
      x: MARGIN_X + 86,
      y: y - 11,
      size: 9.5,
      font: bold,
      color: INK,
    });
    detailLines.forEach((line, idx) => {
      page.drawText(line, {
        x: MARGIN_X + 86,
        y: y - 24 - idx * 11.5,
        size: 8.8,
        font: regular,
        color: MUTED,
      });
    });

    y -= rowH;
    page.drawLine({
      start: { x: MARGIN_X, y: y + 2 },
      end: { x: PAGE_W - MARGIN_X, y: y + 2 },
      thickness: 0.4,
      color: BORDER,
    });
    y -= 4;
  }

  if (report.metadataFields.length > 0) {
    ensure(40);
    y -= 10;
    page.drawText("Metadata Terdeteksi", {
      x: MARGIN_X,
      y: y - 11,
      size: 10.5,
      font: bold,
      color: INK,
    });
    y -= 18;
    for (const field of report.metadataFields) {
      const lines = wrapText(field, regular, 8.8, CONTENT_W);
      for (const line of lines) {
        ensure(13);
        page.drawText(line, {
          x: MARGIN_X,
          y: y - 9,
          size: 8.8,
          font: regular,
          color: MUTED,
        });
        y -= 12;
      }
    }
  }

  if (report.pages.length > 0) {
    const colX = [
      MARGIN_X,
      MARGIN_X + 46,
      MARGIN_X + 180,
      MARGIN_X + 245,
      MARGIN_X + 325,
    ];
    const drawTableHeader = () => {
      page.drawRectangle({
        x: MARGIN_X,
        y: y - 18,
        width: CONTENT_W,
        height: 18,
        color: SURFACE,
        borderColor: BORDER,
        borderWidth: 0.5,
      });
      const headers = ["Hal.", "Ukuran (mm)", "A4", "Jumlah Kata", "Catatan"];
      headers.forEach((h, i) => {
        page.drawText(h, {
          x: (colX[i] ?? MARGIN_X) + 4,
          y: y - 12,
          size: 8.5,
          font: bold,
          color: INK,
        });
      });
      y -= 20;
    };

    ensure(54);
    y -= 14;
    page.drawText("Rincian Per Halaman", {
      x: MARGIN_X,
      y: y - 11,
      size: 10.5,
      font: bold,
      color: INK,
    });
    y -= 18;
    drawTableHeader();

    for (const p of report.pages) {
      ensure(18, () => {
        drawTableHeader();
      });
      const note = pageNoteLabel(p);
      const noteColor =
        note === "OK"
          ? PASS_COLOR
          : note.includes("Kosong")
            ? FAIL_COLOR
            : WARN_COLOR;
      const cells = [
        String(p.page),
        `${p.widthMm.toFixed(1)} x ${p.heightMm.toFixed(1)}`,
        p.isA4 ? "Ya" : "Tidak",
        String(p.wordCount),
        note,
      ];
      cells.forEach((val, i) => {
        page.drawText(toWinAnsiSafe(val), {
          x: (colX[i] ?? MARGIN_X) + 4,
          y: y - 11,
          size: 8.5,
          font: i === 4 ? bold : regular,
          color: i === 4 ? noteColor : INK,
        });
      });
      y -= 16;
      page.drawLine({
        start: { x: MARGIN_X, y: y + 1 },
        end: { x: PAGE_W - MARGIN_X, y: y + 1 },
        thickness: 0.35,
        color: BORDER,
      });
    }
  }

  const allPages = doc.getPages();
  allPages.forEach((p: PDFPage, idx: number) => {
    const label = `Hal ${idx + 1} dari ${allPages.length}`;
    const w = regular.widthOfTextAtSize(label, 8.5);
    p.drawText(label, {
      x: (PAGE_W - w) / 2,
      y: 26,
      size: 8.5,
      font: regular,
      color: MUTED,
    });
  });

  const bytes = await doc.save();
  return { bytes, pageCount: allPages.length };
}
