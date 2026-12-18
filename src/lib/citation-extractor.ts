import { PDFDocument, type PDFFont, rgb, StandardFonts } from "pdf-lib";
import { z } from "zod";
import { mmToPt } from "./pdf-math";

export const citationRecordSchema = z.object({
  title: z.string().trim().min(1, "Judul dokumen wajib diisi").max(400),
  authors: z.string().trim().min(1, "Nama penulis wajib diisi").max(400),
  year: z
    .string()
    .trim()
    .regex(/^(\d{4})?$/, "Tahun harus 4 digit angka (mis. 2025)"),
  journal: z.string().trim().max(250),
  volume: z.string().trim().max(40),
  issue: z.string().trim().max(40),
  pages: z.string().trim().max(40),
  doi: z.string().trim().max(200),
  isbn: z.string().trim().max(40),
  url: z.string().trim().max(300),
  citeKey: z
    .string()
    .trim()
    .min(1, "Cite key wajib diisi")
    .max(80)
    .regex(
      /^[A-Za-z0-9_:-]+$/,
      "Cite key hanya boleh berisi huruf, angka, -, _, atau :",
    ),
});

export type CitationRecord = z.infer<typeof citationRecordSchema>;

export interface BibliographyEntry {
  index: number;
  raw: string;
  authors: string;
  year: string;
  title: string;
  doi: string;
  citeKey: string;
}

export const EMPTY_CITATION_RECORD: CitationRecord = {
  title: "",
  authors: "",
  year: "",
  journal: "",
  volume: "",
  issue: "",
  pages: "",
  doi: "",
  isbn: "",
  url: "",
  citeKey: "dokumen2025",
};

interface ParsedAuthor {
  first: string;
  last: string;
  raw: string;
}

const DOI_RE = /\b10\.\d{4,9}\/[^\s,;"]+/gi;
const LABELED_ISBN_RE =
  /\bISBN(?:-1[03])?\s*:?\s*((?:97[89][-\s]?)?(?:\d[-\s]?){9}[\dXx])\b/gi;
const BARE_ISBN13_RE = /\b(97[89][-\s]?(?:\d[-\s]?){9}\d)\b/g;
const ARXIV_MODERN_RE =
  /(?:arXiv\s*:|arxiv\.org\/(?:abs|pdf)\/)\s*(\d{4}\.\d{4,5}(?:v\d+)?)/gi;
const ARXIV_LEGACY_RE =
  /arXiv\s*:\s*([a-z-]+(?:\.[A-Z]{2})?\/\d{7}(?:v\d+)?)/gi;

const BIB_HEADING_RE =
  /^(?:\d+\.?\s*|[IVX]+\.?\s*)?(?:references|daftar\s+pustaka|bibliography|referensi|kepustakaan)\s*:?\s*$/i;
const BIB_STOP_HEADING_RE =
  /^(?:appendix|lampiran|author\s+biograph(?:y|ies)|biografi\s+penulis|acknowledg(?:e)?ments?)\b/i;

const TITLE_SKIP_LINE_RE =
  /^(?:vol(?:ume)?\.?\s*\d|issn\b|e-?issn\b|p-?issn\b|doi\s*:|https?:\/\/|received\b|accepted\b|published\b|available\s+online|copyright|©|\(c\)|page\s+\d|\d+\s*$)/i;
const VENUE_HINT_RE =
  /\b(?:journal|jurnal|proceedings|prosiding|transactions|conference|symposium|bulletin|buletin|majalah|review|letters|ieee|springer|elsevier|acm|sinta|internasional|international)\b/i;
const SECTION_BOUNDARY_RE =
  /^(?:abstract|abstrak|summary|ringkasan|keywords|kata\s+kunci|index\s+terms|(?:1|I)\.?\s*(?:introduction|pendahuluan))\b/i;
const AFFILIATION_HINT_RE =
  /(?:@|\b(?:university|universitas|institut|institute|faculty|fakultas|department|departemen|jurusan|program\s+studi|school\s+of|polytechnic|politeknik|laboratory|laboratorium|indonesia|jakarta|bandung|surabaya|yogyakarta)\b)/i;

const STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "of",
  "on",
  "in",
  "for",
  "to",
  "with",
  "from",
  "using",
  "based",
  "and",
  "dan",
  "yang",
  "di",
  "ke",
  "dari",
  "pada",
  "untuk",
  "dengan",
  "dalam",
  "sebagai",
]);

function stripTrailingDoiPunctuation(raw: string): string {
  let clean = raw.trim();
  const pairs: ReadonlyArray<readonly [string, string]> = [
    ["(", ")"],
    ["[", "]"],
    ["<", ">"],
  ];

  let changed = true;
  while (changed && clean.length > 0) {
    changed = false;
    while (clean.length > 0 && /[.,;:'"!?]$/.test(clean)) {
      clean = clean.slice(0, -1);
      changed = true;
    }
    for (const [open, close] of pairs) {
      while (clean.endsWith(close)) {
        const opens = clean.split(open).length - 1;
        const closes = clean.split(close).length - 1;
        if (closes > opens) {
          clean = clean.slice(0, -1);
          changed = true;
        } else {
          break;
        }
      }
    }
  }
  return clean;
}

export function extractDois(text: string): string[] {
  const seen = new Set<string>();
  const results: string[] = [];

  for (const match of text.matchAll(DOI_RE)) {
    const cleaned = stripTrailingDoiPunctuation(match[0]);
    if (!cleaned || !cleaned.includes("/")) {
      continue;
    }
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      results.push(cleaned);
    }
  }

  return results;
}

