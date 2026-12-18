import { describe, expect, test } from "bun:test";
import {
  aggregateByCategory,
  buildRabPdf,
  computeTotals,
  formatRabCsv,
  formatRupiah,
  parseCsv,
  parseTakeoffCsv,
  terbilang,
} from "../src/lib/rab";

const HEADER =
  "No,Dokumen,Halaman,Tipe,Piece Mark / Label,Panjang (m),Luas (m2),Tebal (mm),Volume Beton (m3),Estimasi Berat (ton),Jumlah Unit,Kategori RAB";

describe("parseCsv", () => {
  test("handles quotes, escaped quotes, commas, CRLF", () => {
    expect(parseCsv('a,"b,c","say ""hi"""\r\nd,e,f\r\n')).toEqual([
      ["a", "b,c", 'say "hi"'],
      ["d", "e", "f"],
    ]);
  });
  test("keeps newline inside quoted cell", () => {
    expect(parseCsv('"a\nb",c')).toEqual([["a\nb", "c"]]);
  });
});

describe("parseTakeoffCsv", () => {
  const csv = [
    HEADER,
    '1,"plan, A.pdf",1,length,B1,12.5,,,,,,Pondasi',
    "2,plan.pdf,1,area,Slab,,20,120,2.4,,,Struktur",
    "3,plan.pdf,2,count,Kolom,,,,,,4,",
    "TOTAL,,,,,12.5,20,,2.4,,4,",
  ].join("\r\n");
  test("skips TOTAL and defaults category", () => {
    const rows = parseTakeoffCsv(csv);
    expect(rows).toHaveLength(3);
    expect(rows[0]?.lengthM).toBe(12.5);
    expect(rows[2]?.category).toBe("Umum");
    expect(rows[2]?.count).toBe(4);
  });
  test("returns empty without Takeoff header", () => {
    expect(parseTakeoffCsv("x,y\n1,2")).toEqual([]);
  });
});

describe("aggregateByCategory", () => {
  test("sums per category+unit and picks unit by row type", () => {
    const rows = parseTakeoffCsv(
      [
        HEADER,
        "1,a,1,length,x,1.5,,,,,,Pondasi",
        "2,a,1,length,y,2.25,,,,,,Pondasi",
        "3,a,1,area,s,,10,100,1,,,Pondasi",
        "4,a,1,area,t,,5,,,,,Pondasi",
        "5,a,1,count,k,,,,,,3,Pondasi",
      ].join("\n"),
    );
    const out = aggregateByCategory(rows);
    expect(out).toContainEqual({
      category: "Pondasi",
      unit: "m",
      quantity: 3.75,
    });
    expect(out).toContainEqual({
      category: "Pondasi",
      unit: "m3",
      quantity: 1,
    });
    expect(out).toContainEqual({
      category: "Pondasi",
      unit: "m2",
      quantity: 5,
    });
    expect(out).toContainEqual({
      category: "Pondasi",
      unit: "unit",
      quantity: 3,
    });
    expect(out).toHaveLength(4);
  });
});

describe("computeTotals", () => {
  test("applies overhead then PPN on the base", () => {
    const t = computeTotals(
      [
        { volume: 2.5, harga: 100000 },
        { volume: 10, harga: 75000 },
      ],
      { ppnPercent: 11, overheadPercent: 10 },
    );
    expect(t).toEqual({
      subtotal: 1000000,
      overhead: 100000,
      dpp: 1100000,
      ppn: 121000,
      total: 1221000,
    });
  });
  test("zero percent", () => {
    const t = computeTotals([{ volume: 1, harga: 500 }], {
      ppnPercent: 0,
      overheadPercent: 0,
    });
    expect(t.total).toBe(500);
  });
});

describe("terbilang", () => {
  test.each([
    [0, "nol rupiah"],
    [1, "satu rupiah"],
    [11, "sebelas rupiah"],
    [15, "lima belas rupiah"],
    [100, "seratus rupiah"],
    [101, "seratus satu rupiah"],
    [1000, "seribu rupiah"],
    [1500, "seribu lima ratus rupiah"],
    [2000, "dua ribu rupiah"],
    [111000, "seratus sebelas ribu rupiah"],
    [1250000, "satu juta dua ratus lima puluh ribu rupiah"],
    [1000000000, "satu miliar rupiah"],
    [2000000000000, "dua triliun rupiah"],
    [
      1234567890123,
      "satu triliun dua ratus tiga puluh empat miliar lima ratus enam puluh tujuh juta delapan ratus sembilan puluh ribu seratus dua puluh tiga rupiah",
    ],
  ])("%d", (n, expected) => {
    expect(terbilang(n)).toBe(expected);
  });
});

describe("formatRupiah", () => {
  test("groups thousands with dots", () => {
    expect(formatRupiah(1250000)).toBe("Rp 1.250.000");
    expect(formatRupiah(0)).toBe("Rp 0");
    expect(formatRupiah(999)).toBe("Rp 999");
  });
});

describe("exports", () => {
  const items = [
    {
      id: "1",
      uraian: 'Beton "K300", lantai',
      volume: 2,
      satuan: "m3",
      harga: 1000,
    },
  ];
  const settings = {
    ppnPercent: 11,
    overheadPercent: 10,
    projectName: "Proyek Ü",
    workPackage: "",
    preparedBy: "",
  };
  test("csv quotes cells and ends with TOTAL", () => {
    const csv = formatRabCsv(items, settings);
    expect(csv).toContain('"Beton ""K300"", lantai"');
    expect(csv.split("\n").at(-1)).toBe(",TOTAL,,,,2442");
  });
  test("pdf builds", async () => {
    const bytes = await buildRabPdf(items, settings);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  });
});
