import { PDFDocument, type PDFFont, rgb, StandardFonts } from "pdf-lib";
import { z } from "zod";

export const rabItemSchema = z.object({
  id: z.string(),
  uraian: z.string().trim().min(1, "Uraian wajib diisi."),
  volume: z
    .number("Volume harus berupa angka.")
    .finite("Volume harus berupa angka.")
    .min(0, "Volume tidak boleh negatif."),
  satuan: z.string().trim().min(1, "Satuan wajib diisi."),
  harga: z
    .number("Harga harus berupa angka.")
    .int("Harga harus bilangan bulat.")
    .min(0, "Harga tidak boleh negatif."),
});
export type RabItem = z.infer<typeof rabItemSchema>;

export const rabSettingsSchema = z.object({
  ppnPercent: z
    .number("PPN harus berupa angka.")
    .min(0, "PPN minimal 0%.")
    .max(25, "PPN maksimal 25%."),
  overheadPercent: z
    .number("Overhead & Profit harus berupa angka.")
    .min(0, "Overhead & Profit minimal 0%.")
    .max(30, "Overhead & Profit maksimal 30%."),
  projectName: z.string().max(200, "Maksimal 200 karakter."),
  workPackage: z.string().max(200, "Maksimal 200 karakter."),
  preparedBy: z.string().max(120, "Maksimal 120 karakter."),
});
export type RabSettings = z.infer<typeof rabSettingsSchema>;

export const DEFAULT_RAB_SETTINGS: RabSettings = {
  ppnPercent: 11,
  overheadPercent: 10,
  projectName: "",
  workPackage: "",
  preparedBy: "",
};

export const rabDraftSchema = z.object({
  items: z.array(rabItemSchema),
  settings: rabSettingsSchema,
});
export type RabDraft = z.infer<typeof rabDraftSchema>;

export const RAB_DRAFT_KEY = "pdf-studio-rab-draft";

