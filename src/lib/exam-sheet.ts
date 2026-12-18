import { zipSync } from "fflate";
import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  rgb,
  StandardFonts,
} from "pdf-lib";
import { z } from "zod";
import { toWinAnsiSafe, wrapTextToWidth } from "./cheat-sheet";

export const EXAM_QUESTION_TYPES = ["pg", "essay"] as const;
export type ExamQuestionType = (typeof EXAM_QUESTION_TYPES)[number];

export const OPTION_LETTERS = ["A", "B", "C", "D", "E"] as const;

export const examConfigSchema = z.object({
  institution: z
    .string()
    .trim()
    .min(1, "Nama institusi wajib diisi.")
    .max(120, "Nama institusi maksimal 120 karakter."),
  faculty: z.string().trim().max(120, "Nama fakultas maksimal 120 karakter."),
  course: z
    .string()
    .trim()
    .min(1, "Mata kuliah / pelajaran wajib diisi.")
    .max(120, "Mata kuliah maksimal 120 karakter."),
  examTitle: z
    .string()
    .trim()
    .min(1, "Judul ujian wajib diisi.")
    .max(120, "Judul ujian maksimal 120 karakter."),
  dateText: z
    .string()
    .trim()
    .min(1, "Tanggal ujian wajib diisi.")
    .max(80, "Tanggal ujian maksimal 80 karakter."),
  durationMinutes: z
    .number("Durasi harus berupa angka.")
    .int("Durasi harus bilangan bulat.")
    .min(10, "Durasi minimal 10 menit.")
    .max(360, "Durasi maksimal 360 menit."),
  lecturer: z
    .string()
    .trim()
    .min(1, "Nama dosen / pengajar wajib diisi.")
    .max(100, "Nama dosen maksimal 100 karakter."),
  instructions: z
    .string()
    .trim()
    .max(800, "Petunjuk pengerjaan maksimal 800 karakter."),
  generatePaketB: z.boolean(),
  shuffleSeed: z
    .number("Seed acak harus berupa angka.")
    .int("Seed acak harus bilangan bulat.")
    .min(1, "Seed acak minimal 1.")
    .max(99999, "Seed acak maksimal 99999."),
  includeLjkSheet: z.boolean(),
});

export type ExamConfig = z.infer<typeof examConfigSchema>;

export const examQuestionSchema = z
  .object({
    id: z.string().min(1),
    type: z.enum(EXAM_QUESTION_TYPES),
    prompt: z
      .string()
      .trim()
      .min(1, "Teks soal wajib diisi.")
      .max(1200, "Teks soal maksimal 1200 karakter."),
    options: z.array(z.string()),
    answerIndex: z.number().int().min(0).max(4),
    essayKey: z.string().max(1500, "Rubrik esai maksimal 1500 karakter."),
    points: z
      .number("Poin harus berupa angka.")
      .finite("Poin harus berupa angka.")
      .min(1, "Poin minimal 1.")
      .max(100, "Poin maksimal 100."),
  })
  .superRefine((q, ctx) => {
    if (q.type === "pg") {
      if (q.options.length < 2 || q.options.length > 5) {
        ctx.addIssue({
          code: "custom",
          path: ["options"],
          message: "Soal pilihan ganda wajib memiliki 2 hingga 5 opsi.",
        });
        return;
      }
      const hasBlankOption = q.options.some((opt) => opt.trim().length === 0);
      if (hasBlankOption) {
        ctx.addIssue({
          code: "custom",
          path: ["options"],
          message: "Seluruh teks opsi pilihan ganda wajib diisi.",
        });
      }
      if (q.answerIndex < 0 || q.answerIndex >= q.options.length) {
        ctx.addIssue({
          code: "custom",
          path: ["answerIndex"],
          message: "Kunci jawaban harus menunjuk opsi yang tersedia.",
        });
      }
    }
  });

export interface ExamQuestion {
  id: string;
  type: ExamQuestionType;
  prompt: string;
  options: string[];
  answerIndex: number;
  essayKey: string;
  points: number;
}

export interface ExamPackPdfResult {
  paketABytes: Uint8Array;
  paketAPageCount: number;
  paketBBytes?: Uint8Array;
  paketBPageCount?: number;
  answerKeyBytes: Uint8Array;
  answerKeyPageCount: number;
  paketBQuestions?: ExamQuestion[];
}

export const DEFAULT_EXAM_CONFIG: ExamConfig = {
  institution: "UNIVERSITAS TEKNOLOGI NUSANTARA",
  faculty: "Fakultas Teknik & Ilmu Komputer",
  course: "Algoritma & Struktur Data (IF2102)",
  examTitle: "UJIAN TENGAH SEMESTER (UTS) GANJIL",
  dateText: "Senin, 20 Oktober 2026",
  durationMinutes: 90,
  lecturer: "Dr. Rina Kusuma, M.Kom.",
  instructions:
    "1. Berdoa sebelum mulai mengerjakan ujian.\n2. Kerjakan soal pilihan ganda pada Lembar Jawaban (LJK) dan soal uraian pada ruang yang tersedia.\n3. Sifat ujian tertutup (Closed Book): dilarang membuka catatan atau alat komunikasi.\n4. Periksa kembali kelengkapan identitas dan jawaban sebelum diserahkan ke pengawas.",
  generatePaketB: true,
  shuffleSeed: 2026,
  includeLjkSheet: true,
};

