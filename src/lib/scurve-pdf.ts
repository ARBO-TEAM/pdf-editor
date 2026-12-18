import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  rgb,
  StandardFonts,
} from "pdf-lib";
import {
  actualPoints,
  type ChartBox,
  chartPoint,
  GRID_LEVELS,
  plannedPoints,
  type ScurveRow,
  summaryLine,
  weekLabelTicks,
} from "./scurve";

export interface ScurvePdfInput {
  projectName: string;
  packageName: string;
  startDate: string;
  durationWeeks: number;
  contractValue: string;
  rows: ScurveRow[];
}

const PAGE_W = 841.89;
const PAGE_H = 595.28;
const MARGIN = 40;
const ROW_H = 14;
const PLANNED = rgb(0.31, 0.27, 0.9);
const ACTUAL = rgb(0.95, 0.45, 0.05);
const GRID = rgb(0.85, 0.87, 0.9);
const INK = rgb(0.1, 0.12, 0.18);
const MUTED = rgb(0.4, 0.44, 0.5);

/** Standard fonts only encode WinAnsi; replace anything else. */
function safe(text: string): string {
  let out = "";
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 63;
    out += c >= 32 && c <= 255 ? ch : c === 0x2265 ? ">=" : "?";
  }
  return out;
}

export function formatRupiah(raw: string): string {
  const n = Number(raw.trim().replace(",", "."));
  if (raw.trim() === "" || !Number.isFinite(n)) return "-";
  return `Rp ${n.toLocaleString("id-ID")}`;
}

