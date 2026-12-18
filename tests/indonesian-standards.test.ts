import { describe, expect, test } from "bun:test";
import {
  INDONESIAN_PHO_FHO_PACK_SLOTS,
  INDONESIAN_TENDER_PACK_SLOTS,
  LPSE_LIMITS_MB,
  buildDrawingFilename,
  checkLpseSizeCompliance,
  formatBatesLabel,
  formatFileSizeMb,
  formatSheetRegisterCsv,
  parsePrecastOcrToCsv,
  parseTitleBlockText,
} from "../src/lib/indonesian-standards";

describe("Indonesian tender and PHO/FHO presets", () => {
  test("defines 7 LPSE tender slots with expected codes and required flags", () => {
    expect(INDONESIAN_TENDER_PACK_SLOTS).toHaveLength(7);
    expect(INDONESIAN_TENDER_PACK_SLOTS.map((slot) => slot.id)).toEqual([
      "admin",
      "penawaran",
      "metode",
      "rkk",
      "sumberdaya",
      "bq",
      "lampiran",
    ]);
    expect(INDONESIAN_TENDER_PACK_SLOTS.map((slot) => slot.code)).toEqual([
      "01-ADM",
      "02-PNW",
      "03-MTD",
      "04-RKK",
      "05-SDM",
      "06-RAB",
      "07-TEK",
    ]);
    expect(
      INDONESIAN_TENDER_PACK_SLOTS.filter((slot) => slot.required).map(
        (slot) => slot.id,
      ),
    ).toEqual(["admin", "penawaran", "metode", "rkk", "bq"]);
  });

  test("defines 6 PHO/FHO precast handover slots with expected codes and required flags", () => {
    expect(INDONESIAN_PHO_FHO_PACK_SLOTS).toHaveLength(6);
    expect(INDONESIAN_PHO_FHO_PACK_SLOTS.map((slot) => slot.id)).toEqual([
      "bast",
      "asbuilt",
      "qc",
      "lab",
      "mill",
      "backup",
    ]);
    expect(INDONESIAN_PHO_FHO_PACK_SLOTS.map((slot) => slot.code)).toEqual([
      "01-BA",
      "02-ABD",
      "03-ITP",
      "04-LAB",
      "05-MTC",
      "06-VOL",
    ]);
    expect(
      INDONESIAN_PHO_FHO_PACK_SLOTS.filter((slot) => slot.required).map(
        (slot) => slot.id,
      ),
    ).toEqual(["asbuilt", "qc", "lab"]);
  });
});

describe("LPSE / SPSE file size compliance", () => {
  test("formats byte sizes in megabytes cleanly", () => {
    expect(formatFileSizeMb(0)).toBe("0.00 MB");
    expect(formatFileSizeMb(4.25 * 1024 * 1024)).toBe("4.25 MB");
    expect(formatFileSizeMb(10 * 1024 * 1024)).toBe("10.00 MB");
    expect(() => formatFileSizeMb(-1)).toThrow();
    expect(() => formatFileSizeMb(Number.NaN)).toThrow();
  });

  test("evaluates compliance against strict (10 MB) and standard (20 MB) limits", () => {
    expect(LPSE_LIMITS_MB).toEqual({ strict: 10, standard: 20 });

    const exact = checkLpseSizeCompliance(
      10 * 1024 * 1024,
      LPSE_LIMITS_MB.strict,
    );
    expect(exact.passed).toBe(true);
    expect(exact.sizeMb).toBe(10);
    expect(exact.limitMb).toBe(10);
    expect(exact.ratio).toBe(1);

    const overStrict = checkLpseSizeCompliance(
      15 * 1024 * 1024,
      LPSE_LIMITS_MB.strict,
    );
    expect(overStrict.passed).toBe(false);
    expect(overStrict.sizeMb).toBe(15);
    expect(overStrict.ratio).toBeCloseTo(1.5, 6);

    const withinStandard = checkLpseSizeCompliance(
      15 * 1024 * 1024,
      LPSE_LIMITS_MB.standard,
    );
    expect(withinStandard.passed).toBe(true);
    expect(withinStandard.ratio).toBeCloseTo(0.75, 6);
  });

  test("throws on invalid bytes or limitMb", () => {
    expect(() => checkLpseSizeCompliance(-100, 10)).toThrow();
    expect(() => checkLpseSizeCompliance(1024, 0)).toThrow();
    expect(() => checkLpseSizeCompliance(1024, -5)).toThrow();
    expect(() =>
      checkLpseSizeCompliance(Number.POSITIVE_INFINITY, 10),
    ).toThrow();
  });
});

