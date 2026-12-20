import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";
import { COLOR_MODE_OPTIONS, type PdfColorMode } from "../lib/pdf-color-mode";

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

function resolveDistDir(): string {
  return path.resolve(process.cwd(), "dist");
}

function getContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return CONTENT_TYPES[ext] ?? "application/octet-stream";
}

function startDistServer(distDir: string): {
  url: string;
  stop: () => void;
} {
  const indexHtmlPath = path.join(distDir, "index.html");
  if (!existsSync(indexHtmlPath)) {
    throw new Error(
      "Folder dist/ belum tersedia. Jalankan bun run build terlebih dahulu.",
    );
  }

  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const reqUrl = new URL(req.url);
      let pathname = decodeURIComponent(reqUrl.pathname);
      if (pathname === "/") {
        pathname = "/index.html";
      }

      const candidate = path.resolve(distDir, `.${pathname}`);
      if (!candidate.startsWith(distDir)) {
        return new Response("Forbidden", { status: 403 });
      }

      const file = Bun.file(candidate);
      if (await file.exists()) {
        return new Response(file, {
          headers: { "Content-Type": getContentType(candidate) },
        });
      }

      if (!path.extname(pathname)) {
        return new Response(Bun.file(indexHtmlPath), {
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      }

      return new Response("Not Found", { status: 404 });
    },
  });

  return {
    url: `http://127.0.0.1:${server.port}`,
    stop: () => server.stop(true),
  };
}

async function launchChromium(): Promise<Browser> {
  try {
    return await chromium.launch({ channel: "chrome", headless: true });
  } catch {
    return await chromium.launch({ headless: true });
  }
}

async function writeOutputFile(
  outputPath: string,
  bytes: Uint8Array,
): Promise<void> {
  const resolved = path.resolve(outputPath);
  await mkdir(path.dirname(resolved), { recursive: true });
  await writeFile(resolved, bytes);
}

async function captureDownloadBytes(
  page: Page,
  trigger: () => Promise<void>,
  timeoutMs = 120_000,
): Promise<{ bytes: Uint8Array; suggestedFilename: string }> {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: timeoutMs }),
    trigger(),
  ]);
  const failure = await download.failure();
  if (failure) {
    throw new Error(`Browser download failed: ${failure}`);
  }
  const downloadPath = await download.path();
  if (!downloadPath) {
    throw new Error("Browser download did not produce a local file.");
  }
  const buf = await readFile(downloadPath);
  return {
    bytes: new Uint8Array(buf),
    suggestedFilename: download.suggestedFilename(),
  };
}

