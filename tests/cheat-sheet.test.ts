import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import {
  buildCheatSheetPdf,
  CHEAT_SHEET_ACCENT_THEMES,
  type CheatSheetConfig,
  type CheatSheetSection,
  cheatSheetConfigSchema,
  cloneSampleCheatSheetSections,
  DEFAULT_CHEAT_SHEET_CONFIG,
  extractCheatSheetSectionsFromText,
  SAMPLE_CHEAT_SHEET_SECTIONS,
  toWinAnsiSafe,
} from "../src/lib/cheat-sheet";

describe("cheatSheetConfigSchema", () => {
  test("accepts valid default config and boundary values", () => {
    expect(
      cheatSheetConfigSchema.safeParse(DEFAULT_CHEAT_SHEET_CONFIG).success,
    ).toBe(true);
    expect(
      cheatSheetConfigSchema.safeParse({
        ...DEFAULT_CHEAT_SHEET_CONFIG,
        columns: 3,
        fontSizePt: 6,
        paperSize: "Letter",
        orientation: "landscape",
        accentTheme: "emerald",
        showBorders: false,
        maxPages: 4,
      }).success,
    ).toBe(true);
  });

  test("rejects invalid title, font size, columns, and page limit", () => {
    expect(
      cheatSheetConfigSchema.safeParse({
        ...DEFAULT_CHEAT_SHEET_CONFIG,
        title: "   ",
      }).success,
    ).toBe(false);
    expect(
      cheatSheetConfigSchema.safeParse({
        ...DEFAULT_CHEAT_SHEET_CONFIG,
        fontSizePt: 5.5,
      }).success,
    ).toBe(false);
    expect(
      cheatSheetConfigSchema.safeParse({
        ...DEFAULT_CHEAT_SHEET_CONFIG,
        fontSizePt: 12,
      }).success,
    ).toBe(false);
    expect(
      cheatSheetConfigSchema.safeParse({
        ...DEFAULT_CHEAT_SHEET_CONFIG,
        columns: 4,
      }).success,
    ).toBe(false);
    expect(
      cheatSheetConfigSchema.safeParse({
        ...DEFAULT_CHEAT_SHEET_CONFIG,
        maxPages: 3,
      }).success,
    ).toBe(false);
  });
});

describe("SAMPLE_CHEAT_SHEET_SECTIONS & toWinAnsiSafe", () => {
  test("provides non-empty Indonesian exam sections and deep clones cleanly", () => {
    expect(SAMPLE_CHEAT_SHEET_SECTIONS.length).toBeGreaterThanOrEqual(4);
    for (const sec of SAMPLE_CHEAT_SHEET_SECTIONS) {
      expect(sec.heading.length).toBeGreaterThan(0);
      expect(sec.items.length).toBeGreaterThanOrEqual(5);
    }

    const cloned = cloneSampleCheatSheetSections();
    expect(cloned.length).toBe(SAMPLE_CHEAT_SHEET_SECTIONS.length);
    cloned[0]?.items.push("mutated");
    expect(SAMPLE_CHEAT_SHEET_SECTIONS[0]?.items).not.toContain("mutated");
  });

  test("converts math and typographic Unicode characters to WinAnsi-safe text", () => {
    expect(toWinAnsiSafe("σ = E × ε; πr² ≤ 100 → “valid” — ≥ 0")).toBe(
      'sigma = E x eps; pir^2 <= 100 -> "valid" - >= 0',
    );
  });
});

