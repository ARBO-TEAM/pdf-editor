import {
  env,
  pipeline,
  RawImage,
  type AllTasks,
  type PipelineType,
  type ProgressCallback,
  type ProgressInfo,
} from "@huggingface/transformers";
import type { PiiMatch } from "./pii-detect";

env.allowLocalModels = false;
env.useBrowserCache = true;

export type AiWorkerRequest =
  | {
      id: string;
      task: "remove-bg";
      imageBuffer: ArrayBuffer;
      mimeType: string;
    }
  | { id: string; task: "detect-pii"; text: string }
  | { id: string; task: "embed-texts"; texts: string[] };

export type AiWorkerResponse =
  | { id: string; type: "progress"; progress: number; status: string }
  | { id: string; type: "result"; task: "remove-bg"; pngBuffer: ArrayBuffer }
  | { id: string; type: "result"; task: "detect-pii"; entities: PiiMatch[] }
  | { id: string; type: "result"; task: "embed-texts"; embeddings: number[][] }
  | { id: string; type: "error"; message: string };

interface WorkerScope {
  postMessage(message: AiWorkerResponse, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<AiWorkerRequest>) => void) | null;
}

const workerScope = self as unknown as WorkerScope;

type CachedPipelineEntry = {
  promise: Promise<unknown>;
  onProgress: ProgressCallback | null;
};

const pipelineCache = new Map<string, CachedPipelineEntry>();

function normalizeProgress(info: ProgressInfo): {
  progress: number;
  status: string;
} {
  if (info.status === "progress" || info.status === "progress_total") {
    return {
      progress: Math.min(1, Math.max(0, info.progress / 100)),
      status: info.status,
    };
  }
  if (info.status === "done" || info.status === "ready") {
    return { progress: 1, status: info.status };
  }
  return { progress: 0, status: info.status };
}

function postProgress(id: string, progress: number, status: string): void {
  workerScope.postMessage({
    id,
    type: "progress",
    progress: Math.min(1, Math.max(0, progress)),
    status,
  });
}

async function getPipeline<T extends PipelineType>(
  task: T,
  model: string,
  requestId: string,
): Promise<AllTasks[T]> {
  const key = `${task}:${model}`;
  const existing = pipelineCache.get(key);
  if (existing) {
    existing.onProgress = (info) => {
      const { progress, status } = normalizeProgress(info);
      postProgress(requestId, progress, status);
    };
    return existing.promise as Promise<AllTasks[T]>;
  }

  const entry: CachedPipelineEntry = {
    promise: Promise.resolve(),
    onProgress: (info) => {
      const { progress, status } = normalizeProgress(info);
      postProgress(requestId, progress, status);
    },
  };

  const loadPromise = pipeline(task, model, {
    dtype: "q8",
    progress_callback: (info) => {
      entry.onProgress?.(info);
    },
  }).catch((err) => {
    pipelineCache.delete(key);
    throw err;
  });

  entry.promise = loadPromise;
  pipelineCache.set(key, entry);
  return loadPromise;
}

async function handleRemoveBackground(
  id: string,
  imageBuffer: ArrayBuffer,
  mimeType: string,
): Promise<void> {
  const segmenter = await getPipeline(
    "background-removal",
    "Xenova/modnet",
    id,
  );
  postProgress(id, 0.9, "running");

  const input = await RawImage.fromBlob(
    new Blob([imageBuffer], { type: mimeType || "image/png" }),
  );
  const out = await segmenter(input);
  const rgba = out.channels === 4 ? out : out.rgba();

  const canvas = new OffscreenCanvas(rgba.width, rgba.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("2D OffscreenCanvas context unavailable");
  }

  ctx.putImageData(
    new ImageData(new Uint8ClampedArray(rgba.data), rgba.width, rgba.height),
    0,
    0,
  );
  const blob = await canvas.convertToBlob({ type: "image/png" });
  const pngBuffer = await blob.arrayBuffer();

  workerScope.postMessage(
    { id, type: "result", task: "remove-bg", pngBuffer },
    [pngBuffer],
  );
}

async function handleDetectPii(id: string, text: string): Promise<void> {
  const classifier = await getPipeline(
    "token-classification",
    "onnx-community/bert-small-pii-detection-ONNX",
    id,
  );
  postProgress(id, 0.9, "running");

  const rawEntities = await classifier(text, {
    aggregation_strategy: "simple",
  } as const);

  const entities: PiiMatch[] = [];
  for (const item of rawEntities) {
    const value = item.word.replace(/\s*##/g, "").trim();
    if (item.score < 0.45 || value.length < 2) continue;
    const rawLabel =
      "entity_group" in item && item.entity_group
        ? item.entity_group
        : (item.entity ?? "PII");
    entities.push({
      value,
      label: rawLabel.replace(/^(B|I)-/, ""),
      score: item.score,
    });
  }

  workerScope.postMessage({
    id,
    type: "result",
    task: "detect-pii",
    entities,
  });
}

async function handleEmbedTexts(id: string, texts: string[]): Promise<void> {
  if (texts.length === 0) {
    workerScope.postMessage({
      id,
      type: "result",
      task: "embed-texts",
      embeddings: [],
    });
    return;
  }

  const extractor = await getPipeline(
    "feature-extraction",
    "Xenova/all-MiniLM-L6-v2",
    id,
  );
  postProgress(id, 0.9, "running");

  const tensor = await extractor(texts, {
    pooling: "mean",
    normalize: true,
  });
  const embeddings = tensor.tolist() as number[][];
  tensor.dispose();

  workerScope.postMessage({
    id,
    type: "result",
    task: "embed-texts",
    embeddings,
  });
}

workerScope.onmessage = async (event: MessageEvent<AiWorkerRequest>) => {
  const req = event.data;
  try {
    switch (req.task) {
      case "remove-bg":
        await handleRemoveBackground(req.id, req.imageBuffer, req.mimeType);
        break;
      case "detect-pii":
        await handleDetectPii(req.id, req.text);
        break;
      case "embed-texts":
        await handleEmbedTexts(req.id, req.texts);
        break;
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "AI worker execution failed";
    workerScope.postMessage({ id: req.id, type: "error", message });
  }
};