export interface TakeoffCsvRow {
  tipe: string;
  label: string;
  lengthM: number | undefined;
  areaSqM: number | undefined;
  volumeM3: number | undefined;
  count: number | undefined;
  category: string;
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

function num(cell: string | undefined): number | undefined {
  if (cell === undefined || cell.trim() === "") return undefined;
  const n = Number(cell.trim());
  return Number.isFinite(n) ? n : undefined;
}

export function parseTakeoffCsv(text: string): TakeoffCsvRow[] {
  const rows = parseCsv(text);
  const headerIdx = rows.findIndex((r) => r[0]?.trim() === "No");
  if (headerIdx < 0) return [];
  const header = (rows[headerIdx] ?? []).map((h) => h.trim());
  const col = (name: string) => header.indexOf(name);
  const c = {
    tipe: col("Tipe"),
    label: col("Piece Mark / Label"),
    length: col("Panjang (m)"),
    area: col("Luas (m2)"),
    volume: col("Volume Beton (m3)"),
    count: col("Jumlah Unit"),
    category: col("Kategori RAB"),
  };
  if (c.tipe < 0) return [];
  const out: TakeoffCsvRow[] = [];
  for (const r of rows.slice(headerIdx + 1)) {
    if (r[0]?.trim() === "TOTAL") continue;
    out.push({
      tipe: (r[c.tipe] ?? "").trim(),
      label: (r[c.label] ?? "").trim(),
      lengthM: num(r[c.length]),
      areaSqM: num(r[c.area]),
      volumeM3: num(r[c.volume]),
      count: num(r[c.count]),
      category: (r[c.category] ?? "").trim() || "Umum",
    });
  }
  return out;
}

export interface RabQuantity {
  category: string;
  unit: string;
  quantity: number;
}

function quantityOf(
  row: TakeoffCsvRow,
): { unit: string; quantity: number } | null {
  if (row.tipe === "area") {
    if (row.volumeM3 !== undefined)
      return { unit: "m3", quantity: row.volumeM3 };
    if (row.areaSqM !== undefined) return { unit: "m2", quantity: row.areaSqM };
  } else if (row.tipe === "length") {
    if (row.lengthM !== undefined) return { unit: "m", quantity: row.lengthM };
  } else if (row.tipe === "count") {
    if (row.count !== undefined) return { unit: "unit", quantity: row.count };
  }
  return null;
}

export function aggregateByCategory(rows: TakeoffCsvRow[]): RabQuantity[] {
  const map = new Map<string, RabQuantity>();
  for (const row of rows) {
    const q = quantityOf(row);
    if (!q) continue;
    const key = `${row.category}\u0000${q.unit}`;
    const existing = map.get(key);
    if (existing) existing.quantity += q.quantity;
    else
      map.set(key, {
        category: row.category,
        unit: q.unit,
        quantity: q.quantity,
      });
  }
  return [...map.values()].map((q) => ({
    ...q,
    quantity: Math.round(q.quantity * 1000) / 1000,
  }));
}

let itemSeq = 0;
export function newRabItemId(): string {
  itemSeq += 1;
  return `rab-${Date.now().toString(36)}-${itemSeq}`;
}

export function quantitiesToItems(quantities: RabQuantity[]): RabItem[] {
  return quantities.map((q) => ({
    id: newRabItemId(),
    uraian: q.category,
    volume: q.quantity,
    satuan: q.unit,
    harga: 0,
  }));
}

export function itemAmount(item: Pick<RabItem, "volume" | "harga">): number {
  return Math.round(item.volume * item.harga);
}

export interface RabTotals {
  subtotal: number;
  overhead: number;
  dpp: number;
  ppn: number;
  total: number;
}

export function computeTotals(
  items: ReadonlyArray<Pick<RabItem, "volume" | "harga">>,
  settings: Pick<RabSettings, "ppnPercent" | "overheadPercent">,
): RabTotals {
  const subtotal = items.reduce((s, i) => s + itemAmount(i), 0);
  const overhead = Math.round((subtotal * settings.overheadPercent) / 100);
  const dpp = subtotal + overhead;
  const ppn = Math.round((dpp * settings.ppnPercent) / 100);
  return { subtotal, overhead, dpp, ppn, total: dpp + ppn };
}

const SATUAN = [
  "",
  "satu",
  "dua",
  "tiga",
  "empat",
  "lima",
  "enam",
  "tujuh",
  "delapan",
  "sembilan",
  "sepuluh",
  "sebelas",
];

function below1000(n: number): string {
  if (n < 12) return SATUAN[n] ?? "";
  if (n < 20) return `${SATUAN[n - 10]} belas`;
  if (n < 100) {
    const rest = n % 10;
    return `${SATUAN[Math.floor(n / 10)]} puluh${rest ? ` ${SATUAN[rest]}` : ""}`;
  }
  const h = Math.floor(n / 100);
  const rest = n % 100;
  const head = h === 1 ? "seratus" : `${SATUAN[h]} ratus`;
  return rest ? `${head} ${below1000(rest)}` : head;
}

const SCALES: ReadonlyArray<[number, string]> = [
  [1e12, "triliun"],
  [1e9, "miliar"],
  [1e6, "juta"],
  [1e3, "ribu"],
];

function words(n: number): string {
  if (n === 0) return "nol";
  const parts: string[] = [];
  let rest = n;
  for (const [size, name] of SCALES) {
    const chunk = Math.floor(rest / size);
    rest -= chunk * size;
    if (chunk === 0) continue;
    if (size === 1e3 && chunk === 1) parts.push("seribu");
    else parts.push(`${below1000(chunk)} ${name}`);
  }
  if (rest > 0) parts.push(below1000(rest));
  return parts.join(" ");
}

export function terbilang(n: number): string {
  const value = Number.isFinite(n) ? Math.floor(Math.abs(n)) : 0;
  const text = `${words(value)} rupiah`;
  return n < 0 && value > 0 ? `minus ${text}` : text;
}

export function formatRupiah(n: number): string {
  const rounded = Math.round(n);
  const digits = String(Math.abs(rounded)).replace(
    /\B(?=(\d{3})+(?!\d))/g,
    ".",
  );
  return `${rounded < 0 ? "-" : ""}Rp ${digits}`;
}

function csvCell(v: string): string {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function formatRabCsv(
  items: ReadonlyArray<RabItem>,
  settings: RabSettings,
): string {
  const t = computeTotals(items, settings);
  const rows: string[][] = [
    [
      "No",
      "Uraian Pekerjaan",
      "Volume",
      "Satuan",
      "Harga Satuan (Rp)",
      "Jumlah (Rp)",
    ],
    ...items.map((it, i) => [
      String(i + 1),
      it.uraian,
      it.volume.toFixed(3),
      it.satuan,
      String(it.harga),
      String(itemAmount(it)),
    ]),
    ["", "Subtotal", "", "", "", String(t.subtotal)],
    [
      "",
      `Overhead & Profit (${settings.overheadPercent}%)`,
      "",
      "",
      "",
      String(t.overhead),
    ],
    ["", "Dasar Pengenaan Pajak", "", "", "", String(t.dpp)],
    ["", `PPN (${settings.ppnPercent}%)`, "", "", "", String(t.ppn)],
    ["", "TOTAL", "", "", "", String(t.total)],
  ];
  return rows.map((r) => r.map(csvCell).join(",")).join("\n");
}

export function toWinAnsi(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
}

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 40;

function wrap(
  text: string,
  font: PDFFont,
  size: number,
  maxW: number,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= maxW) {
      line = next;
    } else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

export async function buildRabPdf(
  items: ReadonlyArray<RabItem>,
  settings: RabSettings,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.1, 0.1, 0.15);
  const grey = rgb(0.6, 0.6, 0.65);
  const t = computeTotals(items, settings);

  let page = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;
  const text = (s: string, x: number, size: number, f = font) =>
    page.drawText(toWinAnsi(s), { x, y, size, font: f, color: ink });
  const right = (s: string, xRight: number, size: number, f = font) => {
    const clean = toWinAnsi(s);
    page.drawText(clean, {
      x: xRight - f.widthOfTextAtSize(clean, size),
      y,
      size,
      font: f,
      color: ink,
    });
  };

  text("RENCANA ANGGARAN BIAYA (RAB)", MARGIN, 16, bold);
  y -= 8;
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: PAGE_W - MARGIN, y },
    thickness: 1.2,
    color: ink,
  });
  y -= 18;
  const info: Array<[string, string]> = [
    ["Proyek", settings.projectName || "-"],
    ["Paket Pekerjaan", settings.workPackage || "-"],
    ["Disusun oleh", settings.preparedBy || "-"],
    ["Tanggal", new Date().toLocaleDateString("id-ID")],
  ];
  for (const [k, v] of info) {
    text(k, MARGIN, 10, bold);
    text(`: ${v}`, MARGIN + 100, 10);
    y -= 14;
  }
  y -= 8;

  const cols = {
    no: MARGIN,
    uraian: MARGIN + 28,
    volume: 340,
    satuan: 348,
    harga: 470,
    jumlah: PAGE_W - MARGIN,
  };
  const uraianW = cols.volume - 50 - cols.uraian;
  const header = () => {
    page.drawRectangle({
      x: MARGIN,
      y: y - 5,
      width: PAGE_W - 2 * MARGIN,
      height: 18,
      color: rgb(0.9, 0.91, 0.95),
    });
    text("No", cols.no + 3, 9, bold);
    text("Uraian Pekerjaan", cols.uraian, 9, bold);
    right("Volume", cols.volume, 9, bold);
    text("Satuan", cols.satuan, 9, bold);
    right("Harga Satuan", cols.harga, 9, bold);
    right("Jumlah", cols.jumlah, 9, bold);
    y -= 20;
  };
  const newPage = () => {
    page = doc.addPage([PAGE_W, PAGE_H]);
    y = PAGE_H - MARGIN;
    header();
  };
  header();

  items.forEach((it, i) => {
    const lines = wrap(toWinAnsi(it.uraian), font, 9, uraianW);
    const h = lines.length * 12 + 4;
    if (y - h < MARGIN + 20) newPage();
    text(String(i + 1), cols.no + 3, 9);
    lines.forEach((l, li) => {
      const saved = y;
      y -= li * 12;
      text(l, cols.uraian, 9);
      y = saved;
    });
    right(it.volume.toFixed(3), cols.volume, 9);
    text(it.satuan, cols.satuan, 9);
    right(formatRupiah(it.harga), cols.harga, 9);
    right(formatRupiah(itemAmount(it)), cols.jumlah, 9);
    y -= h - 2;
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: PAGE_W - MARGIN, y },
      thickness: 0.3,
      color: grey,
    });
    y -= 12;
  });

  const totalsRows: Array<[string, number, boolean]> = [
    ["Subtotal", t.subtotal, false],
    [`Overhead & Profit (${settings.overheadPercent}%)`, t.overhead, false],
    ["Dasar Pengenaan Pajak", t.dpp, false],
    [`PPN (${settings.ppnPercent}%)`, t.ppn, false],
    ["TOTAL", t.total, true],
  ];
  const terbilangLines = wrap(
    `Terbilang: ${terbilang(t.total)}`,
    bold,
    9,
    PAGE_W - 2 * MARGIN,
  );
  const needed = totalsRows.length * 14 + terbilangLines.length * 12 + 20 + 110;
  if (y - needed < MARGIN) newPage();
  y -= 4;
  for (const [label, value, strong] of totalsRows) {
    right(label, cols.harga, 10, strong ? bold : font);
    right(formatRupiah(value), cols.jumlah, 10, strong ? bold : font);
    y -= 14;
  }
  y -= 6;
  for (const l of terbilangLines) {
    text(l, MARGIN, 9, bold);
    y -= 12;
  }
  y -= 14;

  const boxW = 200;
  const boxH = 90;
  const boxes: Array<[string, number]> = [
    ["Dibuat oleh", MARGIN],
    ["Disetujui", PAGE_W - MARGIN - boxW],
  ];
  for (const [label, x] of boxes) {
    page.drawRectangle({
      x,
      y: y - boxH,
      width: boxW,
      height: boxH,
      borderColor: ink,
      borderWidth: 0.8,
    });
    page.drawText(label, {
      x: x + 8,
      y: y - 14,
      size: 10,
      font: bold,
      color: ink,
    });
  }
  if (settings.preparedBy) {
    page.drawText(toWinAnsi(`( ${settings.preparedBy} )`), {
      x: MARGIN + 8,
      y: y - boxH + 8,
      size: 9,
      font,
      color: ink,
    });
  }

  return doc.save();
}
