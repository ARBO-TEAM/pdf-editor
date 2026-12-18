import {
  type PDFDict,
  type PDFDocument,
  PDFHexString,
  PDFName,
  PDFNull,
  type PDFRef,
} from "pdf-lib";

export interface PdfOutlineEntry {
  title: string;
  pageIndex: number;
}

/**
 * Attach a top-level `/Outlines` bookmark tree on `pdfDoc.catalog` and set
 * `/PageMode /UseOutlines` so viewers open the bookmark panel automatically.
 */
export function applyPdfOutlines(
  pdfDoc: PDFDocument,
  entries: ReadonlyArray<PdfOutlineEntry>,
): void {
  const pages = pdfDoc.getPages();
  if (pages.length === 0 || entries.length === 0) {
    return;
  }

  const validEntries: Array<{ title: string; pageIndex: number }> = [];
  for (const entry of entries) {
    const title = entry.title.trim();
    if (
      title &&
      Number.isInteger(entry.pageIndex) &&
      entry.pageIndex >= 0 &&
      entry.pageIndex < pages.length
    ) {
      validEntries.push({ title, pageIndex: entry.pageIndex });
    }
  }

  if (validEntries.length === 0) {
    return;
  }

  const itemDicts: PDFDict[] = [];
  const itemRefs: PDFRef[] = [];

  for (const entry of validEntries) {
    const page = pages[entry.pageIndex];
    if (!page) continue;
    const { height } = page.getSize();
    const itemDict = pdfDoc.context.obj({
      Title: PDFHexString.fromText(entry.title),
      Dest: [page.ref, PDFName.of("XYZ"), PDFNull, height, PDFNull],
    });
    itemDicts.push(itemDict);
    itemRefs.push(pdfDoc.context.register(itemDict));
  }

  if (itemRefs.length === 0) {
    return;
  }

  for (let i = 0; i < itemDicts.length; i++) {
    const itemDict = itemDicts[i];
    if (!itemDict) continue;
    const prevRef = itemRefs[i - 1];
    const nextRef = itemRefs[i + 1];
    if (prevRef) {
      itemDict.set(PDFName.of("Prev"), prevRef);
    }
    if (nextRef) {
      itemDict.set(PDFName.of("Next"), nextRef);
    }
  }

  const firstRef = itemRefs[0];
  const lastRef = itemRefs[itemRefs.length - 1];
  if (!firstRef || !lastRef) {
    return;
  }

  const rootDict = pdfDoc.context.obj({
    Type: PDFName.of("Outlines"),
    First: firstRef,
    Last: lastRef,
    Count: itemRefs.length,
  });
  const rootRef = pdfDoc.context.register(rootDict);

  for (const itemDict of itemDicts) {
    itemDict.set(PDFName.of("Parent"), rootRef);
  }

  pdfDoc.catalog.set(PDFName.of("Outlines"), rootRef);
  pdfDoc.catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines"));
}
