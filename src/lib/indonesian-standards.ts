export interface DataPackSlotPreset {
  id: string;
  code: string;
  label: string;
  description: string;
  required?: boolean;
}

export interface TitleBlockEntry {
  page: number;
  drawingNo: string;
  revision: string;
  pieceMark: string;
  title: string;
}

export interface LpseComplianceResult {
  passed: boolean;
  sizeMb: number;
  limitMb: number;
  ratio: number;
}

export interface PrecastOcrCsvResult {
  rowCount: number;
  csv: string;
}

export const INDONESIAN_TENDER_PACK_SLOTS: readonly DataPackSlotPreset[] = [
  {
    id: "admin",
    code: "01-ADM",
    label: "Dokumen Administrasi & Pakta Integritas",
    description: "NIB, SBUJK, IUJK, Akta, NPWP, dan Pakta Integritas",
    required: true,
  },
  {
    id: "penawaran",
    code: "02-PNW",
    label: "Surat Penawaran & Jaminan Penawaran",
    description: "Surat penawaran bermeterai dan jaminan bank/asuransi",
    required: true,
  },
  {
    id: "metode",
    code: "03-MTD",
    label: "Metode Pelaksanaan & Kurva-S",
    description: "Uraian metode kerja, jadwal pelaksanaan, dan jaringan kerja",
    required: true,
  },
  {
    id: "rkk",
    code: "04-RKK",
    label: "Rencana Keselamatan Konstruksi (RKK / SMK3)",
    description:
      "Identifikasi bahaya, sasaran K3, dan unit keselamatan konstruksi",
    required: true,
  },
  {
    id: "sumberdaya",
    code: "05-SDM",
    label: "Daftar Peralatan & Personel Manajerial (SKK)",
    description: "Bukti kepemilikan alat berat dan sertifikat SKK/SKA personel",
  },
  {
    id: "bq",
    code: "06-RAB",
    label: "Daftar Kuantitas & Harga (BQ / RAB)",
    description: "Analisa harga satuan dan rekapitulasi penawaran harga",
    required: true,
  },
  {
    id: "lampiran",
    code: "07-TEK",
    label: "Shop Drawing Precast & Brosur Teknis",
    description:
      "Gambar kerja pracetak, spesifikasi mutu beton, dan brosur material",
  },
] as const;

export const INDONESIAN_PHO_FHO_PACK_SLOTS: readonly DataPackSlotPreset[] = [
  {
    id: "bast",
    code: "01-BA",
    label: "Permohonan & Berita Acara Pemeriksaan (PPHP)",
    description:
      "Surat permohonan PHO/FHO, BA pemeriksaan lapangan, dan draft BAST",
  },
  {
    id: "asbuilt",
    code: "02-ABD",
    label: "As-Built Drawing (Gambar Terlaksana)",
    description: "Gambar terlaksana elemen pracetak yang disetujui pengawas",
    required: true,
  },
  {
    id: "qc",
    code: "03-ITP",
    label: "Checklist QC Pabrikasi & Pemasangan (ITP)",
    description:
      "Inspeksi pembesian, selimut beton, curing, dan toleransi pasang",
    required: true,
  },
  {
    id: "lab",
    code: "04-LAB",
    label: "Hasil Uji Kuat Tekan Beton (3, 7, 28 Hari)",
    description: "Laporan uji silinder/kubus beton laboratorium terakreditasi",
    required: true,
  },
  {
    id: "mill",
    code: "05-MTC",
    label: "Mill Certificate Baja & DMF / JMF Beton",
    description: "Sertifikat material tulangan dan formula campuran beton",
  },
  {
    id: "backup",
    code: "06-VOL",
    label: "Backup Volume & Dokumentasi 0%-100%",
    description: "Perhitungan kuantitas akhir dan foto progres pemasangan",
  },
] as const;

export const LPSE_LIMITS_MB = { strict: 10, standard: 20 } as const;

const BYTES_PER_MIB = 1024 * 1024;
const SNI_REBAR_WEIGHT_FACTOR = 0.006165;