describe("extractCheatSheetSectionsFromText", () => {
  test("extracts headings, formulas, definitions, and bullets while filtering page noise", () => {
    const pages = [
      [
        "Halaman 1 / 2",
        "BAB 1 MEKANIKA FLUIDA",
        "Tekanan Hidrostatis: P = rho * g * h",
        "P_total = P_atm + rho * g * h",
        "- Hukum Pascal: tekanan diteruskan sama besar ke segala arah",
        "- Hukum Pascal: tekanan diteruskan sama besar ke segala arah",
        "Viskositas adalah ukuran kekentalan suatu fluida terhadap gaya geser",
      ].join("\n"),
      [
        "2. TERMODINAMIKA",
        "Q = m * c * delta_T",
        "• Hukum I Termodinamika: delta_U = Q - W",
        "Page 2",
      ].join("\n"),
    ];

    const sections = extractCheatSheetSectionsFromText(pages);
    expect(sections.length).toBe(2);
    expect(sections[0]?.heading).toContain("MEKANIKA FLUIDA");
    expect(sections[0]?.items.length).toBe(4);
    expect(sections[0]?.items.some((it) => it.includes("P_total ="))).toBe(
      true,
    );
    expect(sections[0]?.items.some((it) => it.startsWith("Viskositas:"))).toBe(
      true,
    );
    expect(sections[1]?.heading).toBe("TERMODINAMIKA");
    expect(sections[1]?.items.length).toBe(2);
  });

  test("falls back to concise prose lines when no formulas or bullets exist", () => {
    const sections = extractCheatSheetSectionsFromText([
      "PRINSIP DASAR EKONOMI\nPermintaan barang cenderung turun ketika harga barang naik dengan asumsi ceteris paribus.",
    ]);
    expect(sections.length).toBe(1);
    expect(sections[0]?.items.length).toBe(1);
  });

  test("returns empty array for blank pages", () => {
    expect(extractCheatSheetSectionsFromText(["   \n\n  "])).toEqual([]);
  });
});

describe("buildCheatSheetPdf", () => {
  test("builds valid A4 portrait PDF for sample sections with zero overflow", async () => {
    const result = await buildCheatSheetPdf(
      SAMPLE_CHEAT_SHEET_SECTIONS,
      DEFAULT_CHEAT_SHEET_CONFIG,
    );

    expect(result.bytes.byteLength).toBeGreaterThan(800);
    expect(result.pageCount).toBe(1);
    expect(result.overflowItems).toBe(0);
    expect(result.itemCount).toBe(
      SAMPLE_CHEAT_SHEET_SECTIONS.reduce((acc, s) => acc + s.items.length, 0),
    );

    const doc = await PDFDocument.load(result.bytes);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect(Math.round(width)).toBe(595);
    expect(Math.round(height)).toBe(842);
  });

  test("supports Letter landscape, 3 columns, and all accent themes", async () => {
    for (const theme of CHEAT_SHEET_ACCENT_THEMES) {
      const config: CheatSheetConfig = {
        ...DEFAULT_CHEAT_SHEET_CONFIG,
        columns: 3,
        paperSize: "Letter",
        orientation: "landscape",
        accentTheme: theme,
        showBorders: theme !== "slate",
      };
      const result = await buildCheatSheetPdf(
        SAMPLE_CHEAT_SHEET_SECTIONS,
        config,
      );
      const doc = await PDFDocument.load(result.bytes);
      const { width, height } = doc.getPage(0).getSize();
      expect(Math.round(width)).toBe(792);
      expect(Math.round(height)).toBe(612);
    }
  });

  test("enforces maxPages budget, reports overflowItems, and resolves overflow when expanded", async () => {
    const denseSections: CheatSheetSection[] = Array.from(
      { length: 12 },
      (_, idx) => ({
        id: `sec-${idx}`,
        heading: `Topik Ujian Bagian ${idx + 1}`,
        items: Array.from(
          { length: 12 },
          (_, j) =>
            `Rumus ${idx + 1}.${j + 1}: σ_${j} = (M_${j} × y) / I + α × ΔT untuk kasus lentur komposit balok beton bertulang`,
        ),
      }),
    );

    const onePageResult = await buildCheatSheetPdf(denseSections, {
      ...DEFAULT_CHEAT_SHEET_CONFIG,
      columns: 2,
      fontSizePt: 10,
      maxPages: 1,
    });
    expect(onePageResult.pageCount).toBe(1);
    expect(onePageResult.overflowItems).toBeGreaterThan(0);
    expect(onePageResult.itemCount + onePageResult.overflowItems).toBe(144);

    const expandedResult = await buildCheatSheetPdf(denseSections, {
      ...DEFAULT_CHEAT_SHEET_CONFIG,
      columns: 3,
      fontSizePt: 6.5,
      maxPages: 4,
    });
    expect(expandedResult.pageCount).toBeLessThanOrEqual(4);
    expect(expandedResult.overflowItems).toBe(0);
    expect(expandedResult.itemCount).toBe(144);
  });

  test("handles empty sections without failing", async () => {
    const result = await buildCheatSheetPdf([], DEFAULT_CHEAT_SHEET_CONFIG);
    expect(result.pageCount).toBe(1);
    expect(result.itemCount).toBe(0);
    expect(result.overflowItems).toBe(0);
    const doc = await PDFDocument.load(result.bytes);
    expect(doc.getPageCount()).toBe(1);
  });
});