async function setRangeValue(
  page: Page,
  selector: string,
  value: number,
): Promise<void> {
  const locator = page.locator(selector);
  await locator.evaluate((el, val) => {
    const input = el as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(input, String(val));
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}

async function withBridgePage<T>(
  routePath: string,
  run: (page: Page) => Promise<T>,
): Promise<T> {
  const distDir = resolveDistDir();
  const server = startDistServer(distDir);
  let browser: Browser | null = null;

  try {
    browser = await launchChromium();
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await context.newPage();
    await page.goto(`${server.url}${routePath}`, { waitUntil: "networkidle" });
    return await run(page);
  } finally {
    if (browser) {
      await browser.close();
    }
    server.stop();
  }
}

export interface BrowserCompressTargetOptions {
  inputPath: string;
  outputPath: string;
  mode: "target" | "raster";
  targetMb?: number;
  allowGrayscaleFallback?: boolean;
  rasterDpi?: number;
  rasterQuality?: number;
  grayscale?: boolean;
}

export async function runBrowserCompressTarget(
  options: BrowserCompressTargetOptions,
): Promise<{
  outputPath: string;
  beforeBytes: number;
  afterBytes: number;
  savedBytes: number;
  savingsPercent: number;
  mode: "target" | "raster";
}> {
  const absInput = path.resolve(options.inputPath);
  const absOutput = path.resolve(options.outputPath);
  const beforeBytes = (await readFile(absInput)).byteLength;

  const downloaded = await withBridgePage("/compress", async (page) => {
    await page.locator('input[type="file"]').setInputFiles(absInput);
    await page.getByRole("button", { name: "Ganti File" }).waitFor({
      timeout: 30_000,
    });

    if (options.mode === "target") {
      await page.getByRole("button", { name: /Target Ukuran/ }).click();
      if (options.targetMb !== undefined) {
        await page
          .locator("#compress-custom-target-mb")
          .fill(String(options.targetMb));
      }
      if (options.allowGrayscaleFallback !== undefined) {
        const grayCheckbox = page
          .locator("label", { hasText: "Izinkan fallback Grayscale" })
          .locator('input[type="checkbox"]');
        await grayCheckbox.setChecked(options.allowGrayscaleFallback);
      }
    } else {
      await page
        .getByRole("button", { name: /Kuat \(Scan & Gambar\)/ })
        .click();
      if (options.rasterDpi !== undefined) {
        await setRangeValue(page, "#compress-raster-dpi", options.rasterDpi);
      }
      if (options.rasterQuality !== undefined) {
        await setRangeValue(
          page,
          "#compress-raster-quality",
          options.rasterQuality,
        );
      }
      if (options.grayscale !== undefined) {
        const grayCheckbox = page
          .locator("label", { hasText: "Ubah ke Grayscale" })
          .locator('input[type="checkbox"]');
        await grayCheckbox.setChecked(options.grayscale);
      }
    }

    await page
      .getByRole("button", { name: "Kompres PDF", exact: true })
      .click();

    const relaySection = page.locator(
      'section[aria-label="Hasil proses dan estafet alat"]',
    );
    const downloadButton = relaySection.getByRole("button", {
      name: "Unduh",
      exact: true,
    });
    await downloadButton.waitFor({ timeout: 180_000 });

    return captureDownloadBytes(page, () => downloadButton.click());
  });

  await writeOutputFile(absOutput, downloaded.bytes);
  const afterBytes = downloaded.bytes.byteLength;
  const savedBytes = beforeBytes - afterBytes;
  const savingsPercent =
    beforeBytes > 0 ? Math.round((savedBytes / beforeBytes) * 1000) / 10 : 0;

  return {
    outputPath: absOutput,
    beforeBytes,
    afterBytes,
    savedBytes,
    savingsPercent,
    mode: options.mode,
  };
}

export interface BrowserColorModeOptions {
  inputPath: string;
  outputPath: string;
  mode: PdfColorMode;
  dpi?: number;
  contrast?: number;
  grayscale?: boolean;
  preserveLightPages?: boolean;
}

export async function runBrowserColorMode(
  options: BrowserColorModeOptions,
): Promise<{
  outputPath: string;
  bytes: number;
  mode: PdfColorMode;
}> {
  const absInput = path.resolve(options.inputPath);
  const absOutput = path.resolve(options.outputPath);
  const modeMeta = COLOR_MODE_OPTIONS.find((item) => item.id === options.mode);
  if (!modeMeta) {
    throw new Error(`Unsupported color mode: ${options.mode}`);
  }

  const downloaded = await withBridgePage("/invert-pdf", async (page) => {
    await page.locator('input[type="file"]').setInputFiles(absInput);
    await page.getByRole("button", { name: "Ganti PDF" }).waitFor({
      timeout: 30_000,
    });

    await page
      .getByRole("button")
      .filter({ hasText: modeMeta.title })
      .first()
      .click();

    const rangeInputs = page.locator('input[type="range"]');
    if (options.dpi !== undefined) {
      await rangeInputs.nth(0).evaluate((el, val) => {
        const input = el as HTMLInputElement;
        const setter = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )?.set;
        setter?.call(input, String(val));
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }, options.dpi);
    }
    if (options.contrast !== undefined) {
      await rangeInputs.nth(1).evaluate((el, val) => {
        const input = el as HTMLInputElement;
        const setter = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )?.set;
        setter?.call(input, String(val));
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }, options.contrast);
    }

    if (options.grayscale !== undefined) {
      const grayCheckbox = page
        .locator("label", { hasText: "Konversi ke skala abu-abu" })
        .locator('input[type="checkbox"]');
      await grayCheckbox.setChecked(options.grayscale);
    }

    if (
      options.mode === "slide-dark-to-light" &&
      options.preserveLightPages !== undefined
    ) {
      const preserveCheckbox = page
        .locator("label", {
          hasText: "Pertahankan halaman yang sudah berlatar",
        })
        .locator('input[type="checkbox"]');
      await preserveCheckbox.setChecked(options.preserveLightPages);
    }

    await page.getByRole("button", { name: /Konversi Semua Halaman/ }).click();

    const relaySection = page.locator(
      'section[aria-label="Hasil proses dan estafet alat"]',
    );
    const downloadButton = relaySection.getByRole("button", {
      name: "Unduh",
      exact: true,
    });
    await downloadButton.waitFor({ timeout: 180_000 });

    return captureDownloadBytes(page, () => downloadButton.click());
  });

  await writeOutputFile(absOutput, downloaded.bytes);
  return {
    outputPath: absOutput,
    bytes: downloaded.bytes.byteLength,
    mode: options.mode,
  };
}

export interface BrowserPdfToImagesOptions {
  inputPath: string;
  outputPath: string;
  format?: "png" | "jpeg";
  scale?: 1.5 | 2.0;
}

export async function runBrowserPdfToImages(
  options: BrowserPdfToImagesOptions,
): Promise<{
  outputPath: string;
  bytes: number;
  pageCount: number;
  format: "png" | "jpeg";
  scale: 1.5 | 2.0;
}> {
  const absInput = path.resolve(options.inputPath);
  const absOutput = path.resolve(options.outputPath);
  const format = options.format ?? "png";
  const scale = options.scale ?? 1.5;

  const result = await withBridgePage("/convert", async (page) => {
    await page
      .getByRole("button", { name: "PDF ke Gambar", exact: true })
      .click();
    await page.getByRole("button", { name: format, exact: true }).click();
    await page.getByRole("button", { name: `${scale}x`, exact: true }).click();

    await page.locator('input[type="file"]').setInputFiles(absInput);

    const zipButton = page.getByRole("button", { name: "Unduh Semua (ZIP)" });
    await zipButton.waitFor({ timeout: 180_000 });

    const countText = await page
      .locator("p", { hasText: /halaman berhasil dirender/ })
      .first()
      .textContent();
    const match = countText ? /(\d+)/.exec(countText) : null;
    const pageCount = match?.[1] ? Number(match[1]) : 0;

    const downloaded = await captureDownloadBytes(page, () =>
      zipButton.click(),
    );
    return { downloaded, pageCount };
  });

  await writeOutputFile(absOutput, result.downloaded.bytes);
  return {
    outputPath: absOutput,
    bytes: result.downloaded.bytes.byteLength,
    pageCount: result.pageCount,
    format,
    scale,
  };
}
