import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  type AtsCvData,
  atsCvProfileSchema,
  buildAtsCvPdf,
  countCvWords,
  CV_ACCENT_THEMES,
  estimateCvPages,
  SAMPLE_ATS_CV_DATA,
} from "../src/lib/ats-cv";

async function extractPdfText(bytes: Uint8Array): Promise<string[]> {
  const proxy = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    verbosity: 0,
  }).promise;
  try {
    const pages: string[] = [];
    for (let i = 1; i <= proxy.numPages; i++) {
      const page = await proxy.getPage(i);
      const content = await page.getTextContent();
      pages.push(
        content.items.map((item) => ("str" in item ? item.str : "")).join(" "),
      );
    }
    return pages;
  } finally {
    await proxy.cleanup();
  }
}

describe("atsCvProfileSchema", () => {
  test("accepts valid profile and optional empty email", () => {
    expect(
      atsCvProfileSchema.safeParse(SAMPLE_ATS_CV_DATA.profile).success,
    ).toBe(true);
    expect(
      atsCvProfileSchema.safeParse({
        ...SAMPLE_ATS_CV_DATA.profile,
        email: "",
      }).success,
    ).toBe(true);
  });

  test("rejects missing fullName and malformed email", () => {
    expect(
      atsCvProfileSchema.safeParse({
        ...SAMPLE_ATS_CV_DATA.profile,
        fullName: "   ",
      }).success,
    ).toBe(false);
    expect(
      atsCvProfileSchema.safeParse({
        ...SAMPLE_ATS_CV_DATA.profile,
        email: "bukan-email",
      }).success,
    ).toBe(false);
  });
});

describe("CV metrics", () => {
  test("counts words and estimates page count", () => {
    const words = countCvWords(SAMPLE_ATS_CV_DATA);
    expect(words).toBeGreaterThan(150);
    expect(estimateCvPages(SAMPLE_ATS_CV_DATA)).toBe(1);
  });
});

describe("buildAtsCvPdf", () => {
  test("generates searchable A4 vector PDF with strict Indonesian ATS section order", async () => {
    const res = await buildAtsCvPdf(SAMPLE_ATS_CV_DATA);
    expect(res.pageCount).toBe(1);
    expect(res.wordCount).toBeGreaterThan(150);

    const doc = await PDFDocument.load(res.bytes);
    const { width, height } = doc.getPage(0).getSize();
    expect(Math.round(width)).toBe(595);
    expect(Math.round(height)).toBe(842);

    const text = (await extractPdfText(res.bytes)).join(" ");
    expect(text).toContain("RIZKY PRATAMA WIJAYA");
    expect(text).toContain("rizky.pratama@example.co.id");

    const order = [
      "RINGKASAN",
      "PENGALAMAN",
      "PENDIDIKAN",
      "PROYEK",
      "KEAHLIAN",
      "SERTIFIKASI",
    ].map((heading) => text.indexOf(heading));

    for (const idx of order) {
      expect(idx).toBeGreaterThan(-1);
    }
    for (let i = 1; i < order.length; i++) {
      expect(order[i]!).toBeGreaterThan(order[i - 1]!);
    }
  });

  test("switches headings cleanly to English ATS order", async () => {
    const enData: AtsCvData = {
      ...SAMPLE_ATS_CV_DATA,
      profile: {
        ...SAMPLE_ATS_CV_DATA.profile,
        language: "en",
      },
    };
    const res = await buildAtsCvPdf(enData);
    const text = (await extractPdfText(res.bytes)).join(" ");

    const order = [
      "SUMMARY",
      "EXPERIENCE",
      "EDUCATION",
      "PROJECTS",
      "SKILLS",
      "CERTIFICATIONS",
    ].map((heading) => text.indexOf(heading));

    for (const idx of order) {
      expect(idx).toBeGreaterThan(-1);
    }
    for (let i = 1; i < order.length; i++) {
      expect(order[i]!).toBeGreaterThan(order[i - 1]!);
    }
    expect(text).toContain("GPA: 3.78 / 4.00");
  });

  test("paginates long CVs cleanly across multiple pages", async () => {
    const longExp = Array.from({ length: 12 }, (_, i) => ({
      id: `exp-long-${i}`,
      role: `Structural Engineer Level ${i + 1}`,
      company: `PT Rekayasa Nusantara ${i + 1}`,
      location: "Jakarta",
      period: `20${14 + (i % 10)} - 20${15 + (i % 10)}`,
      bullets: [
        "Menyusun analisa struktur elemen beton pracetak lengkap sesuai standar SNI terbaru.",
        "Mengembangkan skrip otomasi pemeriksaan shop drawing dan rekap kuantitas material.",
        "Melakukan koordinasi teknis lintas disiplin bersama konsultan pengawas dan pemilik proyek.",
      ],
    }));

    const res = await buildAtsCvPdf({
      ...SAMPLE_ATS_CV_DATA,
      experience: longExp,
    });
    expect(res.pageCount).toBeGreaterThanOrEqual(2);
    expect(res.wordCount).toBeGreaterThan(450);

    const pagesText = await extractPdfText(res.bytes);
    expect(pagesText[0]).toContain("RIZKY PRATAMA WIJAYA");
    expect(pagesText[pagesText.length - 1]).toContain("SERTIFIKASI");
  });

  test("renders all accent themes and sanitizes WinAnsi-unsafe characters", async () => {
    for (const accentTheme of CV_ACCENT_THEMES) {
      const res = await buildAtsCvPdf({
        ...SAMPLE_ATS_CV_DATA,
        profile: {
          ...SAMPLE_ATS_CV_DATA.profile,
          accentTheme,
          summary: "Engineer “handal” — fokus otomasi… • siap kerja 🚀",
        },
      });
      expect(res.pageCount).toBeGreaterThanOrEqual(1);
    }
  });
});