export const SAMPLE_EXAM_QUESTIONS: readonly ExamQuestion[] = [
  {
    id: "sample-pg-1",
    type: "pg",
    prompt:
      "Kompleksitas waktu kasus terburuk (worst-case) untuk pencarian biner (Binary Search) pada array terurut berukuran n adalah...",
    options: ["O(1)", "O(log n)", "O(n)", "O(n log n)"],
    answerIndex: 1,
    essayKey: "",
    points: 15,
  },
  {
    id: "sample-pg-2",
    type: "pg",
    prompt:
      "Struktur data yang bekerja dengan prinsip LIFO (Last-In, First-Out) dan umum dipakai pada call stack eksekusi fungsi adalah...",
    options: ["Queue", "Stack", "Linked List", "Hash Table"],
    answerIndex: 1,
    essayKey: "",
    points: 15,
  },
  {
    id: "sample-pg-3",
    type: "pg",
    prompt:
      "Algoritma pengurutan manakah yang menjamin kompleksitas waktu O(n log n) pada kasus terbaik, rata-rata, maupun terburuk?",
    options: ["Bubble Sort", "Insertion Sort", "Merge Sort", "Selection Sort"],
    answerIndex: 2,
    essayKey: "",
    points: 15,
  },
  {
    id: "sample-pg-4",
    type: "pg",
    prompt:
      "Pada Binary Search Tree (BST) yang valid, penelusuran (traversal) manakah yang selalu menghasilkan nilai node dalam urutan menaik (ascending)?",
    options: [
      "Pre-order traversal",
      "Post-order traversal",
      "Level-order traversal",
      "In-order traversal",
    ],
    answerIndex: 3,
    essayKey: "",
    points: 15,
  },
  {
    id: "sample-essay-1",
    type: "essay",
    prompt:
      "Jelaskan perbedaan mendasar antara Array statis dan Linked List dari sisi alokasi memori, akses elemen acak, serta biaya penyisipan di tengah struktur!",
    options: [],
    answerIndex: 0,
    essayKey:
      "Rubrik (20 poin): (1) Alokasi memori kontigu vs node pointer dinamis [6 poin]; (2) Akses acak O(1) vs O(n) [7 poin]; (3) Sisip di tengah O(n) geser elemen vs O(1) ubah pointer setelah posisi ditemukan [7 poin].",
    points: 20,
  },
  {
    id: "sample-essay-2",
    type: "essay",
    prompt:
      "Berikan contoh kasus nyata penggunaan Breadth-First Search (BFS) dibandingkan Depth-First Search (DFS) pada graf tak berbobot, dan jelaskan alasan pemilihannya!",
    options: [],
    answerIndex: 0,
    essayKey:
      "Rubrik (20 poin): (1) Menyebutkan BFS menggunakan queue dan menjamin lintasan terpendek (minimum hop) pada graf tak berbobot [10 poin]; (2) Menyebutkan contoh relevan seperti navigasi rute/jejaring sosial serta peran DFS pada deteksi siklus/topological sort [10 poin].",
    points: 20,
  },
];

let questionSeq = 0;

export function newExamQuestionId(type: ExamQuestionType): string {
  questionSeq += 1;
  return `q-${type}-${Date.now().toString(36)}-${questionSeq}`;
}

export function cloneSampleExamQuestions(): ExamQuestion[] {
  return SAMPLE_EXAM_QUESTIONS.map((q) => ({
    ...q,
    id: newExamQuestionId(q.type),
    options: [...q.options],
  }));
}

export function computeExamSummary(questions: readonly ExamQuestion[]): {
  pgCount: number;
  essayCount: number;
  totalQuestions: number;
  totalPoints: number;
} {
  let pgCount = 0;
  let essayCount = 0;
  let totalPoints = 0;
  for (const q of questions) {
    if (q.type === "pg") {
      pgCount += 1;
    } else {
      essayCount += 1;
    }
    if (Number.isFinite(q.points)) {
      totalPoints += q.points;
    }
  }
  return {
    pgCount,
    essayCount,
    totalQuestions: questions.length,
    totalPoints,
  };
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fisherYatesShuffle<T>(items: readonly T[], rng: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const current = result[i];
    const target = result[j];
    if (current !== undefined && target !== undefined) {
      result[i] = target;
      result[j] = current;
    }
  }
  return result;
}

function normalizeQuestionOrder(
  questions: readonly ExamQuestion[],
): ExamQuestion[] {
  const pg = questions
    .filter((q) => q.type === "pg")
    .map((q) => ({ ...q, options: [...q.options] }));
  const essay = questions
    .filter((q) => q.type === "essay")
    .map((q) => ({ ...q, options: [...q.options] }));
  return [...pg, ...essay];
}

export function createPaketBQuestions(
  questions: readonly ExamQuestion[],
  seed: number,
): ExamQuestion[] {
  const rng = createMulberry32(Math.max(1, Math.trunc(seed)));
  const pgQuestions = questions.filter((q) => q.type === "pg");
  const essayQuestions = questions.filter((q) => q.type === "essay");

  const shuffledPg = fisherYatesShuffle(pgQuestions, rng).map((q) => {
    const tagged = q.options.map((text, idx) => ({
      text,
      isCorrect: idx === q.answerIndex,
    }));
    const shuffledOptions = fisherYatesShuffle(tagged, rng);
    const remappedIndex = shuffledOptions.findIndex((entry) => entry.isCorrect);
    return {
      ...q,
      options: shuffledOptions.map((entry) => entry.text),
      answerIndex: remappedIndex >= 0 ? remappedIndex : 0,
    };
  });

  const shuffledEssay = fisherYatesShuffle(essayQuestions, rng).map((q) => ({
    ...q,
    options: [...q.options],
  }));

  return [...shuffledPg, ...shuffledEssay];
}

const A4_W = 595.28;
const A4_H = 841.89;
const MARGIN_X = 42;
const MARGIN_TOP = 38;
const MARGIN_BOTTOM = 42;
const CONTENT_W = A4_W - MARGIN_X * 2;

