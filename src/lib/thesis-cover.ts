import {
  PDFDocument,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  rgb,
  StandardFonts,
} from "pdf-lib";
import { z } from "zod";
import { parseIsoDate, toWinAnsiSafe, wrapText } from "./bast";

export const THESIS_DOCUMENT_TYPES = [
  "Skripsi",
  "Tesis",
  "Laporan PKL",
  "Makalah",
] as const;

export type ThesisDocumentType = (typeof THESIS_DOCUMENT_TYPES)[number];

const requiredText = (label: string) =>
  z.string().trim().min(1, `${label} wajib diisi.`);

export const thesisCoverSchema = z.object({
  documentType: z.enum(THESIS_DOCUMENT_TYPES),
  title: requiredText("Judul"),
  purpose: z.string(),
  studentName: requiredText("Nama mahasiswa"),
  nim: requiredText("NIM"),
  programStudi: requiredText("Program studi"),
  faculty: requiredText("Fakultas"),
  university: requiredText("Universitas"),
  city: requiredText("Kota"),
  year: z
    .string()
    .trim()
    .regex(/^\d{4}$/, "Tahun harus 4 digit angka."),
  defenseDate: z
    .string()
    .refine((v) => parseIsoDate(v) !== null, "Tanggal sidang tidak valid."),
  advisor1Name: z.string(),
  advisor1Id: z.string(),
  advisor2Name: z.string(),
  advisor2Id: z.string(),
  examiner1Name: z.string(),
  examiner1Id: z.string(),
  examiner2Name: z.string(),
  examiner2Id: z.string(),
  headOfProgramName: z.string(),
  headOfProgramId: z.string(),
  includeCover: z.boolean(),
  includeApproval: z.boolean(),
  includeStatement: z.boolean(),
  showMarginGuide: z.boolean(),
});

export type ThesisCoverValues = z.infer<typeof thesisCoverSchema>;

export const DEFAULT_THESIS_COVER_VALUES: ThesisCoverValues = {
  documentType: "Skripsi",
  title: "",
  purpose: "Diajukan untuk memenuhi salah satu syarat memperoleh gelar Sarjana",
  studentName: "",
  nim: "",
  programStudi: "",
  faculty: "",
  university: "",
  city: "",
  year: "2026",
  defenseDate: "2026-12-20",
  advisor1Name: "",
  advisor1Id: "",
  advisor2Name: "",
  advisor2Id: "",
  examiner1Name: "",
  examiner1Id: "",
  examiner2Name: "",
  examiner2Id: "",
  headOfProgramName: "",
  headOfProgramId: "",
  includeCover: true,
  includeApproval: true,
  includeStatement: true,
  showMarginGuide: false,
};

export const SAMPLE_THESIS_COVER_VALUES: ThesisCoverValues = {
  documentType: "Skripsi",
  title:
    "Analisis Pengaruh Penambahan Abu Terbang terhadap Kuat Tekan Beton Pracetak Mutu Tinggi",
  purpose:
    "Diajukan untuk memenuhi salah satu syarat memperoleh gelar Sarjana Teknik",
  studentName: "Raka Pratama Putra",
  nim: "2210611042",
  programStudi: "Teknik Sipil",
  faculty: "Fakultas Teknik",
  university: "Universitas Nusantara",
  city: "Bandung",
  year: "2026",
  defenseDate: "2026-12-20",
  advisor1Name: "Dr. Ir. Hendra Wijaya, M.T.",
  advisor1Id: "NIDN. 0412057801",
  advisor2Name: "Siti Aminah, S.T., M.Sc.",
  advisor2Id: "NIDN. 0421088502",
  examiner1Name: "Prof. Dr. Bambang Susanto, M.Eng.",
  examiner1Id: "NIP. 196803141994031002",
  examiner2Name: "Dr. Ratna Dewi Lestari, S.T., M.T.",
  examiner2Id: "NIDN. 0409118203",
  headOfProgramName: "Dr. Ir. Agus Setiawan, M.T.",
  headOfProgramId: "NIP. 197405202000121001",
  includeCover: true,
  includeApproval: true,
  includeStatement: true,
  showMarginGuide: false,
};

export interface BuildThesisFrontPagesOptions {
  logoBytes?: Uint8Array;
  logoType?: "image/png" | "image/jpeg";
  mergeThesisBuffer?: ArrayBuffer;
}

