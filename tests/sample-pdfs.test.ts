import { describe, expect, test } from "bun:test";
import { unzlibSync } from "fflate";
import {
  PDFArray,
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFString,
  PDFTextField,
} from "pdf-lib";
import { extractAdvisorNotesFromPdf } from "../src/lib/advisor-notes";
import { evaluateTenderAuditRow } from "../src/lib/indonesian-standards";
import { detectPiiRegex } from "../src/lib/pii-detect";
import { estimateImageDpi } from "../src/lib/print-media";
import {
  generateSampleAuditSet,
  generateSampleComparePair,
  generateSampleContactSheetSet,
  generateSamplePdfBytes,
  generateSamplePdfFile,
  generateSampleRevisionSet,
  SAMPLE_PDF_CATALOG,
  type SamplePdfId,
} from "../src/lib/sample-pdfs";
import { pdfFileSchema } from "../src/lib/schemas";
import { extractFlashcardsFromPages } from "../src/lib/study-tools";

const ALL_SAMPLE_IDS: readonly SamplePdfId[] = [
  "takeoff-denah",
  "skripsi-draft",
  "handout-slides",
  "book-spread",
  "flashcard-article",
  "advisor-annotated",
  "dark-slide",
  "two-column-journal",
  "booklet-brochure",
  "bleed-poster",
  "print-dpi-check",
  "form-sample",
  "redact-letter",
];

function decodeHexLiteral(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  let out = "";
  for (let i = 0; i + 1 < clean.length; i += 2) {
    out += String.fromCharCode(Number.parseInt(clean.slice(i, i + 2), 16));
  }
  return out;
}

function extractPageDrawnText(doc: PDFDocument, pageIndex: number): string {
  const page = doc.getPage(pageIndex);
  const contents = page.node.Contents();
  if (!contents) {
    return "";
  }

  const streams: PDFRawStream[] = [];
  if (contents instanceof PDFRawStream) {
    streams.push(contents);
  } else if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i++) {
      const item = contents.lookup(i);
      if (item instanceof PDFRawStream) {
        streams.push(item);
      }
    }
  }

  const decoder = new TextDecoder("latin1");
  const lines: string[] = [];

  for (const stream of streams) {
    const filter = stream.dict.get(PDFName.of("Filter"));
    const isFlate =
      filter instanceof PDFName && filter.asString() === "/FlateDecode";
    const rawBytes = isFlate
      ? unzlibSync(stream.getContents())
      : stream.getContents();
    const contentStr = decoder.decode(rawBytes);

    for (const match of contentStr.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) {
      if (match[1]) {
        lines.push(decodeHexLiteral(match[1]));
      }
    }
    for (const match of contentStr.matchAll(/\(([^()]*)\)\s*Tj/g)) {
      if (match[1]) {
        lines.push(match[1]);
      }
    }
  }

  return lines.join("\n");
}

describe("SAMPLE_PDF_CATALOG", () => {
  test("defines metadata for all 13 sample PDF IDs", () => {
    expect(Object.keys(SAMPLE_PDF_CATALOG).sort()).toEqual(
      [...ALL_SAMPLE_IDS].sort(),
    );

    for (const id of ALL_SAMPLE_IDS) {
      const meta = SAMPLE_PDF_CATALOG[id];
      expect(meta.id).toBe(id);
      expect(meta.filename.endsWith(".pdf")).toBe(true);
      expect(meta.label.trim().length).toBeGreaterThan(3);
      expect(meta.guide.trim().length).toBeGreaterThan(20);
    }
  });
});