const LABELED_DRAWING_NO_RE =
  /(?:NO\.?\s*GAMBAR|DWG\.?\s*NO\.?|KODE\s*GAMBAR|NO\.?\s*DWG)[ \t]*[:#=-]?[ \t]*([A-Z0-9][A-Z0-9./_-]{1,23})/i;
const STANDALONE_DRAWING_NO_RE =
  /\b(?:PC|STR|AR|MEP|UD|BC|GR|COL)-[A-Z0-9-]{2,14}\b/i;
const REVISION_RE = /\bREV(?:ISI)?\.?[ \t]*[:#=-]?[ \t]*([A-Z0-9]{1,5})\b/i;
const LABELED_PIECE_MARK_RE =
  /\b(?:PIECE[ \t]+MARK|KODE[ \t]+ELEMEN|MARK|TIPE)[ \t]*[:#=-]?[ \t]*([A-Z0-9-]{2,14})\b/i;
const STANDALONE_PIECE_MARK_RE =
  /(?<![A-Z0-9-])(W-\d+|C-\d+|HC-\d+|UD-\d+|BC-\d+)(?![A-Z0-9-])/;
const LABELED_TITLE_RE =
  /\b(?:JUDUL(?:\s*GAMBAR)?|NAMA\s*GAMBAR|DRAWING\s*TITLE|TITLE|KETERANGAN)[ \t]*[:=-][ \t]*([^\r\n]+)/i;
const METADATA_LINE_RE =
  /^(?:NO\.?\s*GAMBAR|DWG\.?\s*NO\.?|KODE\s*GAMBAR|NO\.?\s*DWG|REV(?:ISI)?\.?|PIECE\s*MARK|KODE\s*ELEMEN|MARK|TIPE|SKALA|SCALE|TANGGAL|DATE|HAL(?:AMAN)?|PAGE|SHEET)\b/i;

const PREFIXED_REBAR_RE =
  /(?<![A-Z0-9])(BJTD|BJTP|[DPØΦ]|DIA(?:METER)?)[ \t]*[-:=]?[ \t]*(6|8|10|12|13|14|16|19|22|25|29|32|36)\b/i;
const BARE_REBAR_RE =
  /\b(6|8|10|12|13|14|16|19|22|25|29|32|36)\b(?![ \t]*(?:mm|cm|m|bh|pcs|btg|unit)\b)/gi;

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function rowsToCsv(rows: ReadonlyArray<ReadonlyArray<string>>): string {
  return rows.map((row) => row.map(escapeCsvCell).join(",")).join("\n");
}

function sanitizeFilenameSegment(value: string): string {
  return value
    .replace(/[\\/:*?"<>|]+/g, "_")
    .replace(/\s+/g, "_")
    .replace(/\.{2,}/g, "_")
    .replace(/^[-_.]+|[-_.]+$/g, "");
}

function parseIndoNumber(raw: string): number | undefined {
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (!cleaned) return undefined;

  const hasDot = cleaned.includes(".");
  const hasComma = cleaned.includes(",");
  let normalized = cleaned;

  if (hasDot && hasComma) {
    if (cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")) {
      normalized = cleaned.replaceAll(".", "").replace(",", ".");
    } else {
      normalized = cleaned.replaceAll(",", "");
    }
  } else if (hasComma) {
    normalized = cleaned.replace(",", ".");
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function formatFileSizeMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    throw new Error("bytes must be a non-negative finite number");
  }
  return `${(bytes / BYTES_PER_MIB).toFixed(2)} MB`;
}

export function checkLpseSizeCompliance(
  bytes: number,
  limitMb: number,
): LpseComplianceResult {
  if (!Number.isFinite(bytes) || bytes < 0) {
    throw new Error("bytes must be a non-negative finite number");
  }
  if (!Number.isFinite(limitMb) || limitMb <= 0) {
    throw new Error("limitMb must be a positive finite number");
  }

  const sizeMb = bytes / BYTES_PER_MIB;
  return {
    passed: sizeMb <= limitMb,
    sizeMb,
    limitMb,
    ratio: sizeMb / limitMb,
  };
}

export function formatBatesLabel(
  prefix: string,
  startNumber: number,
  pageIndex: number,
  padDigits = 4,
): string {
  if (!Number.isInteger(startNumber) || startNumber < 1) {
    throw new Error("startNumber must be an integer >= 1");
  }
  if (!Number.isInteger(pageIndex) || pageIndex < 0) {
    throw new Error("pageIndex must be a non-negative integer");
  }
  if (!Number.isInteger(padDigits) || padDigits < 1) {
    throw new Error("padDigits must be a positive integer");
  }

  const cleanPrefix = prefix.trim() || "DOC";
  const value = startNumber + pageIndex;
  return `${cleanPrefix}-${String(value).padStart(padDigits, "0")}`;
}

function extractTitleFromText(
  text: string,
  matchedCodes: ReadonlySet<string>,
): string {
  const labeledMatch = LABELED_TITLE_RE.exec(text);
  if (labeledMatch?.[1]) {
    return labeledMatch[1].replace(/\s+/g, " ").trim();
  }

  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  for (const line of lines) {
    if (METADATA_LINE_RE.test(line)) continue;
    if (matchedCodes.has(line.toUpperCase())) continue;
    if (/^\d+(?::\d+)?$/.test(line)) continue;
    if (/[A-Za-z]{3,}/.test(line)) {
      return line;
    }
  }

  return "";
}

export function parseTitleBlockText(
  text: string,
  page: number,
): TitleBlockEntry {
  if (!Number.isInteger(page) || page < 1) {
    throw new Error("page must be an integer >= 1");
  }

  const fallbackDrawingNo = `HAL-${String(page).padStart(3, "0")}`;
  const labeledDwg = LABELED_DRAWING_NO_RE.exec(text);
  const standaloneDwg = STANDALONE_DRAWING_NO_RE.exec(text);
  const drawingNo = (
    labeledDwg?.[1] ??
    standaloneDwg?.[0] ??
    fallbackDrawingNo
  ).toUpperCase();

  const revMatch = REVISION_RE.exec(text);
  const revision = (revMatch?.[1] ?? "R0").toUpperCase();

  const labeledMark = LABELED_PIECE_MARK_RE.exec(text);
  const standaloneMark = STANDALONE_PIECE_MARK_RE.exec(text.toUpperCase());
  const pieceMark = (
    labeledMark?.[1] ??
    standaloneMark?.[1] ??
    ""
  ).toUpperCase();

  const matchedCodes = new Set<string>(
    [drawingNo, revision, pieceMark].filter(Boolean),
  );
  const title = extractTitleFromText(text, matchedCodes);

  return {
    page,
    drawingNo,
    revision,
    pieceMark,
    title,
  };
}

export function buildDrawingFilename(entry: TitleBlockEntry): string {
  const fallbackNo = `HAL-${String(Math.max(1, entry.page || 1)).padStart(3, "0")}`;
  const cleanNo = sanitizeFilenameSegment(entry.drawingNo) || fallbackNo;
  const cleanRev = sanitizeFilenameSegment(entry.revision);
  return cleanRev ? `${cleanNo}_${cleanRev}.pdf` : `${cleanNo}.pdf`;
}

export function formatSheetRegisterCsv(
  entries: ReadonlyArray<TitleBlockEntry>,
): string {
  const headers = [
    "No",
    "Halaman",
    "Kode Gambar",
    "Revisi",
    "Piece Mark",
    "Keterangan",
    "Nama File",
  ];

  const rows: string[][] = [headers];
  entries.forEach((entry, index) => {
    rows.push([
      String(index + 1),
      String(entry.page),
      entry.drawingNo,
      entry.revision,
      entry.pieceMark,
      entry.title,
      buildDrawingFilename(entry),
    ]);
  });

  return rowsToCsv(rows);
}

function findDiameterOnLine(
  line: string,
): { diameterMm: number; matchedText: string; index: number } | undefined {
  const prefixed = PREFIXED_REBAR_RE.exec(line);
  if (prefixed?.[2] !== undefined) {
    return {
      diameterMm: Number(prefixed[2]),
      matchedText: prefixed[0],
      index: prefixed.index,
    };
  }

  BARE_REBAR_RE.lastIndex = 0;
  let bareMatch = BARE_REBAR_RE.exec(line);
  while (bareMatch !== null) {
    const token = bareMatch[1];
    if (token !== undefined) {
      const before = line.slice(0, bareMatch.index);
      const isRowIndex = /^\s*$/.test(before) && /[|;\t]/.test(line);
      const isLabelNo = /\bNO\.?\s*$/i.test(before);
      if (!isRowIndex && !isLabelNo) {
        return {
          diameterMm: Number(token),
          matchedText: bareMatch[0],
          index: bareMatch.index,
        };
      }
    }
    bareMatch = BARE_REBAR_RE.exec(line);
  }

  return undefined;
}

function extractBarMark(
  line: string,
  diameterMatchText: string,
  rowIndex: number,
): { barMark: string; strippedLine: string } {
  const withoutDia = line.replace(diameterMatchText, " ");
  const withoutLeadingRow = withoutDia.replace(
    /^\s*\d{1,3}(?=\s*[|;\t]|\s{2,})/,
    " ",
  );

  const codeMatch = /\b([A-Z]{1,4}-?\d{1,4})\b/.exec(withoutLeadingRow);
  if (codeMatch?.[1] && !/^m3$/i.test(codeMatch[1])) {
    return {
      barMark: codeMatch[1].toUpperCase(),
      strippedLine: withoutLeadingRow.replace(codeMatch[0], " "),
    };
  }

  const wordMatch = /^\s*\|?\s*([A-Za-z][A-Za-z0-9_-]{1,20})/.exec(
    withoutLeadingRow,
  );
  if (
    wordMatch?.[1] &&
    !/^(?:panjang|jumlah|qty|total|berat|dia|diameter|mm|cm|bh|pcs)$/i.test(
      wordMatch[1],
    )
  ) {
    return {
      barMark: wordMatch[1],
      strippedLine: withoutLeadingRow.replace(wordMatch[1], " "),
    };
  }

  return {
    barMark: `BM-${String(rowIndex).padStart(2, "0")}`,
    strippedLine: withoutLeadingRow,
  };
}

function parseBbsLine(line: string, rowIndex: number): string[] | undefined {
  const dia = findDiameterOnLine(line);
  if (!dia) return undefined;

  const { barMark, strippedLine } = extractBarMark(
    line,
    dia.matchedText,
    rowIndex,
  );

  let working = strippedLine;
  let lengthMm: number | undefined;
  let count: number | undefined;

  const mmMatch = /(\d+(?:[.,]\d+)?)[ \t]*mm\b/i.exec(working);
  if (mmMatch?.[1]) {
    const rawMm = mmMatch[1];
    lengthMm = /^\d{1,3}(?:\.\d{3})+$/.test(rawMm)
      ? Number(rawMm.replaceAll(".", ""))
      : parseIndoNumber(rawMm);
    working = working.replace(mmMatch[0], " ");
  } else {
    const mMatch = /(\d+(?:[.,]\d+)?)[ \t]*m\b(?!m|3)/i.exec(working);
    if (mMatch?.[1]) {
      const meters = parseIndoNumber(mMatch[1]);
      if (meters !== undefined) {
        lengthMm = meters * 1000;
      }
      working = working.replace(mMatch[0], " ");
    } else {
      const labeledLen = /\bL[ \t]*=[ \t]*(\d+(?:[.,]\d+)?)/i.exec(working);
      if (labeledLen?.[1]) {
        const val = parseIndoNumber(labeledLen[1]);
        if (val !== undefined) {
          lengthMm = val < 50 ? val * 1000 : val;
        }
        working = working.replace(labeledLen[0], " ");
      }
    }
  }

  const countUnitMatch =
    /(\d+(?:[.,]\d+)?)[ \t]*(?:bh|pcs|btg|unit|buah)\b/i.exec(working);
  if (countUnitMatch?.[1]) {
    const parsed = parseIndoNumber(countUnitMatch[1]);
    if (parsed !== undefined) count = Math.round(parsed);
    working = working.replace(countUnitMatch[0], " ");
  } else {
    const countPrefixMatch =
      /(?:^|[\s|])(?:x|n[ \t]*=|qty[ \t]*[:=]?)[ \t]*(\d+)\b/i.exec(working);
    if (countPrefixMatch?.[1]) {
      count = Number(countPrefixMatch[1]);
      working = working.replace(countPrefixMatch[0], " ");
    }
  }

  const bareNumbers = Array.from(
    working.matchAll(/\b\d+(?:[.,]\d+)?\b/g),
    (m) => parseIndoNumber(m[0]),
  ).filter((n): n is number => n !== undefined);

  let nextIdx = 0;
  if (lengthMm === undefined && bareNumbers[nextIdx] !== undefined) {
    const rawLen = bareNumbers[nextIdx];
    nextIdx += 1;
    if (rawLen !== undefined) {
      lengthMm = rawLen < 50 ? rawLen * 1000 : rawLen;
    }
  }

  if (count === undefined && bareNumbers[nextIdx] !== undefined) {
    const rawCount = bareNumbers[nextIdx];
    if (rawCount !== undefined && rawCount > 0) {
      count = Math.round(rawCount);
    }
  }

  if (lengthMm !== undefined && count === undefined) {
    count = 1;
  }

  const lengthCell =
    lengthMm !== undefined
      ? Number.isInteger(lengthMm)
        ? String(lengthMm)
        : lengthMm.toFixed(1)
      : "";
  const countCell = count !== undefined ? String(count) : "";

  let totalLengthCell = "";
  let weightCell = "";
  if (lengthMm !== undefined && count !== undefined) {
    const totalLengthM = (lengthMm / 1000) * count;
    const unitWeightKgPerM =
      SNI_REBAR_WEIGHT_FACTOR * dia.diameterMm * dia.diameterMm;
    const totalWeightKg = totalLengthM * unitWeightKgPerM;
    totalLengthCell = totalLengthM.toFixed(3);
    weightCell = totalWeightKg.toFixed(2);
  }

  return [
    String(rowIndex),
    barMark,
    String(dia.diameterMm),
    lengthCell,
    countCell,
    totalLengthCell,
    weightCell,
  ];
}

function parseDocketLine(line: string, rowIndex: number): string[] | undefined {
  let working = line;

  const sjMatch = /\bSJ[-/\w]+/i.exec(working);
  const plateMatch = sjMatch
    ? null
    : /\b[A-Z]{1,2}\s*\d{4}\s*[A-Z]{1,3}\b/.exec(working);
  const refMatch = sjMatch ?? plateMatch;
  const ref = refMatch ? refMatch[0].replace(/\s+/g, " ").trim() : "";
  if (refMatch) {
    working = working.replace(refMatch[0], " ");
  }

  const gradeMatch = /\b(?:K-?\d{3}|fc'?\s*\d{2}(?:\s*MPa)?)\b/i.exec(working);
  const grade = gradeMatch ? gradeMatch[0].replace(/\s+/g, " ").trim() : "";
  if (gradeMatch) {
    working = working.replace(gradeMatch[0], " ");
  }

  const slumpMatch =
    /\bslump[ \t]*[:=]?[ \t]*(\d+(?:[.,]\d+)?)(?:[ \t]*cm)?/i.exec(working);
  let slump = "";
  if (slumpMatch?.[1]) {
    const parsedSlump = parseIndoNumber(slumpMatch[1]);
    if (parsedSlump !== undefined) {
      slump = Number.isInteger(parsedSlump)
        ? String(parsedSlump)
        : parsedSlump.toFixed(1);
    }
    working = working.replace(slumpMatch[0], " ");
  }

  const volMatch =
    /(\d+(?:[.,]\d+)?)[ \t]*(?:m3|m³|kubik)(?![A-Za-z0-9])/i.exec(working);
  let volume = "";
  if (volMatch?.[1]) {
    const parsedVol = parseIndoNumber(volMatch[1]);
    if (parsedVol !== undefined) {
      volume = parsedVol.toFixed(2);
    }
    working = working.replace(volMatch[0], " ");
  }

  if (!ref && !grade && !slump && !volume) {
    return undefined;
  }

  const note = working
    .replace(/^[\s|;,-]+|[\s|;,-]+$/g, "")
    .replace(/\s*[|;]\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return [String(rowIndex), ref, grade, slump, volume, note];
}

function parseRabLine(line: string, rowIndex: number): string[] | undefined {
  const match =
    /(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)[ \t]*(m3|m³|m2|m²|m'|m1|bh|unit|kg|ls|set|titik|buah|ton|btg)(?![A-Za-z0-9])/i.exec(
      line,
    );
  if (!match?.[1] || !match[2]) return undefined;

  const volume = parseIndoNumber(match[1]);
  if (volume === undefined) return undefined;

  const unit = match[2].toLowerCase().replace("³", "3").replace("²", "2");
  const description = line
    .replace(match[0], " ")
    .replace(/^\s*\d{1,3}[.)]?(?=\s)/, " ")
    .replace(/[|;\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return [
    String(rowIndex),
    description,
    Number.isInteger(volume) ? String(volume) : volume.toFixed(2),
    unit,
    "",
  ];
}

export function parsePrecastOcrToCsv(
  rawText: string,
  preset: "bbs" | "docket" | "rab",
): PrecastOcrCsvResult {
  const headers =
    preset === "bbs"
      ? [
          "Baris",
          "Bar Mark",
          "Diameter (mm)",
          "Panjang Potong (mm)",
          "Jumlah (bh)",
          "Total Panjang (m)",
          "Berat Estimasi (kg)",
        ]
      : preset === "rab"
        ? ["Baris", "Uraian Pekerjaan", "Volume", "Satuan", "Catatan"]
        : [
            "Baris",
            "Ref Surat Jalan / Truk",
            "Mutu Beton",
            "Slump (cm)",
            "Volume (m3)",
            "Catatan",
          ];

  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const dataRows: string[][] = [];

  for (const line of lines) {
    const rowIndex = dataRows.length + 1;
    const parsed =
      preset === "bbs"
        ? parseBbsLine(line, rowIndex)
        : preset === "rab"
          ? parseRabLine(line, rowIndex)
          : parseDocketLine(line, rowIndex);
    if (parsed) {
      dataRows.push(parsed);
    }
  }

  if (dataRows.length === 0 && lines.length > 0) {
    lines.forEach((line, index) => {
      if (preset === "bbs") {
        dataRows.push([String(index + 1), line, "", "", "", "", ""]);
      } else if (preset === "rab") {
        dataRows.push([String(index + 1), line, "", "", ""]);
      } else {
        dataRows.push([String(index + 1), "", "", "", "", line]);
      }
    });
  }

  return {
    rowCount: dataRows.length,
    csv: rowsToCsv([headers, ...dataRows]),
  };
}

export interface TenderAuditFileInput {
  name: string;
  bytes: number;
  pageCount: number;
  isEncrypted: boolean;
  hasAuthorOrCreator: boolean;
  sampleTextChars: number;
  maxPageWidthMm?: number;
  maxPageHeightMm?: number;
}

export interface TenderAuditReportRow {
  name: string;
  sizeMb: number;
  lpsePass: boolean;
  pageCount: number;
  isEncrypted: boolean;
  hasMetadata: boolean;
  needsOcr: boolean;
  status: "siap" | "perhatian";
  issues: string[];
}

export function evaluateTenderAuditRow(
  input: TenderAuditFileInput,
  limitMb: number,
): TenderAuditReportRow {
  const compliance = checkLpseSizeCompliance(input.bytes, limitMb);
  const needsOcr = !input.isEncrypted && input.sampleTextChars < 20;
  const issues: string[] = [];

  if (input.isEncrypted) {
    issues.push("File masih terkunci kata sandi");
  }
  if (!compliance.passed) {
    issues.push(`Ukuran melebihi batas LPSE ${limitMb} MB`);
  }
  if (!input.isEncrypted && input.pageCount <= 0) {
    issues.push("Halaman kosong / gagal dibaca");
  }
  if (needsOcr && input.pageCount > 0) {
    issues.push("Scan tanpa teks OCR");
  }
  if (input.hasAuthorOrCreator) {
    issues.push("Metadata identitas masih tersimpan");
  }

  return {
    name: input.name,
    sizeMb: compliance.sizeMb,
    lpsePass: compliance.passed,
    pageCount: input.pageCount,
    isEncrypted: input.isEncrypted,
    hasMetadata: input.hasAuthorOrCreator,
    needsOcr: needsOcr && input.pageCount > 0,
    status: issues.length === 0 ? "siap" : "perhatian",
    issues,
  };
}

export function formatTenderAuditCsv(
  rows: ReadonlyArray<TenderAuditReportRow>,
  limitMb: number,
): string {
  const headers = [
    "No",
    "Nama File",
    "Ukuran (MB)",
    `Status LPSE (<= ${limitMb} MB)`,
    "Halaman",
    "Terkunci",
    "Perlu OCR",
    "Metadata Bersih",
    "Status Audit",
    "Catatan",
  ];
  const body = rows.map((row, index) => [
    String(index + 1),
    row.name,
    row.sizeMb.toFixed(2),
    row.lpsePass ? "Lolos" : "Melebihi",
    String(row.pageCount),
    row.isEncrypted ? "Ya" : "Tidak",
    row.needsOcr ? "Ya" : "Tidak",
    row.hasMetadata ? "Tidak" : "Ya",
    row.status === "siap" ? "Siap Unggah" : "Perlu Perhatian",
    row.issues.join("; "),
  ]);
  return rowsToCsv([headers, ...body]);
}
