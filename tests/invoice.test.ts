import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  buildInvoiceCsv,
  buildInvoicePdf,
  buildQrMatrix,
  computeInvoiceTotals,
  formatTerbilangRupiah,
  type InvoiceItem,
  invoiceConfigSchema,
  invoiceItemSchema,
  SAMPLE_INVOICE_DATA,
  SAMPLE_KWITANSI_DATA,
} from "../src/lib/invoice";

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

describe("computeInvoiceTotals", () => {
  test("computes subtotal, discount, taxable base, PPN 11%, and grand total", () => {
    const totals = computeInvoiceTotals(
      SAMPLE_INVOICE_DATA.items,
      11,
      SAMPLE_INVOICE_DATA.config.discountAmount,
    );
    expect(totals.subtotal).toBe(116_300_000);
    expect(totals.discount).toBe(2_500_000);
    expect(totals.taxableBase).toBe(113_800_000);
    expect(totals.ppnAmount).toBe(12_518_000);
    expect(totals.grandTotal).toBe(126_318_000);
  });

  test("supports PPN 0% and 12% and clamps discount to subtotal", () => {
    const items: InvoiceItem[] = [
      {
        id: "1",
        description: "Jasa Survey",
        qty: 2,
        unit: "ls",
        unitPrice: 500_000,
      },
    ];
    expect(computeInvoiceTotals(items, 0, 0).grandTotal).toBe(1_000_000);
    expect(computeInvoiceTotals(items, 12, 0)).toEqual({
      subtotal: 1_000_000,
      discount: 0,
      taxableBase: 1_000_000,
      ppnAmount: 120_000,
      grandTotal: 1_120_000,
    });
    expect(computeInvoiceTotals(items, 11, 9_999_999)).toEqual({
      subtotal: 1_000_000,
      discount: 1_000_000,
      taxableBase: 0,
      ppnAmount: 0,
      grandTotal: 0,
    });
  });

  test("handles fractional quantities cleanly", () => {
    const items: InvoiceItem[] = [
      {
        id: "1",
        description: "Beton Ready Mix",
        qty: 1.5,
        unit: "m3",
        unitPrice: 1_000_000,
      },
    ];
    const totals = computeInvoiceTotals(items, 11, 0);
    expect(totals.subtotal).toBe(1_500_000);
    expect(totals.ppnAmount).toBe(165_000);
    expect(totals.grandTotal).toBe(1_665_000);
  });
});

describe("formatTerbilangRupiah", () => {
  test("formats integer Rupiah amounts using bast terbilang", () => {
    expect(formatTerbilangRupiah(0)).toBe("Nol rupiah");
    expect(formatTerbilangRupiah(1_250_000)).toBe(
      "Satu juta dua ratus lima puluh ribu rupiah",
    );
    expect(formatTerbilangRupiah(63_159_000)).toBe(
      "Enam puluh tiga juta seratus lima puluh sembilan ribu rupiah",
    );
  });
});

describe("buildQrMatrix", () => {
  test("builds a valid QR matrix in Bun without DOM or canvas", () => {
    const matrix = buildQrMatrix("INV|INV/2026/001|2026-12-20|1500000|PT Test");
    expect(matrix.size).toBeGreaterThanOrEqual(21);
    let darkCount = 0;
    let lightCount = 0;
    for (let r = 0; r < matrix.size; r++) {
      for (let c = 0; c < matrix.size; c++) {
        if (matrix.isDark(r, c)) darkCount++;
        else lightCount++;
      }
    }
    expect(darkCount).toBeGreaterThan(0);
    expect(lightCount).toBeGreaterThan(0);
  });
});

describe("schemas", () => {
  test("validates sample configs and rejects invalid inputs", () => {
    expect(
      invoiceConfigSchema.safeParse(SAMPLE_INVOICE_DATA.config).success,
    ).toBe(true);
    expect(
      invoiceConfigSchema.safeParse(SAMPLE_KWITANSI_DATA.config).success,
    ).toBe(true);
    expect(
      invoiceConfigSchema.safeParse({
        ...SAMPLE_INVOICE_DATA.config,
        docNumber: "  ",
      }).success,
    ).toBe(false);
    expect(
      invoiceConfigSchema.safeParse({
        ...SAMPLE_INVOICE_DATA.config,
        issueDate: "2026-02-31",
      }).success,
    ).toBe(false);
    expect(
      invoiceItemSchema.safeParse({
        id: "x",
        description: "Test",
        qty: 0,
        unit: "pcs",
        unitPrice: 1000,
      }).success,
    ).toBe(false);
  });
});

