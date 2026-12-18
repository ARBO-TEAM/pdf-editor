import {
  PDFArray,
  PDFDict,
  PDFDocument,
  type PDFFont,
  PDFHexString,
  PDFName,
  type PDFObject,
  PDFString,
  rgb,
  StandardFonts,
} from "pdf-lib";
import { z } from "zod";

export type AdvisorNotePriority = "tinggi" | "sedang" | "rendah";

export type AdvisorAnnotationSubtype =
  | "Text"
  | "FreeText"
  | "Highlight"
  | "Underline"
  | "StrikeOut"
  | "Squiggly"
  | "Square"
  | "Circle"
  | "Ink"
  | "Stamp"
  | "Popup"
  | "Manual";

export interface AdvisorNoteItem {
  id: string;
  page: number;
  subtype: AdvisorAnnotationSubtype;
  author: string;
  subject?: string;
  content: string;
  dateLabel: string;
  done: boolean;
  priority: AdvisorNotePriority;
}

export const SUPPORTED_MARKUP_SUBTYPES: ReadonlySet<AdvisorAnnotationSubtype> =
  new Set<AdvisorAnnotationSubtype>([
    "Text",
    "FreeText",
    "Highlight",
    "Underline",
    "StrikeOut",
    "Squiggly",
    "Square",
    "Circle",
    "Ink",
    "Stamp",
  ]);

export const SUBTYPE_LABELS: Readonly<
  Record<AdvisorAnnotationSubtype, string>
> = {
  Text: "Catatan Tempel",
  FreeText: "Teks Bebas",
  Highlight: "Stabilo",
  Underline: "Garis Bawah",
  StrikeOut: "Coret",
  Squiggly: "Garis Gelombang",
  Square: "Kotak",
  Circle: "Lingkaran",
  Ink: "Coretan Tinta",
  Stamp: "Stempel",
  Popup: "Popup",
  Manual: "Catatan Manual",
};

export const PRIORITY_LABELS: Readonly<Record<AdvisorNotePriority, string>> = {
  tinggi: "Tinggi",
  sedang: "Sedang",
  rendah: "Rendah",
};

export const advisorChecklistMetaSchema = z.object({
  studentName: z
    .string()
    .trim()
    .max(120, "Nama mahasiswa maksimal 120 karakter."),
  nim: z.string().trim().max(40, "NIM maksimal 40 karakter."),
  thesisTitle: z
    .string()
    .trim()
    .max(240, "Judul tugas akhir maksimal 240 karakter."),
  advisorName: z.string().trim().max(120, "Nama dosen maksimal 120 karakter."),
  includeDone: z.boolean(),
});

export type AdvisorChecklistMeta = z.infer<typeof advisorChecklistMetaSchema>;

export const DEFAULT_ADVISOR_CHECKLIST_META: AdvisorChecklistMeta = {
  studentName: "",
  nim: "",
  thesisTitle: "",
  advisorName: "",
  includeDone: true,
};

export const manualAdvisorNoteSchema = z.object({
  page: z
    .number("Nomor halaman harus berupa angka.")
    .int("Nomor halaman harus bilangan bulat.")
    .min(1, "Halaman minimal 1.")
    .max(9999, "Halaman maksimal 9999."),
  author: z.string().trim().max(100, "Nama dosen maksimal 100 karakter."),
  content: z
    .string()
    .trim()
    .min(1, "Isi catatan revisi wajib diisi.")
    .max(2000, "Catatan maksimal 2000 karakter."),
  priority: z.enum(["tinggi", "sedang", "rendah"]),
});

export type ManualAdvisorNoteInput = z.infer<typeof manualAdvisorNoteSchema>;

let noteSeq = 0;

