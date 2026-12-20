import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  rgb,
  StandardFonts,
} from "pdf-lib";
import QRCode from "qrcode";
import { z } from "zod";
import { formatRupiah, formatTanggalIndonesia, terbilang } from "./bast";

export const INVOICE_DOC_TYPES = ["invoice", "kwitansi"] as const;
export type InvoiceDocType = (typeof INVOICE_DOC_TYPES)[number];

export const PPN_RATES = [0, 11, 12] as const;
export type PpnRate = (typeof PPN_RATES)[number];

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN = 44;
const CONTENT_WIDTH = A4_WIDTH - MARGIN * 2;

const COLORS = {
  ink: rgb(0.11, 0.14, 0.18),
  inkSoft: rgb(0.28, 0.33, 0.4),
  inkMuted: rgb(0.45, 0.5, 0.56),
  accent: rgb(0.17, 0.37, 0.37),
  accentSoft: rgb(0.92, 0.96, 0.96),
  border: rgb(0.8, 0.84, 0.87),
  zebra: rgb(0.97, 0.98, 0.98),
  white: rgb(1, 1, 1),
  black: rgb(0, 0, 0),
};

function isValidIsoDate(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export const invoiceItemSchema = z.object({
  id: z.string().min(1),
  description: z.string().trim().min(1, "Deskripsi item wajib diisi."),
  qty: z
    .number("Qty harus berupa angka.")
    .finite("Qty tidak valid.")
    .positive("Qty harus lebih dari 0."),
  unit: z.string().trim().min(1, "Satuan wajib diisi."),
  unitPrice: z
    .number("Harga satuan harus berupa angka.")
    .finite("Harga satuan tidak valid.")
    .min(0, "Harga satuan tidak boleh negatif."),
});

export type InvoiceItem = z.infer<typeof invoiceItemSchema>;

export const invoiceConfigSchema = z.object({
  docType: z.enum(INVOICE_DOC_TYPES),
  docNumber: z.string().trim().min(1, "Nomor dokumen wajib diisi."),
  issueDate: z.string().refine(isValidIsoDate, "Tanggal terbit tidak valid."),
  dueDate: z
    .string()
    .refine(
      (v) => v === "" || isValidIsoDate(v),
      "Tanggal jatuh tempo tidak valid.",
    ),
  sellerName: z.string().trim().min(1, "Nama penerbit wajib diisi."),
  sellerAddress: z.string().trim(),
  sellerPhone: z.string().trim(),
  sellerEmail: z.string().trim(),
  sellerBank: z.string().trim(),
  buyerName: z.string().trim().min(1, "Nama penerima / klien wajib diisi."),
  buyerAddress: z.string().trim(),
  ppnPercent: z.union([z.literal(0), z.literal(11), z.literal(12)]),
  discountAmount: z
    .number("Diskon harus berupa angka.")
    .finite("Diskon tidak valid.")
    .min(0, "Diskon tidak boleh negatif."),
  paymentMethod: z.string().trim(),
  paymentPurpose: z.string().trim(),
  receivedAmount: z
    .number("Nominal diterima harus berupa angka.")
    .finite("Nominal diterima tidak valid.")
    .min(0, "Nominal tidak boleh negatif."),
  notes: z.string().trim(),
  includeQr: z.boolean(),
  signerName: z.string().trim(),
  signerRole: z.string().trim(),
});

export type InvoiceConfig = z.infer<typeof invoiceConfigSchema>;

export interface InvoiceTotals {
  subtotal: number;
  discount: number;
  taxableBase: number;
  ppnAmount: number;
  grandTotal: number;
}

export interface InvoicePdfResult {
  bytes: Uint8Array;
  pageCount: number;
  grandTotal: number;
  terbilangText: string;
}

export const SAMPLE_INVOICE_DATA: {
  config: InvoiceConfig;
  items: InvoiceItem[];
} = {
  config: {
    docType: "invoice",
    docNumber: "INV/BPN/2026/12/042",
    issueDate: "2026-12-18",
    dueDate: "2027-01-17",
    sellerName: "PT Beton Pracetak Nusantara",
    sellerAddress:
      "Jl. Raya Industri Jababeka Blok K-14, Cikarang, Bekasi 17530",
    sellerPhone: "(021) 8934-5521",
    sellerEmail: "finance@betonpracetak.co.id",
    sellerBank:
      "Bank Mandiri KC Bekasi Jababeka\nNo. Rek: 156-00-0987654-3\na.n. PT Beton Pracetak Nusantara",
    buyerName: "PT Konstruksi Karya Mandiri",
    buyerAddress:
      "Gedung Graha Teknik Lt. 4, Jl. Jenderal Sudirman No. 88, Bandung 40112",
    ppnPercent: 11,
    discountAmount: 2_500_000,
    paymentMethod: "Transfer Bank",
    paymentPurpose: "",
    receivedAmount: 0,
    notes:
      "Mohon cantumkan nomor invoice pada berita transfer. Pembayaran dianggap sah setelah dana efektif masuk ke rekening perusahaan.",
    includeQr: true,
    signerName: "Rendra Pratama",
    signerRole: "Manajer Keuangan",
  },
  items: [
    {
      id: "inv-item-1",
      description:
        "U-Ditch Precast 80x80x120 cm Mutu K-350 (Heavy Duty, termasuk pengiriman lokasi)",
      qty: 40,
      unit: "pcs",
      unitPrice: 1_150_000,
    },
    {
      id: "inv-item-2",
      description: "Cover U-Ditch 80x120x15 cm Mutu K-350 Gandar 20 Ton",
      qty: 40,
      unit: "pcs",
      unitPrice: 485_000,
    },
    {
      id: "inv-item-3",
      description:
        "Box Culvert 100x100x120 cm Mutu K-350 (incl. rubber ring joint)",
      qty: 12,
      unit: "pcs",
      unitPrice: 3_450_000,
    },
    {
      id: "inv-item-4",
      description: "Jasa Mobilisasi Crane 25 Ton & Setting Lapangan",
      qty: 2,
      unit: "rit",
      unitPrice: 4_750_000,
    },
  ],
};

export const SAMPLE_KWITANSI_DATA: {
  config: InvoiceConfig;
  items: InvoiceItem[];
} = {
  config: {
    docType: "kwitansi",
    docNumber: "KWT/BPN/2026/12/019",
    issueDate: "2026-12-20",
    dueDate: "",
    sellerName: "PT Beton Pracetak Nusantara",
    sellerAddress:
      "Jl. Raya Industri Jababeka Blok K-14, Cikarang, Bekasi 17530",
    sellerPhone: "(021) 8934-5521",
    sellerEmail: "finance@betonpracetak.co.id",
    sellerBank:
      "Bank Mandiri KC Bekasi Jababeka\nNo. Rek: 156-00-0987654-3\na.n. PT Beton Pracetak Nusantara",
    buyerName: "PT Konstruksi Karya Mandiri",
    buyerAddress:
      "Gedung Graha Teknik Lt. 4, Jl. Jenderal Sudirman No. 88, Bandung 40112",
    ppnPercent: 11,
    discountAmount: 0,
    paymentMethod: "Transfer Bank Mandiri (Ref: TRF-20261220-8834)",
    paymentPurpose:
      "Pembayaran Termin II (50%) pengadaan elemen beton pracetak U-Ditch & Box Culvert sesuai Invoice INV/BPN/2026/12/042 dan SPK No. 018/SPK-KKM/XI/2026.",
    receivedAmount: 63_159_000,
    notes: "Kwitansi ini sah sebagai bukti penerimaan pembayaran.",
    includeQr: true,
    signerName: "Rendra Pratama",
    signerRole: "Manajer Keuangan",
  },
  items: [],
};

export function toWinAnsiSafe(input: string): string {
  const normalized = input
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014\u2015]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[\u2022\u2023\u25E6\u2043]/g, "-")
    .replace(/\u00A0/g, " ")
    .replace(/[\u200B-\u200D\uFEFF]/g, "");
  let out = "";
  for (const ch of normalized) {
    const code = ch.charCodeAt(0);
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xa0 && code <= 0xff)
    ) {
      out += ch;
    }
  }
  return out;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function toCsv(rows: ReadonlyArray<ReadonlyArray<string>>): string {
  return `\uFEFF${rows.map((r) => r.map(escapeCsvCell).join(",")).join("\n")}`;
}

