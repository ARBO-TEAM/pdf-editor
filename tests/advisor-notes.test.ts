import { describe, expect, test } from "bun:test";
import { PDFDocument, PDFHexString, PDFName, PDFString } from "pdf-lib";
import {
  type AdvisorNoteItem,
  advisorChecklistMetaSchema,
  buildAdvisorChecklistCsv,
  buildAdvisorChecklistPdf,
  decodePdfTextObject,
  extractAdvisorNotesFromPdf,
  formatPdfDate,
  sanitizeWinAnsi,
} from "../src/lib/advisor-notes";

async function createAnnotatedPdf(): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const page1 = doc.addPage([595.28, 841.89]);
  const page2 = doc.addPage([595.28, 841.89]);

  const ctx = doc.context;

  const popupForText = ctx.obj({
    Type: "Annot",
    Subtype: "Popup",
    Rect: [300, 700, 480, 780],
    Contents: PDFString.of("Perbaiki rumusan masalah di Bab 1."),
  });
  const popupForTextRef = ctx.register(popupForText);

  const textAnnot = ctx.obj({
    Type: "Annot",
    Subtype: "Text",
    Rect: [50, 750, 74, 774],
    T: PDFString.of("Dr. Siti Rahma"),
    Contents: PDFString.of("Perbaiki rumusan masalah di Bab 1."),
    Subj: PDFString.of("Catatan"),
    M: PDFString.of("D:20261218143025+07'00'"),
    Popup: popupForTextRef,
  });
  const textAnnotRef = ctx.register(textAnnot);
  popupForText.set(PDFName.of("Parent"), textAnnotRef);

  const highlightPopup = ctx.obj({
    Type: "Annot",
    Subtype: "Popup",
    Rect: [300, 600, 480, 680],
    Contents: PDFHexString.fromText("Tambahkan sitasi jurnal 2024 — wajib!"),
  });
  const highlightPopupRef = ctx.register(highlightPopup);

  const highlightAnnot = ctx.obj({
    Type: "Annot",
    Subtype: "Highlight",
    Rect: [60, 650, 260, 670],
    T: PDFHexString.fromText("Prof. Budi Santoso"),
    M: PDFString.of("D:20261217091500Z"),
    Popup: highlightPopupRef,
  });
  const highlightAnnotRef = ctx.register(highlightAnnot);
  highlightPopup.set(PDFName.of("Parent"), highlightAnnotRef);

  const linkAnnot = ctx.obj({
    Type: "Annot",
    Subtype: "Link",
    Rect: [60, 500, 180, 520],
    Contents: PDFString.of("Should be ignored"),
  });
  const widgetAnnot = ctx.obj({
    Type: "Annot",
    Subtype: "Widget",
    Rect: [60, 450, 180, 470],
    Contents: PDFString.of("Form widget ignored"),
  });

  page1.node.set(
    PDFName.of("Annots"),
    ctx.obj([
      textAnnotRef,
      popupForTextRef,
      highlightAnnotRef,
      highlightPopupRef,
      ctx.register(linkAnnot),
      ctx.register(widgetAnnot),
    ]),
  );

  const freeTextAnnot = ctx.obj({
    Type: "Annot",
    Subtype: "FreeText",
    Rect: [70, 700, 320, 740],
    T: PDFString.of("Dr. Siti Rahma"),
    Contents: PDFString.of("Tabel 3.1 belum merujuk sumber data."),
    M: PDFString.of("D:20261218"),
  });
  const standalonePopup = ctx.obj({
    Type: "Annot",
    Subtype: "Popup",
    Rect: [300, 500, 480, 560],
    T: PDFString.of("Penguji 2"),
    Contents: PDFString.of("Periksa kembali uji reliabilitas."),
  });

  page2.node.set(
    PDFName.of("Annots"),
    ctx.obj([ctx.register(freeTextAnnot), ctx.register(standalonePopup)]),
  );

  const bytes = await doc.save();
  return new Uint8Array(bytes).slice().buffer;
}

describe("decodePdfTextObject", () => {
  test("decodes PDFString, UTF-16BE PDFHexString with FEFF BOM, and UTF-8 BOM safely", () => {
    expect(decodePdfTextObject(PDFString.of("Revisi Bab 2"))).toBe(
      "Revisi Bab 2",
    );

    const utf16Hex = PDFHexString.fromText("Perbaiki grafik — Bab 4");
    expect(decodePdfTextObject(utf16Hex)).toBe("Perbaiki grafik — Bab 4");

    const utf8Hex = PDFHexString.of("EFBBBF48616C6F20526576697369");
    expect(decodePdfTextObject(utf8Hex)).toBe("Halo Revisi");

    expect(decodePdfTextObject(undefined)).toBe("");
    expect(decodePdfTextObject(PDFName.of("Highlight"))).toBe("");
  });
});

describe("formatPdfDate", () => {
  test("formats standard PDF dates with and without time cleanly", () => {
    expect(formatPdfDate("D:20261218143025+07'00'")).toBe("18 Des 2026, 14:30");
    expect(formatPdfDate("D:20260305")).toBe("05 Mar 2026");
    expect(formatPdfDate("D:202601090805Z")).toBe("09 Jan 2026, 08:05");
    expect(formatPdfDate("")).toBe("");
    expect(formatPdfDate("18/12/2026")).toBe("18/12/2026");
  });
});