describe("single-file sample PDF generators", () => {
  const expectedPageCounts: Record<SamplePdfId, number> = {
    "takeoff-denah": 1,
    "skripsi-draft": 6,
    "handout-slides": 4,
    "book-spread": 4,
    "flashcard-article": 2,
    "advisor-annotated": 2,
    "dark-slide": 3,
    "two-column-journal": 2,
    "booklet-brochure": 8,
    "bleed-poster": 1,
    "print-dpi-check": 1,
    "form-sample": 1,
    "redact-letter": 1,
  };

  test.each(ALL_SAMPLE_IDS)(
    "generates a valid loadable PDF and File for %s",
    async (id) => {
      const bytes = await generateSamplePdfBytes(id);
      expect(bytes.byteLength).toBeGreaterThan(500);
      expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe("%PDF-");

      const doc = await PDFDocument.load(bytes);
      expect(doc.getPageCount()).toBe(expectedPageCounts[id]);

      const file = await generateSamplePdfFile(id);
      expect(file.name).toBe(SAMPLE_PDF_CATALOG[id].filename);
      expect(file.type).toBe("application/pdf");
      expect(file.size).toBe(bytes.byteLength);
      expect(pdfFileSchema.safeParse(file).success).toBe(true);
    },
  );

  test("takeoff-denah is A3 landscape with 10 m calibration bar, K1-K4, and P1-P3", async () => {
    const doc = await PDFDocument.load(
      await generateSamplePdfBytes("takeoff-denah"),
    );
    const { width, height } = doc.getPage(0).getSize();
    expect(width).toBeCloseTo(1190.55, 1);
    expect(height).toBeCloseTo(841.89, 1);

    const text = extractPageDrawnText(doc, 0);
    expect(text).toContain("DENAH STRUKTUR PRECAST - SKALA 1:100");
    expect(text).toContain("10.00 m (Skala 1:100)");
    expect(text).toContain("K1");
    expect(text).toContain("K4");
    expect(text).toContain("PANEL P1");
    expect(text).toContain("PANEL P3");
  });

  test("skripsi-draft contains all 6 thesis sections across 6 A4 pages", async () => {
    const doc = await PDFDocument.load(
      await generateSamplePdfBytes("skripsi-draft"),
    );
    const pageTexts = Array.from({ length: doc.getPageCount() }, (_, i) =>
      extractPageDrawnText(doc, i),
    );
    expect(pageTexts[0]).toContain("SKRIPSI");
    expect(pageTexts[1]).toContain("KATA PENGANTAR");
    expect(pageTexts[2]).toContain("DAFTAR ISI");
    expect(pageTexts[3]).toContain("PENDAHULUAN");
    expect(pageTexts[4]).toContain("TINJAUAN PUSTAKA");
    expect(pageTexts[5]).toContain("DAFTAR PUSTAKA");
  });

  test("handout-slides and dark-slide use 16:9 landscape dimensions (960x540)", async () => {
    const handout = await PDFDocument.load(
      await generateSamplePdfBytes("handout-slides"),
    );
    expect(handout.getPage(0).getSize()).toEqual({ width: 960, height: 540 });
    expect(extractPageDrawnText(handout, 0)).toContain("Mekanika Bahan");
    expect(extractPageDrawnText(handout, 3)).toContain("Latihan Soal");

    const dark = await PDFDocument.load(
      await generateSamplePdfBytes("dark-slide"),
    );
    expect(dark.getPage(0).getSize()).toEqual({ width: 960, height: 540 });
  });

  test("book-spread has 3 landscape spreads (842x595) plus 1 blank white A4 page", async () => {
    const doc = await PDFDocument.load(
      await generateSamplePdfBytes("book-spread"),
    );
    for (let i = 0; i < 3; i++) {
      const { width, height } = doc.getPage(i).getSize();
      expect(width).toBe(842);
      expect(height).toBe(595);
    }
    const blankPage = doc.getPage(3);
    expect(blankPage.getSize().width).toBeCloseTo(595.28, 1);
    expect(blankPage.getSize().height).toBeCloseTo(841.89, 1);
    expect(blankPage.node.Contents()).toBeUndefined();
  });

  test("flashcard-article yields at least 8 flashcards via extractFlashcardsFromPages", async () => {
    const doc = await PDFDocument.load(
      await generateSamplePdfBytes("flashcard-article"),
    );
    const pages = [0, 1].map((idx) => ({
      page: idx + 1,
      text: extractPageDrawnText(doc, idx),
    }));
    const cards = extractFlashcardsFromPages(pages, "contoh");
    expect(cards.length).toBeGreaterThanOrEqual(8);
  });

  test("advisor-annotated embeds >= 4 real PDF /Annots extracted cleanly by advisor-notes", async () => {
    const bytes = await generateSamplePdfBytes("advisor-annotated");
    const doc = await PDFDocument.load(bytes);
    const subtypes: string[] = [];
    const authors: string[] = [];
    const contents: string[] = [];

    for (let p = 0; p < doc.getPageCount(); p++) {
      const annots = doc.getPage(p).node.lookup(PDFName.of("Annots"), PDFArray);
      expect(annots.size()).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < annots.size(); i++) {
        const annot = annots.lookup(i, PDFDict);
        const subtype = annot.lookup(PDFName.of("Subtype"), PDFName).asString();
        const author = annot.lookup(PDFName.of("T"), PDFString).decodeText();
        const body = annot
          .lookup(PDFName.of("Contents"), PDFString)
          .decodeText();
        const modDate = annot.lookup(PDFName.of("M"), PDFString).decodeText();

        subtypes.push(subtype);
        authors.push(author);
        contents.push(body);
        expect(modDate).toMatch(/^D:2026/);
      }
    }

    expect(subtypes.length).toBeGreaterThanOrEqual(4);
    expect(subtypes).toContain("/Text");
    expect(subtypes).toContain("/Highlight");
    expect(authors.every((a) => a === "Dr. Budi Santoso")).toBe(true);
    expect(contents.every((c) => c.length > 20)).toBe(true);

    const extracted = await extractAdvisorNotesFromPdf(bytes);
    expect(extracted).toHaveLength(4);
    expect(extracted.map((n) => n.page)).toEqual([1, 1, 2, 2]);
    expect(extracted.map((n) => n.subtype)).toContain("Text");
    expect(extracted.map((n) => n.subtype)).toContain("Highlight");
    expect(extracted.every((n) => n.author === "Dr. Budi Santoso")).toBe(true);
  });

  test("two-column-journal contains DOI, ISBN, table metrics, and 4 citations", async () => {
    const doc = await PDFDocument.load(
      await generateSamplePdfBytes("two-column-journal"),
    );
    const fullText = `${extractPageDrawnText(doc, 0)}\n${extractPageDrawnText(doc, 1)}`;
    expect(fullText).toContain("DOI: 10.1109/JSEN.2025.004218");
    expect(fullText).toContain("ISBN: 978-602-1234-56-7");
    expect(fullText).toContain("Abstract");
    expect(fullText).toContain("References");
    expect(fullText).toContain("[1]");
    expect(fullText).toContain("[4]");
  });

  test("print-dpi-check embeds a low-resolution PNG raster below 150 DPI", async () => {
    const doc = await PDFDocument.load(
      await generateSamplePdfBytes("print-dpi-check"),
    );
    const page = doc.getPage(0);
    const { width: pageW, height: pageH } = page.getSize();
    const resources = page.node.Resources();
    expect(resources).toBeDefined();
    const xObjects = resources?.lookupMaybe(PDFName.of("XObject"), PDFDict);
    expect(xObjects).toBeDefined();

    let foundLowDpiImage = false;
    for (const [, ref] of xObjects?.entries() ?? []) {
      const stream = doc.context.lookup(ref);
      if (!(stream instanceof PDFRawStream)) continue;
      const subtype = stream.dict.get(PDFName.of("Subtype"));
      if (subtype instanceof PDFName && subtype.asString() === "/Image") {
        const imgW = stream.dict
          .lookup(PDFName.of("Width"), PDFNumber)
          .asNumber();
        const imgH = stream.dict
          .lookup(PDFName.of("Height"), PDFNumber)
          .asNumber();
        const estimated = estimateImageDpi(imgW, imgH, pageW, pageH);
        expect(estimated).toBeGreaterThan(0);
        expect(estimated).toBeLessThan(150);
        foundLowDpiImage = true;
      }
    }
    expect(foundLowDpiImage).toBe(true);
  });

  test("form-sample includes expected AcroForm text fields and checkboxes", async () => {
    const doc = await PDFDocument.load(
      await generateSamplePdfBytes("form-sample"),
    );
    const form = doc.getForm();
    const fields = form.getFields();
    const names = fields.map((f) => f.getName());

    expect(names).toEqual(
      expect.arrayContaining([
        "Nama Lengkap",
        "NIM / NIP",
        "Program Studi",
        "Setuju Syarat",
        "Lampirkan KTP",
      ]),
    );
    expect(form.getField("Nama Lengkap")).toBeInstanceOf(PDFTextField);
    expect(form.getField("NIM / NIP")).toBeInstanceOf(PDFTextField);
    expect(form.getField("Program Studi")).toBeInstanceOf(PDFTextField);
    expect(form.getField("Setuju Syarat")).toBeInstanceOf(PDFCheckBox);
    expect(form.getField("Lampirkan KTP")).toBeInstanceOf(PDFCheckBox);
  });

  test("redact-letter contains realistic dummy PII detected by detectPiiRegex", async () => {
    const doc = await PDFDocument.load(
      await generateSamplePdfBytes("redact-letter"),
    );
    const text = extractPageDrawnText(doc, 0);
    const matches = detectPiiRegex(text);
    const byLabel = new Map(matches.map((m) => [m.label, m.value]));

    expect(byLabel.get("ID_NIK")).toBe("3273011205980004");
    expect(byLabel.get("EMAIL_ADDRESS")).toBe("budi.santoso@contoh.id");
    expect(byLabel.get("PHONE_NUMBER")).toBe("0812-3456-7890");
    expect(byLabel.get("CREDIT_CARD")).toBe("1234-5678-9012-3456");
  });
});