const COLOR_INK = rgb(0.1, 0.12, 0.16);
const COLOR_MUTED = rgb(0.38, 0.42, 0.49);
const COLOR_BORDER = rgb(0.7, 0.74, 0.8);
const COLOR_LIGHT_BG = rgb(0.95, 0.96, 0.98);
const COLOR_BADGE_A = rgb(0.14, 0.2, 0.42);
const COLOR_BADGE_B = rgb(0.08, 0.36, 0.28);
const COLOR_KEY_BADGE = rgb(0.58, 0.12, 0.15);
const COLOR_WHITE = rgb(1, 1, 1);
const COLOR_LINE = rgb(0.8, 0.83, 0.88);

function optionLetter(index: number): string {
  return OPTION_LETTERS[index] ?? String.fromCharCode(65 + index);
}

function drawCenteredText(
  page: PDFPage,
  text: string,
  y: number,
  font: PDFFont,
  size: number,
  color = COLOR_INK,
) {
  const safe = toWinAnsiSafe(text);
  if (!safe) return;
  const width = font.widthOfTextAtSize(safe, size);
  page.drawText(safe, {
    x: Math.max(MARGIN_X, (A4_W - width) / 2),
    y,
    size,
    font,
    color,
  });
}

function drawFooters(doc: PDFDocument, regular: PDFFont, leftLabel: string) {
  const pages = doc.getPages();
  const total = pages.length;
  const safeLeft = toWinAnsiSafe(leftLabel);
  for (let i = 0; i < total; i++) {
    const p = pages[i];
    if (!p) continue;
    const ruleY = MARGIN_BOTTOM - 10;
    p.drawLine({
      start: { x: MARGIN_X, y: ruleY },
      end: { x: A4_W - MARGIN_X, y: ruleY },
      thickness: 0.5,
      color: COLOR_LINE,
    });
    const textY = ruleY - 12;
    p.drawText(safeLeft, {
      x: MARGIN_X,
      y: textY,
      size: 8,
      font: regular,
      color: COLOR_MUTED,
    });
    const rightText = `Halaman ${i + 1} dari ${total}`;
    const rw = regular.widthOfTextAtSize(rightText, 8);
    p.drawText(rightText, {
      x: A4_W - MARGIN_X - rw,
      y: textY,
      size: 8,
      font: regular,
      color: COLOR_MUTED,
    });
  }
}