function isValidIsbn13(digits: string): boolean {
  if (!/^(?:978|979)\d{10}$/.test(digits)) {
    return false;
  }
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(digits[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(digits[12]);
}

function isValidIsbn10(digits: string): boolean {
  if (!/^\d{9}[\dX]$/.test(digits)) {
    return false;
  }
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const ch = digits[i];
    const value = ch === "X" ? 10 : Number(ch);
    sum += (10 - i) * value;
  }
  return sum % 11 === 0;
}

export function extractIsbns(text: string): string[] {
  const seen = new Set<string>();
  const results: string[] = [];

  const pushCandidate = (raw: string, requireChecksum: boolean) => {
    const compact = raw.replace(/[-\s]/g, "").toUpperCase();
    const isLengthValid =
      (compact.length === 13 &&
        (compact.startsWith("978") || compact.startsWith("979"))) ||
      compact.length === 10;
    if (!isLengthValid) {
      return;
    }
    if (requireChecksum) {
      const valid =
        compact.length === 13 ? isValidIsbn13(compact) : isValidIsbn10(compact);
      if (!valid) {
        return;
      }
    }
    if (!seen.has(compact)) {
      seen.add(compact);
      results.push(raw.trim().replace(/\s+/g, "-"));
    }
  };

  for (const match of text.matchAll(LABELED_ISBN_RE)) {
    if (match[1]) {
      pushCandidate(match[1], false);
    }
  }

  for (const match of text.matchAll(BARE_ISBN13_RE)) {
    if (match[1]) {
      pushCandidate(match[1], true);
    }
  }

  return results;
}

export function extractArxivIds(text: string): string[] {
  const seen = new Set<string>();
  const results: string[] = [];

  for (const regex of [ARXIV_MODERN_RE, ARXIV_LEGACY_RE]) {
    for (const match of text.matchAll(regex)) {
      const raw = match[1]?.replace(/\.pdf$/i, "").replace(/[.,;)\]]+$/, "");
      if (!raw) {
        continue;
      }
      const key = raw.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        results.push(raw);
      }
    }
  }

  return results;
}

function toAsciiSlug(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]/g, "")
    .toLowerCase();
}

function parseAuthorsList(authorsRaw: string): ParsedAuthor[] {
  const cleaned = authorsRaw.trim();
  if (!cleaned) {
    return [];
  }

  let segments: string[];
  if (/[;\n]/.test(cleaned)) {
    segments = cleaned.split(/[;\n]+/);
  } else if (/\s+(?:and|dan|&)\s+/i.test(cleaned)) {
    segments = cleaned.split(/\s+(?:and|dan|&)\s+/i);
    if (segments.length === 2 && segments[0]?.includes(",")) {
      const firstPartTokens = segments[0]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const looksLikeMultipleFullNames = firstPartTokens.every(
        (t) => t.split(/\s+/).length >= 2,
      );
      if (looksLikeMultipleFullNames) {
        segments = [...firstPartTokens, segments[1] ?? ""];
      }
    }
  } else if (cleaned.includes(",")) {
    const parts = cleaned
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const looksLikeFullNames =
      parts.length > 2 ||
      (parts.length === 2 && parts.every((p) => p.split(/\s+/).length >= 2));
    segments = looksLikeFullNames ? parts : [cleaned];
  } else {
    segments = [cleaned];
  }

  return segments
    .map((segment) => segment.replace(/^\s*(?:and|dan|&)\s+/i, "").trim())
    .filter(Boolean)
    .map((raw) => {
      if (raw.includes(",")) {
        const [lastPart, ...rest] = raw.split(",");
        return {
          last: (lastPart ?? "").trim(),
          first: rest.join(" ").trim(),
          raw,
        };
      }
      const tokens = raw.split(/\s+/).filter(Boolean);
      if (tokens.length === 1) {
        return { first: "", last: tokens[0] ?? raw, raw };
      }
      return {
        first: tokens.slice(0, -1).join(" "),
        last: tokens[tokens.length - 1] ?? raw,
        raw,
      };
    });
}

function formatInitials(firstNames: string): string {
  if (!firstNames.trim()) {
    return "";
  }
  return firstNames
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((part) => {
      const letter = part.replace(/[^A-Za-zÀ-ÿ]/g, "")[0];
      return letter ? `${letter.toUpperCase()}.` : "";
    })
    .filter(Boolean)
    .join(" ");
}

