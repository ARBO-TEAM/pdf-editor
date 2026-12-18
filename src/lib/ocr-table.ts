function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function cleanCellText(raw: string): string {
  const withoutTags = raw.replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(withoutTags).replace(/\s+/g, " ").trim();
}

function escapeCsvCell(cell: string): string {
  if (/[",\r\n]/.test(cell)) {
    return `"${cell.replace(/"/g, '""')}"`;
  }
  return cell;
}

function rowsToCsv(rows: string[][]): string {
  return rows.map((row) => row.map(escapeCsvCell).join(",")).join("\n");
}

function parseHtmlTables(input: string): string[][] {
  const tables: string[][] = [];
  const tableRegex = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let tableMatch = tableRegex.exec(input);

  while (tableMatch !== null) {
    const tableBody = tableMatch[1] ?? "";
    const rows: string[][] = [];
    const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rowMatch = rowRegex.exec(tableBody);

    while (rowMatch !== null) {
      const rowContent = rowMatch[1] ?? "";
      const cells: string[] = [];
      const cellRegex = /<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi;
      let cellMatch = cellRegex.exec(rowContent);

      while (cellMatch !== null) {
        cells.push(cleanCellText(cellMatch[1] ?? ""));
        cellMatch = cellRegex.exec(rowContent);
      }

      if (cells.length > 0) {
        rows.push(cells);
      }
      rowMatch = rowRegex.exec(tableBody);
    }

    if (rows.length > 0) {
      tables.push(rows.map((r) => r.map(escapeCsvCell).join(",")));
    }
    tableMatch = tableRegex.exec(input);
  }

  return tables;
}

function isMarkdownSeparatorRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
}

function parseMarkdownPipeTables(input: string): string[] {
  const lines = input.split(/\r?\n/);
  const tables: string[] = [];
  let currentRows: string[][] = [];

  const flush = () => {
    if (currentRows.length >= 2) {
      const dataRows = currentRows.filter(
        (row) => !isMarkdownSeparatorRow(row),
      );
      if (dataRows.length > 0) {
        tables.push(rowsToCsv(dataRows));
      }
    }
    currentRows = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (
      trimmed.startsWith("|") &&
      trimmed.endsWith("|") &&
      trimmed.length >= 3
    ) {
      const inner = trimmed.slice(1, -1);
      const cells = inner.split("|").map((c) => c.trim());
      currentRows.push(cells);
    } else {
      flush();
    }
  }
  flush();

  return tables;
}

export function extractTablesToCsv(content: string): string {
  if (!content.trim()) return "";

  const htmlTables = parseHtmlTables(content).map((rows) => rows.join("\n"));
  if (htmlTables.length > 0) {
    return htmlTables.join("\n\n");
  }

  const mdTables = parseMarkdownPipeTables(content);
  return mdTables.join("\n\n");
}
