export type PiiMatch = {
  value: string;
  label: string;
  score: number;
};

type Span = {
  start: number;
  end: number;
};

const URL_PATTERN = /\bhttps?:\/\/[^\s<>"'`\])]+/gi;
const EMAIL_PATTERN = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi;
const NIK_PATTERN = /\b\d{16}\b/g;
const PHONE_PATTERN =
  /(?<![\w.])(?:\+\d{1,3}[\s.-]?(?:\(\d{1,4}\)[\s.-]?)?(?:\d[\s.-]?){5,14}|\(\d{2,4}\)[\s.-]?(?:\d[\s.-]?){5,13}|08[\s-]?(?:\d[\s-]?){5,13}|0[1-9]\d{1,2}[\s-](?:\d[\s-]?){5,12}|628[\s-]?(?:\d[\s-]?){5,12})\d(?![\w]|\.\d)/g;
const BARE_US_PHONE_PATTERN =
  /(?<![\w.-])\d{3}[- ]\d{3}[- ]\d{4}(?![\w-]|\.\d)/g;
const CREDIT_CARD_PATTERN = /(?<![\d+.-])\d(?:[ -]?\d){12,18}(?![\d-]|\.\d)/g;
const IPV4_PATTERN =
  /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g;

function overlapsAny(span: Span, occupied: readonly Span[]): boolean {
  for (const existing of occupied) {
    if (span.start < existing.end && span.end > existing.start) {
      return true;
    }
  }
  return false;
}

function stripTrailingPunctuation(raw: string): string {
  return raw.replace(/[.,;:!?]+$/, "");
}

export function detectPiiRegex(text: string): PiiMatch[] {
  if (!text) return [];

  const seen = new Set<string>();
  const occupied: Span[] = [];
  const matches: PiiMatch[] = [];

  const addMatch = (
    raw: string,
    label: string,
    start: number,
    end: number,
    score = 1,
  ) => {
    const value = raw.trim();
    if (!value) return;
    const key = value.toLowerCase();
    occupied.push({ start, end });
    if (seen.has(key)) return;
    seen.add(key);
    matches.push({ value, label, score });
  };

  for (const m of text.matchAll(URL_PATTERN)) {
    const cleaned = stripTrailingPunctuation(m[0]);
    const start = m.index ?? 0;
    addMatch(cleaned, "URL", start, start + cleaned.length);
  }

  for (const m of text.matchAll(EMAIL_PATTERN)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (overlapsAny({ start, end }, occupied)) continue;
    addMatch(m[0], "EMAIL_ADDRESS", start, end);
  }

  for (const m of text.matchAll(NIK_PATTERN)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (overlapsAny({ start, end }, occupied)) continue;
    addMatch(m[0], "ID_NIK", start, end);
  }

  for (const m of text.matchAll(PHONE_PATTERN)) {
    const raw = m[0];
    const digits = raw.replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 15) continue;
    const start = m.index ?? 0;
    const end = start + raw.length;
    if (overlapsAny({ start, end }, occupied)) continue;
    addMatch(raw, "PHONE_NUMBER", start, end);
  }

  for (const m of text.matchAll(BARE_US_PHONE_PATTERN)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (overlapsAny({ start, end }, occupied)) continue;
    addMatch(m[0], "PHONE_NUMBER", start, end);
  }

  for (const m of text.matchAll(CREDIT_CARD_PATTERN)) {
    const raw = m[0];
    if (!/[ -]/.test(raw)) continue;
    const digits = raw.replace(/\D/g, "");
    if (digits.length < 13 || digits.length > 19) continue;
    const start = m.index ?? 0;
    const end = start + raw.length;
    if (overlapsAny({ start, end }, occupied)) continue;
    addMatch(raw, "CREDIT_CARD", start, end);
  }

  for (const m of text.matchAll(IPV4_PATTERN)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (overlapsAny({ start, end }, occupied)) continue;
    addMatch(m[0], "IP_ADDRESS", start, end);
  }

  return matches;
}