function drawLjkPage(
  doc: PDFDocument,
  regular: PDFFont,
  bold: PDFFont,
  config: ExamConfig,
  paketLabel: "PAKET A" | "PAKET B",
  pgQuestions: readonly ExamQuestion[],
  essayCount: number,
) {
  const page = doc.addPage([A4_W, A4_H]);
  let y = A4_H - MARGIN_TOP;

  const badgeColor = paketLabel === "PAKET A" ? COLOR_BADGE_A : COLOR_BADGE_B;
  const badgeW = 72;
  const badgeH = 22;
  page.drawRectangle({
    x: A4_W - MARGIN_X - badgeW,
    y: y - badgeH + 4,
    width: badgeW,
    height: badgeH,
    color: badgeColor,
  });
  const badgeTextW = bold.widthOfTextAtSize(paketLabel, 10);
  page.drawText(paketLabel, {
    x: A4_W - MARGIN_X - badgeW + (badgeW - badgeTextW) / 2,
    y: y - 11,
    size: 10,
    font: bold,
    color: COLOR_WHITE,
  });

  page.drawText("LEMBAR JAWABAN KOMPUTER (LJK)", {
    x: MARGIN_X,
    y: y - 10,
    size: 13,
    font: bold,
    color: COLOR_INK,
  });
  y -= 23;
  page.drawText(toWinAnsiSafe(`${config.examTitle} - ${config.course}`), {
    x: MARGIN_X,
    y,
    size: 9.5,
    font: regular,
    color: COLOR_MUTED,
  });
  y -= 10;

  page.drawLine({
    start: { x: MARGIN_X, y },
    end: { x: A4_W - MARGIN_X, y },
    thickness: 1.4,
    color: COLOR_INK,
  });
  y -= 14;

  const idBoxH = 66;
  page.drawRectangle({
    x: MARGIN_X,
    y: y - idBoxH,
    width: CONTENT_W,
    height: idBoxH,
    color: COLOR_LIGHT_BG,
    borderColor: COLOR_BORDER,
    borderWidth: 0.75,
  });

  const leftColX = MARGIN_X + 10;
  const rightColX = MARGIN_X + CONTENT_W / 2 + 6;
  const idFields: Array<{ x: number; yOff: number; label: string }> = [
    {
      x: leftColX,
      yOff: 18,
      label: "Nama Lengkap : ___________________________________",
    },
    {
      x: leftColX,
      yOff: 38,
      label: "NIM / No. Ujian : _________________________________",
    },
    {
      x: leftColX,
      yOff: 56,
      label: "Kelas / Ruang  : _________________________________",
    },
    {
      x: rightColX,
      yOff: 18,
      label: `Tanggal      : ${toWinAnsiSafe(config.dateText)}`,
    },
    {
      x: rightColX,
      yOff: 38,
      label: "Tanda Tangan : _________________________",
    },
    {
      x: rightColX,
      yOff: 56,
      label: "Paraf Pengawas: ________________________",
    },
  ];
  for (const field of idFields) {
    page.drawText(field.label, {
      x: field.x,
      y: y - field.yOff,
      size: 8.5,
      font: regular,
      color: COLOR_INK,
    });
  }
  y -= idBoxH + 12;

  page.drawText("Petunjuk Pengisian:", {
    x: MARGIN_X,
    y,
    size: 8.5,
    font: bold,
    color: COLOR_INK,
  });
  page.drawCircle({
    x: MARGIN_X + 94,
    y: y + 2.5,
    size: 5.5,
    color: COLOR_INK,
  });
  page.drawText("Benar (hitamkan penuh)", {
    x: MARGIN_X + 104,
    y,
    size: 8,
    font: regular,
    color: COLOR_INK,
  });
  page.drawCircle({
    x: MARGIN_X + 216,
    y: y + 2.5,
    size: 5.5,
    borderColor: COLOR_INK,
    borderWidth: 0.8,
  });
  page.drawText("Belum diisi", {
    x: MARGIN_X + 226,
    y,
    size: 8,
    font: regular,
    color: COLOR_MUTED,
  });
  y -= 18;

  const maxOptions = pgQuestions.reduce(
    (max, q) => Math.max(max, Math.min(5, Math.max(4, q.options.length))),
    4,
  );

  if (pgQuestions.length === 0) {
    page.drawText("Tidak ada soal pilihan ganda pada paket ujian ini.", {
      x: MARGIN_X,
      y: y - 10,
      size: 9,
      font: regular,
      color: COLOR_MUTED,
    });
    return;
  }

  const colCount = pgQuestions.length > 20 ? 2 : 1;
  const rowsPerCol = Math.ceil(pgQuestions.length / colCount);
  const colW = colCount === 2 ? (CONTENT_W - 18) / 2 : CONTENT_W;
  const rowH = 22;
  const bubbleRadius = 7.2;
  const bubbleGap = 24;
  const gridTopY = y;

  for (let c = 0; c < colCount; c++) {
    const startIdx = c * rowsPerCol;
    const endIdx = Math.min(pgQuestions.length, startIdx + rowsPerCol);
    if (startIdx >= endIdx) continue;
    const boxX = MARGIN_X + c * (colW + 18);
    const boxRows = endIdx - startIdx;
    const boxH = boxRows * rowH + 26;

    page.drawRectangle({
      x: boxX,
      y: gridTopY - boxH,
      width: colW,
      height: boxH,
      borderColor: COLOR_BORDER,
      borderWidth: 0.8,
    });
    page.drawRectangle({
      x: boxX,
      y: gridTopY - 20,
      width: colW,
      height: 20,
      color: COLOR_LIGHT_BG,
      borderColor: COLOR_BORDER,
      borderWidth: 0.6,
    });
    page.drawText("No.", {
      x: boxX + 10,
      y: gridTopY - 13,
      size: 8.5,
      font: bold,
      color: COLOR_INK,
    });
    page.drawText("Pilihan Jawaban", {
      x: boxX + 46,
      y: gridTopY - 13,
      size: 8.5,
      font: bold,
      color: COLOR_INK,
    });

    for (let idx = startIdx; idx < endIdx; idx++) {
      const q = pgQuestions[idx];
      if (!q) continue;
      const localRow = idx - startIdx;
      const centerY = gridTopY - 20 - localRow * rowH - rowH / 2 - 2;
      const numText = `${idx + 1}.`;
      page.drawText(numText, {
        x: boxX + 12,
        y: centerY - 3,
        size: 9,
        font: bold,
        color: COLOR_INK,
      });

      const optionCount = Math.min(
        5,
        Math.max(2, q.options.length || maxOptions),
      );
      for (let optIdx = 0; optIdx < optionCount; optIdx++) {
        const cx = boxX + 56 + optIdx * bubbleGap;
        page.drawCircle({
          x: cx,
          y: centerY,
          size: bubbleRadius,
          borderColor: COLOR_INK,
          borderWidth: 0.85,
        });
        const letter = optionLetter(optIdx);
        const lw = bold.widthOfTextAtSize(letter, 7.5);
        page.drawText(letter, {
          x: cx - lw / 2,
          y: centerY - 2.6,
          size: 7.5,
          font: bold,
          color: COLOR_MUTED,
        });
      }
    }
  }

  const gridUsedH = rowsPerCol * rowH + 26;
  const afterGridY = gridTopY - gridUsedH - 18;
  if (afterGridY > MARGIN_BOTTOM + 58) {
    const scoreBoxH = 48;
    page.drawRectangle({
      x: MARGIN_X,
      y: afterGridY - scoreBoxH,
      width: CONTENT_W,
      height: scoreBoxH,
      borderColor: COLOR_BORDER,
      borderWidth: 0.75,
      color: COLOR_LIGHT_BG,
    });
    page.drawText("REKAP NILAI (DIISI PENGAJAR / PEMERIKSA)", {
      x: MARGIN_X + 10,
      y: afterGridY - 15,
      size: 8.5,
      font: bold,
      color: COLOR_INK,
    });
    page.drawText(
      essayCount > 0
        ? "Skor PG: ________     Skor Esai: ________     Total Nilai: ________"
        : "Jumlah Benar: ________     Skor PG: ________     Total Nilai: ________",
      {
        x: MARGIN_X + 10,
        y: afterGridY - 34,
        size: 9,
        font: regular,
        color: COLOR_INK,
      },
    );
  }
}

