import { describe, expect, test } from "bun:test";
import { extractTablesToCsv } from "../src/lib/ocr-table";
import { ocrSchema } from "../src/lib/schemas";

describe("extractTablesToCsv", () => {
  test("extracts HTML table with headers, data rows, HTML entities, and RFC 4180 escaping", () => {
    const html = `
      <p>Ringkasan transaksi:</p>
      <table>
        <thead>
          <tr>
            <th>Item &amp; Deskripsi</th>
            <th>Catatan</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Kertas A4, 80gsm</td>
            <td>&quot;Prioritas&quot; &lt;Utama&gt;</td>
            <td>Rp&nbsp;120.000</td>
          </tr>
          <tr>
            <td>Tinta Printer &#39;Hitam&#39;</td>
            <td>Stok&apos;s aman</td>
            <td>Rp 85.000</td>
          </tr>
        </tbody>
      </table>
    `;

    const csv = extractTablesToCsv(html);

    expect(csv).toBe(
      [
        "Item & Deskripsi,Catatan,Total",
        '"Kertas A4, 80gsm","""Prioritas"" <Utama>",Rp 120.000',
        "Tinta Printer 'Hitam',Stok's aman,Rp 85.000",
      ].join("\n"),
    );
  });

  test("extracts Markdown pipe tables and skips separator rows", () => {
    const markdown = [
      "# Laporan",
      "",
      "| Kolom | Nilai | Keterangan |",
      "| :--- | ---: | --- |",
      "| Pendapatan | 500000 | Q1, bersih |",
      '| Status | "Lunas" | Selesai |',
    ].join("\n");

    const csv = extractTablesToCsv(markdown);

    expect(csv).toBe(
      [
        "Kolom,Nilai,Keterangan",
        'Pendapatan,500000,"Q1, bersih"',
        'Status,"""Lunas""",Selesai',
      ].join("\n"),
    );
  });

  test("returns empty string when no tables are present", () => {
    expect(extractTablesToCsv("")).toBe("");
    expect(extractTablesToCsv("   \n\t  ")).toBe("");
    expect(
      extractTablesToCsv(
        "Ini adalah paragraf biasa tanpa tabel.\nBaris kedua teks polos.",
      ),
    ).toBe("");
    expect(extractTablesToCsv("| Hanya satu baris |")).toBe("");
  });
});

describe("ocrSchema", () => {
  test("accepts csv outputMode and preprocess modes", () => {
    const defaulted = ocrSchema.safeParse({
      languages: ["ind"],
      outputMode: "csv",
    });
    expect(defaulted.success).toBe(true);
    if (defaulted.success) {
      expect(defaulted.data.preprocess).toBe("none");
    }

    for (const preprocess of ["none", "contrast", "bw"] as const) {
      const parsed = ocrSchema.safeParse({
        languages: ["eng", "ind"],
        outputMode: "csv",
        preprocess,
      });
      expect(parsed.success).toBe(true);
    }

    expect(
      ocrSchema.safeParse({
        languages: ["ind"],
        outputMode: "xlsx",
        preprocess: "none",
      }).success,
    ).toBe(false);

    expect(
      ocrSchema.safeParse({
        languages: ["ind"],
        outputMode: "csv",
        preprocess: "sepia",
      }).success,
    ).toBe(false);
  });
});
