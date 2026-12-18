import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import {
  type BibliographyEntry,
  buildBibliographyBibtex,
  buildBibliographyCsv,
  buildBibliographyPdf,
  buildBibliographyRis,
  type CitationRecord,
  citationRecordSchema,
  extractArxivIds,
  extractBibliographyEntries,
  extractDois,
  extractIsbns,
  formatApa7,
  formatBibtex,
  formatIeee,
  formatRis,
  parsePrimaryCitation,
  sanitizeWinAnsiText,
} from "../src/lib/citation-extractor";
import { mmToPt } from "../src/lib/pdf-math";

describe("identifier extractors", () => {
  test("extractDois finds DOIs, trims trailing punctuation, preserves balanced parens, and deduplicates", () => {
    const sample = [
      "See https://doi.org/10.1109/ACCESS.2025.3310492.",
      "Duplicate DOI: 10.1109/access.2025.3310492;",
      "Parenthesized ref (10.1016/j.compedu.2024.104988),",
      "Angle bracketed <https://doi.org/10.5555/angle.2025>.",
      "SICI DOI: 10.1002/(SICI)1097-0258(19980515)17:9<1001::AID-SIM800>.",
    ].join(" ");

    const dois = extractDois(sample);
    expect(dois).toEqual([
      "10.1109/ACCESS.2025.3310492",
      "10.1016/j.compedu.2024.104988",
      "10.5555/angle.2025",
      "10.1002/(SICI)1097-0258(19980515)17:9<1001::AID-SIM800>",
    ]);
  });

  test("extractIsbns extracts labeled ISBN-10/13 and valid bare ISBN-13 while ignoring random numbers", () => {
    const sample = [
      "ISBN-13: 978-0-13-468599-1 and duplicate 9780134685991.",
      "Classic book ISBN 0-306-40615-2 and ISBN-10: 0-8044-2957-X.",
      "Phone 081234567890 and invalid bare 978-0-13-468599-9 should be ignored.",
    ].join(" ");

    const isbns = extractIsbns(sample);
    expect(isbns).toEqual([
      "978-0-13-468599-1",
      "0-306-40615-2",
      "0-8044-2957-X",
    ]);
  });

  test("extractArxivIds extracts modern, URL, and legacy arXiv identifiers", () => {
    const sample = [
      "Preprint arXiv:2401.12345v2",
      "Mirror https://arxiv.org/abs/2305.10403 and https://arxiv.org/pdf/2401.12345v2.pdf",
      "Legacy arXiv:cs/0112017v1.",
    ].join(" ");

    expect(extractArxivIds(sample)).toEqual([
      "2401.12345v2",
      "2305.10403",
      "cs/0112017v1",
    ]);
  });
});

describe("parsePrimaryCitation", () => {
  test("extracts primary metadata from a journal first page and prefers page-1 DOI", () => {
    const page1 = [
      "Jurnal Informatika Nusantara, Vol. 12, No. 3, pp. 45-58, 2025",
      "ISSN 2460-1234 | DOI: 10.21831/jin.v12i3.55120",
      "Optimasi Pemotongan Kolom Jurnal Akademik untuk Pembaca Seluler",
      "Budi Santoso, Siti Rahma, Andi Wijaya",
      "Departemen Ilmu Komputer, Universitas Nusantara, Indonesia",
      "Abstract",
      "Reading multi-column academic PDFs on small screens is challenging.",
    ].join("\n");

    const page2 = [
      "References",
      '[1] J. Doe, "Other paper," 2021. doi: 10.1000/other.2021.01',
    ].join("\n");

    const record = parsePrimaryCitation([page1, page2], "fallback-file.pdf");

    expect(citationRecordSchema.safeParse(record).success).toBe(true);
    expect(record.title).toBe(
      "Optimasi Pemotongan Kolom Jurnal Akademik untuk Pembaca Seluler",
    );
    expect(record.authors).toContain("Budi Santoso");
    expect(record.journal).toBe("Jurnal Informatika Nusantara");
    expect(record.volume).toBe("12");
    expect(record.issue).toBe("3");
    expect(record.pages).toBe("45-58");
    expect(record.year).toBe("2025");
    expect(record.doi).toBe("10.21831/jin.v12i3.55120");
    expect(record.url).toBe("https://doi.org/10.21831/jin.v12i3.55120");
    expect(record.citeKey).toMatch(/^[A-Za-z0-9_:-]+$/);
  });

  test("extracts authors when affiliation follows a dash separator and parses labeled synthetic ISBN", () => {
    const page1 = [
      "Edge-Based Crack Detection on Precast Concrete Panels Using Lightweight CNN",
      "A. Wijaya, R. Kusuma, and D. Prasetyo - Department of Civil Engineering",
      "DOI: 10.1109/JSEN.2025.004218   |   ISBN: 978-602-1234-56-7",
      "Abstract",
      "Visual inspection of precast concrete wall panels.",
    ].join("\n");

    const record = parsePrimaryCitation([page1], "contoh-jurnal-dua-kolom.pdf");
    expect(citationRecordSchema.safeParse(record).success).toBe(true);
    expect(record.title).toBe(
      "Edge-Based Crack Detection on Precast Concrete Panels Using Lightweight CNN",
    );
    expect(record.authors).toBe("A. Wijaya, R. Kusuma, and D. Prasetyo");
    expect(record.doi).toBe("10.1109/JSEN.2025.004218");
    expect(record.isbn).toBe("978-602-1234-56-7");
    expect(record.year).toBe("2025");
  });

  test("falls back cleanly to filename when text is empty", () => {
    const record = parsePrimaryCitation([""], "skripsi_bab1_revisi-2.pdf");
    expect(citationRecordSchema.safeParse(record).success).toBe(true);
    expect(record.title).toBe("skripsi bab1 revisi 2");
    expect(record.authors).toBe("Penulis Tidak Diketahui");
  });
});