async function buildSingleExamPaperPdf(
  questions: readonly ExamQuestion[],
  config: ExamConfig,
  paketLabel: "PAKET A" | "PAKET B",
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const doc = await PDFDocument.create();
  doc.setTitle(
    toWinAnsiSafe(`${config.examTitle} - ${config.course} (${paketLabel})`),
  );

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const summary = computeExamSummary(questions);
  const pgQuestions = questions.filter((q) => q.type === "pg");
  const essayQuestions = questions.filter((q) => q.type === "essay");

  let page = doc.addPage([A4_W, A4_H]);
  let y = A4_H - MARGIN_TOP;

  const badgeColor = paketLabel === "PAKET A" ? COLOR_BADGE_A : COLOR_BADGE_B;
  const badgeW = 74;
  const badgeH = 22;
  page.drawRectangle({
    x: A4_W - MARGIN_X - badgeW,
    y: y - badgeH + 4,
    width: badgeW,
    height: badgeH,
    color: badgeColor,
  });
  const badgeTextW = bold.widthOfTextAtSize(paketLabel, 10);
  page.drawText(paketLabel, {
    x: A4_W - MARGIN_X - badgeW + (badgeW - badgeTextW) / 2,
    y: y - 11,
    size: 10,
    font: bold,
    color: COLOR_WHITE,
  });

  drawCenteredText(
    page,
    config.institution.toUpperCase(),
    y - 8,
    bold,
    12,
    COLOR_INK,
  );
  y -= 21;

  if (config.faculty) {
    drawCenteredText(page, config.faculty, y, regular, 9.5, COLOR_MUTED);
    y -= 15;
  }

  drawCenteredText(
    page,
    config.examTitle.toUpperCase(),
    y,
    bold,
    11,
    COLOR_INK,
  );
  y -= 10;

  page.drawLine({
    start: { x: MARGIN_X, y },
    end: { x: A4_W - MARGIN_X, y },
    thickness: 1.6,
    color: COLOR_INK,
  });
  page.drawLine({
    start: { x: MARGIN_X, y: y - 2.6 },
    end: { x: A4_W - MARGIN_X, y: y - 2.6 },
    thickness: 0.6,
    color: COLOR_INK,
  });
  y -= 16;

  const metaLeftX = MARGIN_X;
  const metaRightX = MARGIN_X + CONTENT_W * 0.54;
  const metaRows: ReadonlyArray<[string, string, string, string]> = [
    ["Mata Kuliah", config.course, "Hari / Tanggal", config.dateText],
    [
      "Dosen Pengampu",
      config.lecturer,
      "Waktu",
      `${config.durationMinutes} Menit`,
    ],
    [
      "Jumlah Soal",
      `${summary.pgCount} PG, ${summary.essayCount} Esai`,
      "Total Poin",
      `${summary.totalPoints} Poin`,
    ],
  ];

  for (const [lKey, lVal, rKey, rVal] of metaRows) {
    page.drawText(`${lKey}`, {
      x: metaLeftX,
      y,
      size: 8.5,
      font: bold,
      color: COLOR_INK,
    });
    page.drawText(`: ${toWinAnsiSafe(lVal)}`, {
      x: metaLeftX + 74,
      y,
      size: 8.5,
      font: regular,
      color: COLOR_INK,
    });
    page.drawText(`${rKey}`, {
      x: metaRightX,
      y,
      size: 8.5,
      font: bold,
      color: COLOR_INK,
    });
    page.drawText(`: ${toWinAnsiSafe(rVal)}`, {
      x: metaRightX + 68,
      y,
      size: 8.5,
      font: regular,
      color: COLOR_INK,
    });
    y -= 13.5;
  }
  y -= 4;

  const studentBoxH = 44;
  page.drawRectangle({
    x: MARGIN_X,
    y: y - studentBoxH,
    width: CONTENT_W,
    height: studentBoxH,
    color: COLOR_LIGHT_BG,
    borderColor: COLOR_BORDER,
    borderWidth: 0.75,
  });
  page.drawText("Nama : ___________________________________", {
    x: MARGIN_X + 10,
    y: y - 16,
    size: 8.5,
    font: regular,
    color: COLOR_INK,
  });
  page.drawText("NIM : ___________________________", {
    x: MARGIN_X + CONTENT_W * 0.56,
    y: y - 16,
    size: 8.5,
    font: regular,
    color: COLOR_INK,
  });
  page.drawText("Kelas : __________________________________", {
    x: MARGIN_X + 10,
    y: y - 33,
    size: 8.5,
    font: regular,
    color: COLOR_INK,
  });
  page.drawText("Tanda Tangan : __________________", {
    x: MARGIN_X + CONTENT_W * 0.56,
    y: y - 33,
    size: 8.5,
    font: regular,
    color: COLOR_INK,
  });
  y -= studentBoxH + 10;

  if (config.instructions) {
    const rawInstLines = config.instructions
      .split(/\r?\n/)
      .map((ln) => ln.trim())
      .filter((ln) => ln.length > 0);
    const wrappedInst: string[] = [];
    for (const ln of rawInstLines) {
      wrappedInst.push(...wrapTextToWidth(ln, regular, 8, CONTENT_W - 18));
    }
    if (wrappedInst.length > 0) {
      const boxH = 18 + wrappedInst.length * 10.5 + 6;
      page.drawRectangle({
        x: MARGIN_X,
        y: y - boxH,
        width: CONTENT_W,
        height: boxH,
        borderColor: COLOR_BORDER,
        borderWidth: 0.6,
      });
      page.drawText("PETUNJUK PENGERJAAN:", {
        x: MARGIN_X + 9,
        y: y - 13,
        size: 8,
        font: bold,
        color: COLOR_INK,
      });
      let iy = y - 24;
      for (const ln of wrappedInst) {
        page.drawText(ln, {
          x: MARGIN_X + 9,
          y: iy,
          size: 8,
          font: regular,
          color: COLOR_MUTED,
        });
        iy -= 10.5;
      }
      y -= boxH + 12;
    }
  }

  const ensureSpace = (needed: number) => {
    if (y - needed < MARGIN_BOTTOM + 8) {
      page = doc.addPage([A4_W, A4_H]);
      y = A4_H - MARGIN_TOP;
    }
  };

  const drawSectionBanner = (title: string) => {
    ensureSpace(34);
    const barH = 18;
    page.drawRectangle({
      x: MARGIN_X,
      y: y - barH,
      width: CONTENT_W,
      height: barH,
      color: COLOR_LIGHT_BG,
      borderColor: COLOR_BORDER,
      borderWidth: 0.6,
    });
    page.drawRectangle({
      x: MARGIN_X,
      y: y - barH,
      width: 3,
      height: barH,
      color: badgeColor,
    });
    page.drawText(title, {
      x: MARGIN_X + 9,
      y: y - 12.5,
      size: 9,
      font: bold,
      color: COLOR_INK,
    });
    y -= barH + 12;
  };

  let qNumber = 0;

  if (pgQuestions.length > 0) {
    drawSectionBanner("BAGIAN I: PILIHAN GANDA");
    for (const q of pgQuestions) {
      qNumber += 1;
      const pointTag = `[${q.points} poin]`;
      const pointTagW = regular.widthOfTextAtSize(pointTag, 8);
      const promptLines = wrapTextToWidth(
        q.prompt,
        regular,
        9.5,
        CONTENT_W - 26 - pointTagW - 8,
      );
      const optionLineGroups = q.options.map((opt, idx) => ({
        letter: optionLetter(idx),
        lines: wrapTextToWidth(opt, regular, 9, CONTENT_W - 44),
      }));

      const totalOptionLines = optionLineGroups.reduce(
        (acc, g) => acc + Math.max(1, g.lines.length),
        0,
      );
      const estimatedH =
        Math.max(1, promptLines.length) * 13 + totalOptionLines * 12 + 14;
      ensureSpace(Math.min(estimatedH, 160));

      page.drawText(`${qNumber}.`, {
        x: MARGIN_X,
        y,
        size: 9.5,
        font: bold,
        color: COLOR_INK,
      });
      page.drawText(pointTag, {
        x: A4_W - MARGIN_X - pointTagW,
        y,
        size: 8,
        font: regular,
        color: COLOR_MUTED,
      });

      for (const ln of promptLines) {
        page.drawText(ln, {
          x: MARGIN_X + 22,
          y,
          size: 9.5,
          font: regular,
          color: COLOR_INK,
        });
        y -= 13;
      }
      y -= 2;

      for (const group of optionLineGroups) {
        ensureSpace(Math.max(1, group.lines.length) * 12 + 4);
        page.drawText(`${group.letter}.`, {
          x: MARGIN_X + 24,
          y,
          size: 9,
          font: bold,
          color: COLOR_INK,
        });
        for (const optLn of group.lines) {
          page.drawText(optLn, {
            x: MARGIN_X + 40,
            y,
            size: 9,
            font: regular,
            color: COLOR_INK,
          });
          y -= 12;
        }
      }
      y -= 8;
    }
  }

  if (essayQuestions.length > 0) {
    drawSectionBanner("BAGIAN II: URAIAN / ESAI");
    for (const q of essayQuestions) {
      qNumber += 1;
      const pointTag = `[${q.points} poin]`;
      const pointTagW = regular.widthOfTextAtSize(pointTag, 8);
      const promptLines = wrapTextToWidth(
        q.prompt,
        regular,
        9.5,
        CONTENT_W - 26 - pointTagW - 8,
      );
      const answerLinesCount = 5;
      const answerBoxH = answerLinesCount * 18 + 12;
      const neededH = Math.max(1, promptLines.length) * 13 + answerBoxH + 14;
      ensureSpace(neededH);

      page.drawText(`${qNumber}.`, {
        x: MARGIN_X,
        y,
        size: 9.5,
        font: bold,
        color: COLOR_INK,
      });
      page.drawText(pointTag, {
        x: A4_W - MARGIN_X - pointTagW,
        y,
        size: 8,
        font: regular,
        color: COLOR_MUTED,
      });

      for (const ln of promptLines) {
        page.drawText(ln, {
          x: MARGIN_X + 22,
          y,
          size: 9.5,
          font: regular,
          color: COLOR_INK,
        });
        y -= 13;
      }
      y -= 4;

      const boxX = MARGIN_X + 22;
      const boxW = CONTENT_W - 22;
      page.drawRectangle({
        x: boxX,
        y: y - answerBoxH,
        width: boxW,
        height: answerBoxH,
        borderColor: COLOR_BORDER,
        borderWidth: 0.55,
      });
      for (let lineIdx = 1; lineIdx <= answerLinesCount; lineIdx++) {
        const ly = y - lineIdx * 18;
        page.drawLine({
          start: { x: boxX + 8, y: ly },
          end: { x: boxX + boxW - 8, y: ly },
          thickness: 0.45,
          color: COLOR_LINE,
        });
      }
      y -= answerBoxH + 12;
    }
  }

  if (config.includeLjkSheet) {
    drawLjkPage(
      doc,
      regular,
      bold,
      config,
      paketLabel,
      pgQuestions,
      essayQuestions.length,
    );
  }

  drawFooters(doc, regular, `${config.course} - ${paketLabel}`);
  const bytes = await doc.save();
  return { bytes, pageCount: doc.getPageCount() };
}