export function computeInvoiceTotals(
  items: ReadonlyArray<InvoiceItem>,
  ppnPercent: number,
  discountAmount: number,
): InvoiceTotals {
  const rawSubtotal = items.reduce((sum, item) => {
    const qty = Number.isFinite(item.qty) && item.qty > 0 ? item.qty : 0;
    const price =
      Number.isFinite(item.unitPrice) && item.unitPrice > 0
        ? item.unitPrice
        : 0;
    return sum + Math.round(qty * price);
  }, 0);

  const safeDiscount =
    Number.isFinite(discountAmount) && discountAmount > 0
      ? Math.round(discountAmount)
      : 0;
  const discount = Math.min(rawSubtotal, safeDiscount);
  const taxableBase = Math.max(0, rawSubtotal - discount);
  const safePpn =
    Number.isFinite(ppnPercent) && ppnPercent > 0 ? ppnPercent : 0;
  const ppnAmount = Math.round((taxableBase * safePpn) / 100);
  const grandTotal = taxableBase + ppnAmount;

  return {
    subtotal: rawSubtotal,
    discount,
    taxableBase,
    ppnAmount,
    grandTotal,
  };
}

export function formatTerbilangRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(Math.max(0, amount)) : 0;
  const words = terbilang(safe);
  const capitalized = words.charAt(0).toUpperCase() + words.slice(1);
  return `${capitalized} rupiah`;
}

function formatDateReadable(iso: string): string {
  const formatted = formatTanggalIndonesia(iso);
  return formatted || iso || "-";
}

function formatQty(qty: number): string {
  return Number.isInteger(qty) ? String(qty) : qty.toLocaleString("id-ID");
}

