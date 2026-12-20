import { describe, expect, test } from "bun:test";
import {
  buildJournalMarkdown,
  buildJournalTableCsv,
  cleanAcademicText,
  DEFAULT_JOURNAL_EXTRACT_CONFIG,
  detectJournalSections,
  extractNumericTablesFromText,
  journalExtractConfigSchema,
} from "../src/lib/journal-extract";
import { parseCsv } from "../src/lib/rab";
import { APP_ROUTES } from "../src/routes";

describe("journalExtractConfigSchema", () => {
  test("applies expected defaults when parsed from empty object", () => {
    const parsed = journalExtractConfigSchema.parse({});
    expect(parsed).toEqual(DEFAULT_JOURNAL_EXTRACT_CONFIG);
    expect(parsed).toEqual({
      includeFrontmatter: true,
      includePageMarkers: false,
      includeTablesInMarkdown: true,
      stripHyphenation: true,
    });
  });

  test("rejects non-boolean option values", () => {
    expect(
      journalExtractConfigSchema.safeParse({ includeFrontmatter: "yes" })
        .success,
    ).toBe(false);
  });
});

describe("cleanAcademicText", () => {
  test("rejoins hyphenated line breaks when stripHyphenation is enabled", () => {
    const raw =
      "Penerapan algorit-\nma pembelajar-\nan mesin pada data\u00AD\njurnal ilmiah.";
    expect(cleanAcademicText(raw, true)).toBe(
      "Penerapan algoritma pembelajaran mesin pada datajurnal ilmiah.",
    );
  });

  test("preserves hyphenated line breaks when stripHyphenation is disabled", () => {
    const raw = "Penerapan algorit-\nma untuk prediksi.";
    expect(cleanAcademicText(raw, false)).toBe(
      "Penerapan algorit-\nma untuk prediksi.",
    );
  });

  test("normalizes CRLF, non-breaking spaces, and excessive blank lines", () => {
    const raw =
      "  Baris\u00A0satu   dengan   spasi  \r\n\r\n\r\n\r\nBaris dua  ";
    expect(cleanAcademicText(raw, true)).toBe(
      "Baris satu dengan spasi\n\nBaris dua",
    );
  });
});

describe("detectJournalSections", () => {
  test("detects English academic sections with Arabic and Roman numbering across pages", () => {
    const pages = [
      [
        "Abstract: This paper evaluates lightweight transformers.",
        "I. INTRODUCTION",
        "Transformers require significant compute for edge inference.",
        "2.1 Related Work",
        "Prior distillation methods focused on vision backbones.",
      ].join("\n"),
      [
        "3. Methodology",
        "We quantize weights to 4-bit integers during calibration.",
        "4. Results",
        "Accuracy stays within 0.4% of the full precision baseline.",
        "5. Discussion",
        "Latency drops significantly on mobile CPUs.",
        "6. Conclusion",
        "Edge deployment becomes practical without server offload.",
        "References",
        "[1] Vaswani et al., Attention Is All You Need, 2017.",
      ].join("\n"),
    ];

    const sections = detectJournalSections(pages);
    expect(sections.map((s) => s.key)).toEqual([
      "abstract",
      "introduction",
      "related-work",
      "methodology",
      "results",
      "discussion",
      "conclusion",
      "references",
    ]);
    expect(sections[0]?.content).toContain("lightweight transformers");
    expect(sections[0]?.pageStart).toBe(1);
    expect(sections[3]?.pageStart).toBe(2);
    expect(sections[3]?.wordCount).toBe(8);
  });

  test("detects Indonesian academic sections including BAB prefixes", () => {
    const pages = [
      [
        "Abstrak",
        "Penelitian ini menganalisis kualitas air sungai.",
        "BAB I PENDAHULUAN",
        "Pencemaran air menjadi isu penting di perkotaan.",
        "BAB II TINJAUAN PUSTAKA",
        "Indeks kualitas air diukur dari pH dan DO.",
        "BAB III METODOLOGI",
        "Pengambilan sampel dilakukan pada lima titik.",
        "BAB IV HASIL",
        "Nilai pH rata-rata berada pada rentang 6.8 hingga 7.4.",
        "Pembahasan",
        "Kondisi hilir dipengaruhi limbah domestik.",
        "Kesimpulan",
        "Kualitas air masih memenuhi baku mutu kelas II.",
        "Daftar Pustaka",
        "Kementerian LHK, 2021.",
      ].join("\n"),
    ];

    const sections = detectJournalSections(pages);
    expect(sections.map((s) => s.key)).toEqual([
      "abstract",
      "introduction",
      "related-work",
      "methodology",
      "results",
      "discussion",
      "conclusion",
      "references",
    ]);
    expect(sections[0]?.title).toBe("Abstrak");
    expect(sections[1]?.title).toBe("BAB I PENDAHULUAN");
    expect(sections[7]?.title).toBe("Daftar Pustaka");
  });

  test("falls back to single Isi Dokumen section when no standard headings exist", () => {
    const sections = detectJournalSections([
      "Catatan kuliah minggu pertama tentang struktur data pohon biner.",
      "Lanjutan pembahasan mengenai penelusuran preorder dan inorder.",
    ]);

    expect(sections).toHaveLength(1);
    expect(sections[0]?.title).toBe("Isi Dokumen");
    expect(sections[0]?.key).toBe("document");
    expect(sections[0]?.pageStart).toBe(1);
    expect(sections[0]?.wordCount).toBe(16);
  });

  test("inserts page markers when includePageMarkers is true without inflating wordCount", () => {
    const pages = [
      "1. Introduction\nFirst page sentence.",
      "Second page continuation.",
    ];

    const withMarkers = detectJournalSections(pages, {
      includePageMarkers: true,
    });
    const withoutMarkers = detectJournalSections(pages, {
      includePageMarkers: false,
    });

    expect(withMarkers[0]?.content).toContain("[Halaman 2]");
    expect(withoutMarkers[0]?.content).not.toContain("[Halaman 2]");
    expect(withMarkers[0]?.wordCount).toBe(withoutMarkers[0]?.wordCount);
  });

  test("returns empty array for empty pages", () => {
    expect(detectJournalSections(["   ", "\n\n"])).toEqual([]);
  });
});