describe("extractBibliographyEntries", () => {
  test("parses IEEE bracket-numbered references with year and DOI", () => {
    const page1 = "1. Introduction\nSome academic text.";
    const page2 = [
      "References",
      '[1] A. Vaswani et al., "Attention Is All You Need," NeurIPS, 2017. https://doi.org/10.48550/arXiv.1706.03762',
      '[2] K. He, X. Zhang, S. Ren, and J. Sun, "Deep Residual Learning for Image Recognition," CVPR, 2016, doi: 10.1109/CVPR.2016.90.',
      '[3] B. Santoso, "Tata Letak Dokumen Digital," Jurnal Sistem Informasi, 2024.',
      "Appendix",
      "Extra tables not part of references.",
    ].join("\n");

    const entries = extractBibliographyEntries([page1, page2]);
    expect(entries).toHaveLength(3);
    expect(entries[0]?.index).toBe(1);
    expect(entries[0]?.year).toBe("2017");
    expect(entries[0]?.doi).toBe("10.48550/arXiv.1706.03762");
    expect(entries[0]?.title).toBe("Attention Is All You Need");

    expect(entries[1]?.year).toBe("2016");
    expect(entries[1]?.doi).toBe("10.1109/CVPR.2016.90");
    expect(entries[2]?.year).toBe("2024");
    expect(new Set(entries.map((e) => e.citeKey)).size).toBe(3);
  });

  test("parses Indonesian Daftar Pustaka numbered entries and unwraps hyphenation", () => {
    const text = [
      "Daftar Pustaka",
      "1. Rahma, S. (2023). Pengolahan Doku-\nmen Akademik Modern. Jurnal Teknologi Pendidikan, 8(2), 11-22. https://doi.org/10.1234/jtp.2023.08",
      "2. Wijaya, A., & Putri, D. (2024). Evaluasi Keterbacaan Jurnal di Perangkat Mobile. Prosiding SNTI, 44-50.",
    ].join("\n");

    const entries = extractBibliographyEntries([text]);
    expect(entries).toHaveLength(2);
    expect(entries[0]?.raw).toContain("Dokumen Akademik Modern");
    expect(entries[0]?.year).toBe("2023");
    expect(entries[0]?.doi).toBe("10.1234/jtp.2023.08");
    expect(entries[1]?.year).toBe("2024");
  });

  test("parses unnumbered APA paragraph references and returns empty when heading missing", () => {
    expect(extractBibliographyEntries(["No references here at all."])).toEqual(
      [],
    );

    const apaText = [
      "Bibliography",
      "",
      "Pratama, R. (2022). Digital library workflows. Library Review, 15(1), 5-19.",
      "",
      "Sari, N. (2024). Citation extraction heuristics. Information Studies, 9(4), 100-112. https://doi.org/10.5555/is.2024.99",
    ].join("\n");

    const entries = extractBibliographyEntries([apaText]);
    expect(entries).toHaveLength(2);
    expect(entries[0]?.authors).toBe("Pratama, R");
    expect(entries[1]?.doi).toBe("10.5555/is.2024.99");
  });
});