async function buildAnswerKeyPdf(
  paketAQuestions: readonly ExamQuestion[],
  paketBQuestions: readonly ExamQuestion[] | undefined,
  config: ExamConfig,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const doc = await PDFDocument.create();
  doc.setTitle(
    toWinAnsiSafe(`Kunci Jawaban - ${config.examTitle} - ${config.course}`),
  );

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const summary = computeExamSummary(paketAQuestions);
  const pgA = paketAQuestions.filter((q) => q.type === "pg");
  const pgB = paketBQuestions?.filter((q) => q.type === "pg") ?? [];
  const essayA = paketAQuestions.filter((q) => q.type === "essay");
  const essayB = paketBQuestions?.filter((q) => q.type === "essay") ?? [];

  let page = doc.addPage([A4_W, A4_H]);
  let y = A4_H - MARGIN_TOP;

  const badgeText = "KUNCI JAWABAN";
  const badgeW = 96;
  const badgeH = 20;
  page.drawRectangle({
    x: A4_W - MARGIN_X - badgeW,
    y: y - badgeH + 4,
    width: badgeW,
    height: badgeH,
    color: COLOR_KEY_BADGE,
  });
  const bw = bold.widthOfTextAtSize(badgeText, 8.5);
  page.drawText(badgeText, {
    x: A4_W - MARGIN_X - badgeW + (badgeW - bw) / 2,
    y: y - 9.5,
    size: 8.5,
    font: bold,
    color: COLOR_WHITE,
  });

  page.drawText("KUNCI JAWABAN & PEDOMAN PENILAIAN", {
    x: MARGIN_X,
    y: y - 9,
    size: 13,
    font: bold,
    color: COLOR_INK,
  });
  y -= 24;
  page.drawText(toWinAnsiSafe(`${config.institution} - ${config.examTitle}`), {
    x: MARGIN_X,
    y,
    size: 9.5,
    font: bold,
    color: COLOR_MUTED,
  });
  y -= 14;
  page.drawText(
    toWinAnsiSafe(
      `Mata Kuliah: ${config.course} | Dosen: ${config.lecturer} | Total Poin: ${summary.totalPoints}`,
    ),
    {
      x: MARGIN_X,
      y,
      size: 8.5,
      font: regular,
      color: COLOR_INK,
    },
  );
  y -= 10;

  if (paketBQuestions) {
    page.drawText(
      `Mode Paket Ganda aktif: Paket A & Paket B (Seed Acak: ${config.shuffleSeed})`,
      {
        x: MARGIN_X,
        y,
        size: 8,
        font: regular,
        color: COLOR_MUTED,
      },
    );
    y -= 10;
  }

  page.drawLine({
    start: { x: MARGIN_X, y },
    end: { x: A4_W - MARGIN_X, y },
    thickness: 1.3,
    color: COLOR_INK,
  });
  y -= 16;

  const ensureSpace = (needed: number) => {
    if (y - needed < MARGIN_BOTTOM + 8) {
      page = doc.addPage([A4_W, A4_H]);
      y = A4_H - MARGIN_TOP;
    }
  };

  if (pgA.length > 0) {
    page.drawText("1. TABEL KUNCI PILIHAN GANDA", {
      x: MARGIN_X,
      y,
      size: 10,
      font: bold,
      color: COLOR_INK,
    });
    y -= 14;

    const hasB = Boolean(paketBQuestions && pgB.length > 0);
    const colWidths = hasB
      ? [32, 48, 175, 48, 175, CONTENT_W - 478]
      : [36, 56, CONTENT_W - 142, 50];
    const headers = hasB
      ? ["No", "Pkt A", "Jawaban Paket A", "Pkt B", "Jawaban Paket B", "Poin"]
      : ["No", "Kunci", "Teks Jawaban Benar (Paket A)", "Poin"];

    const drawTableHeader = () => {
      const headH = 19;
      page.drawRectangle({
        x: MARGIN_X,
        y: y - headH,
        width: CONTENT_W,
        height: headH,
        color: COLOR_BADGE_A,
      });
      let cx = MARGIN_X;
      for (let i = 0; i < headers.length; i++) {
        const w = colWidths[i] ?? 40;
        const hText = headers[i] ?? "";
        page.drawText(hText, {
          x: cx + 5,
          y: y - 13,
          size: 8,
          font: bold,
          color: COLOR_WHITE,
        });
        cx += w;
      }
      y -= headH;
    };

    drawTableHeader();

    for (let i = 0; i < pgA.length; i++) {
      const qa = pgA[i];
      if (!qa) continue;
      const qb = hasB ? pgB[i] : undefined;

      const ansLetterA = optionLetter(qa.answerIndex);
      const ansTextA = toWinAnsiSafe(qa.options[qa.answerIndex] ?? "-");
      const ansLetterB = qb ? optionLetter(qb.answerIndex) : "";
      const ansTextB = qb
        ? toWinAnsiSafe(qb.options[qb.answerIndex] ?? "-")
        : "";

      const textColWidthA = (hasB ? colWidths[2] : colWidths[2]) ?? 160;
      const textColWidthB = colWidths[4] ?? 160;
      const linesA = wrapTextToWidth(ansTextA, regular, 8, textColWidthA - 10);
      const linesB = hasB
        ? wrapTextToWidth(ansTextB, regular, 8, textColWidthB - 10)
        : [];
      const rowLines = Math.max(1, linesA.length, linesB.length);
      const rowH = rowLines * 10.5 + 8;

      if (y - rowH < MARGIN_BOTTOM + 8) {
        page = doc.addPage([A4_W, A4_H]);
        y = A4_H - MARGIN_TOP;
        drawTableHeader();
      }

      if (i % 2 === 1) {
        page.drawRectangle({
          x: MARGIN_X,
          y: y - rowH,
          width: CONTENT_W,
          height: rowH,
          color: COLOR_LIGHT_BG,
        });
      }
      page.drawRectangle({
        x: MARGIN_X,
        y: y - rowH,
        width: CONTENT_W,
        height: rowH,
        borderColor: COLOR_BORDER,
        borderWidth: 0.45,
      });

      let cx = MARGIN_X;
      const drawCellText = (
        text: string,
        colW: number,
        font: PDFFont,
        color = COLOR_INK,
      ) => {
        page.drawText(text, {
          x: cx + 5,
          y: y - 12,
          size: 8.5,
          font,
          color,
        });
        cx += colW;
      };

      drawCellText(`${i + 1}`, colWidths[0] ?? 32, bold);
      drawCellText(ansLetterA, colWidths[1] ?? 48, bold, COLOR_BADGE_A);

      let ly = y - 12;
      for (const ln of linesA) {
        page.drawText(ln, {
          x: cx + 5,
          y: ly,
          size: 8,
          font: regular,
          color: COLOR_INK,
        });
        ly -= 10.5;
      }
      cx += colWidths[2] ?? 175;

      if (hasB) {
        drawCellText(ansLetterB, colWidths[3] ?? 48, bold, COLOR_BADGE_B);
        let lyB = y - 12;
        for (const ln of linesB) {
          page.drawText(ln, {
            x: cx + 5,
            y: lyB,
            size: 8,
            font: regular,
            color: COLOR_INK,
          });
          lyB -= 10.5;
        }
        cx += colWidths[4] ?? 175;
        drawCellText(`${qa.points}`, colWidths[5] ?? 34, regular);
      } else {
        drawCellText(`${qa.points}`, colWidths[3] ?? 50, regular);
      }

      y -= rowH;
    }

    y -= 16;
  }

  if (essayA.length > 0) {
    ensureSpace(40);
    page.drawText(
      pgA.length > 0
        ? "2. PEDOMAN PENILAIAN SOAL URAIAN / ESAI"
        : "1. PEDOMAN PENILAIAN SOAL URAIAN / ESAI",
      {
        x: MARGIN_X,
        y,
        size: 10,
        font: bold,
        color: COLOR_INK,
      },
    );
    y -= 14;

    for (let i = 0; i < essayA.length; i++) {
      const qa = essayA[i];
      if (!qa) continue;
      const numA = pgA.length + i + 1;
      const bIndex = essayB.findIndex((item) => item.id === qa.id);
      const numBText =
        bIndex >= 0 ? ` | Paket B No. ${pgB.length + bIndex + 1}` : "";
      const heading = `Soal No. ${numA}${numBText} (${qa.points} poin)`;
      const promptLines = wrapTextToWidth(
        `Soal: ${qa.prompt}`,
        regular,
        8.5,
        CONTENT_W - 16,
      );
      const rubricLines = wrapTextToWidth(
        `Pedoman Penilaian: ${qa.essayKey.trim() || "(Belum diisi - dinilai berdasarkan kelengkapan argumen)"}`,
        regular,
        8.5,
        CONTENT_W - 16,
      );

      const boxH =
        18 + promptLines.length * 11.5 + rubricLines.length * 11.5 + 12;
      ensureSpace(boxH + 8);

      page.drawRectangle({
        x: MARGIN_X,
        y: y - boxH,
        width: CONTENT_W,
        height: boxH,
        color: COLOR_LIGHT_BG,
        borderColor: COLOR_BORDER,
        borderWidth: 0.6,
      });
      page.drawText(toWinAnsiSafe(heading), {
        x: MARGIN_X + 8,
        y: y - 13,
        size: 9,
        font: bold,
        color: COLOR_INK,
      });

      let ry = y - 26;
      for (const ln of promptLines) {
        page.drawText(ln, {
          x: MARGIN_X + 8,
          y: ry,
          size: 8.5,
          font: regular,
          color: COLOR_MUTED,
        });
        ry -= 11.5;
      }
      ry -= 2;
      for (const ln of rubricLines) {
        page.drawText(ln, {
          x: MARGIN_X + 8,
          y: ry,
          size: 8.5,
          font: regular,
          color: COLOR_INK,
        });
        ry -= 11.5;
      }

      y -= boxH + 10;
    }
  }

  drawFooters(doc, regular, `Kunci Jawaban - ${config.course}`);
  const bytes = await doc.save();
  return { bytes, pageCount: doc.getPageCount() };
}