describe("Bates / document control numbering", () => {
  test("formats padded labels with trimmed prefix and DOC fallback", () => {
    expect(formatBatesLabel("LELANG", 1, 0)).toBe("LELANG-0001");
    expect(formatBatesLabel("  PHO  ", 12, 3)).toBe("PHO-0015");
    expect(formatBatesLabel("   ", 1, 0)).toBe("DOC-0001");
    expect(formatBatesLabel("QC", 9, 1, 6)).toBe("QC-000010");
  });

  test("throws on invalid startNumber, pageIndex, or padDigits", () => {
    expect(() => formatBatesLabel("DOC", 0, 0)).toThrow();
    expect(() => formatBatesLabel("DOC", -1, 0)).toThrow();
    expect(() => formatBatesLabel("DOC", 1, -1)).toThrow();
    expect(() => formatBatesLabel("DOC", 1.5, 0)).toThrow();
    expect(() => formatBatesLabel("DOC", 1, 0, 0)).toThrow();
  });
});

describe("Title Block (Kop Gambar) parser and sheet register CSV", () => {
  test("parses labeled Indonesian title blocks cleanly", () => {
    const entry = parseTitleBlockText(
      [
        "PT PRECAST NUSANTARA",
        "JUDUL GAMBAR: DINDING PRACETAK LANTAI 2",
        "NO. GAMBAR: PC-W101",
        "REV: R1",
        "PIECE MARK: W-101",
      ].join("\n"),
      1,
    );

    expect(entry).toEqual({
      page: 1,
      drawingNo: "PC-W101",
      revision: "R1",
      pieceMark: "W-101",
      title: "DINDING PRACETAK LANTAI 2",
    });
    expect(buildDrawingFilename(entry)).toBe("PC-W101_R1.pdf");
  });

  test("supports standalone CAD codes, revisi label, and page fallback", () => {
    const standalone = parseTitleBlockText(
      [
        "DENAH BOX CULVERT JALAN AKSES",
        "DWG NO STR-02",
        "Revisi: 03",
        "Elemen BC-120",
      ].join("\n"),
      4,
    );
    expect(standalone.drawingNo).toBe("STR-02");
    expect(standalone.revision).toBe("03");
    expect(standalone.pieceMark).toBe("BC-120");
    expect(standalone.title).toBe("DENAH BOX CULVERT JALAN AKSES");

    const fallback = parseTitleBlockText("Catatan umum proyek", 7);
    expect(fallback).toEqual({
      page: 7,
      drawingNo: "HAL-007",
      revision: "R0",
      pieceMark: "",
      title: "Catatan umum proyek",
    });
    expect(buildDrawingFilename(fallback)).toBe("HAL-007_R0.pdf");
  });

  test("does not false-match pieceMark inside PC-W101 when none is present", () => {
    const entry = parseTitleBlockText("KODE GAMBAR: PC-W101\nREV: R0", 2);
    expect(entry.drawingNo).toBe("PC-W101");
    expect(entry.pieceMark).toBe("");
    expect(entry.title).toBe("");
  });

  test("sanitizes unsafe filename characters and formats RFC-4180 sheet register CSV", () => {
    const unsafe = {
      page: 2,
      drawingNo: 'AB/10:?"*<1>',
      revision: "R2 ",
      pieceMark: "HC-12",
      title: 'Panel "Utara", Zona A',
    };
    expect(buildDrawingFilename(unsafe)).toBe("AB_10_1_R2.pdf");

    const csv = formatSheetRegisterCsv([
      {
        page: 1,
        drawingNo: "PC-W101",
        revision: "R1",
        pieceMark: "W-101",
        title: "Dinding Precast",
      },
      unsafe,
    ]);

    const lines = csv.split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(
      "No,Halaman,Kode Gambar,Revisi,Piece Mark,Keterangan,Nama File",
    );
    expect(lines[1]).toBe(
      "1,1,PC-W101,R1,W-101,Dinding Precast,PC-W101_R1.pdf",
    );
    expect(lines[2]).toBe(
      '2,2,"AB/10:?""*<1>",R2 ,HC-12,"Panel ""Utara"", Zona A",AB_10_1_R2.pdf',
    );
  });

  test("throws when page is less than 1 or non-integer", () => {
    expect(() => parseTitleBlockText("PC-W101", 0)).toThrow();
    expect(() => parseTitleBlockText("PC-W101", 1.5)).toThrow();
  });
});

