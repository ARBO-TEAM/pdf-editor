import { describe, expect, test } from "bun:test";
import { unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import {
  buildExamPackPdfs,
  buildExamZipBundle,
  cloneSampleExamQuestions,
  computeExamSummary,
  createPaketBQuestions,
  DEFAULT_EXAM_CONFIG,
  type ExamQuestion,
  examConfigSchema,
  examQuestionSchema,
  SAMPLE_EXAM_QUESTIONS,
} from "../src/lib/exam-sheet";

describe("examConfigSchema & examQuestionSchema", () => {
  test("accepts DEFAULT_EXAM_CONFIG and every sample question", () => {
    expect(examConfigSchema.safeParse(DEFAULT_EXAM_CONFIG).success).toBe(true);
    expect(SAMPLE_EXAM_QUESTIONS.length).toBe(6);
    for (const q of SAMPLE_EXAM_QUESTIONS) {
      expect(examQuestionSchema.safeParse(q).success).toBe(true);
    }
  });

  test("rejects invalid config fields and out-of-range numeric bounds", () => {
    expect(
      examConfigSchema.safeParse({ ...DEFAULT_EXAM_CONFIG, institution: " " })
        .success,
    ).toBe(false);
    expect(
      examConfigSchema.safeParse({
        ...DEFAULT_EXAM_CONFIG,
        durationMinutes: 5,
      }).success,
    ).toBe(false);
    expect(
      examConfigSchema.safeParse({
        ...DEFAULT_EXAM_CONFIG,
        durationMinutes: 400,
      }).success,
    ).toBe(false);
    expect(
      examConfigSchema.safeParse({
        ...DEFAULT_EXAM_CONFIG,
        shuffleSeed: 0,
      }).success,
    ).toBe(false);
    expect(
      examConfigSchema.safeParse({
        ...DEFAULT_EXAM_CONFIG,
        shuffleSeed: 100000,
      }).success,
    ).toBe(false);
  });

  test("rejects PG question with blank option or invalid answerIndex", () => {
    expect(
      examQuestionSchema.safeParse({
        id: "pg-bad-opt",
        type: "pg",
        prompt: "Soal PG",
        options: ["A", "", "C", "D"],
        answerIndex: 0,
        essayKey: "",
        points: 10,
      }).success,
    ).toBe(false);

    expect(
      examQuestionSchema.safeParse({
        id: "pg-bad-idx",
        type: "pg",
        prompt: "Soal PG",
        options: ["A", "B", "C", "D"],
        answerIndex: 4,
        essayKey: "",
        points: 10,
      }).success,
    ).toBe(false);
  });
});

describe("computeExamSummary", () => {
  test("counts PG, Essay, total questions, and total points accurately", () => {
    expect(computeExamSummary(SAMPLE_EXAM_QUESTIONS)).toEqual({
      pgCount: 4,
      essayCount: 2,
      totalQuestions: 6,
      totalPoints: 100,
    });
  });
});

describe("createPaketBQuestions", () => {
  test("is deterministic for the same seed and does not mutate input", () => {
    const original = cloneSampleExamQuestions();
    const snapshot = structuredClone(original);

    const run1 = createPaketBQuestions(original, 2026);
    const run2 = createPaketBQuestions(original, 2026);

    expect(run1).toEqual(run2);
    expect(original).toEqual(snapshot);
  });

  test("shuffles questions and options while preserving exact correct option text across many seeds", () => {
    const originalById = new Map(SAMPLE_EXAM_QUESTIONS.map((q) => [q.id, q]));
    const distinctPermutations = new Set<string>();

    for (let seed = 101; seed <= 125; seed++) {
      const paketB = createPaketBQuestions(SAMPLE_EXAM_QUESTIONS, seed);
      expect(paketB.length).toBe(SAMPLE_EXAM_QUESTIONS.length);
      expect(new Set(paketB.map((q) => q.id))).toEqual(
        new Set(originalById.keys()),
      );

      distinctPermutations.add(
        paketB.map((q) => `${q.id}:${q.answerIndex}`).join("|"),
      );

      for (const qB of paketB) {
        const qA = originalById.get(qB.id);
        expect(qA).toBeDefined();
        if (!qA || qA.type !== "pg") continue;

        expect(qB.options.length).toBe(qA.options.length);
        expect([...qB.options].sort()).toEqual([...qA.options].sort());

        const expectedCorrectText = qA.options[qA.answerIndex];
        const remappedCorrectText = qB.options[qB.answerIndex];
        expect(remappedCorrectText).toBe(expectedCorrectText);
      }
    }

    expect(distinctPermutations.size).toBeGreaterThan(5);
  });
});

describe("buildExamPackPdfs & buildExamZipBundle", () => {
  test("generates valid Paket A, Paket B, LJK, and Answer Key PDFs plus ZIP bundle", async () => {
    const packWithLjk = await buildExamPackPdfs(
      SAMPLE_EXAM_QUESTIONS,
      DEFAULT_EXAM_CONFIG,
    );
    const packWithoutLjk = await buildExamPackPdfs(SAMPLE_EXAM_QUESTIONS, {
      ...DEFAULT_EXAM_CONFIG,
      includeLjkSheet: false,
    });

    expect(packWithLjk.paketABytes.byteLength).toBeGreaterThan(1000);
    expect(packWithLjk.paketBBytes?.byteLength).toBeGreaterThan(1000);
    expect(packWithLjk.answerKeyBytes.byteLength).toBeGreaterThan(800);
    expect(packWithLjk.paketBQuestions?.length).toBe(
      SAMPLE_EXAM_QUESTIONS.length,
    );
    expect(packWithLjk.paketAPageCount).toBe(
      packWithoutLjk.paketAPageCount + 1,
    );
    expect(packWithLjk.paketBPageCount).toBe(
      (packWithoutLjk.paketBPageCount ?? 0) + 1,
    );

    const docA = await PDFDocument.load(packWithLjk.paketABytes);
    const docB = await PDFDocument.load(packWithLjk.paketBBytes as Uint8Array);
    const docKey = await PDFDocument.load(packWithLjk.answerKeyBytes);
    expect(packWithLjk.paketBPageCount).toBeDefined();
    expect(docA.getPageCount()).toBe(packWithLjk.paketAPageCount);
    expect(docB.getPageCount()).toBe(packWithLjk.paketBPageCount ?? -1);
    expect(docKey.getPageCount()).toBe(packWithLjk.answerKeyPageCount);

    const { width, height } = docA.getPage(0).getSize();
    expect(Math.round(width)).toBe(595);
    expect(Math.round(height)).toBe(842);

    const zipBytes = buildExamZipBundle(packWithLjk, "UTS Algoritma");
    const unzipped = unzipSync(zipBytes);
    const names = Object.keys(unzipped).sort();
    expect(names).toEqual([
      "uts-algoritma-kunci-jawaban.pdf",
      "uts-algoritma-paket-a.pdf",
      "uts-algoritma-paket-b.pdf",
    ]);

    for (const fileBytes of Object.values(unzipped)) {
      const loaded = await PDFDocument.load(fileBytes);
      expect(loaded.getPageCount()).toBeGreaterThanOrEqual(1);
    }
  });

  test("omits Paket B PDF and ZIP entry when generatePaketB is false", async () => {
    const pack = await buildExamPackPdfs(SAMPLE_EXAM_QUESTIONS, {
      ...DEFAULT_EXAM_CONFIG,
      generatePaketB: false,
    });

    expect(pack.paketBBytes).toBeUndefined();
    expect(pack.paketBPageCount).toBeUndefined();
    expect(pack.paketBQuestions).toBeUndefined();

    const unzipped = unzipSync(buildExamZipBundle(pack, "Kuis 1"));
    expect(Object.keys(unzipped).sort()).toEqual([
      "kuis-1-kunci-jawaban.pdf",
      "kuis-1-paket-a.pdf",
    ]);
  });

  test("paginates cleanly for large exams with 25 PG (5 options) and 4 Essay questions", async () => {
    const bigExam: ExamQuestion[] = [
      ...Array.from({ length: 25 }, (_, i) => ({
        id: `big-pg-${i + 1}`,
        type: "pg" as const,
        prompt: `Pertanyaan pilihan ganda ke-${i + 1}: manakah pernyataan paling tepat terkait struktur data dan kompleksitas asimtotik?`,
        options: [
          `Opsi A untuk soal ${i + 1}`,
          `Opsi B untuk soal ${i + 1}`,
          `Opsi C untuk soal ${i + 1}`,
          `Opsi D untuk soal ${i + 1}`,
          `Opsi E untuk soal ${i + 1}`,
        ],
        answerIndex: i % 5,
        essayKey: "",
        points: 2,
      })),
      ...Array.from({ length: 4 }, (_, i) => ({
        id: `big-essay-${i + 1}`,
        type: "essay" as const,
        prompt: `Uraikan analisis algoritma ke-${i + 1} lengkap dengan kompleksitas ruang dan waktu.`,
        options: [],
        answerIndex: 0,
        essayKey: `Rubrik penilaian soal esai ${i + 1}: penjelasan benar (12.5 poin).`,
        points: 12.5,
      })),
    ];

    const pack = await buildExamPackPdfs(bigExam, DEFAULT_EXAM_CONFIG);
    expect(pack.paketAPageCount).toBeGreaterThanOrEqual(3);
    expect(pack.answerKeyPageCount).toBeGreaterThanOrEqual(1);
  });

  test("throws when question list is empty", async () => {
    await expect(buildExamPackPdfs([], DEFAULT_EXAM_CONFIG)).rejects.toThrow(
      "Minimal satu soal wajib tersedia",
    );
  });
});