export interface BuildThesisFrontPagesResult {
  bytes: Uint8Array;
  frontPageCount: number;
  totalPageCount: number;
}

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const CM_TO_PT = 72 / 2.54;
const MARGIN_TOP = 4 * CM_TO_PT;
const MARGIN_LEFT = 4 * CM_TO_PT;
const MARGIN_BOTTOM = 3 * CM_TO_PT;
const MARGIN_RIGHT = 3 * CM_TO_PT;
const CONTENT_W = PAGE_W - MARGIN_LEFT - MARGIN_RIGHT;
const CENTER_X = MARGIN_LEFT + CONTENT_W / 2;

const INK = rgb(0.08, 0.1, 0.14);
const MUTED = rgb(0.35, 0.4, 0.48);
const GUIDE_COLOR = rgb(0.45, 0.58, 0.65);

function formatLongDate(iso: string): string {
  const parts = parseIsoDate(iso);
  if (!parts) return iso;
  return `${parts.tanggal} ${parts.bulan} ${parts.tahun}`;
}

function drawMarginGuide(page: PDFPage, font: PDFFont): void {
  const guideH = PAGE_H - MARGIN_TOP - MARGIN_BOTTOM;
  page.drawRectangle({
    x: MARGIN_LEFT,
    y: MARGIN_BOTTOM,
    width: CONTENT_W,
    height: guideH,
    borderColor: GUIDE_COLOR,
    borderWidth: 0.6,
    borderDashArray: [4, 3],
  });
  page.drawText("4 cm", {
    x: CENTER_X - 9,
    y: PAGE_H - MARGIN_TOP + 6,
    size: 7,
    font,
    color: GUIDE_COLOR,
  });
  page.drawText("3 cm", {
    x: CENTER_X - 9,
    y: MARGIN_BOTTOM - 12,
    size: 7,
    font,
    color: GUIDE_COLOR,
  });
  page.drawText("4 cm", {
    x: MARGIN_LEFT - 24,
    y: PAGE_H / 2,
    size: 7,
    font,
    color: GUIDE_COLOR,
  });
  page.drawText("3 cm", {
    x: PAGE_W - MARGIN_RIGHT + 6,
    y: PAGE_H / 2,
    size: 7,
    font,
    color: GUIDE_COLOR,
  });
}

function drawCenteredText(
  page: PDFPage,
  text: string,
  y: number,
  font: PDFFont,
  size: number,
  centerX = CENTER_X,
  color = INK,
): { x: number; width: number } {
  const clean = toWinAnsiSafe(text);
  const width = font.widthOfTextAtSize(clean, size);
  const x = centerX - width / 2;
  page.drawText(clean, { x, y, size, font, color });
  return { x, width };
}

function drawCenteredWrapped(
  page: PDFPage,
  text: string,
  startY: number,
  font: PDFFont,
  size: number,
  lineHeight: number,
  maxWidth = CONTENT_W,
  centerX = CENTER_X,
  color = INK,
): number {
  const lines = wrapText(text, font, size, maxWidth);
  let y = startY;
  for (const line of lines) {
    drawCenteredText(page, line, y, font, size, centerX, color);
    y -= lineHeight;
  }
  return y;
}

function drawUnderlinedCentered(
  page: PDFPage,
  text: string,
  y: number,
  font: PDFFont,
  size: number,
  centerX = CENTER_X,
  minWidth = 0,
): void {
  const { width } = drawCenteredText(page, text, y, font, size, centerX);
  const lineW = Math.max(width, minWidth);
  const lineX = centerX - lineW / 2;
  page.drawLine({
    start: { x: lineX, y: y - 2 },
    end: { x: lineX + lineW, y: y - 2 },
    thickness: 0.7,
    color: INK,
  });
}

function drawSignatureSlot(
  page: PDFPage,
  roleLabel: string,
  name: string,
  idNumber: string,
  cx: number,
  topY: number,
  regular: PDFFont,
  bold: PDFFont,
  gapHeight = 52,
): void {
  drawCenteredText(page, roleLabel, topY, regular, 11, cx);
  const nameY = topY - gapHeight;
  const displayName = name.trim() || "................................";
  drawUnderlinedCentered(page, displayName, nameY, bold, 10.5, cx, 130);
  if (idNumber.trim()) {
    drawCenteredText(page, idNumber.trim(), nameY - 14, regular, 10, cx);
  }
}

