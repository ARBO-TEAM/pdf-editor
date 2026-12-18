import { describe, expect, test } from "bun:test";
import {
  computeDeviation,
  computePlannedCurve,
  formatScurveCsv,
  buildRows,
  normalizeWeights,
  parseActualInput,
  validateActual,
  validateItems,
} from "../src/lib/scurve";

const item = (weight: number, startWeek: number, endWeek: number) => ({
  weight,
  startWeek,
  endWeek,
});

describe("computePlannedCurve", () => {
  test("spreads evenly and overlaps add up", () => {
    const { weekly, cumulative } = computePlannedCurve(
      [item(40, 1, 2), item(60, 2, 4)],
      4,
    );
    expect(weekly).toEqual([20, 40, 20, 20]);
    expect(cumulative).toEqual([20, 60, 80, 100]);
  });

  test("cumulative ends at total weight", () => {
    const { cumulative } = computePlannedCurve(
      [item(33.33, 1, 3), item(10.5, 2, 7), item(7, 5, 5)],
      8,
    );
    expect(cumulative[7]).toBeCloseTo(50.83, 5);
  });

  test("clamps ranges and ignores empty ones", () => {
    const { weekly } = computePlannedCurve(
      [item(10, 0, 20), item(5, 9, 12), item(5, 3, 2)],
      4,
    );
    expect(weekly).toEqual([2.5, 2.5, 2.5, 2.5]);
  });

  test("single-week item and zero duration", () => {
    expect(computePlannedCurve([item(10, 2, 2)], 3).weekly).toEqual([0, 10, 0]);
    expect(computePlannedCurve([item(10, 1, 1)], 0).cumulative).toEqual([]);
  });
});

describe("computeDeviation", () => {
  test("status thresholds at +/-1%", () => {
    const planned = [50, 50, 50, 50, 50];
    const actual = [48.99, 49, 51, 51.01, null];
    const r = computeDeviation(planned, actual);
    expect(r.status).toEqual([
      "Terlambat",
      "Sesuai",
      "Sesuai",
      "Lebih Cepat",
      null,
    ]);
    expect(r.deviation[0]).toBeCloseTo(-1.01, 5);
    expect(r.deviation[4]).toBeNull();
  });
});

describe("normalizeWeights", () => {
  test("sums to exactly 100", () => {
    const out = normalizeWeights([{ weight: 1 }, { weight: 1 }, { weight: 1 }]);
    expect(out.reduce((s, i) => s + i.weight, 0)).toBeCloseTo(100, 8);
  });
  test("equal split when total is zero, empty input", () => {
    const out = normalizeWeights([{ weight: 0 }, { weight: 0 }]);
    expect(out.map((i) => i.weight)).toEqual([50, 50]);
    expect(normalizeWeights([])).toEqual([]);
  });
});

describe("validation and export", () => {
  test("actual must be monotonic and within 0-100", () => {
    const errs = validateActual([10, 5, 120, null, Number.NaN]);
    expect(errs[0]).toBeNull();
    expect(errs[1]).toContain("tidak boleh turun");
    expect(errs[2]).toContain("maksimal");
    expect(errs[3]).toBeNull();
    expect(errs[4]).toBeTruthy();
    expect(parseActualInput("12,5")).toBe(12.5);
    expect(parseActualInput("")).toBeNull();
    expect(parseActualInput("abc")).toBeNaN();
  });

  test("item range validation", () => {
    const errs = validateItems(
      [
        { id: "a", name: "A", weight: 10, startWeek: 3, endWeek: 2 },
        { id: "b", name: "B", weight: 10, startWeek: 1, endWeek: 9 },
        { id: "c", name: "C", weight: 10, startWeek: 1, endWeek: 4 },
      ],
      4,
    );
    expect(errs.a).toBeDefined();
    expect(errs.b).toBeDefined();
    expect(errs.c).toBeUndefined();
  });

  test("CSV is RFC-4180 with CRLF", () => {
    const rows = buildRows(computePlannedCurve([item(100, 1, 2)], 2), [
      40,
      null,
    ]);
    const csv = formatScurveCsv(rows);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe(
      "Minggu,Rencana Mingguan %,Rencana Kumulatif %,Realisasi Kumulatif %,Deviasi %,Status",
    );
    expect(lines[1]).toBe("1,50.00,50.00,40.00,-10.00,Terlambat");
    expect(lines[2]).toBe("2,50.00,100.00,,,");
  });
});