describe("citation formatters and exporters", () => {
  const sampleRecord: CitationRecord = {
    title: "Optimasi Pembacaan Jurnal Dua Kolom",
    authors: "Budi Santoso; Siti Rahma",
    year: "2025",
    journal: "Jurnal Informatika Nusantara",
    volume: "12",
    issue: "3",
    pages: "45-58",
    doi: "10.21831/jin.v12i3.55120",
    isbn: "",
    url: "https://doi.org/10.21831/jin.v12i3.55120",
    citeKey: "santoso2025optimasi",
  };

  test("formatApa7 formats authors, year, venue, and DOI link cleanly", () => {
    const apa = formatApa7(sampleRecord);
    expect(apa).toBe(
      "Santoso, B., & Rahma, S. (2025). Optimasi Pembacaan Jurnal Dua Kolom. Jurnal Informatika Nusantara, 12(3), 45-58. https://doi.org/10.21831/jin.v12i3.55120",
    );

    const noYear = formatApa7({ ...sampleRecord, year: "", doi: "", url: "" });
    expect(noYear).toContain("(n.d.)");
  });

  test("formatIeee formats initials-first authors, quoted title, vol/no/pp, and doi", () => {
    const ieee = formatIeee(sampleRecord);
    expect(ieee).toBe(
      'B. Santoso and S. Rahma, "Optimasi Pembacaan Jurnal Dua Kolom," Jurnal Informatika Nusantara, vol. 12, no. 3, pp. 45-58, 2025, doi: 10.21831/jin.v12i3.55120.',
    );
  });

  test("formatBibtex and formatRis produce valid structured records", () => {
    const bib = formatBibtex(sampleRecord);
    expect(bib).toContain("@article{santoso2025optimasi,");
    expect(bib).toContain("author = {Santoso, Budi and Rahma, Siti},");
    expect(bib).toContain("pages = {45--58},");
    expect(bib).toContain("doi = {10.21831/jin.v12i3.55120},");

    const ris = formatRis(sampleRecord);
    expect(ris).toContain("TY  - JOUR");
    expect(ris).toContain("AU  - Santoso, Budi");
    expect(ris).toContain("AU  - Rahma, Siti");
    expect(ris).toContain("SP  - 45");
    expect(ris).toContain("EP  - 58");
    expect(ris).toContain("ER  - ");
  });

  test("bibliography batch exporters produce valid BibTeX, RIS, and RFC-4180 CSV", () => {
    const entries: BibliographyEntry[] = [
      {
        index: 1,
        raw: 'A. Author, "Quote, with comma", 2024.',
        authors: "A. Author",
        year: "2024",
        title: 'Quote, with "comma"',
        doi: "10.1000/test1",
        citeKey: "author2024quote",
      },
      {
        index: 2,
        raw: "B. Second (2025). Plain title.",
        authors: "B. Second",
        year: "2025",
        title: "Plain title",
        doi: "",
        citeKey: "second2025plain",
      },
    ];

    const bib = buildBibliographyBibtex(entries);
    expect(bib).toContain("@misc{author2024quote,");
    expect(bib).toContain("@misc{second2025plain,");

    const ris = buildBibliographyRis(entries);
    expect(ris.match(/ER\s+-\s/g)?.length).toBe(2);

    const csv = buildBibliographyCsv(entries);
    const lines = csv.split("\n");
    expect(lines[0]).toBe("Index,CiteKey,Authors,Year,Title,DOI,Raw");
    expect(lines[1]).toContain('"Quote, with ""comma"""');
  });
});

describe("buildBibliographyPdf", () => {
  const primary: CitationRecord = {
    title: "Analisis Sitasi — Jurnal “Nusantara” & Café",
    authors: "Budi Santoso; Siti Rahma",
    year: "2025",
    journal: "Jurnal Informatika Nusantara",
    volume: "12",
    issue: "3",
    pages: "45-58",
    doi: "10.21831/jin.v12i3.55120",
    isbn: "",
    url: "https://doi.org/10.21831/jin.v12i3.55120",
    citeKey: "santoso2025analisis",
  };

  test("sanitizeWinAnsiText converts smart quotes, dashes, and accented characters safely", () => {
    const cleaned = sanitizeWinAnsiText("“Café” — Uji – αβγ");
    expect(cleaned).toBe('"Cafe" - Uji -');
  });

  test("builds valid A4 PDF for both APA 7 and IEEE styles and paginates long reference lists", async () => {
    const manyEntries: BibliographyEntry[] = Array.from(
      { length: 35 },
      (_, i) => ({
        index: i + 1,
        raw: `Penulis ${i + 1} (2024). Judul Referensi Panjang Nomor ${i + 1} tentang Pengolahan Dokumen Akademik dan Ekstraksi Sitasi Otomatis. Jurnal Nasional, 10(${i + 1}), 1-15. https://doi.org/10.1234/ref.2024.${i + 1}`,
        authors: `Penulis ${i + 1}`,
        year: "2024",
        title: `Judul Referensi Panjang Nomor ${i + 1}`,
        doi: `10.1234/ref.2024.${i + 1}`,
        citeKey: `penulis2024ref${i + 1}`,
      }),
    );

    const apaPdf = await buildBibliographyPdf(primary, manyEntries, "apa7");
    expect(apaPdf.pageCount).toBeGreaterThanOrEqual(2);
    const loadedApa = await PDFDocument.load(apaPdf.bytes);
    expect(loadedApa.getPageCount()).toBe(apaPdf.pageCount);
    const apaSize = loadedApa.getPages()[0]?.getSize();
    expect(apaSize?.width).toBeCloseTo(mmToPt(210), 2);
    expect(apaSize?.height).toBeCloseTo(mmToPt(297), 2);

    const ieeePdf = await buildBibliographyPdf(
      primary,
      manyEntries.slice(0, 3),
      "ieee",
    );
    expect(ieeePdf.pageCount).toBe(1);
    const loadedIeee = await PDFDocument.load(ieeePdf.bytes);
    expect(loadedIeee.getPageCount()).toBe(1);

    const emptyPdf = await buildBibliographyPdf(primary, [], "apa7");
    expect(emptyPdf.pageCount).toBe(1);
  });
});