export function newAdvisorNoteId(prefix = "note"): string {
  noteSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${noteSeq}`;
}

const INDONESIAN_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;

function decodeUtf16Be(bytes: Uint8Array, offset: number): string {
  const units: number[] = [];
  for (let i = offset; i + 1 < bytes.length; i += 2) {
    const hi = bytes[i] ?? 0;
    const lo = bytes[i + 1] ?? 0;
    units.push((hi << 8) | lo);
  }
  return String.fromCharCode(...units);
}

function decodeUtf16Le(bytes: Uint8Array, offset: number): string {
  const units: number[] = [];
  for (let i = offset; i + 1 < bytes.length; i += 2) {
    const lo = bytes[i] ?? 0;
    const hi = bytes[i + 1] ?? 0;
    units.push((hi << 8) | lo);
  }
  return String.fromCharCode(...units);
}

export function decodePdfTextObject(obj: PDFObject | undefined): string {
  if (!obj) {
    return "";
  }
  if (!(obj instanceof PDFString) && !(obj instanceof PDFHexString)) {
    return "";
  }

  try {
    const bytes = obj.asBytes();
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      return decodeUtf16Be(bytes, 2).replace(/\0/g, "");
    }
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      return decodeUtf16Le(bytes, 2).replace(/\0/g, "");
    }
    if (
      bytes.length >= 3 &&
      bytes[0] === 0xef &&
      bytes[1] === 0xbb &&
      bytes[2] === 0xbf
    ) {
      return new TextDecoder("utf-8").decode(bytes.subarray(3));
    }
    return obj.decodeText().replace(/\0/g, "");
  } catch {
    return "";
  }
}

export function formatPdfDate(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "";
  }

  const match =
    /^(?:D:)?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?(?:[Zz]|[+-]\d{2}'?\d{2}'?)?$/.exec(
      trimmed,
    );
  if (!match || !match[1]) {
    return trimmed;
  }

  const year = match[1];
  const monthNum = match[2] ? Number(match[2]) : null;
  const day = match[3] ? Number(match[3]) : null;
  const hour = match[4];
  const minute = match[5];

  if (monthNum !== null && (monthNum < 1 || monthNum > 12)) {
    return trimmed;
  }
  if (day !== null && (day < 1 || day > 31)) {
    return trimmed;
  }

  const monthLabel =
    monthNum !== null ? INDONESIAN_MONTHS[monthNum - 1] : undefined;

  let datePart = year;
  if (monthLabel && day !== null) {
    datePart = `${String(day).padStart(2, "0")} ${monthLabel} ${year}`;
  } else if (monthLabel) {
    datePart = `${monthLabel} ${year}`;
  }

  if (hour && minute) {
    return `${datePart}, ${hour}:${minute}`;
  }
  return datePart;
}

function normalizeNoteText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function readDictText(
  doc: PDFDocument,
  dict: PDFDict,
  keyName: string,
): string {
  const raw = dict.get(PDFName.of(keyName));
  if (!raw) {
    return "";
  }
  const resolved = doc.context.lookup(raw);
  return decodePdfTextObject(resolved);
}

function resolveSubtypeName(doc: PDFDocument, dict: PDFDict): string {
  const raw = dict.get(PDFName.of("Subtype"));
  if (!raw) {
    return "";
  }
  const resolved = doc.context.lookup(raw);
  if (resolved instanceof PDFName) {
    return resolved.decodeText();
  }
  return "";
}

function isSupportedMarkupSubtype(
  value: string,
): value is AdvisorAnnotationSubtype {
  return SUPPORTED_MARKUP_SUBTYPES.has(value as AdvisorAnnotationSubtype);
}

export async function extractAdvisorNotesFromPdf(
  buffer: ArrayBuffer | Uint8Array,
): Promise<AdvisorNoteItem[]> {
  const bytes =
    buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer.slice(0));
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages = doc.getPages();
  const items: AdvisorNoteItem[] = [];

  for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
    const page = pages[pageIdx];
    if (!page) {
      continue;
    }

    const annots = page.node.Annots();
    if (!(annots instanceof PDFArray)) {
      continue;
    }

    const entries: Array<{ dict: PDFDict; subtype: string }> = [];
    const popupByParent = new Map<PDFDict, PDFDict>();
    const consumedPopups = new Set<PDFDict>();
    const emittedDicts = new Set<PDFDict>();

    for (let i = 0; i < annots.size(); i++) {
      const ref = annots.get(i);
      const dict = doc.context.lookupMaybe(ref, PDFDict);
      if (!dict) {
        continue;
      }
      const subtype = resolveSubtypeName(doc, dict);
      entries.push({ dict, subtype });

      if (subtype === "Popup") {
        const parentRef = dict.get(PDFName.of("Parent"));
        if (parentRef) {
          const parentDict = doc.context.lookupMaybe(parentRef, PDFDict);
          if (parentDict && !popupByParent.has(parentDict)) {
            popupByParent.set(parentDict, dict);
          }
        }
      }
    }

    for (const { dict, subtype } of entries) {
      if (!isSupportedMarkupSubtype(subtype)) {
        continue;
      }

      const directPopupRef = dict.get(PDFName.of("Popup"));
      const directPopup = directPopupRef
        ? doc.context.lookupMaybe(directPopupRef, PDFDict)
        : undefined;
      const linkedPopup = directPopup ?? popupByParent.get(dict);

      if (linkedPopup) {
        consumedPopups.add(linkedPopup);
      }

      const ownContent = normalizeNoteText(readDictText(doc, dict, "Contents"));
      const popupContent = linkedPopup
        ? normalizeNoteText(readDictText(doc, linkedPopup, "Contents"))
        : "";
      const subject = normalizeNoteText(
        readDictText(doc, dict, "Subj") ||
          (linkedPopup ? readDictText(doc, linkedPopup, "Subj") : ""),
      );

      const content = ownContent || popupContent || subject;
      if (!content) {
        continue;
      }

      const author = normalizeNoteText(
        readDictText(doc, dict, "T") ||
          (linkedPopup ? readDictText(doc, linkedPopup, "T") : ""),
      );
      const dateRaw =
        readDictText(doc, dict, "M") ||
        (linkedPopup ? readDictText(doc, linkedPopup, "M") : "");

      emittedDicts.add(dict);
      items.push({
        id: newAdvisorNoteId(`p${pageIdx + 1}`),
        page: pageIdx + 1,
        subtype,
        author: author || "Dosen",
        subject: subject && subject !== content ? subject : undefined,
        content,
        dateLabel: formatPdfDate(dateRaw),
        done: false,
        priority: "sedang",
      });
    }

    for (const { dict, subtype } of entries) {
      if (subtype !== "Popup" || consumedPopups.has(dict)) {
        continue;
      }

      const parentRef = dict.get(PDFName.of("Parent"));
      const parentDict = parentRef
        ? doc.context.lookupMaybe(parentRef, PDFDict)
        : undefined;
      if (parentDict && emittedDicts.has(parentDict)) {
        continue;
      }

      const content = normalizeNoteText(readDictText(doc, dict, "Contents"));
      if (!content) {
        continue;
      }

      const author = normalizeNoteText(readDictText(doc, dict, "T"));
      const subject = normalizeNoteText(readDictText(doc, dict, "Subj"));
      const dateRaw = readDictText(doc, dict, "M");

      items.push({
        id: newAdvisorNoteId(`p${pageIdx + 1}`),
        page: pageIdx + 1,
        subtype: "Popup",
        author: author || "Dosen",
        subject: subject && subject !== content ? subject : undefined,
        content,
        dateLabel: formatPdfDate(dateRaw),
        done: false,
        priority: "sedang",
      });
    }
  }

  return items;
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export function buildAdvisorChecklistCsv(
  notes: ReadonlyArray<AdvisorNoteItem>,
): string {
  const header = [
    "No",
    "Halaman",
    "Jenis",
    "Prioritas",
    "Status",
    "Dosen/Penulis",
    "Tanggal",
    "Catatan Revisi",
  ];

  const rows: string[][] = [
    header,
    ...notes.map((note, idx) => [
      String(idx + 1),
      String(note.page),
      SUBTYPE_LABELS[note.subtype],
      PRIORITY_LABELS[note.priority],
      note.done ? "Selesai" : "Belum",
      note.author,
      note.dateLabel,
      note.content,
    ]),
  ];

  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}

export function sanitizeWinAnsi(raw: string): string {
  return raw
    .replaceAll("\u2013", "-")
    .replaceAll("\u2014", "-")
    .replaceAll("\u2018", "'")
    .replaceAll("\u2019", "'")
    .replaceAll("\u201C", '"')
    .replaceAll("\u201D", '"')
    .replaceAll("\u2022", "-")
    .replaceAll("\u2026", "...")
    .replaceAll("\u00A0", " ")
    .split("\n")
    .map((line) => line.replace(/[^\x20-\x7E\xA1-\xFF]/g, " "))
    .join("\n");
}

function wrapTextLines(
  rawText: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
): string[] {
  const safe = sanitizeWinAnsi(rawText).replace(/\r\n?/g, "\n");
  const paragraphs = safe.split("\n");
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      continue;
    }
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) {
        lines.push(current);
      }
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        current = word;
        continue;
      }
      let chunk = "";
      for (const ch of word) {
        const nextChunk = chunk + ch;
        if (chunk && font.widthOfTextAtSize(nextChunk, size) > maxWidth) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk = nextChunk;
        }
      }
      current = chunk;
    }
    if (current) {
      lines.push(current);
    }
  }

  return lines.length > 0 ? lines : [""];
}

const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;

export async function buildAdvisorChecklistPdf(
  notes: ReadonlyArray<AdvisorNoteItem>,
  meta: AdvisorChecklistMeta,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const parsedMeta = advisorChecklistMetaSchema.parse(meta);
  const filteredNotes = parsedMeta.includeDone
    ? notes
    : notes.filter((n) => !n.done);

  const totalCount = notes.length;
  const doneCount = notes.filter((n) => n.done).length;
  const pendingCount = totalCount - doneCount;
  const highPriorityCount = notes.filter(
    (n) => !n.done && n.priority === "tinggi",
  ).length;

  const doc = await PDFDocument.create();
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const marginX = 42;
  const marginTop = 44;
  const marginBottom = 44;
  const contentW = A4_WIDTH_PT - marginX * 2;

  const ink = rgb(0.11, 0.14, 0.18);
  const muted = rgb(0.4, 0.45, 0.52);
  const accent = rgb(0.17, 0.37, 0.37);
  const border = rgb(0.8, 0.84, 0.88);
  const softFill = rgb(0.96, 0.97, 0.98);
  const priorityColors: Record<AdvisorNotePriority, ReturnType<typeof rgb>> = {
    tinggi: rgb(0.72, 0.16, 0.18),
    sedang: rgb(0.65, 0.42, 0.08),
    rendah: rgb(0.2, 0.46, 0.34),
  };

  let page = doc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
  let cursorY = A4_HEIGHT_PT - marginTop;

  const drawContinuationHeader = (
    targetPage: ReturnType<PDFDocument["addPage"]>,
  ) => {
    targetPage.drawText("DAFTAR PERIKSA REVISI DOSEN (Lanjutan)", {
      x: marginX,
      y: A4_HEIGHT_PT - marginTop,
      size: 11,
      font: fontBold,
      color: accent,
    });
    targetPage.drawLine({
      start: { x: marginX, y: A4_HEIGHT_PT - marginTop - 8 },
      end: { x: A4_WIDTH_PT - marginX, y: A4_HEIGHT_PT - marginTop - 8 },
      thickness: 0.8,
      color: border,
    });
    return A4_HEIGHT_PT - marginTop - 24;
  };

  const ensureSpace = (neededH: number) => {
    if (cursorY - neededH < marginBottom) {
      page = doc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
      cursorY = drawContinuationHeader(page);
    }
  };

  page.drawText("DAFTAR PERIKSA REVISI DOSEN", {
    x: marginX,
    y: cursorY,
    size: 15,
    font: fontBold,
    color: accent,
  });
  cursorY -= 16;

  page.drawText("Checklist Tindak Lanjut Komentar & Masukan Pembimbing", {
    x: marginX,
    y: cursorY,
    size: 9.5,
    font: fontRegular,
    color: muted,
  });
  cursorY -= 12;

  page.drawLine({
    start: { x: marginX, y: cursorY },
    end: { x: A4_WIDTH_PT - marginX, y: cursorY },
    thickness: 1.2,
    color: accent,
  });
  cursorY -= 14;

  const metaRows: Array<[string, string]> = [];
  if (parsedMeta.studentName) {
    metaRows.push(["Mahasiswa", parsedMeta.studentName]);
  }
  if (parsedMeta.nim) {
    metaRows.push(["NIM", parsedMeta.nim]);
  }
  if (parsedMeta.advisorName) {
    metaRows.push(["Dosen Pembimbing", parsedMeta.advisorName]);
  }
  if (parsedMeta.thesisTitle) {
    metaRows.push(["Judul Naskah", parsedMeta.thesisTitle]);
  }

  if (metaRows.length > 0) {
    const labelW = 108;
    const valueW = contentW - labelW - 16;
    const preparedMeta = metaRows.map(([label, val]) => ({
      label,
      lines: wrapTextLines(val, fontRegular, 9, valueW),
    }));
    const metaBoxH = preparedMeta.reduce(
      (acc, row) => acc + row.lines.length * 12 + 4,
      10,
    );

    page.drawRectangle({
      x: marginX,
      y: cursorY - metaBoxH,
      width: contentW,
      height: metaBoxH,
      color: softFill,
      borderColor: border,
      borderWidth: 0.6,
    });

    let metaY = cursorY - 14;
    for (const row of preparedMeta) {
      page.drawText(`${row.label}:`, {
        x: marginX + 8,
        y: metaY,
        size: 9,
        font: fontBold,
        color: muted,
      });
      for (const line of row.lines) {
        page.drawText(line, {
          x: marginX + labelW,
          y: metaY,
          size: 9,
          font: fontRegular,
          color: ink,
        });
        metaY -= 12;
      }
      metaY -= 4;
    }
    cursorY -= metaBoxH + 10;
  }

  const statsBoxH = 26;
  page.drawRectangle({
    x: marginX,
    y: cursorY - statsBoxH,
    width: contentW,
    height: statsBoxH,
    color: rgb(0.93, 0.96, 0.96),
    borderColor: border,
    borderWidth: 0.6,
  });

  const statsSummary = `Total: ${totalCount}   |   Selesai: ${doneCount}   |   Belum Selesai: ${pendingCount}   |   Prioritas Tinggi (Aktif): ${highPriorityCount}`;
  page.drawText(statsSummary, {
    x: marginX + 10,
    y: cursorY - 16,
    size: 8.8,
    font: fontBold,
    color: accent,
  });
  cursorY -= statsBoxH + 14;

  if (filteredNotes.length === 0) {
    page.drawText(
      "Tidak ada item revisi yang ditampilkan sesuai filter saat ini.",
      {
        x: marginX,
        y: cursorY - 10,
        size: 10,
        font: fontRegular,
        color: muted,
      },
    );
  } else {
    const checkColW = 30;
    const bodyW = contentW - checkColW - 14;

    for (let idx = 0; idx < filteredNotes.length; idx++) {
      const note = filteredNotes[idx];
      if (!note) {
        continue;
      }

      const commentLines = wrapTextLines(note.content, fontRegular, 9.5, bodyW);
      const headerLineH = 14;
      const bodyLineH = 13;
      const cardPadY = 8;
      const cardH =
        cardPadY * 2 + headerLineH + commentLines.length * bodyLineH + 2;

      ensureSpace(cardH + 6);

      const cardBottomY = cursorY - cardH;
      page.drawRectangle({
        x: marginX,
        y: cardBottomY,
        width: contentW,
        height: cardH,
        color: note.done ? rgb(0.97, 0.98, 0.97) : rgb(1, 1, 1),
        borderColor: border,
        borderWidth: 0.6,
      });

      const checkboxText = note.done ? "[x]" : "[ ]";
      page.drawText(checkboxText, {
        x: marginX + 8,
        y: cursorY - cardPadY - 10,
        size: 10,
        font: fontBold,
        color: note.done ? rgb(0.15, 0.45, 0.3) : ink,
      });

      const metaLeft = sanitizeWinAnsi(
        `#${idx + 1}  |  Hal. ${note.page}  |  ${SUBTYPE_LABELS[note.subtype]}  |  ${note.author || "Dosen"}${note.dateLabel ? ` (${note.dateLabel})` : ""}`,
      );
      page.drawText(metaLeft, {
        x: marginX + checkColW,
        y: cursorY - cardPadY - 9,
        size: 8.2,
        font: fontBold,
        color: muted,
      });

      const prioLabel = `Prioritas: ${PRIORITY_LABELS[note.priority]}`;
      const prioW = fontBold.widthOfTextAtSize(prioLabel, 8);
      page.drawText(prioLabel, {
        x: marginX + contentW - prioW - 8,
        y: cursorY - cardPadY - 9,
        size: 8,
        font: fontBold,
        color: priorityColors[note.priority],
      });

      let textY = cursorY - cardPadY - headerLineH - 8;
      for (const line of commentLines) {
        page.drawText(line, {
          x: marginX + checkColW,
          y: textY,
          size: 9.5,
          font: fontRegular,
          color: note.done ? muted : ink,
        });
        textY -= bodyLineH;
      }

      cursorY = cardBottomY - 6;
    }
  }

  const allPages = doc.getPages();
  const totalPages = allPages.length;
  for (let i = 0; i < totalPages; i++) {
    const p = allPages[i];
    if (!p) {
      continue;
    }
    const footerText = `Halaman ${i + 1} dari ${totalPages}`;
    const footerW = fontRegular.widthOfTextAtSize(footerText, 8);
    p.drawText(footerText, {
      x: A4_WIDTH_PT - marginX - footerW,
      y: 22,
      size: 8,
      font: fontRegular,
      color: muted,
    });
  }

  const outBytes = await doc.save();
  return { bytes: outBytes, pageCount: totalPages };
}
