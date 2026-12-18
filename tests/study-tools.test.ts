import { describe, expect, test } from "bun:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { parseCsv } from "../src/lib/rab";
import {
  bookSplitConfigSchema,
  buildBookSplitPdf,
  buildFlashcardPdf,
  computeDuplexBackSlot,
  computeInkCoveragePercent,
  computeSpreadHalves,
  DEFAULT_BOOK_SPLIT_CONFIG,
  extractFlashcardsFromPages,
  type FlashcardItem,
  flashcardItemSchema,
  formatFlashcardsAnkiCsv,
  isBlankPageByCoverage,
} from "../src/lib/study-tools";

function makeSolidRgba(
  pixelCount: number,
  r: number,
  g: number,
  b: number,
  a = 255,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixelCount * 4);
  for (let i = 0; i < pixelCount; i++) {
    const o = i * 4;
    out[o] = r;
    out[o + 1] = g;
    out[o + 2] = b;
    out[o + 3] = a;
  }
  return out;
}

describe("computeInkCoveragePercent & isBlankPageByCoverage", () => {
  test("returns 0% for all-white image and 50% for half-black half-white image", () => {
    const allWhite = makeSolidRgba(100, 255, 255, 255);
    expect(computeInkCoveragePercent(allWhite)).toBe(0);
    expect(isBlankPageByCoverage(0, 0.4)).toBe(true);

    const halfBlack = new Uint8ClampedArray(100 * 4);
    for (let i = 0; i < 100; i++) {
      const v = i < 50 ? 0 : 255;
      const o = i * 4;
      halfBlack[o] = v;
      halfBlack[o + 1] = v;
      halfBlack[o + 2] = v;
      halfBlack[o + 3] = 255;
    }
    expect(computeInkCoveragePercent(halfBlack)).toBe(50);
    expect(isBlankPageByCoverage(50, 0.4)).toBe(false);
  });

  test("treats fully transparent pixels as white paper and empty buffer as 0%", () => {
    const transparent = makeSolidRgba(20, 0, 0, 0, 0);
    expect(computeInkCoveragePercent(transparent)).toBe(0);
    expect(computeInkCoveragePercent(new Uint8ClampedArray(0))).toBe(0);
  });

  test("respects threshold boundary strictly (< threshold)", () => {
    expect(isBlankPageByCoverage(0.39, 0.4)).toBe(true);
    expect(isBlankPageByCoverage(0.4, 0.4)).toBe(false);
  });
});

describe("computeSpreadHalves", () => {
  test("returns left then right for LTR and right then left for RTL at 45/55 ratio", () => {
    const ltr = computeSpreadHalves(1000, 700, 45, "ltr");
    expect(ltr).toEqual([
      { x: 0, y: 0, width: 450, height: 700 },
      { x: 450, y: 0, width: 550, height: 700 },
    ]);

    const rtl = computeSpreadHalves(1000, 700, 45, "rtl");
    expect(rtl).toEqual([
      { x: 450, y: 0, width: 550, height: 700 },
      { x: 0, y: 0, width: 450, height: 700 },
    ]);
  });
});

describe("bookSplitConfigSchema", () => {
  test("accepts defaults and rejects out-of-range ratio and threshold", () => {
    expect(
      bookSplitConfigSchema.safeParse(DEFAULT_BOOK_SPLIT_CONFIG).success,
    ).toBe(true);
    expect(
      bookSplitConfigSchema.safeParse({
        ...DEFAULT_BOOK_SPLIT_CONFIG,
        splitRatioPercent: 30,
      }).success,
    ).toBe(false);
    expect(
      bookSplitConfigSchema.safeParse({
        ...DEFAULT_BOOK_SPLIT_CONFIG,
        blankThresholdPercent: 6,
      }).success,
    ).toBe(false);
  });
});