function drawMetadataRows(
  page: PDFPage,
  rows: ReadonlyArray<[string, string]>,
  startY: number,
  labelWidth: number,
  regular: PDFFont,
  bold: PDFFont,
  size = 11,
  lineHeight = 16,
): number {
  let y = startY;
  const valueX = MARGIN_LEFT + labelWidth + 14;
  const valueMaxW = CONTENT_W - labelWidth - 14;
  for (const [label, value] of rows) {
    page.drawText(toWinAnsiSafe(label), {
      x: MARGIN_LEFT,
      y,
      size,
      font: regular,
      color: INK,
    });
    page.drawText(":", {
      x: MARGIN_LEFT + labelWidth + 4,
      y,
      size,
      font: regular,
      color: INK,
    });
    const wrapped = wrapText(value, bold, size, valueMaxW);
    wrapped.forEach((line, idx) => {
      page.drawText(line, {
        x: valueX,
        y: y - idx * lineHeight,
        size,
        font: idx === 0 && label === "Nama" ? bold : regular,
        color: INK,
      });
    });
    y -= Math.max(1, wrapped.length) * lineHeight + 2;
  }
  return y;
}

function drawCoverPage(
  page: PDFPage,
  values: ThesisCoverValues,
  fonts: { regular: PDFFont; bold: PDFFont; italic: PDFFont },
  logoImage: PDFImage | null,
): void {
  if (values.showMarginGuide) {
    drawMarginGuide(page, fonts.regular);
  }

  let y = PAGE_H - MARGIN_TOP - 10;

  if (logoImage) {
    const maxDim = 92;
    const scaled = logoImage.scaleToFit(maxDim, maxDim);
    page.drawImage(logoImage, {
      x: CENTER_X - scaled.width / 2,
      y: y - scaled.height,
      width: scaled.width,
      height: scaled.height,
    });
    y -= scaled.height + 28;
  } else {
    y -= 24;
  }

  y = drawCenteredWrapped(
    page,
    values.documentType.toUpperCase(),
    y,
    fonts.bold,
    13,
    18,
  );
  y -= 14;

  y = drawCenteredWrapped(
    page,
    values.title.toUpperCase(),
    y,
    fonts.bold,
    14,
    20,
    CONTENT_W - 12,
  );
  y -= 22;

  if (values.purpose.trim()) {
    y = drawCenteredWrapped(
      page,
      values.purpose.trim(),
      y,
      fonts.italic,
      11.5,
      16,
      CONTENT_W - 36,
    );
    y -= 36;
  } else {
    y -= 24;
  }

  const studentAnchorY = Math.min(y, 355);
  drawCenteredText(page, "Oleh:", studentAnchorY, fonts.regular, 11.5);
  drawUnderlinedCentered(
    page,
    values.studentName,
    studentAnchorY - 22,
    fonts.bold,
    12,
  );
  drawCenteredText(
    page,
    `NIM ${values.nim}`,
    studentAnchorY - 40,
    fonts.bold,
    11.5,
  );

  const footerLines = [
    `PROGRAM STUDI ${values.programStudi.toUpperCase()}`,
    values.faculty.toUpperCase(),
    values.university.toUpperCase(),
    values.city.toUpperCase(),
    values.year.trim(),
  ];

  let fy = MARGIN_BOTTOM + (footerLines.length - 1) * 19 + 8;
  for (const line of footerLines) {
    fy = drawCenteredWrapped(page, line, fy, fonts.bold, 12.5, 17);
    fy -= 2;
  }
}

