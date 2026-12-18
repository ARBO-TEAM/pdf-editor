import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { z } from "zod";

export const registerRowSchema = z.object({
  file: z.string(),
  page: z.number().int().min(1),
  drawingNo: z.string(),
  revision: z.string(),
  pieceMark: z.string(),
  title: z.string(),
});

export type RegisterRow = z.infer<typeof registerRowSchema>;

export const registerEntryStatusSchema = z.enum(["Terbaru", "Superseded"]);
export type RegisterEntryStatus = z.infer<typeof registerEntryStatusSchema>;

export const revisionChangeSchema = z.object({
  drawingNo: z.string(),
  oldRev: z.string(),
  newRev: z.string(),
});
export type RevisionChange = z.infer<typeof revisionChangeSchema>;

export interface RegisterEntry {
  row: RegisterRow;
  /** Index of the row in the array passed to buildRevisionRegister. */
  rowIndex: number;
  isLatest: boolean;
  status: RegisterEntryStatus;
}

export interface RevisionGroup {
  drawingNo: string;
  pieceMark: string;
  title: string;
  latest: RegisterEntry;
  /** Distinct revisions, ascending. */
  entries: RegisterEntry[];
}

export interface RegisterDiff {
  added: RegisterRow[];
  removed: RegisterRow[];
  changed: RevisionChange[];
  unchanged: number;
}

// ---------------------------------------------------------------------------
// Revision code ordering
// ---------------------------------------------------------------------------

type ParsedRevision =
  | { kind: 0 } // empty
  | { kind: 1; value: number } // letters: A=1 .. Z=26, AA=27
  | { kind: 2; value: number } // numeric: R0, 3
  | { kind: 3; raw: string }; // unparseable

function parseRevisionCode(code: string): ParsedRevision {
  const cleaned = code
    .trim()
    .toUpperCase()
    .replace(/^REV(?:ISI|ISION)?\b[\s.:_-]*/, "")
    .replace(/[\s_-]+/g, "");
  if (cleaned === "") {
    return { kind: 0 };
  }
  const numeric = /^R?(\d+)$/.exec(cleaned);
  if (numeric?.[1] !== undefined) {
    return { kind: 2, value: Number.parseInt(numeric[1], 10) };
  }
  if (/^[A-Z]+$/.test(cleaned)) {
    let value = 0;
    for (const ch of cleaned) {
      value = value * 26 + (ch.charCodeAt(0) - 64);
    }
    return { kind: 1, value };
  }
  return { kind: 3, raw: cleaned };
}

/**
 * Orders revision codes: empty < letters (A<B<AA) < numbers (R0<R1<R10) <
 * anything unparseable (alphabetical). "Rev A", "R2" and "2" are normalized.
 */