describe("extractNumericTablesFromText", () => {
  test("extracts multi-space numeric tables with caption and headers", () => {
    const page = [
      "Table 1. Comparison of Classification Models",
      "Model         Accuracy   Recall   F1-Score",
      "Model A       92.4       88.1     0.90",
      "Model B       94.8       91.5     0.93",
      "Model C       95.2       93.0     0.94",
    ].join("\n");

    const tables = extractNumericTablesFromText([page]);
    expect(tables).toHaveLength(1);
    expect(tables[0]?.title).toBe(
      "Table 1. Comparison of Classification Models",
    );
    expect(tables[0]?.page).toBe(1);
    expect(tables[0]?.headers).toEqual([
      "Model",
      "Accuracy",
      "Recall",
      "F1-Score",
    ]);
    expect(tables[0]?.rows).toEqual([
      ["Model A", "92.4", "88.1", "0.90"],
      ["Model B", "94.8", "91.5", "0.93"],
      ["Model C", "95.2", "93.0", "0.94"],
    ]);
  });

  test("extracts pipe-delimited and tab-delimited tables across multiple pages", () => {
    const page1 = [
      "Tabel 1: Hasil Uji Kuat Tekan",
      "Sampel | Umur (hari) | Kuat Tekan (MPa)",
      "--- | --- | ---",
      "K-250 | 7 | 18.4",
      "K-250 | 28 | 26.7",
    ].join("\n");

    const page2 = [
      "Metode\tPresisi\tRecall\tF1",
      "SVM\t87.5%\t85.2%\t0.86",
      "Random Forest\t91.2%\t90.4%\t0.91",
    ].join("\n");

    const tables = extractNumericTablesFromText([page1, page2]);
    expect(tables).toHaveLength(2);
    expect(tables[0]?.page).toBe(1);
    expect(tables[0]?.headers).toEqual([
      "Sampel",
      "Umur (hari)",
      "Kuat Tekan (MPa)",
    ]);
    expect(tables[0]?.rows).toHaveLength(2);

    expect(tables[1]?.page).toBe(2);
    expect(tables[1]?.headers).toEqual(["Metode", "Presisi", "Recall", "F1"]);
    expect(tables[1]?.rows[1]).toEqual([
      "Random Forest",
      "91.2%",
      "90.4%",
      "0.91",
    ]);
  });

  test("extracts single-space PDF.js label + numeric column rows without matching prose", () => {
    const page = [
      "This paragraph mentions 2023 and 2024 in normal narrative text.",
      "Table 2: Latency Benchmark",
      "Model Accuracy F1 Latency",
      "ResNet 50 92.4 0.91 14.2ms",
      "MobileNet V3 89.7 0.88 5.4ms",
      "Another closing paragraph discussing the results in detail.",
    ].join("\n");

    const tables = extractNumericTablesFromText([page]);
    expect(tables).toHaveLength(1);
    expect(tables[0]?.title).toBe("Table 2: Latency Benchmark");
    expect(tables[0]?.headers).toEqual(["Model", "Accuracy", "F1", "Latency"]);
    expect(tables[0]?.rows).toEqual([
      ["ResNet 50", "92.4", "0.91", "14.2ms"],
      ["MobileNet V3", "89.7", "0.88", "5.4ms"],
    ]);
  });

  test("aligns numeric suffix labels against header column count", () => {
    const page = [
      "Model Accuracy F1 Latency",
      "ResNet 50 92.4 0.91 14.2ms",
      "ResNet 101 93.8 0.93 22.1ms",
    ].join("\n");

    const tables = extractNumericTablesFromText([page]);
    expect(tables).toHaveLength(1);
    expect(tables[0]?.headers).toEqual(["Model", "Accuracy", "F1", "Latency"]);
    expect(tables[0]?.rows).toEqual([
      ["ResNet 50", "92.4", "0.91", "14.2ms"],
      ["ResNet 101", "93.8", "0.93", "22.1ms"],
    ]);
  });
});