function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
): string[] {
  const cleaned = toWinAnsiSafe(text)
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
  if (!cleaned.trim()) return [];
  const paragraphs = cleaned.split("\n");
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (font.widthOfTextAtSize(word, size) <= maxWidth) {
          current = word;
        } else {
          let chunk = "";
          for (const ch of word) {
            const next = chunk + ch;
            if (chunk && font.widthOfTextAtSize(next, size) > maxWidth) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk = next;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export function buildQrMatrix(payload: string): {
  size: number;
  isDark: (row: number, col: number) => boolean;
} {
  const qr = QRCode.create(toWinAnsiSafe(payload) || "DOC", {
    errorCorrectionLevel: "M",
  });
  const size = qr.modules.size;
  return {
    size,
    isDark: (row: number, col: number) => Boolean(qr.modules.get(row, col)),
  };
}

function drawVectorQrCode(
  page: PDFPage,
  payload: string,
  x: number,
  y: number,
  boxSize: number,
): void {
  const matrix = buildQrMatrix(payload);
  const quiet = 2;
  const totalModules = matrix.size + quiet * 2;
  const cell = boxSize / totalModules;

  page.drawRectangle({
    x,
    y,
    width: boxSize,
    height: boxSize,
    color: COLORS.white,
    borderColor: COLORS.border,
    borderWidth: 0.6,
  });

  for (let row = 0; row < matrix.size; row++) {
    let runStart = -1;
    const rectY = y + boxSize - (row + quiet + 1) * cell;
    for (let col = 0; col <= matrix.size; col++) {
      const dark = col < matrix.size && matrix.isDark(row, col);
      if (dark && runStart === -1) {
        runStart = col;
      } else if (!dark && runStart !== -1) {
        const runLen = col - runStart;
        page.drawRectangle({
          x: x + (runStart + quiet) * cell,
          y: rectY,
          width: runLen * cell,
          height: cell,
          color: COLORS.ink,
        });
        runStart = -1;
      }
    }
  }
}

function drawRightText(
  page: PDFPage,
  text: string,
  rightX: number,
  y: number,
  font: PDFFont,
  size: number,
  color = COLORS.ink,
): void {
  const safe = toWinAnsiSafe(text);
  const width = font.widthOfTextAtSize(safe, size);
  page.drawText(safe, { x: rightX - width, y, size, font, color });
}

interface TableColumn {
  label: string;
  width: number;
  align: "left" | "right" | "center";
}

const INVOICE_COLUMNS: ReadonlyArray<TableColumn> = [
  { label: "No", width: 28, align: "center" },
  { label: "Uraian / Deskripsi Barang & Jasa", width: 215.28, align: "left" },
  { label: "Qty", width: 46, align: "right" },
  { label: "Satuan", width: 46, align: "center" },
  { label: "Harga Satuan", width: 84, align: "right" },
  { label: "Jumlah", width: 88, align: "right" },
];

function drawInvoiceTableHeader(
  page: PDFPage,
  y: number,
  fontBold: PDFFont,
): number {
  const headerH = 22;
  page.drawRectangle({
    x: MARGIN,
    y: y - headerH,
    width: CONTENT_WIDTH,
    height: headerH,
    color: COLORS.accent,
  });

  let cursorX = MARGIN;
  for (const col of INVOICE_COLUMNS) {
    const label = toWinAnsiSafe(col.label);
    const size = 8.2;
    const textY = y - 14;
    if (col.align === "center") {
      const w = fontBold.widthOfTextAtSize(label, size);
      page.drawText(label, {
        x: cursorX + (col.width - w) / 2,
        y: textY,
        size,
        font: fontBold,
        color: COLORS.white,
      });
    } else if (col.align === "right") {
      drawRightText(
        page,
        label,
        cursorX + col.width - 6,
        textY,
        fontBold,
        size,
        COLORS.white,
      );
    } else {
      page.drawText(label, {
        x: cursorX + 6,
        y: textY,
        size,
        font: fontBold,
        color: COLORS.white,
      });
    }
    cursorX += col.width;
  }
  return y - headerH;
}

async function renderInvoiceDocument(
  doc: PDFDocument,
  config: InvoiceConfig,
  items: ReadonlyArray<InvoiceItem>,
  totals: InvoiceTotals,
  terbilangText: string,
): Promise<void> {
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await doc.embedFont(StandardFonts.HelveticaOblique);

  const pages: PDFPage[] = [];
  const createPage = (): PDFPage => {
    const p = doc.addPage([A4_WIDTH, A4_HEIGHT]);
    pages.push(p);
    return p;
  };

  let page = createPage();
  let y = A4_HEIGHT - MARGIN;

  page.drawRectangle({
    x: 0,
    y: A4_HEIGHT - 8,
    width: A4_WIDTH,
    height: 8,
    color: COLORS.accent,
  });

  const sellerName = toWinAnsiSafe(config.sellerName || "-");
  page.drawText(sellerName, {
    x: MARGIN,
    y: y - 16,
    size: 16,
    font: fontBold,
    color: COLORS.accent,
  });

  let sellerY = y - 31;
  const sellerMeta: string[] = [];
  if (config.sellerAddress) sellerMeta.push(config.sellerAddress);
  const contactParts = [config.sellerPhone, config.sellerEmail].filter(Boolean);
  if (contactParts.length > 0) sellerMeta.push(contactParts.join(" | "));
  for (const rawLine of sellerMeta) {
    for (const line of wrapText(rawLine, font, 8.2, 290)) {
      page.drawText(line, {
        x: MARGIN,
        y: sellerY,
        size: 8.2,
        font,
        color: COLORS.inkMuted,
      });
      sellerY -= 11;
    }
  }

  drawRightText(
    page,
    "INVOICE",
    A4_WIDTH - MARGIN,
    y - 16,
    fontBold,
    22,
    COLORS.ink,
  );
  drawRightText(
    page,
    `No: ${config.docNumber}`,
    A4_WIDTH - MARGIN,
    y - 31,
    fontBold,
    9.5,
    COLORS.inkSoft,
  );
  drawRightText(
    page,
    `Tanggal: ${formatDateReadable(config.issueDate)}`,
    A4_WIDTH - MARGIN,
    y - 43,
    font,
    8.5,
    COLORS.inkMuted,
  );
  if (config.dueDate) {
    drawRightText(
      page,
      `Jatuh Tempo: ${formatDateReadable(config.dueDate)}`,
      A4_WIDTH - MARGIN,
      y - 54,
      font,
      8.5,
      COLORS.inkMuted,
    );
  }

  y = Math.min(sellerY, y - 62) - 8;
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: A4_WIDTH - MARGIN, y },
    thickness: 1,
    color: COLORS.border,
  });
  y -= 14;

  const colGap = 18;
  const halfW = (CONTENT_WIDTH - colGap) / 2;

  const buyerLines = wrapText(
    config.buyerAddress || "-",
    font,
    8.5,
    halfW - 16,
  );
  const paymentLines = wrapText(
    config.paymentMethod || "Transfer Bank",
    font,
    8.5,
    halfW - 16,
  );
  const infoBoxH = Math.max(
    54,
    30 + Math.max(buyerLines.length, paymentLines.length + 1) * 11.5,
  );

  page.drawRectangle({
    x: MARGIN,
    y: y - infoBoxH,
    width: halfW,
    height: infoBoxH,
    color: COLORS.zebra,
    borderColor: COLORS.border,
    borderWidth: 0.6,
  });
  page.drawText("TAGIHAN KEPADA", {
    x: MARGIN + 8,
    y: y - 13,
    size: 7.2,
    font: fontBold,
    color: COLORS.accent,
  });
  const buyerNameLines = wrapText(
    config.buyerName || "-",
    fontBold,
    9.5,
    halfW - 16,
  );
  let by = y - 26;
  for (const l of buyerNameLines) {
    page.drawText(l, {
      x: MARGIN + 8,
      y: by,
      size: 9.5,
      font: fontBold,
      color: COLORS.ink,
    });
    by -= 11.5;
  }
  for (const l of buyerLines) {
    if (by < y - infoBoxH + 6) break;
    page.drawText(l, {
      x: MARGIN + 8,
      y: by,
      size: 8.2,
      font,
      color: COLORS.inkSoft,
    });
    by -= 10.8;
  }

  const rightBoxX = MARGIN + halfW + colGap;
  page.drawRectangle({
    x: rightBoxX,
    y: y - infoBoxH,
    width: halfW,
    height: infoBoxH,
    color: COLORS.zebra,
    borderColor: COLORS.border,
    borderWidth: 0.6,
  });
  page.drawText("RINGKASAN PEMBAYARAN", {
    x: rightBoxX + 8,
    y: y - 13,
    size: 7.2,
    font: fontBold,
    color: COLORS.accent,
  });
  page.drawText(toWinAnsiSafe(`Total: ${formatRupiah(totals.grandTotal)}`), {
    x: rightBoxX + 8,
    y: y - 26,
    size: 9.8,
    font: fontBold,
    color: COLORS.ink,
  });
  page.drawText(
    toWinAnsiSafe(`Metode: ${paymentLines[0] ?? "Transfer Bank"}`),
    {
      x: rightBoxX + 8,
      y: y - 38.5,
      size: 8.2,
      font,
      color: COLORS.inkSoft,
    },
  );
  page.drawText(toWinAnsiSafe(`Tarif PPN: ${config.ppnPercent}%`), {
    x: rightBoxX + 8,
    y: y - 50,
    size: 8.2,
    font,
    color: COLORS.inkSoft,
  });

  y -= infoBoxH + 16;
  y = drawInvoiceTableHeader(page, y, fontBold);

  const safeBottom = MARGIN + 34;
  if (items.length === 0) {
    page.drawRectangle({
      x: MARGIN,
      y: y - 26,
      width: CONTENT_WIDTH,
      height: 26,
      color: COLORS.white,
      borderColor: COLORS.border,
      borderWidth: 0.5,
    });
    page.drawText("Belum ada item tagihan.", {
      x: MARGIN + 8,
      y: y - 16,
      size: 8.5,
      font: fontItalic,
      color: COLORS.inkMuted,
    });
    y -= 26;
  } else {
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      const descLines = wrapText(
        item.description,
        font,
        8.4,
        INVOICE_COLUMNS[1]!.width - 12,
      );
      const lineCount = Math.max(1, descLines.length);
      const rowH = Math.max(22, lineCount * 11 + 10);

      if (y - rowH < safeBottom) {
        page = createPage();
        y = A4_HEIGHT - MARGIN;
        page.drawText(toWinAnsiSafe(`LANJUTAN INVOICE - ${config.docNumber}`), {
          x: MARGIN,
          y: y - 10,
          size: 8.5,
          font: fontBold,
          color: COLORS.inkMuted,
        });
        y -= 20;
        y = drawInvoiceTableHeader(page, y, fontBold);
      }

      page.drawRectangle({
        x: MARGIN,
        y: y - rowH,
        width: CONTENT_WIDTH,
        height: rowH,
        color: i % 2 === 1 ? COLORS.zebra : COLORS.white,
        borderColor: COLORS.border,
        borderWidth: 0.4,
      });

      const lineTotal = Math.round(item.qty * item.unitPrice);
      const textTopY = y - 13.5;
      let cx = MARGIN;

      const noText = String(i + 1);
      const noW = font.widthOfTextAtSize(noText, 8.2);
      page.drawText(noText, {
        x: cx + (INVOICE_COLUMNS[0]!.width - noW) / 2,
        y: textTopY,
        size: 8.2,
        font,
        color: COLORS.inkSoft,
      });
      cx += INVOICE_COLUMNS[0]!.width;

      let dy = textTopY;
      for (const dl of descLines) {
        page.drawText(dl, {
          x: cx + 6,
          y: dy,
          size: 8.4,
          font,
          color: COLORS.ink,
        });
        dy -= 11;
      }
      cx += INVOICE_COLUMNS[1]!.width;

      drawRightText(
        page,
        formatQty(item.qty),
        cx + INVOICE_COLUMNS[2]!.width - 6,
        textTopY,
        font,
        8.2,
        COLORS.ink,
      );
      cx += INVOICE_COLUMNS[2]!.width;

      const unitStr = toWinAnsiSafe(item.unit);
      const unitW = font.widthOfTextAtSize(unitStr, 8.1);
      page.drawText(unitStr, {
        x: cx + (INVOICE_COLUMNS[3]!.width - unitW) / 2,
        y: textTopY,
        size: 8.1,
        font,
        color: COLORS.inkSoft,
      });
      cx += INVOICE_COLUMNS[3]!.width;

      drawRightText(
        page,
        formatRupiah(Math.round(item.unitPrice)).replace(",00", ""),
        cx + INVOICE_COLUMNS[4]!.width - 6,
        textTopY,
        font,
        8.1,
        COLORS.ink,
      );
      cx += INVOICE_COLUMNS[4]!.width;

      drawRightText(
        page,
        formatRupiah(lineTotal).replace(",00", ""),
        cx + INVOICE_COLUMNS[5]!.width - 6,
        textTopY,
        fontBold,
        8.1,
        COLORS.ink,
      );

      y -= rowH;
    }
  }

  y -= 14;
  const neededFooterH = 225;
  if (y - neededFooterH < safeBottom) {
    page = createPage();
    y = A4_HEIGHT - MARGIN;
  }

  const summaryRows: Array<{ label: string; value: string; bold?: boolean }> = [
    { label: "Subtotal", value: formatRupiah(totals.subtotal) },
  ];
  if (totals.discount > 0) {
    summaryRows.push({
      label: "Diskon",
      value: `- ${formatRupiah(totals.discount)}`,
    });
    summaryRows.push({
      label: "Dasar Pengenaan Pajak (DPP)",
      value: formatRupiah(totals.taxableBase),
    });
  }
  summaryRows.push({
    label: `PPN (${config.ppnPercent}%)`,
    value: formatRupiah(totals.ppnAmount),
  });

  const leftBlockW = 280;
  const summaryX = MARGIN + leftBlockW + 18;
  const summaryW = CONTENT_WIDTH - leftBlockW - 18;

  const terbilangLines = wrapText(
    terbilangText,
    fontItalic,
    8.8,
    leftBlockW - 16,
  );
  const terbilangH = Math.max(44, 24 + terbilangLines.length * 11.5);
  page.drawRectangle({
    x: MARGIN,
    y: y - terbilangH,
    width: leftBlockW,
    height: terbilangH,
    color: COLORS.accentSoft,
    borderColor: COLORS.accent,
    borderWidth: 0.7,
  });
  page.drawText("TERBILANG", {
    x: MARGIN + 8,
    y: y - 13,
    size: 7.2,
    font: fontBold,
    color: COLORS.accent,
  });
  let ty = y - 26;
  for (const tl of terbilangLines) {
    page.drawText(tl, {
      x: MARGIN + 8,
      y: ty,
      size: 8.8,
      font: fontItalic,
      color: COLORS.ink,
    });
    ty -= 11.5;
  }

  let sy = y - 4;
  for (const row of summaryRows) {
    page.drawText(toWinAnsiSafe(row.label), {
      x: summaryX,
      y: sy - 9,
      size: 8.4,
      font,
      color: COLORS.inkSoft,
    });
    drawRightText(
      page,
      row.value,
      summaryX + summaryW,
      sy - 9,
      font,
      8.4,
      COLORS.ink,
    );
    sy -= 15.5;
  }

  sy -= 4;
  page.drawRectangle({
    x: summaryX - 6,
    y: sy - 24,
    width: summaryW + 6,
    height: 24,
    color: COLORS.accent,
  });
  page.drawText("TOTAL TAGIHAN", {
    x: summaryX + 2,
    y: sy - 15.5,
    size: 8.5,
    font: fontBold,
    color: COLORS.white,
  });
  drawRightText(
    page,
    formatRupiah(totals.grandTotal),
    summaryX + summaryW - 4,
    sy - 15.5,
    fontBold,
    9.5,
    COLORS.white,
  );

  y = Math.min(y - terbilangH, sy - 24) - 18;

  let leftBottomY = y;
  if (config.sellerBank) {
    page.drawText("INFORMASI PEMBAYARAN", {
      x: MARGIN,
      y: leftBottomY,
      size: 7.5,
      font: fontBold,
      color: COLORS.accent,
    });
    leftBottomY -= 12;
    for (const bl of wrapText(config.sellerBank, font, 8.2, leftBlockW)) {
      page.drawText(bl, {
        x: MARGIN,
        y: leftBottomY,
        size: 8.2,
        font,
        color: COLORS.inkSoft,
      });
      leftBottomY -= 11;
    }
    leftBottomY -= 6;
  }

  if (config.notes) {
    page.drawText("CATATAN", {
      x: MARGIN,
      y: leftBottomY,
      size: 7.5,
      font: fontBold,
      color: COLORS.accent,
    });
    leftBottomY -= 12;
    for (const nl of wrapText(config.notes, font, 8, leftBlockW)) {
      page.drawText(nl, {
        x: MARGIN,
        y: leftBottomY,
        size: 8,
        font,
        color: COLORS.inkMuted,
      });
      leftBottomY -= 10.5;
    }
  }

  const sigCenterX = A4_WIDTH - MARGIN - 75;
  const sigTopY = y;
  if (config.includeQr) {
    const qrPayload = `INV|${config.docNumber}|${config.issueDate}|${totals.grandTotal}|${config.sellerName}`;
    const qrSize = 68;
    const qrX = summaryX;
    const qrY = sigTopY - qrSize - 2;
    drawVectorQrCode(page, qrPayload, qrX, qrY, qrSize);
    page.drawText("Verifikasi Dokumen", {
      x: qrX,
      y: qrY - 10,
      size: 6.8,
      font,
      color: COLORS.inkMuted,
    });
  }

  const labelText = "Hormat kami,";
  const labelW = font.widthOfTextAtSize(labelText, 8.5);
  page.drawText(labelText, {
    x: sigCenterX - labelW / 2,
    y: sigTopY,
    size: 8.5,
    font,
    color: COLORS.inkSoft,
  });

  const sigLineY = sigTopY - 62;
  page.drawLine({
    start: { x: sigCenterX - 56, y: sigLineY },
    end: { x: sigCenterX + 56, y: sigLineY },
    thickness: 0.7,
    color: COLORS.inkSoft,
  });

  const sName = toWinAnsiSafe(config.signerName || config.sellerName);
  const sNameW = fontBold.widthOfTextAtSize(sName, 9);
  page.drawText(sName, {
    x: sigCenterX - sNameW / 2,
    y: sigLineY - 12,
    size: 9,
    font: fontBold,
    color: COLORS.ink,
  });

  if (config.signerRole) {
    const sRole = toWinAnsiSafe(config.signerRole);
    const sRoleW = font.widthOfTextAtSize(sRole, 7.8);
    page.drawText(sRole, {
      x: sigCenterX - sRoleW / 2,
      y: sigLineY - 22,
      size: 7.8,
      font,
      color: COLORS.inkMuted,
    });
  }

  const totalPages = pages.length;
  for (let i = 0; i < totalPages; i++) {
    const p = pages[i]!;
    p.drawLine({
      start: { x: MARGIN, y: MARGIN - 12 },
      end: { x: A4_WIDTH - MARGIN, y: MARGIN - 12 },
      thickness: 0.5,
      color: COLORS.border,
    });
    p.drawText(toWinAnsiSafe(`${config.sellerName} - ${config.docNumber}`), {
      x: MARGIN,
      y: MARGIN - 24,
      size: 7.5,
      font,
      color: COLORS.inkMuted,
    });
    drawRightText(
      p,
      `Halaman ${i + 1} dari ${totalPages}`,
      A4_WIDTH - MARGIN,
      MARGIN - 24,
      font,
      7.5,
      COLORS.inkMuted,
    );
  }
}