function drawApprovalPage(
  page: PDFPage,
  values: ThesisCoverValues,
  fonts: { regular: PDFFont; bold: PDFFont; italic: PDFFont },
): void {
  if (values.showMarginGuide) {
    drawMarginGuide(page, fonts.regular);
  }

  let y = PAGE_H - MARGIN_TOP - 8;

  drawCenteredText(page, "LEMBAR PENGESAHAN", y, fonts.bold, 14);
  y -= 20;

  y = drawCenteredWrapped(
    page,
    `${values.documentType.toUpperCase()}`,
    y,
    fonts.bold,
    11.5,
    16,
  );
  y -= 6;

  y = drawCenteredWrapped(
    page,
    values.title.toUpperCase(),
    y,
    fonts.bold,
    11.5,
    16,
    CONTENT_W - 10,
  );
  y -= 22;

  y = drawMetadataRows(
    page,
    [
      ["Nama", values.studentName],
      ["NIM", values.nim],
      ["Program Studi", values.programStudi],
      ["Fakultas", values.faculty],
      ["Tanggal Sidang", formatLongDate(values.defenseDate)],
    ],
    y,
    98,
    fonts.regular,
    fonts.bold,
    11,
    16,
  );
  y -= 18;

  drawCenteredText(
    page,
    `Telah dipertahankan di hadapan Dewan Penguji dan disahkan sebagai bagian dari persyaratan`,
    y,
    fonts.regular,
    10.5,
  );
  y -= 15;
  drawCenteredText(
    page,
    `pada ${values.university}, ${values.city}, ${formatLongDate(values.defenseDate)}.`,
    y,
    fonts.regular,
    10.5,
  );
  y -= 28;

  const colLeft = MARGIN_LEFT + CONTENT_W * 0.25;
  const colRight = MARGIN_LEFT + CONTENT_W * 0.75;

  drawCenteredText(page, "TIM PEMBIMBING", y, fonts.bold, 10.5);
  y -= 18;

  const hasAdvisor2 = Boolean(values.advisor2Name.trim());
  if (hasAdvisor2) {
    drawSignatureSlot(
      page,
      "Pembimbing I",
      values.advisor1Name,
      values.advisor1Id,
      colLeft,
      y,
      fonts.regular,
      fonts.bold,
    );
    drawSignatureSlot(
      page,
      "Pembimbing II",
      values.advisor2Name,
      values.advisor2Id,
      colRight,
      y,
      fonts.regular,
      fonts.bold,
    );
  } else {
    drawSignatureSlot(
      page,
      "Pembimbing",
      values.advisor1Name,
      values.advisor1Id,
      CENTER_X,
      y,
      fonts.regular,
      fonts.bold,
    );
  }
  y -= 92;

  const hasExaminer1 = Boolean(values.examiner1Name.trim());
  const hasExaminer2 = Boolean(values.examiner2Name.trim());

  drawCenteredText(page, "DEWAN PENGUJI", y, fonts.bold, 10.5);
  y -= 18;

  if (hasExaminer1 && !hasExaminer2) {
    drawSignatureSlot(
      page,
      "Penguji",
      values.examiner1Name,
      values.examiner1Id,
      CENTER_X,
      y,
      fonts.regular,
      fonts.bold,
    );
  } else {
    drawSignatureSlot(
      page,
      "Penguji I",
      values.examiner1Name,
      values.examiner1Id,
      colLeft,
      y,
      fonts.regular,
      fonts.bold,
    );
    drawSignatureSlot(
      page,
      "Penguji II",
      values.examiner2Name,
      values.examiner2Id,
      colRight,
      y,
      fonts.regular,
      fonts.bold,
    );
  }
  y -= 96;

  drawCenteredText(page, "Mengetahui,", y, fonts.regular, 11);
  y -= 15;
  drawSignatureSlot(
    page,
    `Ketua Program Studi ${values.programStudi}`,
    values.headOfProgramName,
    values.headOfProgramId,
    CENTER_X,
    y,
    fonts.regular,
    fonts.bold,
    54,
  );
}

function drawStatementPage(
  page: PDFPage,
  values: ThesisCoverValues,
  fonts: { regular: PDFFont; bold: PDFFont; italic: PDFFont },
): void {
  if (values.showMarginGuide) {
    drawMarginGuide(page, fonts.regular);
  }

  let y = PAGE_H - MARGIN_TOP - 8;

  y = drawCenteredWrapped(
    page,
    "SURAT PERNYATAAN KEASLIAN DAN BEBAS PLAGIAT",
    y,
    fonts.bold,
    13,
    18,
  );
  y -= 28;

  page.drawText("Yang bertanda tangan di bawah ini:", {
    x: MARGIN_LEFT,
    y,
    size: 11.5,
    font: fonts.regular,
    color: INK,
  });
  y -= 22;

  y = drawMetadataRows(
    page,
    [
      ["Nama", values.studentName],
      ["NIM", values.nim],
      ["Program Studi", values.programStudi],
      ["Fakultas", values.faculty],
      ["Perguruan Tinggi", values.university],
    ],
    y,
    108,
    fonts.regular,
    fonts.bold,
    11.5,
    17,
  );
  y -= 18;

  const paragraphs = [
    `Dengan ini menyatakan dengan sesungguhnya bahwa ${values.documentType} yang berjudul "${values.title}" adalah benar-benar hasil karya sendiri dan bukan merupakan plagiat, duplikasi, atau hasil karya orang lain, baik sebagian maupun seluruhnya.`,
    "Semua sumber data, kutipan, pendapat, maupun referensi yang digunakan dalam penyusunan naskah ini telah disebutkan dan dicantumkan dengan jelas sesuai dengan kaidah penulisan ilmiah yang berlaku.",
    "Apabila di kemudian hari terbukti bahwa pernyataan ini tidak benar atau terdapat pelanggaran etika akademik dan plagiarisme, saya bersedia menerima sanksi akademik maupun sanksi hukum sesuai peraturan yang berlaku.",
    "Demikian surat pernyataan ini saya buat dengan penuh kesadaran dan tanpa paksaan dari pihak mana pun untuk dipergunakan sebagaimana mestinya.",
  ];

  for (const para of paragraphs) {
    const lines = wrapText(para, fonts.regular, 11.5, CONTENT_W);
    for (const line of lines) {
      page.drawText(line, {
        x: MARGIN_LEFT,
        y,
        size: 11.5,
        font: fonts.regular,
        color: INK,
      });
      y -= 18;
    }
    y -= 12;
  }

  y -= 16;

  const sigCenterX = MARGIN_LEFT + CONTENT_W * 0.72;
  drawCenteredText(
    page,
    `${values.city}, ${formatLongDate(values.defenseDate)}`,
    y,
    fonts.regular,
    11.5,
    sigCenterX,
  );
  y -= 17;
  drawCenteredText(
    page,
    "Yang menyatakan,",
    y,
    fonts.regular,
    11.5,
    sigCenterX,
  );
  y -= 14;

  const boxW = 136;
  const boxH = 54;
  page.drawRectangle({
    x: sigCenterX - boxW / 2,
    y: y - boxH,
    width: boxW,
    height: boxH,
    borderColor: MUTED,
    borderWidth: 0.8,
    borderDashArray: [3, 2],
  });
  drawCenteredText(
    page,
    "Tempeli Meterai /",
    y - boxH / 2 + 4,
    fonts.italic,
    8.5,
    sigCenterX,
    MUTED,
  );
  drawCenteredText(
    page,
    "e-Meterai Rp10.000",
    y - boxH / 2 - 7,
    fonts.italic,
    8.5,
    sigCenterX,
    MUTED,
  );

  const nameY = y - boxH - 28;
  drawUnderlinedCentered(
    page,
    values.studentName,
    nameY,
    fonts.bold,
    11.5,
    sigCenterX,
  );
  drawCenteredText(
    page,
    `NIM ${values.nim}`,
    nameY - 15,
    fonts.regular,
    11,
    sigCenterX,
  );
}

