import { z } from "zod";

export const journalExtractConfigSchema = z.object({
  includeFrontmatter: z.boolean().default(true),
  includePageMarkers: z.boolean().default(false),
  includeTablesInMarkdown: z.boolean().default(true),
  stripHyphenation: z.boolean().default(true),
});

export type JournalExtractConfig = z.infer<typeof journalExtractConfigSchema>;

export const DEFAULT_JOURNAL_EXTRACT_CONFIG: JournalExtractConfig = {
  includeFrontmatter: true,
  includePageMarkers: false,
  includeTablesInMarkdown: true,
  stripHyphenation: true,
};

export type JournalSectionKey =
  | "abstract"
  | "introduction"
  | "related-work"
  | "methodology"
  | "results"
  | "discussion"
  | "conclusion"
  | "references"
  | "document";

export interface JournalSection {
  id: string;
  key: JournalSectionKey;
  title: string;
  pageStart: number;
  content: string;
  wordCount: number;
}

export interface ExtractedJournalTable {
  id: string;
  title: string;
  page: number;
  headers: string[];
  rows: string[][];
}

interface SectionPatternEntry {
  key: Exclude<JournalSectionKey, "document">;
  phrases: readonly string[];
}

const SECTION_REGISTRY: readonly SectionPatternEntry[] = [
  {
    key: "abstract",
    phrases: ["abstract", "abstrak"],
  },
  {
    key: "introduction",
    phrases: ["introduction", "pendahuluan"],
  },
  {
    key: "related-work",
    phrases: [
      "related works",
      "related work",
      "literature review",
      "tinjauan pustaka",
      "kajian pustaka",
      "landasan teori",
    ],
  },
  {
    key: "methodology",
    phrases: [
      "materials and methods",
      "research methodology",
      "metodologi penelitian",
      "research method",
      "metode penelitian",
      "experimental setup",
      "methodology",
      "metodologi",
      "methods",
      "method",
      "metode",
    ],
  },
  {
    key: "results",
    phrases: [
      "results and discussion",
      "hasil dan pembahasan",
      "experimental results",
      "hasil penelitian",
      "results",
      "findings",
      "hasil",
    ],
  },
  {
    key: "discussion",
    phrases: ["discussion", "pembahasan"],
  },
  {
    key: "conclusion",
    phrases: [
      "kesimpulan dan saran",
      "simpulan dan saran",
      "concluding remarks",
      "conclusions",
      "conclusion",
      "kesimpulan",
      "simpulan",
    ],
  },
  {
    key: "references",
    phrases: ["daftar pustaka", "bibliography", "references", "referensi"],
  },
];

const HEADING_PREFIX_PATTERN =
  "(?:BAB\\s+(?:[IVXLCDM]+|\\d+)[\\s.:\\-–—]+|(?:[IVXLCDM]+)\\s*[.)]\\s+|\\d+(?:\\.\\d+)*[.)]?\\s+)";

const COMPILED_SECTION_RULES = SECTION_REGISTRY.flatMap((entry) =>
  entry.phrases.map((phrase) => {
    const escaped = phrase
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/\s+/g, "\\s+");
    return {
      key: entry.key,
      phraseLength: phrase.length,
      standalone: new RegExp(
        `^(${HEADING_PREFIX_PATTERN})?(${escaped})\\s*[:.\\-–—]?\\s*$`,
        "i",
      ),
      inline:
        entry.key === "abstract"
          ? new RegExp(
              `^(${HEADING_PREFIX_PATTERN})?(${escaped})\\s*(?::|—|–|\\s-\\s)\\s*(.+)$`,
              "i",
            )
          : null,
    };
  }),
).sort((a, b) => b.phraseLength - a.phraseLength);

const PAGE_MARKER_LINE_RE = /^\[Halaman\s+\d+\]$/;
const TABLE_CAPTION_RE = /^(?:Table|Tabel)\s+\d+(?:[.:–—-]\s*.*)?$/i;
const MARKDOWN_DIVIDER_RE = /^\|?[\s:]*-{2,}[\s:]*(?:\|[\s:]*-{2,}[\s:]*)+\|?$/;
const NUMERIC_CELL_RE =
  /^[+-]?(?:\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)(?:\s*(?:±|\+\/-)\s*\d+(?:[.,]\d+)?)?(?:\s*(?:%|ms|s|MB|GB|KB|Hz|kHz|mm|cm|m|kg|°C|x))?$/i;
