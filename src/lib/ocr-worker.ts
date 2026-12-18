import { IndraOcrService } from "ppu-indra-ocr/web";

export interface OcrWorkerRequest {
  images: Array<{ page: number; buffer: ArrayBuffer }>;
  useLm: boolean;
}

export type OcrWorkerMessage =
  | { type: "progress"; stage: string; progress: number; page?: number }
  | {
      type: "done";
      pages: Array<{ page: number; text: string; markdown: string }>;
    }
  | { type: "error"; message: string };

self.onmessage = async (event: MessageEvent<OcrWorkerRequest>) => {
  const { images, useLm } = event.data;
  const service = new IndraOcrService({
    engine: "canvas-native",
    lm: useLm,
    math: false,
  });

  try {
    self.postMessage({
      type: "progress",
      stage: "loading-ocr",
      progress: 0.05,
    } satisfies OcrWorkerMessage);

    await service.initialize();

    self.postMessage({
      type: "progress",
      stage: "initializing",
      progress: 0.15,
    } satisfies OcrWorkerMessage);

    const pages: Array<{ page: number; text: string; markdown: string }> = [];
    const total = images.length;

    for (let i = 0; i < total; i++) {
      const item = images[i];
      if (!item) continue;

      self.postMessage({
        type: "progress",
        stage: "recognizing",
        progress: 0.15 + (i / total) * 0.85,
        page: item.page,
      } satisfies OcrWorkerMessage);

      const pageResult = await service.convert(item.buffer);
      pages.push({
        page: item.page,
        text: pageResult.text.trim(),
        markdown: (pageResult.markdown ?? pageResult.text).trim(),
      });

      self.postMessage({
        type: "progress",
        stage: "recognized",
        progress: 0.15 + ((i + 1) / total) * 0.85,
        page: item.page,
      } satisfies OcrWorkerMessage);
    }

    self.postMessage({ type: "done", pages } satisfies OcrWorkerMessage);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Gagal menjalankan Indra OCR.";
    self.postMessage({ type: "error", message } satisfies OcrWorkerMessage);
  } finally {
    await service.destroy().catch(() => undefined);
  }
};