export function cosineSimilarity(
  a: readonly number[],
  b: readonly number[],
): number {
  if (a.length === 0 || a.length !== b.length) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }

  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function buildSnippet(text: string, maxLength = 200): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 3).trimEnd()}...`;
}

export function rankPagesBySimilarity(
  queryEmbedding: readonly number[],
  pageEmbeddings: ReadonlyArray<{
    page: number;
    text: string;
    embedding: readonly number[];
  }>,
  topK?: number,
): Array<{ page: number; score: number; snippet: string }> {
  const ranked = pageEmbeddings
    .map((entry) => ({
      page: entry.page,
      score: cosineSimilarity(queryEmbedding, entry.embedding),
      snippet: buildSnippet(entry.text),
    }))
    .sort((a, b) => b.score - a.score || a.page - b.page);

  if (topK === undefined) return ranked;
  return ranked.slice(0, Math.max(0, topK));
}

export type TextBoxItem = {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
};

export type MatchedTextBox = {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  value: string;
};

function groupIntoLines(items: readonly TextBoxItem[]): TextBoxItem[][] {
  const lines: Array<{ y: number; h: number; items: TextBoxItem[] }> = [];

  for (const item of items) {
    if (item.str.length === 0) continue;

    let targetLine: (typeof lines)[number] | undefined;
    for (const line of lines) {
      const tolerance = Math.max(line.h, item.h, 4) * 0.6;
      if (Math.abs(item.y - line.y) <= tolerance) {
        targetLine = line;
        break;
      }
    }

    if (targetLine) {
      targetLine.items.push(item);
    } else {
      lines.push({ y: item.y, h: item.h, items: [item] });
    }
  }

  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
  }

  return lines.map((line) => line.items);
}

function mergeContiguousBoxes(
  boxes: readonly TextBoxItem[],
): { x: number; y: number; w: number; h: number } | null {
  const first = boxes[0];
  if (!first) return null;

  let minX = first.x;
  let minY = first.y;
  let maxX = first.x + first.w;
  let maxY = first.y + first.h;

  for (let i = 1; i < boxes.length; i++) {
    const box = boxes[i];
    if (!box) continue;
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.w);
    maxY = Math.max(maxY, box.y + box.h);
  }

  return {
    x: minX,
    y: minY,
    w: Math.max(0, maxX - minX),
    h: Math.max(0, maxY - minY),
  };
}

function buildWindowText(
  line: readonly TextBoxItem[],
  start: number,
  end: number,
  insertGapSpaces: boolean,
): {
  text: string;
  firstEnd: number;
  lastStart: number;
} {
  let text = "";
  let firstEnd = 0;
  let lastStart = 0;

  for (let i = start; i <= end; i++) {
    const curr = line[i];
    if (!curr) continue;

    if (i > start && insertGapSpaces) {
      const prev = line[i - 1];
      if (prev && !/\s$/.test(text) && !/^\s/.test(curr.str)) {
        const gap = curr.x - (prev.x + prev.w);
        const spaceThreshold = Math.max(prev.h, curr.h, 4) * 0.15;
        if (gap > spaceThreshold) {
          text += " ";
        }
      }
    }

    const itemStart = text.length;
    text += curr.str;
    if (i === start) {
      firstEnd = text.length;
    }
    if (i === end) {
      lastStart = itemStart;
    }
  }

  return { text, firstEnd, lastStart };
}

function windowMatchesNeedle(
  line: readonly TextBoxItem[],
  start: number,
  end: number,
  needle: string,
): boolean {
  for (const insertGapSpaces of [true, false]) {
    const { text, firstEnd, lastStart } = buildWindowText(
      line,
      start,
      end,
      insertGapSpaces,
    );
    const matchIdx = text.toLowerCase().indexOf(needle);
    if (matchIdx === -1) continue;
    const matchEnd = matchIdx + needle.length;
    if (matchIdx < firstEnd && matchEnd > lastStart) {
      return true;
    }
  }
  return false;
}

export function findTextBoxesForTerms(
  items: ReadonlyArray<TextBoxItem>,
  terms: ReadonlyArray<{ value: string; label: string }>,
): MatchedTextBox[] {
  if (items.length === 0 || terms.length === 0) return [];

  const lines = groupIntoLines(items);
  const results: MatchedTextBox[] = [];
  const seen = new Set<string>();

  for (const term of terms) {
    const needle = term.value.trim().toLowerCase();
    if (!needle) continue;

    for (const line of lines) {
      let start = 0;
      while (start < line.length) {
        const startItem = line[start];
        if (!startItem || startItem.str.trim().length === 0) {
          start++;
          continue;
        }

        const maxEnd = Math.min(line.length - 1, start + 24);
        let matchedEnd = -1;

        for (let end = start; end <= maxEnd; end++) {
          const endItem = line[end];
          if (!endItem) continue;
          if (end > start && endItem.str.trim().length === 0) continue;

          if (windowMatchesNeedle(line, start, end, needle)) {
            matchedEnd = end;
            break;
          }
        }

        if (matchedEnd !== -1) {
          const slice = line
            .slice(start, matchedEnd + 1)
            .filter((box) => box.str.trim().length > 0);
          const merged = mergeContiguousBoxes(slice);
          if (merged) {
            const key = `${term.label}|${term.value}|${merged.x.toFixed(2)}|${merged.y.toFixed(2)}|${merged.w.toFixed(2)}|${merged.h.toFixed(2)}`;
            if (!seen.has(key)) {
              seen.add(key);
              results.push({
                ...merged,
                label: term.label,
                value: term.value,
              });
            }
          }
          start = matchedEnd + 1;
        } else {
          start++;
        }
      }
    }
  }

  return results;
}
