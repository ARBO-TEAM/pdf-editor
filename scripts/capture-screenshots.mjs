import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const PORT = 4174;
const BASE_URL = `http://localhost:${PORT}`;
const OUT_DIR = "docs/screenshots";

async function waitForServer(url, timeoutMs = 20_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not start within ${timeoutMs}ms`);
}

async function createSamplePdf(lines, accent = [0.24, 0.32, 0.85]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const bodyFont = await doc.embedFont(StandardFonts.Helvetica);

  for (let i = 0; i < lines.length; i++) {
    const page = doc.addPage([595.28, 841.89]);
    page.drawRectangle({
      x: 44,
      y: 730,
      width: 507,
      height: 64,
      color: rgb(accent[0], accent[1], accent[2]),
    });
    page.drawText("PDF Studio — Dokumen Sampel", {
      x: 62,
      y: 754,
      size: 20,
      font,
      color: rgb(1, 1, 1),
    });
    page.drawText(`Halaman ${i + 1} dari ${lines.length}`, {
      x: 62,
      y: 690,
      size: 13,
      font: bodyFont,
      color: rgb(0.25, 0.25, 0.35),
    });
    page.drawText(lines[i], {
      x: 62,
      y: 640,
      size: 16,
      font,
      color: rgb(0.08, 0.1, 0.18),
    });
    page.drawRectangle({
      x: 62,
      y: 480,
      width: 470,
      height: 120,
      borderColor: rgb(0.75, 0.78, 0.88),
      borderWidth: 1.5,
      color: rgb(0.96, 0.97, 1),
    });
    page.drawText("RAHASIA_KLIEN: Nomor Kontrak #INV-2026-0842", {
      x: 82,
      y: 545,
      size: 13,
      font: bodyFont,
      color: rgb(0.15, 0.15, 0.25),
    });
  }

  return Buffer.from(await doc.save());
}

async function run() {
  await mkdir(OUT_DIR, { recursive: true });

  const server = spawn(
    "bun",
    ["run", "preview", "--port", String(PORT), "--strictPort"],
    {
      stdio: "ignore",
      shell: true,
    },
  );

  try {
    await waitForServer(BASE_URL);
    const browser = await chromium.launch({
      channel: "chrome",
      headless: true,
    });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();

    const samplePdf = await createSamplePdf([
      "Laporan Keuangan Kuartal IV - Ringkasan Eksekutif",
      "Lampiran Spesifikasi Teknis & Jadwal Implementasi",
    ]);
    const comparePdfB = await createSamplePdf(
      [
        "Laporan Keuangan Kuartal IV - Revisi Final",
        "Lampiran Spesifikasi Teknis & Jadwal Implementasi",
      ],
      [0.12, 0.52, 0.45],
    );

    const nav = page.getByRole("navigation", { name: "Navigasi alat PDF" });

    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').setInputFiles({
      name: "laporan-kuartal-iv.pdf",
      mimeType: "application/pdf",
      buffer: samplePdf,
    });
    await page.getByText("laporan-kuartal-iv.pdf").first().waitFor();
    await page.screenshot({ path: `${OUT_DIR}/home.png` });

    await nav.getByRole("button", { name: "Viewer", exact: true }).click();
    await page.getByRole("button", { name: /Gunakan dokumen aktif/ }).click();
    await page.waitForFunction(() => {
      const c = document.querySelector("canvas");
      return c !== null && c.width > 0 && c.height > 0;
    });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT_DIR}/viewer.png` });

    await nav.getByRole("button", { name: "Redaksi", exact: true }).click();
    await page.getByRole("button", { name: /Gunakan dokumen aktif/ }).click();
    await page.waitForFunction(() => {
      const c = document.querySelector("canvas");
      return c !== null && c.width > 0 && c.height > 0;
    });
    const redactCanvas = page.locator("div.cursor-crosshair").first();
    await redactCanvas.scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    const box = await redactCanvas.boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.31);
      await page.mouse.down();
      await page.mouse.move(
        box.x + box.width * 0.88,
        box.y + box.height * 0.43,
        { steps: 10 },
      );
      await page.mouse.up();
    }
    await page.getByText("1 kotak redaksi ditandai").waitFor();
    await page.screenshot({ path: `${OUT_DIR}/redact.png` });

    await nav.getByRole("button", { name: "Ubah ukuran", exact: true }).click();
    await page.getByRole("button", { name: /Gunakan dokumen aktif/ }).click();
    await page.getByRole("button", { name: "Susun N-up", exact: true }).click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${OUT_DIR}/resize-nup.png` });

    await nav.getByRole("button", { name: "Bandingkan", exact: true }).click();
    await page.locator('input[type="file"]').first().setInputFiles({
      name: "versi-awal.pdf",
      mimeType: "application/pdf",
      buffer: samplePdf,
    });
    await page.getByText("versi-awal.pdf", { exact: true }).waitFor();
    await page.locator('input[type="file"]').first().setInputFiles({
      name: "versi-revisi.pdf",
      mimeType: "application/pdf",
      buffer: comparePdfB,
    });
    await page.getByText("versi-revisi.pdf", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Selisih Piksel" }).click();
    await page.waitForFunction(() => {
      const c = document.querySelector("canvas");
      return c !== null && c.width > 0 && c.height > 0;
    });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT_DIR}/compare.png` });

    await nav.getByRole("button", { name: "OCR", exact: true }).click();
    await page.getByRole("button", { name: /Gunakan dokumen aktif/ }).click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${OUT_DIR}/ocr.png` });

    await page.keyboard.press("Control+k");
    await page.getByPlaceholder(/Cari alat PDF/i).fill("Kunci");
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT_DIR}/command-palette.png` });

    await page.keyboard.press("Escape");
    await nav.getByRole("button", { name: "Beranda", exact: true }).click();
    await page.getByRole("button", { name: "Ubah ke mode gelap" }).click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT_DIR}/home-dark.png` });
    await page.getByRole("button", { name: "Ubah ke mode terang" }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT_DIR}/mobile.png` });

    await browser.close();
    console.log("Captured 9 screenshots in docs/screenshots/");
  } finally {
    server.kill();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