export async function buildScurvePdf(
  input: ScurvePdfInput,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const { rows, durationWeeks } = input;

  const text = (
    page: PDFPage,
    t: string,
    x: number,
    y: number,
    size: number,
    f: PDFFont = font,
    color = INK,
  ) => page.drawText(safe(t), { x, y, size, font: f, color });

  const right = (
    page: PDFPage,
    t: string,
    xRight: number,
    y: number,
    size: number,
    f: PDFFont = font,
  ) => {
    const s = safe(t);
    text(page, s, xRight - f.widthOfTextAtSize(s, size), y, size, f);
  };

  // ----- Page 1: header + chart -----
  const first = doc.addPage([PAGE_W, PAGE_H]);
  text(
    first,
    "LAPORAN KURVA-S (RENCANA VS REALISASI)",
    MARGIN,
    PAGE_H - 50,
    16,
    bold,
  );
  text(first, `Proyek: ${input.projectName}`, MARGIN, PAGE_H - 70, 10);
  text(first, `Paket: ${input.packageName}`, MARGIN, PAGE_H - 84, 10);
  text(
    first,
    `Mulai: ${input.startDate}   Durasi: ${durationWeeks} minggu   Nilai kontrak: ${formatRupiah(input.contractValue)}`,
    MARGIN,
    PAGE_H - 98,
    10,
  );
  text(first, summaryLine(rows), MARGIN, PAGE_H - 116, 10, bold);

  // Chart area (top-down box converted to PDF bottom-up y).
  const box: ChartBox = {
    x: MARGIN + 36,
    y: 140,
    width: PAGE_W - MARGIN * 2 - 50,
    height: PAGE_H - 140 - 90 - 50,
  };
  const toPdf = (p: { x: number; y: number }) => ({ x: p.x, y: PAGE_H - p.y });

  for (const level of GRID_LEVELS) {
    const a = toPdf(chartPoint(0, level, durationWeeks, box));
    const b = toPdf(chartPoint(durationWeeks, level, durationWeeks, box));
    first.drawLine({
      start: a,
      end: b,
      thickness: level === 0 ? 1 : 0.5,
      color: level === 0 ? MUTED : GRID,
    });
    right(first, `${level}%`, a.x - 6, a.y - 3, 8);
  }
  const axisTop = toPdf(chartPoint(0, 100, durationWeeks, box));
  const axisBottom = toPdf(chartPoint(0, 0, durationWeeks, box));
  first.drawLine({
    start: axisTop,
    end: axisBottom,
    thickness: 1,
    color: MUTED,
  });

  for (const w of weekLabelTicks(durationWeeks)) {
    const p = toPdf(chartPoint(w, 0, durationWeeks, box));
    first.drawLine({
      start: p,
      end: { x: p.x, y: p.y - 3 },
      thickness: 0.5,
      color: MUTED,
    });
    const label = String(w);
    text(first, label, p.x - font.widthOfTextAtSize(label, 7) / 2, p.y - 12, 7);
  }
  text(
    first,
    "Minggu ke-",
    box.x + box.width / 2 - 20,
    axisBottom.y - 26,
    8,
    font,
    MUTED,
  );

  const drawLine = (
    pts: { x: number; y: number }[],
    color: ReturnType<typeof rgb>,
  ) => {
    for (let i = 1; i < pts.length; i++) {
      const s = pts[i - 1];
      const e = pts[i];
      if (!s || !e) continue;
      first.drawLine({
        start: toPdf(s),
        end: toPdf(e),
        thickness: 2,
        color,
      });
    }
  };
  drawLine(
    plannedPoints(
      rows.map((r) => r.planned),
      durationWeeks,
      box,
    ),
    PLANNED,
  );
  drawLine(
    actualPoints(
      rows.map((r) => r.actual),
      durationWeeks,
      box,
    ),
    ACTUAL,
  );

  // Legend
  const ly = 50;
  first.drawLine({
    start: { x: box.x, y: ly + 3 },
    end: { x: box.x + 24, y: ly + 3 },
    thickness: 2,
    color: PLANNED,
  });
  text(first, "Rencana (kumulatif)", box.x + 30, ly, 9);
  first.drawLine({
    start: { x: box.x + 160, y: ly + 3 },
    end: { x: box.x + 184, y: ly + 3 },
    thickness: 2,
    color: ACTUAL,
  });
  text(first, "Realisasi (kumulatif)", box.x + 190, ly, 9);

  // ----- Table pages -----
  const cols = [
    { title: "Minggu", w: 60 },
    { title: "Rencana Mingguan %", w: 130 },
    { title: "Rencana Kumulatif %", w: 130 },
    { title: "Realisasi Kumulatif %", w: 140 },
    { title: "Deviasi %", w: 90 },
    { title: "Status", w: 100 },
  ];
  const rowsPerPage = Math.floor((PAGE_H - MARGIN * 2 - 30) / ROW_H) - 1;
  const pageCount = Math.max(1, Math.ceil(rows.length / rowsPerPage));
  for (let p = 0; p < pageCount; p++) {
    const page = doc.addPage([PAGE_W, PAGE_H]);
    text(
      page,
      `Tabel Mingguan (${p + 1}/${pageCount}) - ${input.projectName}`,
      MARGIN,
      PAGE_H - MARGIN - 8,
      11,
      bold,
    );
    let y = PAGE_H - MARGIN - 30;
    let x = MARGIN;
    page.drawRectangle({
      x: MARGIN,
      y: y - 4,
      width: cols.reduce((s, c) => s + c.w, 0),
      height: ROW_H,
      color: rgb(0.92, 0.93, 0.97),
    });
    for (const c of cols) {
      text(page, c.title, x + 3, y, 8, bold);
      x += c.w;
    }
    y -= ROW_H;
    for (const r of rows.slice(p * rowsPerPage, (p + 1) * rowsPerPage)) {
      const cells = [
        String(r.week),
        r.weekly.toFixed(2),
        r.planned.toFixed(2),
        r.actual === null ? "-" : r.actual.toFixed(2),
        r.deviation === null
          ? "-"
          : `${r.deviation > 0 ? "+" : ""}${r.deviation.toFixed(2)}`,
        r.status ?? "-",
      ];
      x = MARGIN;
      cells.forEach((c, i) => {
        text(page, c, x + 3, y, 8);
        x += cols[i]?.w ?? 0;
      });
      page.drawLine({
        start: { x: MARGIN, y: y - 4 },
        end: { x: MARGIN + cols.reduce((s, c) => s + c.w, 0), y: y - 4 },
        thickness: 0.25,
        color: GRID,
      });
      y -= ROW_H;
    }
    if (p === pageCount - 1) {
      text(
        page,
        summaryLine(rows),
        MARGIN,
        Math.max(MARGIN - 10, y - 8),
        9,
        bold,
      );
    }
  }

  return doc.save();
}