describe("buildJournalMarkdown", () => {
  test("generates YAML frontmatter, H2 sections, and Markdown pipe tables", () => {
    const sections = detectJournalSections([
      "Abstract\nRingkasan penelitian singkat.\n1. Introduction\nLatar belakang masalah penelitian.",
    ]);
    const tables = extractNumericTablesFromText([
      "Model   Acc   F1\nCNN   91.2   0.90\nViT   94.5   0.94",
    ]);

    const md = buildJournalMarkdown("jurnal-ai.pdf", sections, tables, {
      includeFrontmatter: true,
      includePageMarkers: false,
      includeTablesInMarkdown: true,
      stripHyphenation: true,
    });

    expect(md).toContain('---\ntitle: "jurnal-ai"');
    expect(md).toContain('source_file: "jurnal-ai.pdf"');
    expect(md).toContain("sections: 2");
    expect(md).toContain("total_words: 7");
    expect(md).toContain("## Abstract");
    expect(md).toContain("## 1. Introduction");
    expect(md).toContain("## Tabel Terdeteksi");
    expect(md).toContain("| Model | Acc | F1 |");
    expect(md).toContain("| CNN | 91.2 | 0.90 |");
  });

  test("omits frontmatter and tables when disabled in config", () => {
    const sections = detectJournalSections(["Abstract\nIsi abstrak."]);
    const tables = extractNumericTablesFromText(["A   B\nX   1.0\nY   2.0"]);

    const md = buildJournalMarkdown("paper.pdf", sections, tables, {
      includeFrontmatter: false,
      includePageMarkers: false,
      includeTablesInMarkdown: false,
      stripHyphenation: true,
    });

    expect(md.startsWith("# paper")).toBe(true);
    expect(md).not.toContain("source_file:");
    expect(md).not.toContain("## Tabel Terdeteksi");
  });
});

describe("buildJournalTableCsv", () => {
  test("produces UTF-8 BOM RFC-4180 CSV with proper quoting", () => {
    const csv = buildJournalTableCsv({
      id: "table-1",
      title: "Tabel 1",
      page: 1,
      headers: ["Model, Variant", 'Note "A"', "Score"],
      rows: [
        ["CNN, Base", 'Best "top-1"', "94.2"],
        ["ViT\nSmall", "Plain", "95.0"],
      ],
    });

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("\r\n");

    const parsed = parseCsv(csv.slice(1));
    expect(parsed).toEqual([
      ["Model, Variant", 'Note "A"', "Score"],
      ["CNN, Base", 'Best "top-1"', "94.2"],
      ["ViT\nSmall", "Plain", "95.0"],
    ]);
  });
});

describe("academic route registration", () => {
  test("registers all academic routes including cover and audit inside AKADEMIK group", () => {
    const academicPaths = APP_ROUTES.filter(
      (route) => route.group === "AKADEMIK",
    ).map((route) => route.path);

    expect(academicPaths).toEqual([
      "/skripsi",
      "/handout",
      "/book-split",
      "/flashcard",
      "/revisi-dosen",
      "/invert-pdf",
      "/jurnal-mobile",
      "/sitasi",
      "/cheat-sheet",
      "/lembar-ujian",
      "/ekstrak-jurnal",
      "/cover-skripsi",
      "/audit-skripsi",
    ]);
  });
});