const SKIP_ROW_PREFIX_RE = /^(?:\[\d+\]|(?:Table|Tabel|Figure|Gambar)\s+\d+)/i;

type TableParseMode = "pipe" | "tab" | "multispace" | "label-numeric";

export function cleanAcademicText(
  text: string,
  stripHyphenation: boolean,
): string {
  let normalized = text.replace(/\r\n?/g, "\n").replace(/\u00A0/g, " ");

  if (stripHyphenation) {
    normalized = normalized
      .replace(/\u00AD[ \t]*\n?[ \t]*/g, "")
      .replace(/(\p{L})[-\u2010][ \t]*\n[ \t]*(\p{L})/gu, "$1$2");
  }

  return normalized
    .split("\n")
    .map((line) => line.replace(/[ \t]{2,}/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function countWords(text: string): number {
  const withoutMarkers = text
    .split("\n")
    .filter((line) => !PAGE_MARKER_LINE_RE.test(line.trim()))
    .join(" ")
    .trim();

  if (!withoutMarkers) {
    return 0;
  }

  return withoutMarkers.split(/\s+/).filter(Boolean).length;
}

function matchSectionHeading(line: string): {
  key: Exclude<JournalSectionKey, "document">;
  title: string;
  inlineBody?: string;
} | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 140) {
    return null;
  }

  for (const rule of COMPILED_SECTION_RULES) {
    const standaloneMatch = rule.standalone.exec(trimmed);
    if (standaloneMatch) {
      const cleanTitle = trimmed.replace(/\s*[:.\-–—]\s*$/, "").trim();
      return { key: rule.key, title: cleanTitle };
    }

    if (rule.inline) {
      const inlineMatch = rule.inline.exec(trimmed);
      if (inlineMatch) {
        const prefix = (inlineMatch[1] ?? "").trim();
        const heading = (inlineMatch[2] ?? "").trim();
        const body = (inlineMatch[3] ?? "").trim();
        const title = prefix ? `${prefix} ${heading}` : heading;
        return { key: rule.key, title, inlineBody: body };
      }
    }
  }

  return null;
}

interface RawSectionDraft {
  key: JournalSectionKey;
  title: string;
  pageStart: number;
  lastPage: number;
  lines: string[];
}

export function detectJournalSections(
  pagesText: string[],
  config?: Partial<JournalExtractConfig>,
): JournalSection[] {
  const resolved = journalExtractConfigSchema.parse(config ?? {});
  const cleanedPages = pagesText
    .map((raw, idx) => ({
      pageNumber: idx + 1,
      text: cleanAcademicText(raw, resolved.stripHyphenation),
    }))
    .filter((entry) => entry.text.length > 0);

  if (cleanedPages.length === 0) {
    return [];
  }

  const detected: RawSectionDraft[] = [];
  const preambleLines: string[] = [];
  let preamblePageStart = cleanedPages[0]?.pageNumber ?? 1;
  let preambleLastPage = 0;
  let active: RawSectionDraft | null = null;

  for (const page of cleanedPages) {
    const lines = page.text.split("\n");
    for (const line of lines) {
      const heading = matchSectionHeading(line);
      if (heading) {
        active = {
          key: heading.key,
          title: heading.title,
          pageStart: page.pageNumber,
          lastPage: page.pageNumber,
          lines: heading.inlineBody ? [heading.inlineBody] : [],
        };
        detected.push(active);
        continue;
      }

      if (active) {
        if (
          resolved.includePageMarkers &&
          line.trim().length > 0 &&
          page.pageNumber > active.lastPage
        ) {
          active.lines.push(`[Halaman ${page.pageNumber}]`);
          active.lastPage = page.pageNumber;
        }
        active.lines.push(line);
      } else {
        if (preambleLines.length === 0 && line.trim().length > 0) {
          preamblePageStart = page.pageNumber;
        }
        if (
          resolved.includePageMarkers &&
          line.trim().length > 0 &&
          preambleLastPage > 0 &&
          page.pageNumber > preambleLastPage
        ) {
          preambleLines.push(`[Halaman ${page.pageNumber}]`);
        }
        if (line.trim().length > 0) {
          preambleLastPage = page.pageNumber;
        }
        preambleLines.push(line);
      }
    }
  }

  if (detected.length === 0) {
    const content = cleanedPages
      .map((page) =>
        resolved.includePageMarkers
          ? `[Halaman ${page.pageNumber}]\n${page.text}`
          : page.text,
      )
      .join("\n\n")
      .trim();

    return [
      {
        id: "section-1",
        key: "document",
        title: "Isi Dokumen",
        pageStart: cleanedPages[0]?.pageNumber ?? 1,
        content,
        wordCount: countWords(content),
      },
    ];
  }

  const allDrafts: RawSectionDraft[] = [];
  const preambleContent = preambleLines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (preambleContent.length > 0) {
    allDrafts.push({
      key: "document",
      title: "Judul & Informasi Awal",
      pageStart: preamblePageStart,
      lastPage: preambleLastPage || preamblePageStart,
      lines: [preambleContent],
    });
  }

  allDrafts.push(...detected);

  return allDrafts.map((draft, index) => {
    const content = draft.lines
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    return {
      id: `section-${index + 1}`,
      key: draft.key,
      title: draft.title,
      pageStart: draft.pageStart,
      content,
      wordCount: countWords(content),
    };
  });
}

function isNumericCell(cell: string): boolean {
  return NUMERIC_CELL_RE.test(cell.trim());
}

function parseDelimitedCells(
  line: string,
  mode: Exclude<TableParseMode, "label-numeric">,
): string[] | null {
  const trimmed = line.trim();
  if (!trimmed || MARKDOWN_DIVIDER_RE.test(trimmed)) {
    return null;
  }

  if (mode === "pipe") {
    if (!trimmed.includes("|")) {
      return null;
    }
    const stripped = trimmed.replace(/^\|/, "").replace(/\|$/, "");
    const cells = stripped.split("|").map((cell) => cell.trim());
    return cells.length >= 2 && cells.some((c) => c.length > 0) ? cells : null;
  }

  if (mode === "tab") {
    if (!trimmed.includes("\t")) {
      return null;
    }
    const cells = trimmed.split(/\t+/).map((cell) => cell.trim());
    return cells.length >= 2 ? cells : null;
  }

  if (!/[ ]{2,}/.test(trimmed)) {
    return null;
  }
  const cells = trimmed.split(/[ ]{2,}/).map((cell) => cell.trim());
  return cells.length >= 2 ? cells : null;
}

interface LabelNumericMeta {
  tokens: string[];
  trailingNumericCount: number;
}

function analyzeLabelNumericLine(line: string): LabelNumericMeta | null {
  const trimmed = line.trim();
  if (
    !trimmed ||
    SKIP_ROW_PREFIX_RE.test(trimmed) ||
    MARKDOWN_DIVIDER_RE.test(trimmed)
  ) {
    return null;
  }

  const tokens = trimmed.split(/\s+/);
  if (tokens.length < 3) {
    return null;
  }

  let numericStart = tokens.length;
  while (numericStart > 0 && isNumericCell(tokens[numericStart - 1] ?? "")) {
    numericStart -= 1;
  }

  const trailingNumericCount = tokens.length - numericStart;
  if (trailingNumericCount < 2 || numericStart === 0) {
    return null;
  }

  const prefix = tokens.slice(0, numericStart).join(" ");
  if (!/\p{L}/u.test(prefix)) {
    return null;
  }

  return { tokens, trailingNumericCount };
}

function sliceLabelNumericRow(
  meta: LabelNumericMeta,
  numericCols: number,
): string[] | null {
  const labelEnd = meta.tokens.length - numericCols;
  if (
    labelEnd <= 0 ||
    numericCols < 2 ||
    numericCols > meta.trailingNumericCount
  ) {
    return null;
  }

  const labelTokens = meta.tokens.slice(0, labelEnd);
  const label = labelTokens.join(" ");
  if (
    labelTokens.length > 5 ||
    label.length > 48 ||
    /[.,;?!]$/.test(label) ||
    !/\p{L}/u.test(label)
  ) {
    return null;
  }

  return [label, ...meta.tokens.slice(labelEnd)];
}

function parseLabelNumericCells(line: string): string[] | null {
  const meta = analyzeLabelNumericLine(line);
  if (!meta) {
    return null;
  }
  return sliceLabelNumericRow(meta, meta.trailingNumericCount);
}

function parseNumericRowWithMode(
  line: string,
  mode: TableParseMode,
): string[] | null {
  const trimmed = line.trim();
  if (!trimmed || SKIP_ROW_PREFIX_RE.test(trimmed)) {
    return null;
  }

  const cells =
    mode === "label-numeric"
      ? parseLabelNumericCells(trimmed)
      : parseDelimitedCells(trimmed, mode);

  if (!cells || cells.length < 2) {
    return null;
  }

  const numericCount = cells.filter(isNumericCell).length;
  const minNumeric = mode === "label-numeric" ? 2 : 1;
  if (numericCount < minNumeric) {
    return null;
  }

  return cells;
}

function detectFirstRow(
  line: string,
): { mode: TableParseMode; cells: string[] } | null {
  const modes: readonly TableParseMode[] = [
    "pipe",
    "tab",
    "multispace",
    "label-numeric",
  ];

  for (const mode of modes) {
    const cells = parseNumericRowWithMode(line, mode);
    if (cells) {
      return { mode, cells };
    }
  }

  return null;
}

function parseHeaderLine(
  line: string,
  mode: TableParseMode,
  colCount: number,
): string[] | null {
  const trimmed = line.trim();
  if (
    !trimmed ||
    trimmed.length > 140 ||
    TABLE_CAPTION_RE.test(trimmed) ||
    MARKDOWN_DIVIDER_RE.test(trimmed) ||
    /[.?!]$/.test(trimmed)
  ) {
    return null;
  }

  let cells: string[] | null;
  if (mode === "label-numeric") {
    cells =
      parseDelimitedCells(trimmed, "tab") ??
      parseDelimitedCells(trimmed, "multispace");
    if (!cells) {
      const tokens = trimmed.split(/\s+/);
      if (tokens.length === colCount && tokens.every((t) => t.length <= 28)) {
        cells = tokens;
      }
    }
  } else {
    cells = parseDelimitedCells(trimmed, mode);
  }

  if (!cells || cells.length !== colCount) {
    return null;
  }

  const numericCount = cells.filter(isNumericCell).length;
  if (numericCount >= Math.ceil(cells.length / 2)) {
    return null;
  }

  return cells;
}

function normalizeRowWidth(row: string[], width: number): string[] {
  if (row.length === width) {
    return row;
  }
  if (row.length > width) {
    return row.slice(0, width);
  }
  return [...row, ...Array.from({ length: width - row.length }, () => "")];
}

export function extractNumericTablesFromText(
  pagesText: string[],
): ExtractedJournalTable[] {
  const tables: ExtractedJournalTable[] = [];

  pagesText.forEach((rawPage, pageIndex) => {
    const pageNumber = pageIndex + 1;
    const lines = rawPage
      .replace(/\r\n?/g, "\n")
      .replace(/\u00A0/g, " ")
      .split("\n");

    let cursor = 0;
    while (cursor < lines.length) {
      const firstMatch = detectFirstRow(lines[cursor] ?? "");
      if (!firstMatch) {
        cursor += 1;
        continue;
      }

      const { mode } = firstMatch;
      const startIndex = cursor;
      let colCount = firstMatch.cells.length;
      let rows: string[][] = [firstMatch.cells];

      if (mode === "label-numeric") {
        const metas: LabelNumericMeta[] = [];
        while (cursor < lines.length) {
          const meta = analyzeLabelNumericLine(lines[cursor] ?? "");
          if (!meta) {
            break;
          }
          metas.push(meta);
          cursor += 1;
        }

        if (metas.length < 2) {
          continue;
        }

        const minNumericCols = Math.min(
          ...metas.map((meta) => meta.trailingNumericCount),
        );
        let numericCols = minNumericCols;

        if (startIndex - 1 >= 0) {
          const headerCandidate = lines[startIndex - 1] ?? "";
          for (
            let tryNumeric = minNumericCols;
            tryNumeric >= 2;
            tryNumeric -= 1
          ) {
            if (parseHeaderLine(headerCandidate, mode, tryNumeric + 1)) {
              numericCols = tryNumeric;
              break;
            }
          }
        }

        const aligned = metas
          .map((meta) => sliceLabelNumericRow(meta, numericCols))
          .filter((row): row is string[] => row !== null);

        if (aligned.length < 2) {
          continue;
        }

        rows = aligned;
        colCount = numericCols + 1;
      } else {
        cursor += 1;
        while (cursor < lines.length) {
          const candidate = lines[cursor] ?? "";
          if (mode === "pipe" && MARKDOWN_DIVIDER_RE.test(candidate.trim())) {
            cursor += 1;
            continue;
          }
          const parsed = parseNumericRowWithMode(candidate, mode);
          if (!parsed) {
            break;
          }
          if (Math.abs(parsed.length - colCount) > 1) {
            break;
          }
          rows.push(parsed);
          cursor += 1;
        }
      }

      let headerIndex = startIndex - 1;
      if (
        headerIndex >= 0 &&
        mode === "pipe" &&
        MARKDOWN_DIVIDER_RE.test((lines[headerIndex] ?? "").trim())
      ) {
        headerIndex -= 1;
      }

      const detectedHeaders =
        headerIndex >= 0
          ? parseHeaderLine(lines[headerIndex] ?? "", mode, colCount)
          : null;

      const minRows = mode === "pipe" && detectedHeaders ? 1 : 2;
      if (rows.length < minRows) {
        continue;
      }

      let caption: string | null = null;
      const captionStart = detectedHeaders ? headerIndex - 1 : startIndex - 1;
      for (
        let lookback = captionStart;
        lookback >= Math.max(0, captionStart - 2);
        lookback -= 1
      ) {
        const candidate = (lines[lookback] ?? "").trim();
        if (!candidate) {
          continue;
        }
        if (TABLE_CAPTION_RE.test(candidate)) {
          caption = candidate;
        }
        break;
      }

      const tableIndex = tables.length + 1;
      const headers =
        detectedHeaders ??
        Array.from({ length: colCount }, (_, idx) =>
          idx === 0 ? "Label" : `Kolom ${idx + 1}`,
        );

      tables.push({
        id: `table-${tableIndex}`,
        title: caption ?? `Tabel ${tableIndex} (Hal. ${pageNumber})`,
        page: pageNumber,
        headers,
        rows: rows.map((row) => normalizeRowWidth(row, headers.length)),
      });
    }
  });

  return tables;
}

function escapeYamlString(value: string): string {
  const singleLine = value.replace(/\r?\n/g, " ").trim();
  return `"${singleLine.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function escapeMarkdownCell(cell: string): string {
  return cell.replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();
}

function formatMarkdownTable(table: ExtractedJournalTable): string {
  const headerRow = `| ${table.headers.map(escapeMarkdownCell).join(" | ")} |`;
  const dividerRow = `| ${table.headers.map(() => "---").join(" | ")} |`;
  const dataRows = table.rows.map(
    (row) => `| ${row.map(escapeMarkdownCell).join(" | ")} |`,
  );

  return [headerRow, dividerRow, ...dataRows].join("\n");
}

export function buildJournalMarkdown(
  docName: string,
  sections: JournalSection[],
  tables: ExtractedJournalTable[],
  config: JournalExtractConfig,
): string {
  const resolved = journalExtractConfigSchema.parse(config);
  const cleanTitle = docName.replace(/\.pdf$/i, "").trim() || "Dokumen Jurnal";
  const totalWords = sections.reduce((sum, sec) => sum + sec.wordCount, 0);

  const blocks: string[] = [];

  if (resolved.includeFrontmatter) {
    blocks.push(
      [
        "---",
        `title: ${escapeYamlString(cleanTitle)}`,
        `source_file: ${escapeYamlString(docName)}`,
        `sections: ${sections.length}`,
        `total_words: ${totalWords}`,
        "---",
      ].join("\n"),
    );
  }

  blocks.push(`# ${cleanTitle}`);

  for (const section of sections) {
    const parts: string[] = [`## ${section.title}`];
    if (resolved.includePageMarkers) {
      parts.push(`> Halaman mulai: ${section.pageStart}`);
    }
    if (section.content.trim().length > 0) {
      parts.push(section.content.trim());
    }
    blocks.push(parts.join("\n\n"));
  }

  if (resolved.includeTablesInMarkdown && tables.length > 0) {
    const tableBlocks = tables.map((table) =>
      [
        `### ${table.title}`,
        `> Sumber: Halaman ${table.page}`,
        formatMarkdownTable(table),
      ].join("\n\n"),
    );
    blocks.push(["## Tabel Terdeteksi", ...tableBlocks].join("\n\n"));
  }

  return `${blocks.join("\n\n")}\n`;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function buildJournalTableCsv(table: ExtractedJournalTable): string {
  const allRows = [table.headers, ...table.rows];
  const lines = allRows.map((row) => row.map(escapeCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}