describe("buildBookSplitPdf", () => {
  test("splits landscape spread into 2 pages, keeps portrait page whole, and skips blank pages", async () => {
    const src = await PDFDocument.create();
    const font = await src.embedFont(StandardFonts.Helvetica);

    const spreadPage = src.addPage([842, 595]);
    spreadPage.drawText("Halaman Kiri", { x: 40, y: 300, size: 14, font });
    spreadPage.drawText("Halaman Kanan", { x: 500, y: 300, size: 14, font });

    src.addPage([595, 842]);

    const portraitPage = src.addPage([595, 842]);
    portraitPage.drawText("Halaman Potret", { x: 60, y: 400, size: 14, font });

    const srcBytes = await src.save();
    const buffer = srcBytes.slice().buffer;

    const result = await buildBookSplitPdf(
      buffer,
      {
        splitSpreads: true,
        readingOrder: "ltr",
        splitRatioPercent: 45,
        skipPortraitPages: true,
        removeBlankPages: true,
        blankThresholdPercent: 0.4,
      },
      new Set([2]),
    );

    expect(result.outputPages).toBe(3);
    expect(result.removedBlankCount).toBe(1);
    expect(result.splitCount).toBe(1);

    const outDoc = await PDFDocument.load(result.bytes);
    expect(outDoc.getPageCount()).toBe(3);
    expect(outDoc.getPage(0).getSize().width).toBeCloseTo(842 * 0.45, 1);
    expect(outDoc.getPage(1).getSize().width).toBeCloseTo(842 * 0.55, 1);
    expect(outDoc.getPage(2).getSize().width).toBeCloseTo(595, 1);
  });

  test("splits RTL spreads in reversed width order and handles empty content spread", async () => {
    const src = await PDFDocument.create();
    src.addPage([1000, 600]);
    const buffer = (await src.save()).slice().buffer;

    const result = await buildBookSplitPdf(
      buffer,
      {
        ...DEFAULT_BOOK_SPLIT_CONFIG,
        readingOrder: "rtl",
        splitRatioPercent: 40,
        removeBlankPages: false,
      },
      new Set(),
    );

    expect(result.outputPages).toBe(2);
    const outDoc = await PDFDocument.load(result.bytes);
    expect(outDoc.getPage(0).getSize().width).toBeCloseTo(600, 1);
    expect(outDoc.getPage(1).getSize().width).toBeCloseTo(400, 1);
  });
});

describe("extractFlashcardsFromPages", () => {
  test("extracts colon definitions, adalah/merupakan sentences, Q&A pairs, and deduplicates", () => {
    const pages = [
      {
        page: 1,
        text: [
          "Fotosintesis: Proses tumbuhan hijau mengubah cahaya matahari menjadi energi kimia.",
          "Mitokondria adalah organel sel yang berfungsi sebagai pusat respirasi seluler.",
          "Osmosis merupakan perpindahan molekul pelarut melalui membran semipermeabel.",
          "Q: Apa fungsi ribosom di dalam sel?",
          "A: Mensintesis protein berdasarkan kode genetik mRNA.",
          "Pertanyaan: Mengapa klorofil berwarna hijau?",
          "Jawaban: Karena memantulkan cahaya hijau dan menyerap merah serta biru.",
        ].join("\n"),
      },
      {
        page: 2,
        text: [
          "fotosintesis: Duplikat definisi yang harus diabaikan oleh deduplikasi.",
          "Gambar 1: Ilustrasi sel tumbuhan yang bukan istilah definisi.",
          "https://contoh.ac.id/materi",
          "Hal ini adalah kalimat umum yang tidak cocok menjadi istilah flashcard.",
        ].join("\n"),
      },
    ];

    const cards = extractFlashcardsFromPages(pages, "Biologi");
    expect(cards).toHaveLength(5);
    expect(cards.map((c) => c.front)).toEqual([
      "Fotosintesis",
      "Mitokondria",
      "Osmosis",
      "Apa fungsi ribosom di dalam sel?",
      "Mengapa klorofil berwarna hijau?",
    ]);
    expect(cards[0]?.back).toContain("cahaya matahari");
    expect(cards[1]?.back).toContain("respirasi seluler");
    expect(cards[2]?.back).toContain("membran semipermeabel");
    expect(cards[3]?.back).toBe(
      "Mensintesis protein berdasarkan kode genetik mRNA.",
    );
    expect(cards.every((c) => c.tag === "Biologi")).toBe(true);
    expect(cards.every((c) => c.sourcePage === 1)).toBe(true);
  });

  test("caps auto-extracted cards at 60", () => {
    const lines = Array.from(
      { length: 80 },
      (_, idx) =>
        `Istilah ${idx + 1}: Penjelasan ringkas untuk istilah nomor ${idx + 1} pada modul kuliah.`,
    ).join("\n");
    const cards = extractFlashcardsFromPages([{ page: 1, text: lines }]);
    expect(cards).toHaveLength(60);
  });
});

