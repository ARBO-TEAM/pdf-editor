import { describe, expect, test } from "bun:test";
import {
  A4_HEIGHT,
  A4_WIDTH,
  buildLaporanPdf,
  computePhotoGrid,
  defaultLaporanForm,
  fitImage,
  formatTanggalLaporan,
  laporanFormSchema,
  paginatePhotos,
  scaleToMaxSide,
  toWinAnsi,
} from "../src/lib/daily-report";

const margins = { top: 40, right: 40, bottom: 48, left: 40 };

describe("computePhotoGrid", () => {
  for (const perPage of [2, 4] as const) {
    test(`${perPage}/page: cells inside margins and disjoint`, () => {
      const cells = computePhotoGrid(perPage, A4_WIDTH, A4_HEIGHT, margins, 30);
      expect(cells).toHaveLength(perPage === 2 ? 2 : 4);
      for (const c of cells) {
        expect(c.x).toBeGreaterThanOrEqual(margins.left - 1e-6);
        expect(c.y).toBeGreaterThanOrEqual(margins.bottom - 1e-6);
        expect(c.x + c.w).toBeLessThanOrEqual(A4_WIDTH - margins.right + 1e-6);
        expect(c.y + c.h).toBeLessThanOrEqual(
          A4_HEIGHT - margins.top - 30 + 1e-6,
        );
      }
      for (let i = 0; i < cells.length; i++) {
        for (let j = i + 1; j < cells.length; j++) {
          const a = cells[i];
          const b = cells[j];
          if (!a || !b) throw new Error("missing cell");
          const overlap =
            a.x < b.x + b.w - 1e-6 &&
            b.x < a.x + a.w - 1e-6 &&
            a.y < b.y + b.h - 1e-6 &&
            b.y < a.y + a.h - 1e-6;
          expect(overlap).toBe(false);
        }
      }
    });
  }
});

describe("fitImage", () => {
  test("preserves aspect ratio and centers", () => {
    const r = fitImage(4000, 3000, 200, 200);
    expect(r.w / r.h).toBeCloseTo(4 / 3, 6);
    expect(r.w).toBeCloseTo(200);
    expect(r.y).toBeCloseTo((200 - r.h) / 2);
    const t = fitImage(1000, 3000, 300, 300);
    expect(t.h).toBeCloseTo(300);
    expect(t.x).toBeCloseTo((300 - t.w) / 2);
  });
  test("zero size yields empty rect", () => {
    expect(fitImage(0, 10, 10, 10).w).toBe(0);
  });
});

describe("paginatePhotos", () => {
  test("counts", () => {
    const counts = [0, 1, 2, 3, 4, 5];
    expect(counts.map((n) => paginatePhotos(n, 2))).toEqual([0, 1, 1, 2, 2, 3]);
    expect(counts.map((n) => paginatePhotos(n, 4))).toEqual([0, 1, 1, 1, 1, 2]);
  });
});

describe("formatTanggalLaporan", () => {
  test("Indonesian date", () => {
    expect(formatTanggalLaporan(new Date(2026, 11, 18))).toBe(
      "Jumat, 18 Desember 2026",
    );
    expect(formatTanggalLaporan("2026-01-04")).toBe("Minggu, 4 Januari 2026");
  });
});

describe("helpers", () => {
  test("scaleToMaxSide", () => {
    expect(scaleToMaxSide(3200, 1600, 1600)).toEqual({
      width: 1600,
      height: 800,
    });
    expect(scaleToMaxSide(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });
  test("toWinAnsi", () => {
    expect(toWinAnsi("a\u2013b \u4e2d")).toBe("a-b ?");
  });
  test("weekly range validation", () => {
    const base = {
      ...defaultLaporanForm(new Date(2026, 11, 18)),
      namaProyek: "x",
      paket: "x",
      lokasi: "x",
      kontraktor: "x",
      konsultan: "x",
    };
    expect(laporanFormSchema.safeParse(base).success).toBe(true);
    expect(
      laporanFormSchema.safeParse({
        ...base,
        jenis: "Mingguan",
        tanggalAkhir: "2026-12-01",
      }).success,
    ).toBe(false);
  });
  test("builds a PDF without photos", async () => {
    const form = {
      ...defaultLaporanForm(),
      namaProyek: "Jalan",
      paket: "P1",
      lokasi: "Kota",
      kontraktor: "PT A",
      konsultan: "CV B",
      ringkasan: "Pekerjaan \u2013 galian\nlanjut",
    };
    const res = await buildLaporanPdf(form, [], 4);
    expect(res.pageCount).toBe(1);
    expect(res.bytes.length).toBeGreaterThan(500);
  });
});
