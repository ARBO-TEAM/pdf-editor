import { describe, expect, test } from "bun:test";
import {
  buildRegisterPdf,
  buildRevisionRegister,
  compareRevisionCodes,
  diffRegisters,
  formatRegisterDiffCsv,
  formatRevisionRegisterCsv,
  type RegisterRow,
  sanitizeWinAnsi,
} from "../src/lib/revision-register";

const row = (
  drawingNo: string,
  revision: string,
  extra: Partial<RegisterRow> = {},
): RegisterRow => ({
  file: "a.pdf",
  page: 1,
  drawingNo,
  revision,
  pieceMark: "",
  title: "",
  ...extra,
});

const sortRevs = (codes: string[]) => [...codes].sort(compareRevisionCodes);

describe("compareRevisionCodes", () => {
  test("R-numbers sort numerically", () => {
    expect(sortRevs(["R10", "R1", "R0", "R2"])).toEqual([
      "R0",
      "R1",
      "R2",
      "R10",
    ]);
  });
  test("letters sort A<B<Z<AA", () => {
    expect(sortRevs(["AA", "B", "Z", "A"])).toEqual(["A", "B", "Z", "AA"]);
  });
  test("numeric and prefixed forms are equal", () => {
    expect(compareRevisionCodes("3", "R3")).toBe(0);
    expect(compareRevisionCodes("Rev A", "A")).toBe(0);
    expect(compareRevisionCodes("Rev B", "A")).toBeGreaterThan(0);
  });
  test("mixed: empty < letters < numbers", () => {
    expect(sortRevs(["R0", "B", "", "A", "3"])).toEqual([
      "",
      "A",
      "B",
      "R0",
      "3",
    ]);
  });
});

describe("buildRevisionRegister", () => {
  const rows = [
    row("S-01", "R1", { file: "new.pdf", title: "New" }),
    row("S-01", "R0", { file: "old.pdf", title: "Old" }),
    row("s-01", "R1"),
    row("S-02", "A"),
    row("", "A"),
  ];
  const groups = buildRevisionRegister(rows);

  test("groups, dedupes revisions, drops empty codes", () => {
    expect(groups.map((g) => g.drawingNo)).toEqual(["S-01", "S-02"]);
    expect(groups[0]?.entries.map((e) => e.row.revision)).toEqual(["R0", "R1"]);
  });
  test("flags latest and superseded", () => {
    const g = groups[0];
    expect(g?.entries.map((e) => e.status)).toEqual(["Superseded", "Terbaru"]);
    expect(g?.latest.isLatest).toBe(true);
    expect(g?.title).toBe("New");
    expect(g?.latest.row.file).toBe("new.pdf");
  });
});

describe("diffRegisters", () => {
  const oldRows = [row("A", "R0"), row("B", "R0"), row("C", "R1")];
  const newRows = [row("A", "R1"), row("B", "R0"), row("D", "R0")];
  const diff = diffRegisters(oldRows, newRows);

  test("added, removed, changed, unchanged", () => {
    expect(diff.added.map((r) => r.drawingNo)).toEqual(["D"]);
    expect(diff.removed.map((r) => r.drawingNo)).toEqual(["C"]);
    expect(diff.changed).toEqual([
      { drawingNo: "A", oldRev: "R0", newRev: "R1" },
    ]);
    expect(diff.unchanged).toBe(1);
  });
});

describe("CSV", () => {
  test("escapes commas, quotes and newlines; CRLF rows", () => {
    const groups = buildRevisionRegister([
      row("S-01", "R0", { title: 'Balok "B1", lantai\n2' }),
    ]);
    const csv = formatRevisionRegisterCsv(groups);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe(
      "No,Kode Gambar,Piece Mark,Judul,Revisi Terbaru,Daftar Revisi,Status,File Terbaru,Hal",
    );
    expect(csv).toContain('"Balok ""B1"", lantai\n2"');
  });
  test("diff csv", () => {
    const csv = formatRegisterDiffCsv(
      diffRegisters([row("A", "R0")], [row("A", "R1"), row("B", "R0")]),
    );
    expect(csv).toContain("Gambar Baru,B,,R0,");
    expect(csv).toContain("Revisi Berubah,A,R0,R1,");
  });
});

describe("PDF", () => {
  test("sanitizeWinAnsi strips unsupported chars", () => {
    expect(sanitizeWinAnsi("a\u2013b \u4e2d é")).toBe("a-b ? é");
  });
  test("builds multi-page pdf", async () => {
    const rows = Array.from({ length: 80 }, (_, i) => row(`D-${i}`, "R0"));
    const bytes = await buildRegisterPdf(buildRevisionRegister(rows));
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  });
});
