import { describe, expect, test } from "bun:test";
import {
  ENGINEERING_STAMPS,
  POSTER_PAPER_SIZES_MM,
  calibratePtPerMm,
  calibratePtPerMmByRatio,
  computeConcreteVolumeM3,
  computePosterTilingPlan,
  computePrecastWeightTons,
  formatTakeoffCsv,
  generateRevisionCloudPoints,
  measurePolygonAreaSqM,
  measurePolylineMm,
  measureSegmentMm,
  resolvePosterTileSizePt,
} from "../src/lib/construction-math";
import { mmToPt } from "../src/lib/pdf-math";

describe("presets and constants", () => {
  test("defines poster paper sizes in millimeters", () => {
    expect(POSTER_PAPER_SIZES_MM.A3).toEqual({ width: 297, height: 420 });
    expect(POSTER_PAPER_SIZES_MM.A4).toEqual({ width: 210, height: 297 });
    expect(POSTER_PAPER_SIZES_MM.Letter).toEqual({
      width: 215.9,
      height: 279.4,
    });
  });

  test("defines all six engineering stamp presets", () => {
    expect(ENGINEERING_STAMPS).toHaveLength(6);
    expect(ENGINEERING_STAMPS.map((s) => s.id)).toEqual([
      "approved",
      "approved-noted",
      "revise",
      "ifc",
      "as-built",
      "superseded",
    ]);
    for (const stamp of ENGINEERING_STAMPS) {
      expect(stamp.colorHex).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe("scale calibration", () => {
  test("calibrates ptPerMm from two normalized points", () => {
    const ptPerMm = calibratePtPerMm(
      { nx: 0.1, ny: 0.2 },
      { nx: 0.6, ny: 0.2 },
      1000,
      800,
      5000,
    );
    expect(ptPerMm).toBeCloseTo(0.1, 9);
  });

  test("calibrates ptPerMm by diagonal distance", () => {
    const ptPerMm = calibratePtPerMm(
      { nx: 0, ny: 0 },
      { nx: 0.3, ny: 0.4 },
      1000,
      1000,
      2500,
    );
    // 300pt x 400pt diagonal = 500pt; 500pt / 2500mm = 0.2 pt/mm
    expect(ptPerMm).toBeCloseTo(0.2, 9);
  });

  test("calibrates ptPerMm by architectural scale ratio", () => {
    expect(calibratePtPerMmByRatio(1)).toBeCloseTo(mmToPt(1), 9);
    expect(calibratePtPerMmByRatio(100)).toBeCloseTo(mmToPt(1) / 100, 9);
    expect(calibratePtPerMmByRatio(50)).toBeCloseTo(mmToPt(1) / 50, 9);
  });

  test("throws on invalid calibration inputs", () => {
    expect(() =>
      calibratePtPerMm(
        { nx: 0.5, ny: 0.5 },
        { nx: 0.5, ny: 0.5 },
        1000,
        800,
        1000,
      ),
    ).toThrow();
    expect(() =>
      calibratePtPerMm({ nx: 0, ny: 0 }, { nx: 0.5, ny: 0 }, 1000, 800, 0),
    ).toThrow();
    expect(() =>
      calibratePtPerMm({ nx: 0, ny: 0 }, { nx: 0.5, ny: 0 }, 0, 800, 1000),
    ).toThrow();
    expect(() =>
      calibratePtPerMm({ nx: 0, ny: 0 }, { nx: 0.5, ny: 0 }, 1000, -10, 1000),
    ).toThrow();
    expect(() => calibratePtPerMmByRatio(0)).toThrow();
    expect(() => calibratePtPerMmByRatio(-50)).toThrow();
  });
});

describe("takeoff geometry and precast volume/weight", () => {
  test("measures segment and polyline lengths in millimeters", () => {
    const pageW = 1000;
    const pageH = 1000;
    const ptPerMm = 0.1; // 1pt = 10mm

    expect(
      measureSegmentMm(
        { nx: 0, ny: 0 },
        { nx: 0.3, ny: 0.4 },
        pageW,
        pageH,
        ptPerMm,
      ),
    ).toBeCloseTo(5000, 6);

    expect(measurePolylineMm([], pageW, pageH, ptPerMm)).toBe(0);
    expect(
      measurePolylineMm([{ nx: 0.1, ny: 0.1 }], pageW, pageH, ptPerMm),
    ).toBe(0);

    const polyMm = measurePolylineMm(
      [
        { nx: 0, ny: 0 },
        { nx: 0.2, ny: 0 },
        { nx: 0.2, ny: 0.15 },
      ],
      pageW,
      pageH,
      ptPerMm,
    );
    expect(polyMm).toBeCloseTo(2000 + 1500, 6);
  });

  test("computes polygon area in square meters using Shoelace formula", () => {
    const pageW = 1000;
    const pageH = 800;
    const ptPerMm = 0.1; // 1pt = 10mm -> page is 10m x 8m

    expect(measurePolygonAreaSqM([], pageW, pageH, ptPerMm)).toBe(0);
    expect(
      measurePolygonAreaSqM(
        [
          { nx: 0, ny: 0 },
          { nx: 0.5, ny: 0 },
        ],
        pageW,
        pageH,
        ptPerMm,
      ),
    ).toBe(0);

    // Rectangle: 4000mm x 3000mm = 12 m2
    const rectArea = measurePolygonAreaSqM(
      [
        { nx: 0.1, ny: 0.1 },
        { nx: 0.5, ny: 0.1 },
        { nx: 0.5, ny: 0.475 },
        { nx: 0.1, ny: 0.475 },
      ],
      pageW,
      pageH,
      ptPerMm,
    );
    expect(rectArea).toBeCloseTo(12, 6);

    // Right triangle: 3000mm x 4000mm / 2 = 6 m2 (counter-clockwise vertex order)
    const triArea = measurePolygonAreaSqM(
      [
        { nx: 0, ny: 0 },
        { nx: 0, ny: 0.5 },
        { nx: 0.3, ny: 0 },
      ],
      pageW,
      pageH,
      ptPerMm,
    );
    expect(triArea).toBeCloseTo(6, 6);
  });

  test("computes concrete volume in m3 and precast weight in tons", () => {
    const volume = computeConcreteVolumeM3(12, 200);
    expect(volume).toBeCloseTo(2.4, 6);
    expect(computePrecastWeightTons(volume)).toBeCloseTo(5.76, 6);
    expect(computePrecastWeightTons(volume, 2.5)).toBeCloseTo(6.0, 6);

    expect(() => computeConcreteVolumeM3(-1, 200)).toThrow();
    expect(() => computeConcreteVolumeM3(10, -50)).toThrow();
    expect(() => computePrecastWeightTons(-0.5)).toThrow();
    expect(() => computePrecastWeightTons(1, -2.4)).toThrow();
  });

  test("throws when ptPerMm is non-positive", () => {
    expect(() =>
      measureSegmentMm({ nx: 0, ny: 0 }, { nx: 1, ny: 0 }, 100, 100, 0),
    ).toThrow();
    expect(() => measurePolylineMm([], 100, 100, -1)).toThrow();
    expect(() => measurePolygonAreaSqM([], 100, 100, 0)).toThrow();
  });
});

describe("poster tiling layout", () => {
  test("resolves portrait, landscape, and auto tile orientation", () => {
    const a3W = mmToPt(POSTER_PAPER_SIZES_MM.A3.width);
    const a3H = mmToPt(POSTER_PAPER_SIZES_MM.A3.height);

    expect(resolvePosterTileSizePt(a3W, a3H, 2000, 1000, "auto")).toEqual({
      widthPt: a3H,
      heightPt: a3W,
    });
    expect(resolvePosterTileSizePt(a3W, a3H, 1000, 2000, "auto")).toEqual({
      widthPt: a3W,
      heightPt: a3H,
    });
    expect(resolvePosterTileSizePt(a3W, a3H, 2000, 1000, "portrait")).toEqual({
      widthPt: a3W,
      heightPt: a3H,
    });
    expect(resolvePosterTileSizePt(a3W, a3H, 1000, 2000, "landscape")).toEqual({
      widthPt: a3H,
      heightPt: a3W,
    });
  });

  test("produces 1x1 plan when scaled source fits within a single tile", () => {
    const plan = computePosterTilingPlan({
      srcWidthPt: 500,
      srcHeightPt: 700,
      tileWidthPt: 595,
      tileHeightPt: 842,
      overlapPt: 20,
      scalePercent: 100,
    });

    expect(plan.cols).toBe(1);
    expect(plan.rows).toBe(1);
    expect(plan.tiles).toHaveLength(1);
    expect(plan.tiles[0]).toEqual({
      row: 0,
      col: 0,
      label: "R1-C1",
      drawX: 0,
      drawY: 842 - 700,
      drawWidth: 500,
      drawHeight: 700,
    });
  });

  test("computes 2x2 A1-to-A3 tiling with overlap and bottom-left PDF drawY", () => {
    const a3LandscapeW = mmToPt(420);
    const a3LandscapeH = mmToPt(297);
    const srcW = mmToPt(840);
    const srcH = mmToPt(594);

    const exactPlan = computePosterTilingPlan({
      srcWidthPt: srcW,
      srcHeightPt: srcH,
      tileWidthPt: a3LandscapeW,
      tileHeightPt: a3LandscapeH,
      overlapPt: 0,
    });

    expect(exactPlan.cols).toBe(2);
    expect(exactPlan.rows).toBe(2);
    expect(exactPlan.tiles.map((t) => t.label)).toEqual([
      "R1-C1",
      "R1-C2",
      "R2-C1",
      "R2-C2",
    ]);

    const r1c1 = exactPlan.tiles[0];
    const r2c2 = exactPlan.tiles[3];
    expect(r1c1?.drawX).toBeCloseTo(0, 6);
    expect(r1c1?.drawY).toBeCloseTo(a3LandscapeH - srcH, 6);
    expect(r2c2?.drawX).toBeCloseTo(-a3LandscapeW, 6);
    expect(r2c2?.drawY).toBeCloseTo(0, 6);

    // With overlap and 1500pt height onto 1000pt tile height:
    // stepY = 900 -> row 0 cropTop=0 => drawY = 1000 - 1500 = -500
    // row 1 cropTop=900 => drawY = 1000 - (1500 - 900) = 400
    const overlapPlan = computePosterTilingPlan({
      srcWidthPt: 1500,
      srcHeightPt: 1500,
      tileWidthPt: 1000,
      tileHeightPt: 1000,
      overlapPt: 100,
    });

    expect(overlapPlan.cols).toBe(2);
    expect(overlapPlan.rows).toBe(2);
    expect(overlapPlan.tiles[0]?.drawY).toBeCloseTo(-500, 6);
    expect(overlapPlan.tiles[2]?.drawY).toBeCloseTo(400, 6);
    expect(overlapPlan.tiles[1]?.drawX).toBeCloseTo(-900, 6);
  });

  test("rejects invalid overlap or non-positive tiling parameters", () => {
    expect(() =>
      computePosterTilingPlan({
        srcWidthPt: 1000,
        srcHeightPt: 1000,
        tileWidthPt: 400,
        tileHeightPt: 300,
        overlapPt: 150, // >= 0.5 * 300
      }),
    ).toThrow();
    expect(() =>
      computePosterTilingPlan({
        srcWidthPt: 1000,
        srcHeightPt: 1000,
        tileWidthPt: 400,
        tileHeightPt: 300,
        overlapPt: -1,
      }),
    ).toThrow();
    expect(() =>
      computePosterTilingPlan({
        srcWidthPt: 1000,
        srcHeightPt: 1000,
        tileWidthPt: 400,
        tileHeightPt: 300,
        overlapPt: 10,
        scalePercent: 0,
      }),
    ).toThrow();
  });
});

describe("generateRevisionCloudPoints", () => {
  test("returns closed scalloped points bulging outward around bounds", () => {
    const nx = 0.2;
    const ny = 0.25;
    const nw = 0.4;
    const nh = 0.3;
    const pts = generateRevisionCloudPoints(nx, ny, nw, nh);

    expect(pts.length).toBeGreaterThanOrEqual(40);
    expect(pts.length).toBeLessThanOrEqual(160);

    const first = pts[0];
    const last = pts[pts.length - 1];
    expect(first).toBeDefined();
    expect(last).toBeDefined();
    expect(first?.nx).toBeCloseTo(nx, 9);
    expect(first?.ny).toBeCloseTo(ny, 9);
    expect(last?.nx).toBeCloseTo(nx, 9);
    expect(last?.ny).toBeCloseTo(ny, 9);

    // At least one point bulges outward beyond each edge
    expect(pts.some((p) => p.ny < ny)).toBe(true);
    expect(pts.some((p) => p.nx > nx + nw)).toBe(true);
    expect(pts.some((p) => p.ny > ny + nh)).toBe(true);
    expect(pts.some((p) => p.nx < nx)).toBe(true);
  });

  test("handles tiny rectangles and returns empty array for empty/negative rects", () => {
    expect(generateRevisionCloudPoints(0.1, 0.1, 0, 0.2)).toEqual([]);
    expect(generateRevisionCloudPoints(0.1, 0.1, 0.2, -0.1)).toEqual([]);
    expect(generateRevisionCloudPoints(Number.NaN, 0.1, 0.2, 0.2)).toEqual([]);

    const tiny = generateRevisionCloudPoints(0.5, 0.5, 0.002, 0.002);
    expect(tiny.length).toBeGreaterThan(8);
    expect(tiny[0]).toEqual(tiny[tiny.length - 1]);
  });
});

describe("formatTakeoffCsv", () => {
  test("formats RFC-4180 CSV with exact headers, escaping, and TOTAL summary row", () => {
    const csv = formatTakeoffCsv(
      [
        {
          id: "1",
          page: 1,
          kind: "length",
          label: 'Balok "B1", Lantai 2',
          pieceMark: "BM-01",
          lengthMm: 6250,
        },
        {
          id: "2",
          page: 2,
          kind: "area",
          label: "Slab Panel",
          pieceMark: "PC-12",
          areaSqM: 12.5,
          thicknessMm: 200,
          volumeM3: 2.5,
          weightTons: 6.0,
          category: "Slab & Topping",
        },
        {
          id: "3",
          page: 2,
          kind: "count",
          label: "Angkur",
          pieceMark: "ANG-01",
          count: 8,
        },
      ],
      'Shop, Drawing "Rev A".pdf',
    );

    const lines = csv.split("\n");
    expect(lines).toHaveLength(5);
    expect(lines[0]).toBe(
      "No,Dokumen,Halaman,Tipe,Piece Mark / Label,Panjang (m),Luas (m2),Tebal (mm),Volume Beton (m3),Estimasi Berat (ton),Jumlah Unit,Kategori RAB",
    );

    // Check RFC-4180 quote and comma escaping
    expect(lines[1]).toContain('"Shop, Drawing ""Rev A"".pdf"');
    expect(lines[1]).toContain('"BM-01 - Balok ""B1"", Lantai 2"');
    expect(lines[1]).toContain(",6.250,");

    expect(lines[2]).toBe(
      '2,"Shop, Drawing ""Rev A"".pdf",2,area,PC-12 - Slab Panel,,12.500,200,2.500,6.000,,Slab & Topping',
    );

    expect(lines[3]).toBe(
      '3,"Shop, Drawing ""Rev A"".pdf",2,count,ANG-01 - Angkur,,,,,,8,',
    );

    expect(lines[4]).toBe("TOTAL,,,,,6.250,12.500,,2.500,6.000,8,");
  });
});
