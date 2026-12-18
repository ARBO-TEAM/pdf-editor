import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import {
  BAST_TYPES,
  type BastValues,
  bastSchema,
  buildBastDocument,
  defaultBastValues,
  formatTanggalIndonesia,
  renderBastPdf,
  terbilangHari,
  terbilangTahun,
  terbilangTanggal,
} from "../src/lib/bast";

function sample(overrides: Partial<BastValues> = {}): BastValues {
  return {
    ...defaultBastValues("2026-12-18"),
    nomor: "012/BA/XII/2026",
    lokasi: "Kantor Dinas PUPR",
    namaProyek: "Pembangunan Jembatan Kali Putih",
    paket: "Pekerjaan Struktur Jembatan",
    nomorKontrak: "600/KTR/2026",
    tanggalKontrak: "2026-03-02",
    nilaiKontrak: 1_250_000_000,
    progres: 100,
    pihak1Nama: "Budi Santoso",
    pihak1Instansi: "Dinas PUPR",
    pihak2Nama: "Andi Wijaya",
    pihak2Perusahaan: "PT Karya Mandiri",
    pengawasNama: "Siti Rahma",
    pengawasPerusahaan: "CV Konsultan Prima",
    ...overrides,
  };
}

describe("terbilang", () => {
  test("days and years", () => {
    expect(terbilangHari(18)).toBe("delapan belas");
    expect(terbilangTanggal(1)).toBe("satu");
    expect(terbilangTanggal(11)).toBe("sebelas");
    expect(terbilangTanggal(21)).toBe("dua puluh satu");
    expect(terbilangTahun(2026)).toBe("dua ribu dua puluh enam");
    expect(terbilangTahun(1999)).toBe(
      "seribu sembilan ratus sembilan puluh sembilan",
    );
  });
});

describe("formatTanggalIndonesia", () => {
  test("derives day and month names", () => {
    expect(formatTanggalIndonesia("2026-12-18")).toBe(
      "Jumat, 18 Desember 2026",
    );
    expect(formatTanggalIndonesia("2026-08-17")).toBe("Senin, 17 Agustus 2026");
    expect(formatTanggalIndonesia("2026-02-31")).toBe("");
  });
});

describe("buildBastDocument", () => {
  for (const type of BAST_TYPES) {
    test(`fills placeholders for ${type}`, () => {
      const m = buildBastDocument(sample({ type }));
      const all = [
        m.title,
        m.nomorLine,
        m.opening,
        ...m.paragraphs,
        ...m.clauses,
        m.closing,
      ].join("\n");
      expect(all).not.toMatch(/[{}]/);
      expect(m.opening).toContain("Jumat");
      expect(m.opening).toContain("delapan belas");
      expect(m.opening).toContain("dua ribu dua puluh enam");
    });
  }

  test("masa pemeliharaan only in PHO", () => {
    const pho = buildBastDocument(sample({ type: "pho", masaPemeliharaan: 6 }));
    const fho = buildBastDocument(sample({ type: "fho" }));
    expect(pho.clauses.join(" ")).toContain("enam");
    expect(fho.clauses.join(" ")).not.toContain("Masa pemeliharaan berlaku");
  });

  test("braces in user input are stripped", () => {
    const m = buildBastDocument(sample({ lokasi: "Kantor {x}" }));
    expect(m.opening).not.toMatch(/[{}]/);
  });

  test("schema flags invalid input", () => {
    expect(bastSchema.safeParse(sample()).success).toBe(true);
    expect(bastSchema.safeParse(sample({ nomor: "" })).success).toBe(false);
    expect(bastSchema.safeParse(sample({ progres: 120 })).success).toBe(false);
  });
});

describe("renderBastPdf", () => {
  test("renders a loadable A4 PDF", async () => {
    const bytes = await renderBastPdf(buildBastDocument(sample()));
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
    const { width, height } = doc.getPage(0).getSize();
    expect(Math.round(width)).toBe(595);
    expect(Math.round(height)).toBe(842);
  });

  test("long content paginates", async () => {
    const lampiran = Array.from(
      { length: 80 },
      (_, i) =>
        `Lampiran nomor ${i + 1} berisi dokumen pendukung pekerjaan yang cukup panjang agar baris membungkus ke baris berikutnya dalam halaman`,
    );
    const bytes = await renderBastPdf(
      buildBastDocument(sample({ lampiran, catatan: "Catatan ".repeat(200) })),
    );
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
  });
});