export async function buildExamPackPdfs(
  questions: readonly ExamQuestion[],
  config: ExamConfig,
): Promise<ExamPackPdfResult> {
  const parsedConfig = examConfigSchema.parse(config);
  if (questions.length === 0) {
    throw new Error(
      "Minimal satu soal wajib tersedia sebelum membuat paket ujian.",
    );
  }

  for (const q of questions) {
    examQuestionSchema.parse(q);
  }

  const orderedA = normalizeQuestionOrder(questions);
  const paketA = await buildSingleExamPaperPdf(
    orderedA,
    parsedConfig,
    "PAKET A",
  );

  let paketBQuestions: ExamQuestion[] | undefined;
  let paketBBytes: Uint8Array | undefined;
  let paketBPageCount: number | undefined;

  if (parsedConfig.generatePaketB) {
    paketBQuestions = createPaketBQuestions(orderedA, parsedConfig.shuffleSeed);
    const paketB = await buildSingleExamPaperPdf(
      paketBQuestions,
      parsedConfig,
      "PAKET B",
    );
    paketBBytes = paketB.bytes;
    paketBPageCount = paketB.pageCount;
  }

  const answerKey = await buildAnswerKeyPdf(
    orderedA,
    paketBQuestions,
    parsedConfig,
  );

  return {
    paketABytes: paketA.bytes,
    paketAPageCount: paketA.pageCount,
    paketBBytes,
    paketBPageCount,
    answerKeyBytes: answerKey.bytes,
    answerKeyPageCount: answerKey.pageCount,
    paketBQuestions,
  };
}

export function slugifyExamName(raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "paket-ujian";
}

export function buildExamZipBundle(
  pack: Pick<
    ExamPackPdfResult,
    "paketABytes" | "paketBBytes" | "answerKeyBytes"
  >,
  baseName: string,
): Uint8Array {
  const prefix = slugifyExamName(baseName);
  const entries: Record<string, Uint8Array> = {
    [`${prefix}-paket-a.pdf`]: pack.paketABytes,
    [`${prefix}-kunci-jawaban.pdf`]: pack.answerKeyBytes,
  };
  if (pack.paketBBytes) {
    entries[`${prefix}-paket-b.pdf`] = pack.paketBBytes;
  }
  return zipSync(entries, { level: 6 });
}