async function renderKwitansiDocument(
  doc: PDFDocument,
  config: InvoiceConfig,
  amount: number,
  terbilangText: string,
): Promise<void> {
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await doc.embedFont(StandardFonts.HelveticaOblique);

  const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const frameTop = A4_HEIGHT - 56;
  const frameH = 420;
  const frameBottom = frameTop - frameH;

  page.drawRectangle({
    x: MARGIN,
    y: frameBottom,
    width: CONTENT_WIDTH,
    height: frameH,
    color: COLORS.white,
    borderColor: COLORS.accent,
    borderWidth: 1.8,
  });

  page.drawRectangle({
    x: MARGIN + 4,
    y: frameBottom + 4,
    width: CONTENT_WIDTH - 8,
    height: frameH - 8,
    borderColor: COLORS.border,
    borderWidth: 0.6,
  });

  page.drawRectangle({
    x: MARGIN,
    y: frameBottom,
    width: 10,
    height: frameH,
    color: COLORS.accent,
  });

  const innerX = MARGIN + 26;
  const innerRight = A4_WIDTH - MARGIN - 22;
  const innerW = innerRight - innerX;
  let y = frameTop - 30;

  page.drawText(toWinAnsiSafe(config.sellerName || "-"), {
    x: innerX,
    y,
    size: 13.5,
    font: fontBold,
    color: COLORS.accent,
  });
  let metaY = y - 13;
  const contactLine = [config.sellerPhone, config.sellerEmail]
    .filter(Boolean)
    .join(" | ");
  for (const mLine of [config.sellerAddress, contactLine].filter(Boolean)) {
    for (const w of wrapText(mLine, font, 7.6, 260)) {
      page.drawText(w, {
        x: innerX,
        y: metaY,
        size: 7.6,
        font,
        color: COLORS.inkMuted,
      });
      metaY -= 9.5;
    }
  }

  drawRightText(page, "KWITANSI", innerRight, y + 2, fontBold, 20, COLORS.ink);
  page.drawRectangle({
    x: innerRight - 170,
    y: y - 22,
    width: 170,
    height: 18,
    color: COLORS.accentSoft,
    borderColor: COLORS.accent,
    borderWidth: 0.6,
  });
  drawRightText(
    page,
    `No. ${config.docNumber}`,
    innerRight - 6,
    y - 16,
    fontBold,
    8.2,
    COLORS.accent,
  );

  y = Math.min(metaY, y - 30) - 6;
  page.drawLine({
    start: { x: innerX, y },
    end: { x: innerRight, y },
    thickness: 1,
    color: COLORS.accent,
  });
  y -= 22;

  const labelW = 118;
  const valueX = innerX + labelW;
  const valueW = innerW - labelW;

  const drawFieldRow = (
    label: string,
    text: string,
    opts?: { shaded?: boolean; italic?: boolean; minH?: number },
  ) => {
    const useFont = opts?.italic ? fontItalic : font;
    const lines = wrapText(text || "-", useFont, 9.5, valueW - 14);
    const boxH = Math.max(opts?.minH ?? 24, lines.length * 13 + 10);

    page.drawText(label, {
      x: innerX,
      y: y - 14,
      size: 9,
      font: fontBold,
      color: COLORS.inkSoft,
    });
    page.drawText(":", {
      x: valueX - 10,
      y: y - 14,
      size: 9,
      font: fontBold,
      color: COLORS.inkSoft,
    });

    if (opts?.shaded) {
      page.drawRectangle({
        x: valueX,
        y: y - boxH + 4,
        width: valueW,
        height: boxH,
        color: COLORS.accentSoft,
        borderColor: COLORS.accent,
        borderWidth: 0.6,
      });
    } else {
      page.drawLine({
        start: { x: valueX, y: y - boxH + 6 },
        end: { x: innerRight, y: y - boxH + 6 },
        thickness: 0.6,
        color: COLORS.border,
      });
    }

    let ly = y - 14;
    for (const ln of lines) {
      page.drawText(ln, {
        x: valueX + (opts?.shaded ? 8 : 2),
        y: ly,
        size: 9.5,
        font: useFont,
        color: COLORS.ink,
      });
      ly -= 13;
    }

    y -= boxH + 10;
  };

  drawFieldRow("Telah diterima dari", config.buyerName, { minH: 22 });
  drawFieldRow("Uang sejumlah", terbilangText, {
    shaded: true,
    italic: true,
    minH: 34,
  });
  drawFieldRow(
    "Untuk pembayaran",
    config.paymentPurpose || `Pembayaran sesuai dokumen ${config.docNumber}`,
    { minH: 38 },
  );
  if (config.paymentMethod) {
    drawFieldRow("Metode pembayaran", config.paymentMethod, { minH: 22 });
  }

  const bottomY = frameBottom + 24;

  const amountBoxW = 205;
  const amountBoxH = 38;
  page.drawRectangle({
    x: innerX,
    y: bottomY + 18,
    width: amountBoxW,
    height: amountBoxH,
    color: COLORS.accentSoft,
    borderColor: COLORS.accent,
    borderWidth: 1.2,
  });
  page.drawText("JUMLAH", {
    x: innerX + 8,
    y: bottomY + 45,
    size: 7,
    font: fontBold,
    color: COLORS.accent,
  });
  page.drawText(toWinAnsiSafe(formatRupiah(amount)), {
    x: innerX + 8,
    y: bottomY + 26,
    size: 13.5,
    font: fontBold,
    color: COLORS.ink,
  });

  if (config.includeQr) {
    const qrPayload = `KWT|${config.docNumber}|${config.issueDate}|${amount}|${config.buyerName}`;
    const qrSize = 58;
    const qrX = innerX + amountBoxW + 18;
    drawVectorQrCode(page, qrPayload, qrX, bottomY + 12, qrSize);
    page.drawText("Verifikasi", {
      x: qrX + 14,
      y: bottomY + 3,
      size: 6.8,
      font,
      color: COLORS.inkMuted,
    });
  }

  const sigCenterX = innerRight - 72;
  const dateText = formatDateReadable(config.issueDate);
  const dateW = font.widthOfTextAtSize(dateText, 8.2);
  page.drawText(dateText, {
    x: sigCenterX - dateW / 2,
    y: bottomY + 76,
    size: 8.2,
    font,
    color: COLORS.inkSoft,
  });
  const sigRoleHint = "Penerima,";
  const sigHintW = font.widthOfTextAtSize(sigRoleHint, 8.2);
  page.drawText(sigRoleHint, {
    x: sigCenterX - sigHintW / 2,
    y: bottomY + 64,
    size: 8.2,
    font,
    color: COLORS.inkSoft,
  });

  page.drawLine({
    start: { x: sigCenterX - 56, y: bottomY + 18 },
    end: { x: sigCenterX + 56, y: bottomY + 18 },
    thickness: 0.7,
    color: COLORS.inkSoft,
  });
  const signer = toWinAnsiSafe(config.signerName || config.sellerName);
  const signerW = fontBold.widthOfTextAtSize(signer, 8.8);
  page.drawText(signer, {
    x: sigCenterX - signerW / 2,
    y: bottomY + 6,
    size: 8.8,
    font: fontBold,
    color: COLORS.ink,
  });

  if (config.notes) {
    const noteY = frameBottom - 20;
    for (const ln of wrapText(
      `Catatan: ${config.notes}`,
      fontItalic,
      8,
      CONTENT_WIDTH,
    )) {
      page.drawText(ln, {
        x: MARGIN,
        y: noteY,
        size: 8,
        font: fontItalic,
        color: COLORS.inkMuted,
      });
    }
  }
}

