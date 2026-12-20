import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import {
  buildThesisFrontPagesPdf,
  DEFAULT_THESIS_COVER_VALUES,
  SAMPLE_THESIS_COVER_VALUES,
  THESIS_DOCUMENT_TYPES,
  thesisCoverSchema,
} from "../src/lib/thesis-cover";

const TINY_PNG_BYTES = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

describe("thesisCoverSchema", () => {
  test("accepts sample thesis values and rejects empty defaults", () => {
    expect(
      thesisCoverSchema.safeParse(SAMPLE_THESIS_COVER_VALUES).success,
    ).toBe(true);
    expect(
      thesisCoverSchema.safeParse(DEFAULT_THESIS_COVER_VALUES).success,
    ).toBe(false);
  });

  test("accepts all supported document types", () => {
    for (const documentType of THESIS_DOCUMENT_TYPES) {
      expect(
        thesisCoverSchema.safeParse({
          ...SAMPLE_THESIS_COVER_VALUES,
          documentType,
        }).success,
      ).toBe(true);
    }
  });

  test("rejects invalid year and defense date", () => {
    expect(
      thesisCoverSchema.safeParse({
        ...SAMPLE_THESIS_COVER_VALUES,
        year: "26",
      }).success,
    ).toBe(false);
    expect(
      thesisCoverSchema.safeParse({
        ...SAMPLE_THESIS_COVER_VALUES,
        defenseDate: "2026-02-31",
      }).success,
    ).toBe(false);
  });
});

describe("buildThesisFrontPagesPdf", () => {
  test("generates 3 A4 front pages when all sections enabled", async () => {
    const result = await buildThesisFrontPagesPdf(SAMPLE_THESIS_COVER_VALUES);
    expect(result.frontPageCount).toBe(3);
    expect(result.totalPageCount).toBe(3);

    const doc = await PDFDocument.load(result.bytes);
    expect(doc.getPageCount()).toBe(3);
    for (const page of doc.getPages()) {
      const { width, height } = page.getSize();
      expect(Math.round(width)).toBe(595);
      expect(Math.round(height)).toBe(842);
    }
  });

  test("respects individual section toggles", async () => {
    const coverOnly = await buildThesisFrontPagesPdf({
      ...SAMPLE_THESIS_COVER_VALUES,
      includeCover: true,
      includeApproval: false,
      includeStatement: false,
    });
    expect(coverOnly.frontPageCount).toBe(1);

    const approvalAndStatement = await buildThesisFrontPagesPdf({
      ...SAMPLE_THESIS_COVER_VALUES,
      includeCover: false,
      includeApproval: true,
      includeStatement: true,
    });
    expect(approvalAndStatement.frontPageCount).toBe(2);
  });

  test("throws when no section is enabled", async () => {
    await expect(
      buildThesisFrontPagesPdf({
        ...SAMPLE_THESIS_COVER_VALUES,
        includeCover: false,
        includeApproval: false,
        includeStatement: false,
      }),
    ).rejects.toThrow();
  });

  test("supports margin guide, single advisor/examiner, logo, and Unicode sanitization", async () => {
    const result = await buildThesisFrontPagesPdf(
      {
        ...SAMPLE_THESIS_COVER_VALUES,
        title: "Analisis “Beton Mutu Tinggi” — Studi Kasus… ★",
        advisor2Name: "",
        advisor2Id: "",
        examiner2Name: "",
        examiner2Id: "",
        showMarginGuide: true,
      },
      { logoBytes: TINY_PNG_BYTES, logoType: "image/png" },
    );

    const doc = await PDFDocument.load(result.bytes);
    expect(doc.getPageCount()).toBe(3);
    expect(doc.getTitle()).toContain("Analisis");
  });

  test("prepends generated front pages before an existing thesis PDF", async () => {
    const thesis = await PDFDocument.create();
    thesis.addPage([595.28, 841.89]);
    thesis.addPage([595.28, 841.89]);
    const thesisBytes = await thesis.save();
    const mergeThesisBuffer = new Uint8Array(thesisBytes).slice().buffer;

    const result = await buildThesisFrontPagesPdf(SAMPLE_THESIS_COVER_VALUES, {
      mergeThesisBuffer,
    });

    expect(result.frontPageCount).toBe(3);
    expect(result.totalPageCount).toBe(5);
    const merged = await PDFDocument.load(result.bytes);
    expect(merged.getPageCount()).toBe(5);
  });
});