export function compareRevisionCodes(a: string, b: string): number {
  const pa = parseRevisionCode(a);
  const pb = parseRevisionCode(b);
  if (pa.kind !== pb.kind) {
    return pa.kind - pb.kind;
  }
  if (pa.kind === 3 && pb.kind === 3) {
    return pa.raw < pb.raw ? -1 : pa.raw > pb.raw ? 1 : 0;
  }
  if ((pa.kind === 1 || pa.kind === 2) && (pb.kind === 1 || pb.kind === 2)) {
    return pa.value - pb.value;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Grouping
// ---------------------------------------------------------------------------

function normalizeDrawingNo(value: string): string {
  return value.trim().toUpperCase();
}

export function buildRevisionRegister(
  rows: ReadonlyArray<RegisterRow>,
): RevisionGroup[] {
  const byDrawing = new Map<
    string,
    Array<{ row: RegisterRow; rowIndex: number }>
  >();
  rows.forEach((row, rowIndex) => {
    const key = normalizeDrawingNo(row.drawingNo);
    if (key === "") {
      return;
    }
    const list = byDrawing.get(key) ?? [];
    list.push({ row, rowIndex });
    byDrawing.set(key, list);
  });

  const groups: RevisionGroup[] = [];
  for (const [drawingNo, list] of byDrawing) {
    const sorted = [...list].sort((x, y) =>
      compareRevisionCodes(x.row.revision, y.row.revision),
    );
    // Keep the first sheet seen per distinct revision.
    const distinct: Array<{ row: RegisterRow; rowIndex: number }> = [];
    for (const item of sorted) {
      const prev = distinct[distinct.length - 1];
      if (
        prev &&
        compareRevisionCodes(prev.row.revision, item.row.revision) === 0
      ) {
        continue;
      }
      distinct.push(item);
    }
    const entries: RegisterEntry[] = distinct.map((item, idx) => {
      const isLatest = idx === distinct.length - 1;
      return {
        row: item.row,
        rowIndex: item.rowIndex,
        isLatest,
        status: isLatest ? "Terbaru" : "Superseded",
      };
    });
    const latest = entries[entries.length - 1];
    if (!latest) {
      continue;
    }
    groups.push({
      drawingNo,
      pieceMark: latest.row.pieceMark,
      title: latest.row.title,
      latest,
      entries,
    });
  }
  return groups.sort((a, b) =>
    a.drawingNo.localeCompare(b.drawingNo, "id", { numeric: true }),
  );
}

export function groupStatus(group: RevisionGroup): "Direvisi" | "Awal" {
  return group.entries.length > 1 ? "Direvisi" : "Awal";
}

// ---------------------------------------------------------------------------
// Diff
// ---------------------------------------------------------------------------

export function diffRegisters(
  oldRows: ReadonlyArray<RegisterRow>,
  newRows: ReadonlyArray<RegisterRow>,
): RegisterDiff {
  const oldMap = new Map(
    buildRevisionRegister(oldRows).map((g) => [g.drawingNo, g]),
  );
  const newMap = new Map(
    buildRevisionRegister(newRows).map((g) => [g.drawingNo, g]),
  );
  const added: RegisterRow[] = [];
  const removed: RegisterRow[] = [];
  const changed: RevisionChange[] = [];
  let unchanged = 0;

  for (const [key, g] of newMap) {
    const old = oldMap.get(key);
    if (!old) {
      added.push(g.latest.row);
    } else if (
      compareRevisionCodes(old.latest.row.revision, g.latest.row.revision) !== 0
    ) {
      changed.push({
        drawingNo: key,
        oldRev: old.latest.row.revision,
        newRev: g.latest.row.revision,
      });
    } else {
      unchanged++;
    }
  }
  for (const [key, g] of oldMap) {
    if (!newMap.has(key)) {
      removed.push(g.latest.row);
    }
  }
  return { added, removed, changed, unchanged };
}

// ---------------------------------------------------------------------------
// CSV (RFC 4180)
// ---------------------------------------------------------------------------

export function escapeCsvCell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(rows: ReadonlyArray<ReadonlyArray<string | number>>): string {
  return rows.map((r) => r.map(escapeCsvCell).join(",")).join("\r\n");
}

export function formatRevisionRegisterCsv(
  groups: ReadonlyArray<RevisionGroup>,
): string {
  const rows: Array<Array<string | number>> = [
    [
      "No",
      "Kode Gambar",
      "Piece Mark",
      "Judul",
      "Revisi Terbaru",
      "Daftar Revisi",
      "Status",
      "File Terbaru",
      "Hal",
    ],
  ];
  groups.forEach((g, idx) => {
    rows.push([
      idx + 1,
      g.drawingNo,
      g.pieceMark,
      g.title,
      g.latest.row.revision,
      g.entries.map((e) => e.row.revision || "-").join(", "),
      groupStatus(g),
      g.latest.row.file,
      g.latest.row.page,
    ]);
  });
  return toCsv(rows);
}

export function formatRegisterDiffCsv(diff: RegisterDiff): string {
  const rows: Array<Array<string | number>> = [
    ["Jenis Perubahan", "Kode Gambar", "Revisi Lama", "Revisi Baru", "Judul"],
  ];
  for (const r of diff.added) {
    rows.push(["Gambar Baru", r.drawingNo, "", r.revision, r.title]);
  }
  for (const r of diff.removed) {
    rows.push(["Gambar Dihapus", r.drawingNo, r.revision, "", r.title]);
  }
  for (const c of diff.changed) {
    rows.push(["Revisi Berubah", c.drawingNo, c.oldRev, c.newRev, ""]);
  }
  return toCsv(rows);
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

/** Replaces characters outside the WinAnsi-safe Latin-1 range with "?". */
export function sanitizeWinAnsi(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

export interface RegisterPdfOptions {
  projectLine?: string;
  date?: string;
}

const PDF_COLUMNS: ReadonlyArray<{ label: string; width: number }> = [
  { label: "No", width: 28 },
  { label: "Kode Gambar", width: 110 },
  { label: "Piece Mark", width: 70 },
  { label: "Judul", width: 190 },
  { label: "Rev", width: 40 },
  { label: "Daftar Revisi", width: 100 },
  { label: "Status", width: 55 },
  { label: "File Terbaru", width: 120 },
  { label: "Hal", width: 28 },
];

export async function buildRegisterPdf(
  groups: ReadonlyArray<RevisionGroup>,
  options: RegisterPdfOptions = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pageW = 841.89;
  const pageH = 595.28;
  const margin = 36;
  const rowH = 16;
  const size = 8;
  const date = options.date ?? new Date().toISOString().slice(0, 10);
  const projectLine = options.projectLine ?? "Register Gambar";

  const fit = (text: string, f: typeof font, width: number): string => {
    let t = sanitizeWinAnsi(text);
    if (f.widthOfTextAtSize(t, size) <= width) {
      return t;
    }
    while (t.length > 1 && f.widthOfTextAtSize(`${t}...`, size) > width) {
      t = t.slice(0, -1);
    }
    return `${t}...`;
  };

  const slate = rgb(0.2, 0.25, 0.33);
  const colors = {
    Direvisi: rgb(0.7, 0.4, 0),
    Awal: rgb(0.1, 0.5, 0.25),
  } as const;

  let page = doc.addPage([pageW, pageH]);
  let y = 0;
  const startPage = (first: boolean) => {
    y = pageH - margin;
    if (first) {
      page.drawText(sanitizeWinAnsi(projectLine), {
        x: margin,
        y: y - 14,
        size: 16,
        font: bold,
        color: rgb(0.1, 0.1, 0.2),
      });
      page.drawText(sanitizeWinAnsi(`Tanggal: ${date}`), {
        x: margin,
        y: y - 30,
        size: 9,
        font,
        color: slate,
      });
      y -= 48;
    }
    let x = margin;
    for (const col of PDF_COLUMNS) {
      page.drawText(col.label, {
        x,
        y: y - 10,
        size,
        font: bold,
        color: slate,
      });
      x += col.width;
    }
    page.drawLine({
      start: { x: margin, y: y - 14 },
      end: { x: pageW - margin, y: y - 14 },
      thickness: 0.5,
      color: slate,
    });
    y -= rowH + 2;
  };
  startPage(true);

  groups.forEach((g, idx) => {
    if (y - rowH < margin) {
      page = doc.addPage([pageW, pageH]);
      startPage(false);
    }
    const status = groupStatus(g);
    const cells = [
      String(idx + 1),
      g.drawingNo,
      g.pieceMark,
      g.title,
      g.latest.row.revision,
      g.entries.map((e) => e.row.revision || "-").join(", "),
      status,
      g.latest.row.file,
      String(g.latest.row.page),
    ];
    let x = margin;
    cells.forEach((cell, ci) => {
      const col = PDF_COLUMNS[ci];
      if (!col) {
        return;
      }
      page.drawText(fit(cell, font, col.width - 6), {
        x,
        y: y - 10,
        size,
        font,
        color: ci === 6 ? colors[status] : rgb(0.1, 0.1, 0.1),
      });
      x += col.width;
    });
    y -= rowH;
  });

  return doc.save();
}