describe("formatFlashcardsAnkiCsv & flashcardItemSchema", () => {
  test("produces RFC-4180 CSV with quoted commas, escaped quotes, and multiline text", () => {
    const cards: FlashcardItem[] = [
      {
        id: "1",
        front: 'Hukum "Newton", I',
        back: "Benda diam tetap diam\njika resultan gaya = 0",
        tag: "Fisika",
      },
      {
        id: "2",
        front: "Kecepatan",
        back: "Perpindahan per satuan waktu",
        tag: "Fisika",
      },
    ];

    const csv = formatFlashcardsAnkiCsv(cards);
    expect(csv.startsWith("Front,Back,Tags\n")).toBe(true);
    expect(csv).toContain('"Hukum ""Newton"", I"');
    const parsed = parseCsv(csv);
    expect(parsed).toEqual([
      ["Front", "Back", "Tags"],
      [
        'Hukum "Newton", I',
        "Benda diam tetap diam\njika resultan gaya = 0",
        "Fisika",
      ],
      ["Kecepatan", "Perpindahan per satuan waktu", "Fisika"],
    ]);
  });

  test("validates required front and back via flashcardItemSchema", () => {
    expect(
      flashcardItemSchema.safeParse({
        front: "Istilah",
        back: "Definisi",
        tag: "Bab1",
      }).success,
    ).toBe(true);
    expect(
      flashcardItemSchema.safeParse({ front: "   ", back: "Definisi", tag: "" })
        .success,
    ).toBe(false);
  });
});

describe("buildFlashcardPdf & computeDuplexBackSlot", () => {
  test("mirrors left/right columns for duplex back sheet", () => {
    expect(computeDuplexBackSlot(0)).toEqual({ row: 0, col: 1 });
    expect(computeDuplexBackSlot(1)).toEqual({ row: 0, col: 0 });
    expect(computeDuplexBackSlot(2)).toEqual({ row: 1, col: 1 });
    expect(computeDuplexBackSlot(7)).toEqual({ row: 3, col: 0 });
  });

  test("generates front+back duplex A4 pairs (2 pages for <=8 cards, 4 pages for 9 cards)", async () => {
    const makeCards = (count: number): FlashcardItem[] =>
      Array.from({ length: count }, (_, idx) => ({
        id: `c-${idx + 1}`,
        front: `Istilah ke-${idx + 1} dengan “kutipan” — panjang`,
        back: `Penjelasan lengkap untuk kartu ke-${idx + 1} agar terbungkus rapi di dalam kotak cetak A4 bolak-balik.`,
        tag: "Kalkulus",
        sourcePage: idx + 1,
      }));

    const oneSheet = await buildFlashcardPdf(makeCards(3), "Catatan Kalkulus");
    expect(oneSheet.pageCount).toBe(2);
    const pdf1 = await PDFDocument.load(oneSheet.bytes);
    expect(pdf1.getPageCount()).toBe(2);
    expect(pdf1.getPage(0).getSize().width).toBeCloseTo(595.28, 1);
    expect(pdf1.getPage(0).getSize().height).toBeCloseTo(841.89, 1);

    const twoSheets = await buildFlashcardPdf(makeCards(9), "Catatan Kalkulus");
    expect(twoSheets.pageCount).toBe(4);
    const pdf2 = await PDFDocument.load(twoSheets.bytes);
    expect(pdf2.getPageCount()).toBe(4);
  });
});