describe("multi-file sample PDF generators", () => {
  test("generateSampleComparePair returns distinct Rev A and Rev B floor plan PDFs", async () => {
    const [revA, revB] = await generateSampleComparePair();
    expect(pdfFileSchema.safeParse(revA).success).toBe(true);
    expect(pdfFileSchema.safeParse(revB).success).toBe(true);

    const docA = await PDFDocument.load(await revA.arrayBuffer());
    const docB = await PDFDocument.load(await revB.arrayBuffer());
    expect(docA.getPageCount()).toBe(1);
    expect(docB.getPageCount()).toBe(1);

    const textA = extractPageDrawnText(docA, 0);
    const textB = extractPageDrawnText(docB, 0);
    expect(textA).toContain("6.00 m");
    expect(textA).not.toContain("B-04");
    expect(textB).toContain("6.50 m");
    expect(textB).toContain("B-04");
  });

  test("generateSampleRevisionSet returns 3 PDFs with drawing number and Rev A/B/C", async () => {
    const files = await generateSampleRevisionSet();
    expect(files).toHaveLength(3);

    const expectedRevs = ["REV: A", "REV: B", "REV: C"];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      expect(file).toBeDefined();
      if (!file) continue;
      expect(pdfFileSchema.safeParse(file).success).toBe(true);
      const doc = await PDFDocument.load(await file.arrayBuffer());
      expect(doc.getPageCount()).toBe(1);
      const text = extractPageDrawnText(doc, 0);
      expect(text).toContain("NO. GAMBAR: STR-PC-101");
      expect(text).toContain(expectedRevs[i] ?? "");
    }
  });

  test("generateSampleAuditSet returns 1 clean, 1 no-text scan, and 1 dirty-metadata PDF", async () => {
    const files = await generateSampleAuditSet();
    expect(files).toHaveLength(3);
    const [cleanFile, scanFile, dirtyFile] = files;
    expect(cleanFile && scanFile && dirtyFile).toBeTruthy();
    if (!cleanFile || !scanFile || !dirtyFile) return;

    const cleanDoc = await PDFDocument.load(await cleanFile.arrayBuffer());
    const cleanText = extractPageDrawnText(cleanDoc, 0);
    expect(Boolean(cleanDoc.getAuthor() || cleanDoc.getCreator())).toBe(false);
    expect(cleanText.length).toBeGreaterThan(40);
    expect(
      evaluateTenderAuditRow(
        {
          name: cleanFile.name,
          bytes: cleanFile.size,
          pageCount: cleanDoc.getPageCount(),
          isEncrypted: false,
          hasAuthorOrCreator: Boolean(
            cleanDoc.getAuthor() || cleanDoc.getCreator(),
          ),
          sampleTextChars: cleanText.length,
        },
        10,
      ).status,
    ).toBe("siap");

    const scanDoc = await PDFDocument.load(await scanFile.arrayBuffer());
    const scanText = extractPageDrawnText(scanDoc, 0);
    expect(scanDoc.getPageCount()).toBe(1);
    expect(scanText).toBe("");
    expect(
      evaluateTenderAuditRow(
        {
          name: scanFile.name,
          bytes: scanFile.size,
          pageCount: scanDoc.getPageCount(),
          isEncrypted: false,
          hasAuthorOrCreator: Boolean(
            scanDoc.getAuthor() || scanDoc.getCreator(),
          ),
          sampleTextChars: scanText.length,
        },
        10,
      ).needsOcr,
    ).toBe(true);

    const dirtyDoc = await PDFDocument.load(await dirtyFile.arrayBuffer());
    expect(Boolean(dirtyDoc.getAuthor())).toBe(true);
    expect(Boolean(dirtyDoc.getCreator())).toBe(true);
    expect(
      evaluateTenderAuditRow(
        {
          name: dirtyFile.name,
          bytes: dirtyFile.size,
          pageCount: dirtyDoc.getPageCount(),
          isEncrypted: false,
          hasAuthorOrCreator: Boolean(
            dirtyDoc.getAuthor() || dirtyDoc.getCreator(),
          ),
          sampleTextChars: extractPageDrawnText(dirtyDoc, 0).length,
        },
        10,
      ).hasMetadata,
    ).toBe(true);
  });

  test("generateSampleContactSheetSet returns 4 A5 design card PDFs", async () => {
    const files = await generateSampleContactSheetSet();
    expect(files).toHaveLength(4);
    const names = new Set<string>();

    for (const file of files) {
      expect(pdfFileSchema.safeParse(file).success).toBe(true);
      names.add(file.name);
      const doc = await PDFDocument.load(await file.arrayBuffer());
      expect(doc.getPageCount()).toBe(1);
      const { width, height } = doc.getPage(0).getSize();
      expect(width).toBeCloseTo(419.53, 1);
      expect(height).toBeCloseTo(595.28, 1);
    }
    expect(names.size).toBe(4);
  });
});
