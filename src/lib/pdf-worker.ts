import * as pdfjsLib from "pdfjs-dist";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

export interface ExtractedImage {
  id: string;
  page: number;
  width: number;
  height: number;
  dataUrl: string;
  bytes: Uint8Array;
}

interface PdfImageObject {
  width: number;
  height: number;
  kind?: number;
  data?: Uint8Array | Uint8ClampedArray;
  bitmap?: ImageBitmap;
}

export async function loadPdfDocument(
  buffer: ArrayBuffer,
): Promise<pdfjsLib.PDFDocumentProxy> {
  // Clone bytes because PDF.js transfers the underlying buffer to its worker.
  const copy = new Uint8Array(buffer.slice(0));
  const loadingTask = pdfjsLib.getDocument({ data: copy });
  return loadingTask.promise;
}

export async function renderPageToCanvas(
  doc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale = 1,
): Promise<{ width: number; height: number }> {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));

  await page.render({ canvas, viewport }).promise;
  return { width: canvas.width, height: canvas.height };
}

async function canvasToPngBytes(
  canvas: HTMLCanvasElement,
): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) {
        resolve(result);
      } else {
        reject(new Error("Failed to encode canvas to PNG"));
      }
    }, "image/png");
  });
  return new Uint8Array(await blob.arrayBuffer());
}

export async function renderPageToPngBytes(
  doc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  scale = 1.5,
): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  await renderPageToCanvas(doc, pageNumber, canvas, scale);
  return canvasToPngBytes(canvas);
}

export async function extractPageText(
  doc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
): Promise<string> {
  const page = await doc.getPage(pageNumber);
  const content = await page.getTextContent();
  const chunks: string[] = [];

  for (const item of content.items) {
    if ("str" in item) {
      chunks.push(item.hasEOL ? `${item.str}\n` : `${item.str} `);
    }
  }

  return chunks.join("").trim();
}

function getPageObject<T>(
  objs: pdfjsLib.PDFPageProxy["objs"],
  name: string,
): Promise<T> {
  return new Promise<T>((resolve) => {
    objs.get(name, (value: unknown) => {
      resolve(value as T);
    });
  });
}

async function pdfImageToPng(img: PdfImageObject): Promise<{
  width: number;
  height: number;
  dataUrl: string;
  bytes: Uint8Array;
} | null> {
  const { width, height } = img;
  if (!width || !height) return null;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  if (img.bitmap) {
    ctx.drawImage(img.bitmap, 0, 0, width, height);
  } else if (img.data) {
    const rgba = new Uint8ClampedArray(width * height * 4);
    const pixelCount = width * height;
    const src = img.data;

    if (img.kind === pdfjsLib.ImageKind.GRAYSCALE_1BPP) {
      for (let i = 0; i < pixelCount; i++) {
        const byte = src[i >> 3] ?? 0;
        const bit = (byte >> (7 - (i & 7))) & 1;
        const v = bit ? 255 : 0;
        const o = i * 4;
        rgba[o] = v;
        rgba[o + 1] = v;
        rgba[o + 2] = v;
        rgba[o + 3] = 255;
      }
    } else if (
      img.kind === pdfjsLib.ImageKind.RGB_24BPP ||
      src.length === pixelCount * 3
    ) {
      for (let i = 0; i < pixelCount; i++) {
        const s = i * 3;
        const o = i * 4;
        rgba[o] = src[s] ?? 0;
        rgba[o + 1] = src[s + 1] ?? 0;
        rgba[o + 2] = src[s + 2] ?? 0;
        rgba[o + 3] = 255;
      }
    } else if (src.length === pixelCount * 4) {
      rgba.set(src);
    } else if (src.length === pixelCount) {
      for (let i = 0; i < pixelCount; i++) {
        const v = src[i] ?? 0;
        const o = i * 4;
        rgba[o] = v;
        rgba[o + 1] = v;
        rgba[o + 2] = v;
        rgba[o + 3] = 255;
      }
    } else {
      return null;
    }

    ctx.putImageData(new ImageData(rgba, width, height), 0, 0);
  } else {
    return null;
  }

  const dataUrl = canvas.toDataURL("image/png");
  const bytes = await canvasToPngBytes(canvas);
  return { width, height, dataUrl, bytes };
}

export async function extractEmbeddedImages(
  buffer: ArrayBuffer,
): Promise<ExtractedImage[]> {
  const doc = await loadPdfDocument(buffer);
  const results: ExtractedImage[] = [];

  try {
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum);
      const opList = await page.getOperatorList();
      const seenNames = new Set<string>();
      let inlineIdx = 0;

      for (let i = 0; i < opList.fnArray.length; i++) {
        const fn = opList.fnArray[i];
        const args = opList.argsArray[i];
        if (fn === undefined || args === undefined) continue;

        if (
          fn === pdfjsLib.OPS.paintImageXObject ||
          fn === pdfjsLib.OPS.paintImageXObjectRepeat
        ) {
          const objName = args[0];
          if (typeof objName !== "string" || seenNames.has(objName)) continue;
          seenNames.add(objName);

          const imgObj = await getPageObject<PdfImageObject | null>(
            page.objs,
            objName,
          );
          if (!imgObj) continue;

          const encoded = await pdfImageToPng(imgObj);
          if (encoded) {
            results.push({
              id: `p${pageNum}-${objName}`,
              page: pageNum,
              ...encoded,
            });
          }
        } else if (
          fn === pdfjsLib.OPS.paintInlineImageXObject ||
          fn === pdfjsLib.OPS.paintInlineImageXObjectGroup
        ) {
          const imgObj = args[0] as PdfImageObject | undefined;
          if (!imgObj) continue;

          const encoded = await pdfImageToPng(imgObj);
          if (encoded) {
            inlineIdx += 1;
            results.push({
              id: `p${pageNum}-inline-${inlineIdx}`,
              page: pageNum,
              ...encoded,
            });
          }
        }
      }
    }
  } finally {
    await doc.cleanup();
  }

  return results;
}

export interface NormalizedTextItem {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export async function extractPageTextItems(
  doc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
): Promise<NormalizedTextItem[]> {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const items: NormalizedTextItem[] = [];

  for (const raw of content.items) {
    if (!("str" in raw)) continue;
    const str = raw.str;
    if (!str.trim()) continue;

    const tx = pdfjsLib.Util.transform(viewport.transform, raw.transform);
    const left = tx[4] ?? 0;
    const baselineY = tx[5] ?? 0;
    const fontHeight = Math.max(
      8,
      Math.hypot(tx[2] ?? 0, tx[3] ?? 0) || raw.height || 12,
    );
    const itemWidth = Math.max(4, raw.width * viewport.scale);

    const x = clamp01(left / viewport.width);
    const y = clamp01((baselineY - fontHeight * 0.88) / viewport.height);
    const w = Math.min(1 - x, clamp01(itemWidth / viewport.width));
    const h = Math.min(1 - y, clamp01((fontHeight * 1.25) / viewport.height));

    if (w > 0 && h > 0) {
      items.push({ str, x, y, w, h });
    }
  }

  return items;
}
