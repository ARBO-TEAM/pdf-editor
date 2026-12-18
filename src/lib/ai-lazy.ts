import type { AiWorkerRequest, AiWorkerResponse } from "./ai-worker";
import { rankPagesBySimilarity, type PiiMatch } from "./pii-detect";

type WorkerResultFor<T extends AiWorkerRequest["task"]> = Extract<
  AiWorkerResponse,
  { type: "result"; task: T }
>;

type PendingRequest = {
  resolve: (msg: Extract<AiWorkerResponse, { type: "result" }>) => void;
  reject: (err: Error) => void;
  onProgress?: (progress: number, status: string) => void;
};

let workerInstance: Worker | null = null;
const pendingRequests = new Map<string, PendingRequest>();

function rejectAllPending(message: string): void {
  for (const [, pending] of pendingRequests) {
    pending.reject(new Error(message));
  }
  pendingRequests.clear();
}

function getOrCreateWorker(): Worker {
  if (workerInstance) return workerInstance;

  const worker = new Worker(new URL("./ai-worker.ts", import.meta.url), {
    type: "module",
  });

  worker.onmessage = (event: MessageEvent<AiWorkerResponse>) => {
    const msg = event.data;
    const pending = pendingRequests.get(msg.id);
    if (!pending) return;

    if (msg.type === "progress") {
      pending.onProgress?.(msg.progress, msg.status);
      return;
    }

    pendingRequests.delete(msg.id);
    if (msg.type === "error") {
      pending.reject(new Error(msg.message));
      return;
    }

    pending.resolve(msg);
  };

  worker.onerror = (err) => {
    const message = err.message || "AI worker crashed";
    worker.terminate();
    if (workerInstance === worker) {
      workerInstance = null;
    }
    rejectAllPending(message);
  };

  workerInstance = worker;
  return worker;
}

export function terminateAiWorker(): void {
  if (workerInstance) {
    workerInstance.terminate();
    workerInstance = null;
  }
  rejectAllPending("AI worker terminated");
}

function runWorkerTask<T extends AiWorkerRequest["task"]>(
  buildRequest: (id: string) => {
    request: Extract<AiWorkerRequest, { task: T }>;
    transfers?: Transferable[];
  },
  onProgress?: (p: number, status: string) => void,
): Promise<WorkerResultFor<T>> {
  const id = crypto.randomUUID();
  const worker = getOrCreateWorker();
  const { request, transfers } = buildRequest(id);

  return new Promise<WorkerResultFor<T>>((resolve, reject) => {
    pendingRequests.set(id, {
      resolve: (msg) => resolve(msg as WorkerResultFor<T>),
      reject,
      onProgress,
    });

    if (transfers && transfers.length > 0) {
      worker.postMessage(request, transfers);
    } else {
      worker.postMessage(request);
    }
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Failed to encode blob as data URL"));
      }
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error("FileReader failed"));
    };
    reader.readAsDataURL(blob);
  });
}

export async function removePaperBackgroundCanvas(
  imageDataUrlOrBlob: Blob,
  threshold = 200,
): Promise<string> {
  const bitmap = await createImageBitmap(imageDataUrlOrBlob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D Canvas context unavailable");
    }

    ctx.drawImage(bitmap, 0, 0);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imageData.data;
    const featherBand = Math.min(25, Math.max(1, threshold));
    const lowerBound = threshold - featherBand;

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3] ?? 0;
      if (a === 0) continue;

      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      if (sat >= 0.25) continue;

      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum > threshold) {
        data[i + 3] = 0;
      } else if (lum > lowerBound) {
        const opacity = (threshold - lum) / featherBand;
        data[i + 3] = Math.round(a * opacity);
      }
    }

    ctx.putImageData(imageData, 0, 0);
    return canvas.toDataURL("image/png");
  } finally {
    bitmap.close();
  }
}

export async function removeBackgroundAi(
  file: Blob,
  onProgress?: (p: number, status: string) => void,
): Promise<string> {
  const imageBuffer = await file.arrayBuffer();
  const mimeType = file.type || "image/png";

  const result = await runWorkerTask(
    (id) => ({
      request: { id, task: "remove-bg", imageBuffer, mimeType },
      transfers: [imageBuffer],
    }),
    onProgress,
  );

  return blobToDataUrl(new Blob([result.pngBuffer], { type: "image/png" }));
}

export async function detectPiiAi(
  text: string,
  onProgress?: (p: number, status: string) => void,
): Promise<PiiMatch[]> {
  if (!text.trim()) return [];

  const result = await runWorkerTask(
    (id) => ({
      request: { id, task: "detect-pii", text },
    }),
    onProgress,
  );

  const deduped = new Map<string, PiiMatch>();
  for (const entity of result.entities) {
    const key = entity.value.trim().toLowerCase();
    const existing = deduped.get(key);
    if (!existing || entity.score > existing.score) {
      deduped.set(key, entity);
    }
  }
  return Array.from(deduped.values());
}

export async function semanticSearchPages(
  query: string,
  pages: Array<{ page: number; text: string }>,
  onProgress?: (p: number, status: string) => void,
): Promise<Array<{ page: number; score: number; snippet: string }>> {
  const trimmedQuery = query.trim();
  const nonEmptyPages = pages.filter((p) => p.text.trim().length > 0);
  if (!trimmedQuery || nonEmptyPages.length === 0) return [];

  const texts = [trimmedQuery, ...nonEmptyPages.map((p) => p.text)];
  const result = await runWorkerTask(
    (id) => ({
      request: { id, task: "embed-texts", texts },
    }),
    onProgress,
  );

  const [queryEmbedding, ...pageVectors] = result.embeddings;
  if (!queryEmbedding) return [];

  const pageEmbeddings = nonEmptyPages.map((entry, idx) => ({
    page: entry.page,
    text: entry.text,
    embedding: pageVectors[idx] ?? [],
  }));

  return rankPagesBySimilarity(queryEmbedding, pageEmbeddings);
}
