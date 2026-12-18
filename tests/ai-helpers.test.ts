import { describe, expect, test } from "bun:test";
import {
  cosineSimilarity,
  detectPiiRegex,
  findTextBoxesForTerms,
  rankPagesBySimilarity,
  type TextBoxItem,
} from "../src/lib/pii-detect";
import { ocrSchema } from "../src/lib/schemas";

describe("detectPiiRegex", () => {
  test("returns empty array for empty text", () => {
    expect(detectPiiRegex("")).toEqual([]);
  });

  test("detects emails, Indonesian phones, 16-digit NIK, credit cards, IPv4, and URLs", () => {
    const sample = [
      "Hubungi admin@contoh.co.id atau buka https://portal.contoh.id/docs.",
      "NIK: 3201234567890123",
      "Telepon +62 812-3456-7890 atau 081398765432",
      "Kartu 4532-1234-5678-9012 dari IP 192.168.1.42",
    ].join(" ");

    const matches = detectPiiRegex(sample);

    expect(matches).toContainEqual({
      value: "https://portal.contoh.id/docs",
      label: "URL",
      score: 1,
    });
    expect(matches).toContainEqual({
      value: "admin@contoh.co.id",
      label: "EMAIL_ADDRESS",
      score: 1,
    });
    expect(matches).toContainEqual({
      value: "3201234567890123",
      label: "ID_NIK",
      score: 1,
    });
    expect(matches).toContainEqual({
      value: "+62 812-3456-7890",
      label: "PHONE_NUMBER",
      score: 1,
    });
    expect(matches).toContainEqual({
      value: "081398765432",
      label: "PHONE_NUMBER",
      score: 1,
    });
    expect(matches).toContainEqual({
      value: "4532-1234-5678-9012",
      label: "CREDIT_CARD",
      score: 1,
    });
    expect(matches).toContainEqual({
      value: "192.168.1.42",
      label: "IP_ADDRESS",
      score: 1,
    });
  });

  test("deduplicates repeated matches case-insensitively", () => {
    const sample =
      "Kirim ke User@Example.com, lalu salin ke user@example.com dan https://Contoh.ID/a serta https://contoh.id/a";

    const matches = detectPiiRegex(sample);

    const emails = matches.filter((m) => m.label === "EMAIL_ADDRESS");
    const urls = matches.filter((m) => m.label === "URL");

    expect(emails).toHaveLength(1);
    expect(urls).toHaveLength(1);
  });
});

describe("cosineSimilarity and rankPagesBySimilarity", () => {
  test("computes similarity for identical, orthogonal, opposite, and invalid vectors", () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1, 6);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 6);
    expect(cosineSimilarity([1, -1], [-1, 1])).toBeCloseTo(-1, 6);
    expect(cosineSimilarity([], [])).toBe(0);
    expect(cosineSimilarity([1, 2], [1, 2, 3])).toBe(0);
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
  });

  test("ranks pages by descending similarity, breaks ties by page number, and respects topK", () => {
    const pages = [
      { page: 3, text: "Halaman   tiga\n  tentang   pajak", embedding: [0, 1] },
      { page: 1, text: "Halaman satu tentang kontrak", embedding: [1, 0] },
      { page: 2, text: "Halaman dua juga relevan", embedding: [1, 0] },
      {
        page: 4,
        text: "A".repeat(220),
        embedding: [0.6, 0.8],
      },
    ];

    const ranked = rankPagesBySimilarity([1, 0], pages);
    expect(ranked.map((r) => r.page)).toEqual([1, 2, 4, 3]);
    expect(ranked[0]?.snippet).toBe("Halaman satu tentang kontrak");
    expect(ranked[3]?.snippet).toBe("Halaman tiga tentang pajak");
    expect(ranked[2]?.snippet.length).toBeLessThanOrEqual(200);
    expect(ranked[2]?.snippet.endsWith("...")).toBe(true);

    const topTwo = rankPagesBySimilarity([1, 0], pages, 2);
    expect(topTwo.map((r) => r.page)).toEqual([1, 2]);
    expect(rankPagesBySimilarity([1, 0], pages, 0)).toEqual([]);
  });
});

describe("findTextBoxesForTerms", () => {
  test("returns empty array when items or terms are empty", () => {
    expect(
      findTextBoxesForTerms([], [{ value: "test", label: "EMAIL_ADDRESS" }]),
    ).toEqual([]);
    expect(
      findTextBoxesForTerms([{ str: "test", x: 0, y: 0, w: 20, h: 10 }], []),
    ).toEqual([]);
  });

  test("matches single-item terms case-insensitively", () => {
    const items: TextBoxItem[] = [
      { str: "Kontak:", x: 10, y: 100, w: 40, h: 12 },
      { str: "Budi@Contoh.ID", x: 56, y: 100, w: 90, h: 12 },
    ];

    const matched = findTextBoxesForTerms(items, [
      { value: "budi@contoh.id", label: "EMAIL_ADDRESS" },
    ]);

    expect(matched).toEqual([
      {
        x: 56,
        y: 100,
        w: 90,
        h: 12,
        label: "EMAIL_ADDRESS",
        value: "budi@contoh.id",
      },
    ]);
  });

  test("merges bounding boxes across contiguous items on the same line", () => {
    const items: TextBoxItem[] = [
      { str: "0812", x: 20, y: 200, w: 30, h: 14 },
      { str: "3456", x: 56, y: 201, w: 30, h: 14 },
      { str: "7890", x: 92, y: 199, w: 32, h: 14 },
      { str: "3201", x: 20, y: 240, w: 30, h: 12 },
      { str: "-", x: 51, y: 240, w: 5, h: 12 },
      { str: "987654321098", x: 57, y: 240, w: 80, h: 12 },
    ];

    const matched = findTextBoxesForTerms(items, [
      { value: "0812 3456 7890", label: "PHONE_NUMBER" },
      { value: "3201-987654321098", label: "ID_NIK" },
    ]);

    expect(matched).toEqual([
      {
        x: 20,
        y: 199,
        w: 104,
        h: 16,
        label: "PHONE_NUMBER",
        value: "0812 3456 7890",
      },
      {
        x: 20,
        y: 240,
        w: 117,
        h: 12,
        label: "ID_NIK",
        value: "3201-987654321098",
      },
    ]);
  });
});

describe("ocrSchema", () => {
  test("accepts txt, md, and pdf output modes and rejects invalid modes", () => {
    for (const outputMode of ["txt", "md", "pdf"] as const) {
      expect(
        ocrSchema.safeParse({
          languages: ["ind", "eng"],
          outputMode,
        }).success,
      ).toBe(true);
    }

    expect(
      ocrSchema.safeParse({
        languages: ["ind"],
        outputMode: "docx",
      }).success,
    ).toBe(false);
  });
});
