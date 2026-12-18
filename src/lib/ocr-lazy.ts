import type { OcrWorkerMessage, OcrWorkerRequest } from "./ocr-worker";

export async function runOcrOnImages(
  images: Array<{ page: number; bytes: Uint8Array }>,
  languages: Array<"eng" | "ind">,
  onProgress: (info: {
    stage: string;
    progress: number;
    page?: number;
  }) => void,
): Promise<{
  fullText: string;
  fullMarkdown: string;
  pages: Array<{ page: number; text: string; markdown: string }>;
}> {
  if (images.length === 0) {
    return { fullText: "", fullMarkdown: "", pages: [] };
  }

  onProgress({ stage: "loading-ocr", progress: 0 });

  const pages = await new Promise<
    Array<{ page: number; text: string; markdown: string }>
  >((resolve, reject) => {
    const worker = new Worker(new URL("./ocr-worker.ts", import.meta.url), {
      type: "module",
    });

    const buffers: Array<{ page: number; buffer: ArrayBuffer }> = [];
    const transfers: Transferable[] = [];
    for (const item of images) {
      const buffer = item.bytes.slice().buffer;
      buffers.push({ page: item.page, buffer });
      transfers.push(buffer);
    }

    worker.onmessage = (event: MessageEvent<OcrWorkerMessage>) => {
      const msg = event.data;
      if (msg.type === "progress") {
        onProgress({
          stage: msg.stage,
          progress: Math.min(1, Math.max(0, msg.progress)),
          page: msg.page,
        });
      } else if (msg.type === "done") {
        worker.terminate();
        resolve(msg.pages);
      } else if (msg.type === "error") {
        worker.terminate();
        reject(new Error(msg.message));
      }
    };

    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(err.message || "Worker Indra OCR gagal dijalankan."));
    };

    const request: OcrWorkerRequest = {
      images: buffers,
      useLm: languages.includes("eng"),
    };
    worker.postMessage(request, transfers);
  });

  const fullText = pages
    .map((p) => p.text)
    .filter((text) => text.length > 0)
    .join("\n\n");

  const fullMarkdown = pages
    .map((p) => p.markdown)
    .filter((md) => md.length > 0)
    .join("\n\n---\n\n");

  return { fullText, fullMarkdown, pages };
}