describe("extractAdvisorNotesFromPdf", () => {
  test("extracts markup annotations across pages, deduplicates popups, and skips Link/Widget", async () => {
    const buffer = await createAnnotatedPdf();
    const notes = await extractAdvisorNotesFromPdf(buffer);

    expect(notes).toHaveLength(4);

    expect(notes[0]).toMatchObject({
      page: 1,
      subtype: "Text",
      author: "Dr. Siti Rahma",
      content: "Perbaiki rumusan masalah di Bab 1.",
      dateLabel: "18 Des 2026, 14:30",
      done: false,
      priority: "sedang",
    });

    expect(notes[1]).toMatchObject({
      page: 1,
      subtype: "Highlight",
      author: "Prof. Budi Santoso",
      content: "Tambahkan sitasi jurnal 2024 — wajib!",
      dateLabel: "17 Des 2026, 09:15",
      done: false,
    });

    expect(notes[2]).toMatchObject({
      page: 2,
      subtype: "FreeText",
      author: "Dr. Siti Rahma",
      content: "Tabel 3.1 belum merujuk sumber data.",
      dateLabel: "18 Des 2026",
    });

    expect(notes[3]).toMatchObject({
      page: 2,
      subtype: "Popup",
      author: "Penguji 2",
      content: "Periksa kembali uji reliabilitas.",
    });
  });

  test("returns an empty array for a PDF without annotations", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([595.28, 841.89]);
    const bytes = await doc.save();

    const notes = await extractAdvisorNotesFromPdf(bytes);
    expect(notes).toEqual([]);
  });
});

describe("buildAdvisorChecklistCsv", () => {
  test("produces RFC-4180 CSV with UTF-8 BOM and proper quote/newline escaping", () => {
    const items: AdvisorNoteItem[] = [
      {
        id: "n-1",
        page: 3,
        subtype: "Highlight",
        author: "Dr. Budi, M.Sc.",
        content: 'Ubah istilah "validasi",\nlalu tambah referensi.',
        dateLabel: "18 Des 2026",
        done: false,
        priority: "tinggi",
      },
      {
        id: "n-2",
        page: 7,
        subtype: "Manual",
        author: "Dosen Pembimbing",
        content: "Rapikan spasi daftar pustaka.",
        dateLabel: "18 Des 2026",
        done: true,
        priority: "rendah",
      },
    ];

    const csv = buildAdvisorChecklistCsv(items);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("\r\n");
    expect(csv).toContain('"Dr. Budi, M.Sc."');
    expect(csv).toContain(
      '"Ubah istilah ""validasi"",\nlalu tambah referensi."',
    );
    expect(csv).toContain("Tinggi,Belum");
    expect(csv).toContain("Rendah,Selesai");
  });
});

describe("advisorChecklistMetaSchema & buildAdvisorChecklistPdf", () => {
  test("validates metadata schema bounds", () => {
    expect(
      advisorChecklistMetaSchema.safeParse({
        studentName: "Rina Kartika",
        nim: "21051204018",
        thesisTitle: "Optimasi Model Prediksi",
        advisorName: "Dr. Siti Rahma",
        includeDone: true,
      }).success,
    ).toBe(true);

    expect(
      advisorChecklistMetaSchema.safeParse({
        studentName: "A".repeat(121),
        nim: "",
        thesisTitle: "",
        advisorName: "",
        includeDone: true,
      }).success,
    ).toBe(false);
  });

  test("sanitizes non-WinAnsi characters safely for pdf-lib", () => {
    const cleaned = sanitizeWinAnsi("Cek “kutipan” — uji 🚀 selesai…");
    expect(cleaned).toContain('"kutipan"');
    expect(cleaned).toContain(" - ");
    expect(cleaned).toContain("...");
    expect(cleaned).not.toContain("🚀");
  });

  test("builds valid A4 multi-page checklist PDF with WinAnsi safety and includeDone filter", async () => {
    const manyNotes: AdvisorNoteItem[] = Array.from({ length: 28 }, (_, i) => ({
      id: `item-${i + 1}`,
      page: i + 1,
      subtype: i % 2 === 0 ? "Highlight" : "Text",
      author: "Prof. Dr. Hendra Wijaya",
      content: `Revisi ke-${i + 1}: Periksa konsistensi “metode” — tambah data uji 🚀 untuk memastikan hasil sesuai standar penulisan ilmiah di Bab ${(i % 5) + 1}.`,
      dateLabel: "18 Des 2026, 10:00",
      done: i < 10,
      priority: i % 3 === 0 ? "tinggi" : i % 3 === 1 ? "sedang" : "rendah",
    }));

    const fullResult = await buildAdvisorChecklistPdf(manyNotes, {
      studentName: "Rina Kartika",
      nim: "21051204018",
      thesisTitle: "Analisis Efisiensi Energi pada Bangunan Kampus",
      advisorName: "Prof. Dr. Hendra Wijaya",
      includeDone: true,
    });

    expect(fullResult.pageCount).toBeGreaterThan(1);
    const loadedFull = await PDFDocument.load(fullResult.bytes);
    expect(loadedFull.getPageCount()).toBe(fullResult.pageCount);
    const size = loadedFull.getPages()[0]?.getSize();
    expect(size?.width).toBeCloseTo(595.28, 1);
    expect(size?.height).toBeCloseTo(841.89, 1);

    const pendingOnlyResult = await buildAdvisorChecklistPdf(manyNotes, {
      studentName: "Rina Kartika",
      nim: "21051204018",
      thesisTitle: "",
      advisorName: "",
      includeDone: false,
    });

    expect(pendingOnlyResult.pageCount).toBeGreaterThanOrEqual(1);
    expect(pendingOnlyResult.pageCount).toBeLessThanOrEqual(
      fullResult.pageCount,
    );
  });
});