export async function buildInvoicePdf(
  config: InvoiceConfig,
  items: ReadonlyArray<InvoiceItem>,
): Promise<InvoicePdfResult> {
  const parsedConfig = invoiceConfigSchema.parse(config);
  const parsedItems = items.map((item) => invoiceItemSchema.parse(item));

  const totals = computeInvoiceTotals(
    parsedItems,
    parsedConfig.ppnPercent,
    parsedConfig.discountAmount,
  );
  const effectiveTotal =
    parsedConfig.docType === "kwitansi" && parsedConfig.receivedAmount > 0
      ? Math.round(parsedConfig.receivedAmount)
      : totals.grandTotal;
  const terbilangText = formatTerbilangRupiah(effectiveTotal);

  const doc = await PDFDocument.create();
  doc.setTitle(
    toWinAnsiSafe(
      `${parsedConfig.docType === "kwitansi" ? "Kwitansi" : "Invoice"} ${parsedConfig.docNumber}`,
    ),
  );
  doc.setAuthor(toWinAnsiSafe(parsedConfig.sellerName));
  doc.setSubject(toWinAnsiSafe(`Dokumen ${parsedConfig.docType}`));

  if (parsedConfig.docType === "kwitansi") {
    await renderKwitansiDocument(
      doc,
      parsedConfig,
      effectiveTotal,
      terbilangText,
    );
  } else {
    await renderInvoiceDocument(
      doc,
      parsedConfig,
      parsedItems,
      totals,
      terbilangText,
    );
  }

  const bytes = await doc.save();
  return {
    bytes: new Uint8Array(bytes),
    pageCount: doc.getPageCount(),
    grandTotal: effectiveTotal,
    terbilangText,
  };
}