function buildCiteKey(authorsRaw: string, year: string, title: string): string {
  const parsedAuthors = parseAuthorsList(authorsRaw);
  const leadLast = toAsciiSlug(parsedAuthors[0]?.last ?? "") || "ref";
  const yearPart = /^\d{4}$/.test(year) ? year : "nd";
  const titleWords = title
    .split(/\s+/)
    .map((w) => toAsciiSlug(w))
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  const keyword = titleWords[0] ?? "doc";
  return `${leadLast}${yearPart}${keyword}`.slice(0, 60);
}

function cleanFilenameToTitle(filename?: string): string {
  if (!filename) {
    return "Dokumen Akademik Tanpa Judul";
  }
  const stripped = filename
    .replace(/\.pdf$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return stripped || "Dokumen Akademik Tanpa Judul";
}

function extractFirstYear(text: string): string {
  const contextual =
    /\b(?:©|\(c\)|published|accepted|vol(?:ume)?\.?\s*\d+[^.\n]{0,30}|jan|feb|mar|apr|may|mei|jun|jul|aug|agu|sep|oct|okt|nov|dec|des)[^\d]{0,12}((?:19|20)\d{2})\b/i.exec(
      text,
    );
  if (contextual?.[1]) {
    return contextual[1];
  }
  const paren = /\(((?:19|20)\d{2})\)/.exec(text);
  if (paren?.[1]) {
    return paren[1];
  }
  const fallback = /\b((?:19|20)\d{2})\b/.exec(text);
  return fallback?.[1] ?? "";
}

export function parsePrimaryCitation(
  pagesText: string[],
  fallbackFilename?: string,
): CitationRecord {
  const firstPage = pagesText[0] ?? "";
  const fullText = pagesText.join("\n\n");

  const page1Dois = extractDois(firstPage);
  const allDois = page1Dois.length > 0 ? page1Dois : extractDois(fullText);
  const doi = allDois[0] ?? "";

  const page1Isbns = extractIsbns(firstPage);
  const allIsbns = page1Isbns.length > 0 ? page1Isbns : extractIsbns(fullText);
  const isbn = allIsbns[0] ?? "";

  const page1Arxiv = extractArxivIds(firstPage);
  const allArxiv =
    page1Arxiv.length > 0 ? page1Arxiv : extractArxivIds(fullText);
  const arxivId = allArxiv[0] ?? "";

  const url = doi
    ? `https://doi.org/${doi}`
    : arxivId
      ? `https://arxiv.org/abs/${arxivId}`
      : "";

  const rawLines = firstPage
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const preAbstractLines: string[] = [];
  for (const line of rawLines) {
    if (SECTION_BOUNDARY_RE.test(line)) {
      break;
    }
    preAbstractLines.push(line);
  }

  let journal = "";
  for (const line of preAbstractLines.slice(0, 6)) {
    if (VENUE_HINT_RE.test(line)) {
      const cleanedVenue = line
        .replace(/\b(?:vol(?:ume)?\.?\s*\d+.*)$/i, "")
        .replace(/\b(?:issn|e-?issn|doi)\b.*$/i, "")
        .replace(/[,;:\-|]+\s*$/, "")
        .trim();
      if (cleanedVenue.length >= 4) {
        journal = cleanedVenue;
        break;
      }
    }
  }

  let title = "";
  let titleEndIndex = -1;
  for (let i = 0; i < preAbstractLines.length; i++) {
    const line = preAbstractLines[i];
    if (!line) {
      continue;
    }
    if (TITLE_SKIP_LINE_RE.test(line)) {
      continue;
    }
    if (journal && line.toLowerCase().startsWith(journal.toLowerCase())) {
      continue;
    }
    if (/^(?:authors?|penulis)\s*:/i.test(line)) {
      continue;
    }
    if (line.length < 8) {
      continue;
    }

    title = line;
    titleEndIndex = i;
    const nextLine = preAbstractLines[i + 1];
    if (
      nextLine &&
      nextLine.length >= 8 &&
      nextLine.length <= 120 &&
      !TITLE_SKIP_LINE_RE.test(nextLine) &&
      !AFFILIATION_HINT_RE.test(nextLine) &&
      !/^(?:authors?|penulis)\s*:/i.test(nextLine) &&
      !/,.*,/.test(nextLine) &&
      !/\d/.test(nextLine) &&
      title.length < 90
    ) {
      const nextWordCount = nextLine.split(/\s+/).length;
      const looksLikeSingleAuthorName =
        nextWordCount <= 3 &&
        nextLine.split(/\s+/).every((w) => /^[A-Z][a-z]+$/.test(w));
      if (!looksLikeSingleAuthorName && nextWordCount >= 3) {
        title = `${title} ${nextLine}`;
        titleEndIndex = i + 1;
      }
    }
    break;
  }

  let authors = "";
  const explicitAuthorLine = preAbstractLines.find((line) =>
    /^(?:authors?|penulis)\s*:/i.test(line),
  );
  if (explicitAuthorLine) {
    authors = explicitAuthorLine
      .replace(/^(?:authors?|penulis)\s*:\s*/i, "")
      .trim();
  } else if (titleEndIndex >= 0) {
    for (let i = titleEndIndex + 1; i < preAbstractLines.length; i++) {
      const candidate = preAbstractLines[i];
      if (!candidate || TITLE_SKIP_LINE_RE.test(candidate)) {
        continue;
      }
      const beforeAffiliation =
        candidate.split(/\s+[-–—|]\s+/)[0]?.trim() ?? "";
      const candidateAuthorPart =
        AFFILIATION_HINT_RE.test(candidate) &&
        beforeAffiliation.length >= 3 &&
        !AFFILIATION_HINT_RE.test(beforeAffiliation)
          ? beforeAffiliation
          : AFFILIATION_HINT_RE.test(candidate)
            ? ""
            : candidate;
      if (!candidateAuthorPart) {
        continue;
      }
      const cleanedAuthor = candidateAuthorPart
        .replace(/[\d*†‡§]+/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (cleanedAuthor.length >= 3 && cleanedAuthor.length <= 220) {
        authors = cleanedAuthor;
        break;
      }
    }
  }

  const headerWindow = rawLines.slice(0, 20).join("\n");
  const year = extractFirstYear(headerWindow) || extractFirstYear(firstPage);

  const volMatch = /\b(?:Vol(?:ume)?\.?|Jilid)\s*(\d+)/i.exec(headerWindow);
  const volume = volMatch?.[1] ?? "";

  const issueMatch =
    /\b(?:No\.?|Issue|Nomor)\s*(\d+)/i.exec(headerWindow) ??
    /\bVol(?:ume)?\.?\s*\d+\s*\((\d+)\)/i.exec(headerWindow);
  const issue = issueMatch?.[1] ?? "";

  const pagesMatch = /\b(?:pp?\.?|hal(?:aman)?\.?)\s*(\d+\s*[-–—]\s*\d+)/i.exec(
    headerWindow,
  );
  const pages = pagesMatch?.[1]
    ? pagesMatch[1].replace(/\s*[-–—]\s*/g, "-")
    : "";

  const resolvedTitle = title || cleanFilenameToTitle(fallbackFilename);
  const resolvedAuthors = authors || "Penulis Tidak Diketahui";

  return {
    title: resolvedTitle,
    authors: resolvedAuthors,
    year,
    journal,
    volume,
    issue,
    pages,
    doi,
    isbn,
    url,
    citeKey: buildCiteKey(resolvedAuthors, year, resolvedTitle),
  };
}

function normalizeEntryText(raw: string): string {
  return raw
    .replace(/-\r?\n\s*/g, "")
    .replace(/\r?\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractEntryFields(raw: string): {
  authors: string;
  year: string;
  title: string;
  doi: string;
} {
  const doi = extractDois(raw)[0] ?? "";
  const yearMatch =
    /\(((?:19|20)\d{2})[a-z]?\)/.exec(raw) ??
    /,\s*((?:19|20)\d{2})\b/.exec(raw) ??
    /\b((?:19|20)\d{2})\b/.exec(raw);
  const year = yearMatch?.[1] ?? "";

  const quotedTitleMatch = /[“"]([^”"]{6,260}?)[”"]/.exec(raw);
  if (quotedTitleMatch?.[1]) {
    const beforeQuote = raw
      .slice(0, quotedTitleMatch.index)
      .replace(/[,\s]+$/, "")
      .trim();
    const title = quotedTitleMatch[1].replace(/[,.]+$/, "").trim();
    return {
      authors: beforeQuote || "Anonim",
      year,
      title,
      doi,
    };
  }

  const apaMatch = /^(.{3,160}?)\s*\(((?:19|20)\d{2})[a-z]?\)\.?\s+(.+)$/.exec(
    raw,
  );
  if (apaMatch?.[1] && apaMatch[3]) {
    const rest = apaMatch[3].trim();
    const sentenceEnd = rest.search(/\.(?:\s|$)/);
    const title =
      sentenceEnd > 4 ? rest.slice(0, sentenceEnd).trim() : rest.slice(0, 160);
    return {
      authors: apaMatch[1].replace(/[.,\s]+$/, "").trim(),
      year: apaMatch[2] ?? year,
      title,
      doi,
    };
  }

  const firstPeriod = raw.indexOf(".");
  if (firstPeriod > 3 && firstPeriod < 120) {
    const authors = raw.slice(0, firstPeriod).trim();
    const remainder = raw.slice(firstPeriod + 1).trim();
    const nextPeriod = remainder.indexOf(".");
    const title =
      nextPeriod > 4
        ? remainder.slice(0, nextPeriod).trim()
        : remainder.slice(0, 160).trim();
    return {
      authors: authors || "Anonim",
      year,
      title: title || raw.slice(0, 140),
      doi,
    };
  }

  return {
    authors: "Anonim",
    year,
    title: raw.slice(0, 160),
    doi,
  };
}

export function extractBibliographyEntries(
  pagesText: string[],
): BibliographyEntry[] {
  const combinedLines: string[] = [];
  for (const page of pagesText) {
    const lines = page.split(/\r?\n/);
    for (const line of lines) {
      combinedLines.push(line);
    }
    combinedLines.push("");
  }

  let startLineIdx = -1;
  let inlineAfterHeading = "";

  for (let i = 0; i < combinedLines.length; i++) {
    const trimmed = (combinedLines[i] ?? "").trim();
    if (BIB_HEADING_RE.test(trimmed)) {
      startLineIdx = i + 1;
      break;
    }
    const inlineMatch =
      /^(?:\d+\.?\s*)?(?:references|daftar\s+pustaka|bibliography|referensi)\s*:?\s+(\[1\]|\d+\.\s+.+)$/i.exec(
        trimmed,
      );
    if (inlineMatch?.[1]) {
      startLineIdx = i + 1;
      inlineAfterHeading = inlineMatch[1];
      break;
    }
  }

  if (startLineIdx === -1) {
    return [];
  }

  const sectionLines: string[] = [];
  if (inlineAfterHeading) {
    sectionLines.push(inlineAfterHeading);
  }

  for (let i = startLineIdx; i < combinedLines.length; i++) {
    const rawLine = combinedLines[i] ?? "";
    const trimmed = rawLine.trim();
    if (BIB_STOP_HEADING_RE.test(trimmed)) {
      break;
    }
    if (/^\d{1,3}$/.test(trimmed)) {
      continue;
    }
    sectionLines.push(rawLine);
  }

  const sectionText = sectionLines.join("\n").trim();
  if (!sectionText) {
    return [];
  }

  let rawEntries: string[];

  const bracketMatches = sectionText.match(/(?:^|\n|\s)\[\d+\]\s+/g);
  if (
    bracketMatches &&
    bracketMatches.length >= 1 &&
    /(?:^|\n)\s*\[1\]\s+/.test(sectionText)
  ) {
    rawEntries = sectionText
      .split(/(?:^|\n|\s)\[\d+\]\s+/)
      .map(normalizeEntryText)
      .filter((entry) => entry.length >= 15);
  } else if (/^\s*1\.\s+/m.test(sectionText)) {
    rawEntries = sectionText
      .split(/(?:^|\n)\s*\d+\.\s+(?=[A-ZÀ-ÿ"“])/)
      .map(normalizeEntryText)
      .filter((entry) => entry.length >= 15);
  } else {
    const paragraphs = sectionText
      .split(/\n\s*\n+/)
      .map(normalizeEntryText)
      .filter((entry) => entry.length >= 15);

    if (paragraphs.length > 1) {
      rawEntries = paragraphs;
    } else {
      const grouped: string[] = [];
      let current = "";
      for (const line of sectionLines) {
        const trimmed = line.trim();
        if (!trimmed) {
          if (current) {
            grouped.push(current);
            current = "";
          }
          continue;
        }
        const startsNewApaEntry =
          current.length > 20 &&
          /[.)]$|doi\S*$/i.test(current) &&
          /^[A-ZÀ-ÿ][A-Za-zÀ-ÿ'-]+,\s+[A-Z]/.test(trimmed);
        if (startsNewApaEntry) {
          grouped.push(current);
          current = trimmed;
        } else {
          current = current ? `${current}\n${trimmed}` : trimmed;
        }
      }
      if (current) {
        grouped.push(current);
      }
      rawEntries = grouped
        .map(normalizeEntryText)
        .filter((entry) => entry.length >= 15);
    }
  }

  const usedKeys = new Set<string>();
  return rawEntries.map((raw, idx) => {
    const fields = extractEntryFields(raw);
    const baseKey = buildCiteKey(fields.authors, fields.year, fields.title);
    let citeKey = baseKey;
    let suffix = 2;
    while (usedKeys.has(citeKey)) {
      citeKey = `${baseKey}_${suffix}`;
      suffix += 1;
    }
    usedKeys.add(citeKey);

    return {
      index: idx + 1,
      raw,
      authors: fields.authors,
      year: fields.year,
      title: fields.title,
      doi: fields.doi,
      citeKey,
    };
  });
}

function formatApaAuthors(authorsRaw: string): string {
  const authors = parseAuthorsList(authorsRaw);
  if (authors.length === 0) {
    return "Anonim";
  }

  const formatted = authors.map((author) => {
    const initials = formatInitials(author.first);
    return initials ? `${author.last}, ${initials}` : author.last;
  });

  if (formatted.length === 1) {
    return formatted[0] ?? "Anonim";
  }
  if (formatted.length === 2) {
    return `${formatted[0]}, & ${formatted[1]}`;
  }
  if (formatted.length <= 20) {
    return `${formatted.slice(0, -1).join(", ")}, & ${formatted[formatted.length - 1]}`;
  }
  return `${formatted.slice(0, 19).join(", ")}, ... ${formatted[formatted.length - 1]}`;
}

function formatIeeeAuthors(authorsRaw: string): string {
  const authors = parseAuthorsList(authorsRaw);
  if (authors.length === 0) {
    return "Anonim";
  }

  const formatted = authors.map((author) => {
    const initials = formatInitials(author.first);
    return initials ? `${initials} ${author.last}` : author.last;
  });

  if (formatted.length === 1) {
    return formatted[0] ?? "Anonim";
  }
  if (formatted.length === 2) {
    return `${formatted[0]} and ${formatted[1]}`;
  }
  return `${formatted.slice(0, -1).join(", ")}, and ${formatted[formatted.length - 1]}`;
}

function ensurePeriod(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) {
    return "";
  }
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

export function formatApa7(record: CitationRecord): string {
  const authorStr = formatApaAuthors(record.authors);
  const yearStr = record.year.trim() ? `(${record.year.trim()})` : "(n.d.)";
  const titleStr = ensurePeriod(record.title);

  const parts: string[] = [`${authorStr} ${yearStr}. ${titleStr}`];

  const venueBits: string[] = [];
  if (record.journal.trim()) {
    venueBits.push(record.journal.trim());
  }
  if (record.volume.trim()) {
    const volIssue = record.issue.trim()
      ? `${record.volume.trim()}(${record.issue.trim()})`
      : record.volume.trim();
    venueBits.push(volIssue);
  }
  if (record.pages.trim()) {
    venueBits.push(record.pages.trim());
  }
  if (venueBits.length > 0) {
    parts.push(ensurePeriod(venueBits.join(", ")));
  }

  if (record.doi.trim()) {
    const cleanDoi = record.doi.trim().replace(/^https?:\/\/doi\.org\//i, "");
    parts.push(`https://doi.org/${cleanDoi}`);
  } else if (record.url.trim()) {
    parts.push(record.url.trim());
  }

  return parts.join(" ");
}

export function formatIeee(record: CitationRecord): string {
  const authorStr = formatIeeeAuthors(record.authors);
  const cleanTitle = record.title.trim().replace(/[.,]+$/, "");
  const segments: string[] = [`${authorStr}, "${cleanTitle},"`];

  if (record.journal.trim()) {
    segments.push(record.journal.trim());
  }
  if (record.volume.trim()) {
    segments.push(`vol. ${record.volume.trim()}`);
  }
  if (record.issue.trim()) {
    segments.push(`no. ${record.issue.trim()}`);
  }
  if (record.pages.trim()) {
    segments.push(`pp. ${record.pages.trim()}`);
  }
  if (record.year.trim()) {
    segments.push(record.year.trim());
  }
  if (record.doi.trim()) {
    const cleanDoi = record.doi.trim().replace(/^https?:\/\/doi\.org\//i, "");
    segments.push(`doi: ${cleanDoi}`);
  }

  const joined = `${segments[0]} ${segments.slice(1).join(", ")}`.trim();
  return ensurePeriod(joined);
}

function escapeBibtexValue(value: string): string {
  return value.replace(/[{}]/g, "").trim();
}

export function formatBibtex(record: CitationRecord): string {
  const entryType = record.journal.trim()
    ? "article"
    : record.isbn.trim()
      ? "book"
      : "misc";
  const authors = parseAuthorsList(record.authors);
  const bibAuthors =
    authors.length > 0
      ? authors
          .map((a) => (a.first ? `${a.last}, ${a.first}` : a.last))
          .join(" and ")
      : record.authors.trim();

  const fields: Array<[string, string]> = [
    ["title", record.title],
    ["author", bibAuthors],
    ["year", record.year],
    ["journal", record.journal],
    ["volume", record.volume],
    ["number", record.issue],
    ["pages", record.pages.replace(/-/g, "--")],
    ["doi", record.doi.replace(/^https?:\/\/doi\.org\//i, "")],
    ["isbn", record.isbn],
    ["url", record.url],
  ];

  const lines = [`@${entryType}{${record.citeKey.trim() || "ref"},`];
  for (const [key, rawValue] of fields) {
    const value = escapeBibtexValue(rawValue);
    if (value) {
      lines.push(`  ${key} = {${value}},`);
    }
  }
  lines.push("}");
  return lines.join("\n");
}

export function formatRis(record: CitationRecord): string {
  const risType = record.journal.trim()
    ? "JOUR"
    : record.isbn.trim()
      ? "BOOK"
      : "GEN";
  const lines: string[] = [`TY  - ${risType}`];

  const authors = parseAuthorsList(record.authors);
  if (authors.length > 0) {
    for (const author of authors) {
      const formatted = author.first
        ? `${author.last}, ${author.first}`
        : author.last;
      lines.push(`AU  - ${formatted}`);
    }
  } else if (record.authors.trim()) {
    lines.push(`AU  - ${record.authors.trim()}`);
  }

  if (record.title.trim()) {
    lines.push(`TI  - ${record.title.trim()}`);
  }
  if (record.year.trim()) {
    lines.push(`PY  - ${record.year.trim()}`);
  }
  if (record.journal.trim()) {
    lines.push(`JO  - ${record.journal.trim()}`);
  }
  if (record.volume.trim()) {
    lines.push(`VL  - ${record.volume.trim()}`);
  }
  if (record.issue.trim()) {
    lines.push(`IS  - ${record.issue.trim()}`);
  }
  if (record.pages.trim()) {
    const [sp, ep] = record.pages.trim().split(/[-–—]/);
    if (sp?.trim()) {
      lines.push(`SP  - ${sp.trim()}`);
    }
    if (ep?.trim()) {
      lines.push(`EP  - ${ep.trim()}`);
    }
  }
  if (record.doi.trim()) {
    lines.push(
      `DO  - ${record.doi.trim().replace(/^https?:\/\/doi\.org\//i, "")}`,
    );
  }
  if (record.isbn.trim()) {
    lines.push(`SN  - ${record.isbn.trim()}`);
  }
  if (record.url.trim()) {
    lines.push(`UR  - ${record.url.trim()}`);
  }
  lines.push("ER  - ");
  return lines.join("\n");
}

export function buildBibliographyBibtex(entries: BibliographyEntry[]): string {
  return entries
    .map((entry) =>
      formatBibtex({
        title: entry.title || entry.raw,
        authors: entry.authors || "Anonim",
        year: entry.year,
        journal: "",
        volume: "",
        issue: "",
        pages: "",
        doi: entry.doi,
        isbn: "",
        url: entry.doi ? `https://doi.org/${entry.doi}` : "",
        citeKey: entry.citeKey,
      }),
    )
    .join("\n\n");
}

export function buildBibliographyRis(entries: BibliographyEntry[]): string {
  return entries
    .map((entry) =>
      formatRis({
        title: entry.title || entry.raw,
        authors: entry.authors || "Anonim",
        year: entry.year,
        journal: "",
        volume: "",
        issue: "",
        pages: "",
        doi: entry.doi,
        isbn: "",
        url: entry.doi ? `https://doi.org/${entry.doi}` : "",
        citeKey: entry.citeKey,
      }),
    )
    .join("\n\n");
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function buildBibliographyCsv(entries: BibliographyEntry[]): string {
  const header = ["Index", "CiteKey", "Authors", "Year", "Title", "DOI", "Raw"];
  const rows = [header.join(",")];
  for (const entry of entries) {
    rows.push(
      [
        String(entry.index),
        entry.citeKey,
        entry.authors,
        entry.year,
        entry.title,
        entry.doi,
        entry.raw,
      ]
        .map(escapeCsvCell)
        .join(","),
    );
  }
  return rows.join("\n");
}

export function sanitizeWinAnsiText(raw: string): string {
  return raw
    .replaceAll("\u2013", "-")
    .replaceAll("\u2014", "-")
    .replaceAll("\u2018", "'")
    .replaceAll("\u2019", "'")
    .replaceAll("\u201C", '"')
    .replaceAll("\u201D", '"')
    .replaceAll("\u2026", "...")
    .replaceAll("\u00A0", " ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function wrapTextToLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  firstLineMaxW: number,
  nextLineMaxW: number,
): string[] {
  const clean = sanitizeWinAnsiText(text);
  if (!clean) {
    return [];
  }

  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";

  const limitForLine = () =>
    lines.length === 0 ? firstLineMaxW : nextLineMaxW;

  const pushLongWord = (word: string) => {
    let chunk = "";
    for (const char of word) {
      const candidate = chunk + char;
      if (
        font.widthOfTextAtSize(candidate, fontSize) > limitForLine() &&
        chunk
      ) {
        lines.push(chunk);
        chunk = char;
      } else {
        chunk = candidate;
      }
    }
    if (chunk) {
      current = chunk;
    }
  };

  for (const word of words) {
    const maxW = limitForLine();
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxW) {
      current = candidate;
    } else if (current) {
      lines.push(current);
      current = "";
      if (font.widthOfTextAtSize(word, fontSize) <= limitForLine()) {
        current = word;
      } else {
        pushLongWord(word);
      }
    } else {
      pushLongWord(word);
    }
  }

  if (current) {
    lines.push(current);
  }

  return lines;
}

export async function buildBibliographyPdf(
  primary: CitationRecord,
  entries: BibliographyEntry[],
  style: "apa7" | "ieee",
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const parsedPrimary = citationRecordSchema.parse(primary);
  const outDoc = await PDFDocument.create();
  const fontRegular = await outDoc.embedFont(StandardFonts.TimesRoman);
  const fontBold = await outDoc.embedFont(StandardFonts.TimesRomanBold);

  const pageW = mmToPt(210);
  const pageH = mmToPt(297);
  const marginX = mmToPt(25);
  const marginTop = mmToPt(25);
  const marginBottom = mmToPt(22);
  const contentW = pageW - marginX * 2;
  const lineHeight = 15;
  const fontSize = 10.5;
  const hangingIndent = style === "apa7" ? 24 : 26;

  let page = outDoc.addPage([pageW, pageH]);
  let cursorY = pageH - marginTop;

  const ensureSpace = (neededPt: number) => {
    if (cursorY - neededPt < marginBottom) {
      page = outDoc.addPage([pageW, pageH]);
      cursorY = pageH - marginTop;
    }
  };

  const styleLabel = style === "apa7" ? "APA 7th Edition" : "IEEE Style";
  const heading = "DAFTAR PUSTAKA & SITASI";
  const headingW = fontBold.widthOfTextAtSize(heading, 14);
  page.drawText(heading, {
    x: marginX + (contentW - headingW) / 2,
    y: cursorY,
    size: 14,
    font: fontBold,
    color: rgb(0.1, 0.12, 0.16),
  });
  cursorY -= 18;

  const subtitle = sanitizeWinAnsiText(`Format: ${styleLabel}`);
  const subtitleW = fontRegular.widthOfTextAtSize(subtitle, 9.5);
  page.drawText(subtitle, {
    x: marginX + (contentW - subtitleW) / 2,
    y: cursorY,
    size: 9.5,
    font: fontRegular,
    color: rgb(0.38, 0.42, 0.48),
  });
  cursorY -= 12;

  page.drawLine({
    start: { x: marginX, y: cursorY },
    end: { x: pageW - marginX, y: cursorY },
    thickness: 0.75,
    color: rgb(0.75, 0.78, 0.82),
  });
  cursorY -= 20;

  page.drawText("Sitasi Dokumen Utama", {
    x: marginX,
    y: cursorY,
    size: 11,
    font: fontBold,
    color: rgb(0.12, 0.16, 0.22),
  });
  cursorY -= 16;

  const primaryFormatted =
    style === "apa7" ? formatApa7(parsedPrimary) : formatIeee(parsedPrimary);
  const primaryLines = wrapTextToLines(
    primaryFormatted,
    fontRegular,
    fontSize,
    contentW,
    contentW - hangingIndent,
  );

  for (let i = 0; i < primaryLines.length; i++) {
    const line = primaryLines[i];
    if (!line) {
      continue;
    }
    ensureSpace(lineHeight);
    page.drawText(line, {
      x: i === 0 ? marginX : marginX + hangingIndent,
      y: cursorY,
      size: fontSize,
      font: fontRegular,
      color: rgb(0.1, 0.1, 0.1),
    });
    cursorY -= lineHeight;
  }

  cursorY -= 12;
  ensureSpace(32);

  page.drawText(
    sanitizeWinAnsiText(`Daftar Pustaka Terdeteksi (${entries.length} entri)`),
    {
      x: marginX,
      y: cursorY,
      size: 11,
      font: fontBold,
      color: rgb(0.12, 0.16, 0.22),
    },
  );
  cursorY -= 16;

  if (entries.length === 0) {
    page.drawText(
      "Belum ada entri daftar pustaka yang diekstrak dari dokumen.",
      {
        x: marginX,
        y: cursorY,
        size: fontSize,
        font: fontRegular,
        color: rgb(0.4, 0.44, 0.5),
      },
    );
  } else {
    for (const entry of entries) {
      if (style === "ieee") {
        const prefix = `[${entry.index}]`;
        const lines = wrapTextToLines(
          entry.raw,
          fontRegular,
          fontSize,
          contentW - hangingIndent,
          contentW - hangingIndent,
        );
        ensureSpace(Math.min(lines.length, 2) * lineHeight + 6);
        page.drawText(prefix, {
          x: marginX,
          y: cursorY,
          size: fontSize,
          font: fontBold,
          color: rgb(0.15, 0.18, 0.24),
        });
        for (const line of lines) {
          ensureSpace(lineHeight);
          page.drawText(line, {
            x: marginX + hangingIndent,
            y: cursorY,
            size: fontSize,
            font: fontRegular,
            color: rgb(0.1, 0.1, 0.1),
          });
          cursorY -= lineHeight;
        }
      } else {
        const lines = wrapTextToLines(
          entry.raw,
          fontRegular,
          fontSize,
          contentW,
          contentW - hangingIndent,
        );
        ensureSpace(Math.min(lines.length, 2) * lineHeight + 6);
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (!line) {
            continue;
          }
          ensureSpace(lineHeight);
          page.drawText(line, {
            x: i === 0 ? marginX : marginX + hangingIndent,
            y: cursorY,
            size: fontSize,
            font: fontRegular,
            color: rgb(0.1, 0.1, 0.1),
          });
          cursorY -= lineHeight;
        }
      }
      cursorY -= 6;
    }
  }

  const allPages = outDoc.getPages();
  const totalPages = allPages.length;
  for (let idx = 0; idx < totalPages; idx++) {
    const p = allPages[idx];
    if (!p) {
      continue;
    }
    const footer = `Hal. ${idx + 1} / ${totalPages}`;
    const footerW = fontRegular.widthOfTextAtSize(footer, 8.5);
    p.drawText(footer, {
      x: pageW - marginX - footerW,
      y: mmToPt(12),
      size: 8.5,
      font: fontRegular,
      color: rgb(0.45, 0.49, 0.55),
    });
  }

  const bytes = await outDoc.save();
  return { bytes, pageCount: totalPages };
}