export async function buildThesisFrontPagesPdf(
  values: ThesisCoverValues,
  options?: BuildThesisFrontPagesOptions,
): Promise<BuildThesisFrontPagesResult> {
  const parsed = thesisCoverSchema.safeParse(values);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message ?? "Data cover skripsi belum valid.",
    );
  }
  const data = parsed.data;

  if (!data.includeCover && !data.includeApproval && !data.includeStatement) {
    throw new Error("Pilih minimal satu halaman yang akan dibuat.");
  }

  const doc = await PDFDocument.create();
  doc.setTitle(toWinAnsiSafe(`${data.documentType} - ${data.title}`));
  doc.setAuthor(toWinAnsiSafe(data.studentName));

  const fonts = {
    regular: await doc.embedFont(StandardFonts.TimesRoman),
    bold: await doc.embedFont(StandardFonts.TimesRomanBold),
    italic: await doc.embedFont(StandardFonts.TimesRomanItalic),
  };

  let logoImage: PDFImage | null = null;
  if (options?.logoBytes && options.logoBytes.byteLength > 0) {
    const isJpeg =
      options.logoType === "image/jpeg" ||
      (options.logoBytes[0] === 0xff && options.logoBytes[1] === 0xd8);
    logoImage = isJpeg
      ? await doc.embedJpg(options.logoBytes)
      : await doc.embedPng(options.logoBytes);
  }

  let frontPageCount = 0;

  if (data.includeCover) {
    drawCoverPage(doc.addPage([PAGE_W, PAGE_H]), data, fonts, logoImage);
    frontPageCount += 1;
  }

  if (data.includeApproval) {
    drawApprovalPage(doc.addPage([PAGE_W, PAGE_H]), data, fonts);
    frontPageCount += 1;
  }

  if (data.includeStatement) {
    drawStatementPage(doc.addPage([PAGE_W, PAGE_H]), data, fonts);
    frontPageCount += 1;
  }

  let totalPageCount = frontPageCount;

  if (options?.mergeThesisBuffer && options.mergeThesisBuffer.byteLength > 0) {
    let thesisDoc: PDFDocument;
    try {
      thesisDoc = await PDFDocument.load(options.mergeThesisBuffer.slice(0));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/encrypt/i.test(msg)) {
        throw new Error(
          "File naskah skripsi terkunci kata sandi. Buka kuncinya terlebih dahulu.",
          { cause: err },
        );
      }
      throw new Error("File naskah skripsi gagal dibaca.", { cause: err });
    }
    const copiedPages = await doc.copyPages(
      thesisDoc,
      thesisDoc.getPageIndices(),
    );
    for (const p of copiedPages) {
      doc.addPage(p);
    }
    totalPageCount += copiedPages.length;
  }

  const bytes = await doc.save();
  return { bytes, frontPageCount, totalPageCount };
}