describe("parsePrecastOcrToCsv", () => {
  test("parses BBS rebar lines and computes SNI unit weight (0.006165 * d^2)", () => {
    const raw = [
      "B1 D16 L=4500mm 10 bh",
      "BM-02 BJTD 13 3,25 m 8 pcs",
      "Sengkang P8 1.200 mm 20 bh",
    ].join("\n");

    const result = parsePrecastOcrToCsv(raw, "bbs");
    expect(result.rowCount).toBe(3);

    const lines = result.csv.split("\n");
    expect(lines[0]).toBe(
      "Baris,Bar Mark,Diameter (mm),Panjang Potong (mm),Jumlah (bh),Total Panjang (m),Berat Estimasi (kg)",
    );

    const expectedD16Weight = (45 * 0.006165 * 16 * 16).toFixed(2);
    expect(lines[1]).toBe(`1,B1,16,4500,10,45.000,${expectedD16Weight}`);

    const expectedD13Weight = (26 * 0.006165 * 13 * 13).toFixed(2);
    expect(lines[2]).toBe(`2,BM-02,13,3250,8,26.000,${expectedD13Weight}`);

    const expectedP8Weight = (24 * 0.006165 * 8 * 8).toFixed(2);
    expect(lines[3]).toBe(`3,Sengkang,8,1200,20,24.000,${expectedP8Weight}`);
  });

  test("parses Ready-Mix docket lines with Indonesian decimal commas and m³ symbol", () => {
    const raw = [
      "SJ-001/RMX/2026 K-350 slump 12,5 cm 7,5 m³ Pier P2",
      "B 9123 XYZ fc' 30 MPa slump: 10 6.25 kubik Abudmen Barat",
    ].join("\n");

    const result = parsePrecastOcrToCsv(raw, "docket");
    expect(result.rowCount).toBe(2);

    const lines = result.csv.split("\n");
    expect(lines[0]).toBe(
      "Baris,Ref Surat Jalan / Truk,Mutu Beton,Slump (cm),Volume (m3),Catatan",
    );
    expect(lines[1]).toBe("1,SJ-001/RMX/2026,K-350,12.5,7.50,Pier P2");
    expect(lines[2]).toBe("2,B 9123 XYZ,fc' 30 MPa,10,6.25,Abudmen Barat");
  });

  test("handles empty input and sparse non-matching OCR text with Baris fallback", () => {
    const emptyBbs = parsePrecastOcrToCsv("   \n  ", "bbs");
    expect(emptyBbs.rowCount).toBe(0);
    expect(emptyBbs.csv).toBe(
      "Baris,Bar Mark,Diameter (mm),Panjang Potong (mm),Jumlah (bh),Total Panjang (m),Berat Estimasi (kg)",
    );

    const sparseBbs = parsePrecastOcrToCsv(
      "Catatan Pengiriman\nLampiran A",
      "bbs",
    );
    expect(sparseBbs.rowCount).toBe(2);
    expect(sparseBbs.csv.split("\n")[1]).toBe("1,Catatan Pengiriman,,,,,");

    const sparseDocket = parsePrecastOcrToCsv(
      "Pengiriman Pagi, Area 1",
      "docket",
    );
    expect(sparseDocket.rowCount).toBe(1);
    expect(sparseDocket.csv.split("\n")[1]).toBe(
      '1,,,,,"Pengiriman Pagi, Area 1"',
    );
  });
});