describe("buildInvoicePdf", () => {
  test("renders A4 Invoice PDF with searchable metadata, QR code, and terbilang", async () => {
    const res = await buildInvoicePdf(
      SAMPLE_INVOICE_DATA.config,
      SAMPLE_INVOICE_DATA.items,
    );
    expect(res.pageCount).toBe(1);
    expect(res.grandTotal).toBe(126_318_000);
    expect(res.terbilangText).toContain("Seratus dua puluh enam juta");

    const loaded = await PDFDocument.load(res.bytes);
    const { width, height } = loaded.getPage(0).getSize();
    expect(Math.round(width)).toBe(595);
    expect(Math.round(height)).toBe(842);

    const text = (await extractPdfText(res.bytes)).join(" ");
    expect(text).toContain("INVOICE");
    expect(text).toContain("INV/BPN/2026/12/042");
    expect(text).toContain("PT Beton Pracetak Nusantara");
    expect(text).toContain("PT Konstruksi Karya Mandiri");
    expect(text).toContain("PPN (11%)");
    expect(text).toContain("Seratus dua puluh enam juta");
    expect(text).toContain("Verifikasi Dokumen");
  });

  test("renders A4 Kwitansi PDF with formal fields and terbilang", async () => {
    const res = await buildInvoicePdf(SAMPLE_KWITANSI_DATA.config, []);
    expect(res.pageCount).toBe(1);
    expect(res.grandTotal).toBe(63_159_000);

    const text = (await extractPdfText(res.bytes)).join(" ");
    expect(text).toContain("KWITANSI");
    expect(text).toContain("KWT/BPN/2026/12/019");
    expect(text).toContain("Telah diterima dari");
    expect(text).toContain("Uang sejumlah");
    expect(text).toContain("Enam puluh tiga juta");
    expect(text).toContain("Rp 63.159.000,00");
  });

  test("paginates long invoice tables and repeats header on continuation page", async () => {
    const manyItems: InvoiceItem[] = Array.from({ length: 34 }, (_, i) => ({
      id: `many-${i}`,
      description: `Elemen Beton Pracetak Tipe U-Ditch #${i + 1} Mutu K-350 termasuk mobilisasi dan langsir lokasi proyek`,
      qty: i + 1,
      unit: "pcs",
      unitPrice: 750_000,
    }));

    const res = await buildInvoicePdf(SAMPLE_INVOICE_DATA.config, manyItems);
    expect(res.pageCount).toBeGreaterThan(1);

    const pagesText = await extractPdfText(res.bytes);
    expect(pagesText[1]).toContain("LANJUTAN INVOICE");
    expect(pagesText[pagesText.length - 1]).toContain("TOTAL TAGIHAN");
    expect(pagesText[pagesText.length - 1]).toContain(
      `Halaman ${res.pageCount} dari ${res.pageCount}`,
    );
  });

  test("sanitizes WinAnsi-unsafe characters and respects includeQr=false", async () => {
    const res = await buildInvoicePdf(
      {
        ...SAMPLE_INVOICE_DATA.config,
        includeQr: false,
        notes: "Catatan “khusus” — proyek tahap I… ✅",
      },
      [
        {
          id: "u1",
          description: "Item “Uji” – Beton K-350 • Special",
          qty: 1,
          unit: "ls",
          unitPrice: 1_000_000,
        },
      ],
    );
    expect(res.pageCount).toBe(1);
    const text = (await extractPdfText(res.bytes)).join(" ");
    expect(text).not.toContain("Verifikasi Dokumen");
    expect(text).toContain("Item");
  });
});

describe("buildInvoiceCsv", () => {
  test("exports RFC-4180 UTF-8 BOM CSV with totals and terbilang", () => {
    const csv = buildInvoiceCsv(
      SAMPLE_INVOICE_DATA.config,
      SAMPLE_INVOICE_DATA.items,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("INV/BPN/2026/12/042");
    expect(csv).toContain(
      '"U-Ditch Precast 80x80x120 cm Mutu K-350 (Heavy Duty, termasuk pengiriman lokasi)"',
    );
    expect(csv).toContain("Subtotal,116300000");
    expect(csv).toContain("Diskon,2500000");
    expect(csv).toContain("PPN (11%),12518000");
    expect(csv).toContain("Total,126318000");
    expect(csv).toContain("Terbilang,Seratus dua puluh enam juta");
  });
});