export function buildInvoiceCsv(
  config: InvoiceConfig,
  items: ReadonlyArray<InvoiceItem>,
): string {
  const totals = computeInvoiceTotals(
    items,
    config.ppnPercent,
    config.discountAmount,
  );
  const effectiveTotal =
    config.docType === "kwitansi" && config.receivedAmount > 0
      ? Math.round(config.receivedAmount)
      : totals.grandTotal;
  const terbilangText = formatTerbilangRupiah(effectiveTotal);

  const rows: string[][] = [
    ["Jenis Dokumen", config.docType === "kwitansi" ? "Kwitansi" : "Invoice"],
    ["Nomor Dokumen", config.docNumber],
    ["Tanggal Terbit", config.issueDate],
    ["Jatuh Tempo", config.dueDate || "-"],
    ["Penerbit", config.sellerName],
    ["Klien / Pembayar", config.buyerName],
    [],
    ["No", "Deskripsi", "Qty", "Satuan", "Harga Satuan (Rp)", "Jumlah (Rp)"],
  ];

  items.forEach((item, idx) => {
    const lineTotal = Math.round(item.qty * item.unitPrice);
    rows.push([
      String(idx + 1),
      item.description,
      String(item.qty),
      item.unit,
      String(Math.round(item.unitPrice)),
      String(lineTotal),
    ]);
  });

  rows.push([]);
  if (config.docType === "invoice") {
    rows.push(["", "", "", "", "Subtotal", String(totals.subtotal)]);
    rows.push(["", "", "", "", "Diskon", String(totals.discount)]);
    rows.push(["", "", "", "", "DPP", String(totals.taxableBase)]);
    rows.push([
      "",
      "",
      "",
      "",
      `PPN (${config.ppnPercent}%)`,
      String(totals.ppnAmount),
    ]);
  }
  rows.push(["", "", "", "", "Total", String(effectiveTotal)]);
  rows.push(["", "", "", "", "Terbilang", terbilangText]);
  if (config.docType === "kwitansi" && config.paymentPurpose) {
    rows.push(["", "", "", "", "Untuk Pembayaran", config.paymentPurpose]);
  }

  return toCsv(rows);
}
