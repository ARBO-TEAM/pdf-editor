import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { PDFDict, PDFDocument, PDFName, rgb, StandardFonts } from "pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { applyPdfOutlines } from "../src/lib/pdf-outlines";

const STANDARD_FONT_DATA_URL = `${
  pathToFileURL(path.resolve("node_modules/pdfjs-dist/standard_fonts")).href
}/`;

const EXPECTED_GROUPS = [
  "UMUM",
  "PROYEK",
  "DESAIN & CETAK",
  "AKADEMIK",
  "ATUR HALAMAN",
  "EDIT",
  "KEAMANAN",
  "OPTIMASI",
] as const;

const EXPECTED_TOOL_LABELS = [
  "Beranda",
  "Viewer",
  "Bandingkan",
  "Daftar Fitur",
  "Panduan AI Agent",
  "Invoice & Kwitansi",
  "Pembuat CV ATS",
  "Ukur & Takeoff",
  "Rekap RAB",
  "Kurva-S",
  "Tracker Revisi",
  "Pembuat BAST",
  "Laporan Foto",
  "JSA & Izin K3",
  "Booklet Cetak",
  "Bleed & Crop Mark",
  "Grayscale & Cek DPI",
  "Contact Sheet",
  "Format Skripsi",
  "Slide ke Catatan",
  "Pisah Buku Scan",
  "Flashcard Belajar",
  "Revisi Dosen",
  "Mode Baca & Slide",
  "Jurnal ke HP",
  "Sitasi & DOI",
  "Ringkasan Ujian",
  "Pembuat Ujian",
  "Ekstrak Jurnal",
  "Cover & Pengesahan",
  "Audit Skripsi",
  "Gabung",
  "Pisah",
  "Kelola",
  "Crop",
  "Ubah ukuran",
  "Edit",
  "Tanda tangan",
  "Header & footer",
  "Nomor halaman",
  "Watermark",
  "Isi formulir",
  "Pembuat Formulir",
  "Redaksi",
  "Kunci",
  "Buka kunci",
  "Metadata",
  "Kompres",
  "Audit Lelang",
  "Proses Massal",
  "Ratakan PDF",
  "Gambar ke PDF",
  "Konversi",
  "OCR",
] as const;

async function createTextPdf(
  pagesText: string[],
  options?: {
    title?: string;
    author?: string;
    pageSizes?: Array<[number, number]>;
  },
): Promise<Buffer> {
  const doc = await PDFDocument.create();
  if (options?.title !== undefined) {
    doc.setTitle(options.title);
  }
  if (options?.author !== undefined) {
    doc.setAuthor(options.author);
  }
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (let i = 0; i < pagesText.length; i++) {
    const text = pagesText[i] ?? "";
    const customSize = options?.pageSizes?.[i];
    const page = customSize ? doc.addPage(customSize) : doc.addPage([595, 842]);
    const { height } = page.getSize();
    page.drawText(text, {
      x: 48,
      y: height - 96,
      size: 20,
      font,
    });
  }

  return Buffer.from(await doc.save());
}

async function createFormPdf(fieldName: string): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const form = doc.getForm();
  const field = form.createTextField(fieldName);
  field.addToPage(page, { x: 48, y: 700, width: 220, height: 32 });
  return Buffer.from(await doc.save());
}

async function uploadPdf(
  input: Locator,
  buffer: Buffer,
  filename: string,
): Promise<void> {
  await input.setInputFiles({
    name: filename,
    mimeType: "application/pdf",
    buffer,
  });
}

async function downloadFromRelayBar(
  page: Page,
): Promise<{ filename: string; bytes: Uint8Array }> {
  const relayBar = page.getByRole("region", {
    name: "Hasil proses dan estafet alat",
  });
  await expect(relayBar).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await relayBar.getByRole("button", { name: "Unduh", exact: true }).click();
  const download = await downloadPromise;
  const filePath = await download.path();
  if (!filePath) {
    throw new Error("Downloaded file path is unavailable");
  }
  const bytes = new Uint8Array(await readFile(filePath));
  return { filename: download.suggestedFilename(), bytes };
}

async function waitForCanvasSized(canvas: Locator): Promise<void> {
  await expect(canvas).toBeVisible();
  await expect
    .poll(async () =>
      canvas.evaluate((el) => {
        const c = el as HTMLCanvasElement;
        return c.width > 0 && c.height > 0;
      }),
    )
    .toBe(true);
}

async function extractPdfPagesText(bytes: Uint8Array): Promise<string[]> {
  const proxy = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    standardFontDataUrl: STANDARD_FONT_DATA_URL,
    verbosity: 0,
  }).promise;
  try {
    const pages: string[] = [];
    for (let pageNum = 1; pageNum <= proxy.numPages; pageNum++) {
      const page = await proxy.getPage(pageNum);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ");
      pages.push(text);
    }
    return pages;
  } finally {
    await proxy.cleanup();
  }
}

test.describe("PDF Studio E2E", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    if (!testInfo.title.startsWith("20.")) {
      await page.addInitScript(() => {
        if (localStorage.getItem("pdf-studio-welcome-dismissed") === null) {
          localStorage.setItem("pdf-studio-welcome-dismissed", "1");
        }
      });
    }
  });

  test("1. Shell, navigation, PWA manifest, command palette, and lazy chunk isolation", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const homeRequestUrls: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });
    page.on("request", (req) => {
      homeRequestUrls.push(req.url());
    });

    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Studio PDF Privat di Browser Anda" }),
    ).toBeVisible();
    await page.waitForLoadState("networkidle");

    const nav = page.getByRole("navigation", { name: "Navigasi alat PDF" });
    for (const group of EXPECTED_GROUPS) {
      await expect(
        nav.getByRole("heading", { name: group, exact: true }),
      ).toBeVisible();
    }

    await expect(nav.locator('[data-nav-tool="true"]')).toHaveCount(
      EXPECTED_TOOL_LABELS.length,
    );
    for (const label of EXPECTED_TOOL_LABELS) {
      await expect(
        nav.getByRole("button", { name: label, exact: true }),
      ).toBeVisible();
    }

    const forbiddenChunks = homeRequestUrls.filter((url) =>
      /qpdf|ocr-worker|ort-wasm/i.test(url),
    );
    expect(forbiddenChunks).toEqual([]);

    const manifestRes = await page.request.get("/manifest.json");
    expect(manifestRes.status()).toBe(200);

    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", {
      name: "Palet perintah navigasi",
    });
    await expect(palette).toBeVisible();
    const paletteInput = palette.getByPlaceholder(/Cari alat PDF/i);
    await paletteInput.fill("Redaksi");
    await paletteInput.press("Enter");

    await expect(page).toHaveURL(/\/redact$/);
    await expect(
      page.getByRole("heading", { name: "Redaksi Permanen" }),
    ).toBeVisible();

    await nav.getByRole("button", { name: "Beranda", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("2. Realtime Zod validation across crop, watermark, protect, and ocr", async ({
    page,
  }) => {
    const samplePdf = await createTextPdf(["Validasi Zod"]);

    await page.goto("/crop");
    await uploadPdf(page.locator('input[type="file"]'), samplePdf, "crop.pdf");
    const topMargin = page.getByLabel("Margin Atas (mm)");
    const applyCropBtn = page.getByRole("button", {
      name: "Terapkan Crop ke Semua Halaman",
    });
    await expect(topMargin).toBeVisible();
    await topMargin.fill("-5");
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(applyCropBtn).toBeDisabled();
    await topMargin.fill("10");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(applyCropBtn).toBeEnabled();

    await page.goto("/watermark");
    await uploadPdf(
      page.locator('input[type="file"]'),
      samplePdf,
      "watermark.pdf",
    );
    const wmText = page.getByLabel("Teks Watermark");
    const applyWmBtn = page.getByRole("button", {
      name: "Terapkan Watermark",
    });
    await expect(applyWmBtn).toBeEnabled();
    await wmText.fill("");
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(applyWmBtn).toBeDisabled();

    await page.goto("/protect");
    await uploadPdf(
      page.locator('input[type="file"]'),
      samplePdf,
      "protect.pdf",
    );
    const encryptBtn = page.getByRole("button", { name: "Kunci PDF" });
    await expect(encryptBtn).toBeDisabled();
    await page.getByLabel("Kata Sandi Buka Dokumen (Wajib)").fill("sandi123");
    await expect(encryptBtn).toBeEnabled();

    await page.goto("/ocr");
    await uploadPdf(page.locator('input[type="file"]'), samplePdf, "ocr.pdf");
    const ocrBtn = page.getByRole("button", { name: "Jalankan OCR" });
    await expect(ocrBtn).toBeEnabled();
    await page.getByLabel("Bahasa Indonesia (ind)").uncheck();
    await page.getByLabel("English (eng)").uncheck();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(ocrBtn).toBeDisabled();
  });

  test("3. Relay flow (Gabung -> Watermark -> Kompres -> Viewer) and output filename validation", async ({
    page,
  }) => {
    const pdfA = await createTextPdf(["Dokumen Pertama"]);
    const pdfB = await createTextPdf(["Dokumen Kedua"]);

    await page.goto("/merge");
    await page.locator('input[type="file"]').setInputFiles([
      { name: "satu.pdf", mimeType: "application/pdf", buffer: pdfA },
      { name: "dua.pdf", mimeType: "application/pdf", buffer: pdfB },
    ]);

    await page.getByRole("button", { name: "Gabungkan PDF" }).click();
    const relayBar = page.getByRole("region", {
      name: "Hasil proses dan estafet alat",
    });
    await expect(relayBar).toBeVisible();

    const filenameInput = relayBar.getByLabel("Nama file output");
    const downloadBtn = relayBar.getByRole("button", {
      name: "Unduh",
      exact: true,
    });

    await filenameInput.fill("../bad.pdf");
    await expect(relayBar.getByRole("alert")).toBeVisible();
    await expect(downloadBtn).toBeDisabled();

    await filenameInput.fill("hasil_gabung.pdf");
    await expect(relayBar.getByRole("alert")).toHaveCount(0);
    await expect(downloadBtn).toBeEnabled();

    const { filename: mergedFilename, bytes: mergedBytes } =
      await downloadFromRelayBar(page);
    expect(mergedFilename).toBe("hasil_gabung.pdf");
    const mergedDoc = await PDFDocument.load(mergedBytes);
    expect(mergedDoc.getPageCount()).toBe(2);

    await relayBar.getByRole("button", { name: "Tambahkan Watermark" }).click();
    await expect(page).toHaveURL(/\/watermark$/);
    await page
      .getByRole("button", { name: /Gunakan dokumen aktif: hasil_gabung\.pdf/ })
      .click();
    const applyWmBtn = page.getByRole("button", {
      name: "Terapkan Watermark",
    });
    await expect(applyWmBtn).toBeEnabled();
    await applyWmBtn.click();
    await expect(relayBar).toBeVisible();

    await relayBar.getByRole("button", { name: "Lanjut ke Kompres" }).click();
    await expect(page).toHaveURL(/\/compress$/);
    await page.getByRole("button", { name: /Gunakan dokumen aktif/ }).click();
    await page.getByRole("button", { name: "Kompres PDF" }).click();
    await expect(relayBar).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Ukuran Awal", { exact: true })).toBeVisible();
    await expect(page.getByText("Ukuran Akhir")).toBeVisible();
    await expect(page.getByText("Pengurangan")).toBeVisible();

    await relayBar.getByRole("button", { name: "Buka di Viewer" }).click();
    await expect(page).toHaveURL(/\/viewer$/);
    await page.getByRole("button", { name: /Gunakan dokumen aktif/ }).click();
    const viewerCanvas = page.locator(
      'canvas[aria-label^="Pratinjau halaman"]',
    );
    await waitForCanvasSized(viewerCanvas);
  });

  test("4. Security and privacy (redact, metadata, protect, and unlock)", async ({
    page,
  }) => {
    const redactPdf = await createTextPdf([
      "RAHASIA_RAHASIA",
      "AMAN_HALAMAN_DUA",
    ]);
    await page.goto("/redact");
    await uploadPdf(
      page.locator('input[type="file"]'),
      redactPdf,
      "rahasia_dua_halaman.pdf",
    );

    const redactOverlay = page.locator("div.cursor-crosshair").first();
    await expect(redactOverlay).toBeVisible();
    await waitForCanvasSized(page.locator("canvas").first());

    const overlayBox = await redactOverlay.boundingBox();
    if (!overlayBox) {
      throw new Error("Redaction overlay bounding box unavailable");
    }

    await page.mouse.move(
      overlayBox.x + overlayBox.width * 0.04,
      overlayBox.y + overlayBox.height * 0.04,
    );
    await page.mouse.down();
    await page.mouse.move(
      overlayBox.x + overlayBox.width * 0.96,
      overlayBox.y + overlayBox.height * 0.96,
      { steps: 6 },
    );
    await page.mouse.up();

    const applyRedactBtn = page.getByRole("button", {
      name: "Terapkan Redaksi Permanen",
    });
    await expect(applyRedactBtn).toBeEnabled();
    await applyRedactBtn.click();

    const { bytes: redactedBytes } = await downloadFromRelayBar(page);
    const redactedDoc = await PDFDocument.load(redactedBytes);
    expect(redactedDoc.getPageCount()).toBe(2);

    const page1Resources = redactedDoc.getPage(0).node.Resources();
    const page1XObjects = page1Resources?.lookupMaybe(
      PDFName.of("XObject"),
      PDFDict,
    );
    expect(page1XObjects?.keys().length ?? 0).toBeGreaterThan(0);
    const page1FontDict = page1Resources?.lookupMaybe(
      PDFName.of("Font"),
      PDFDict,
    );
    expect(page1FontDict?.keys().length ?? 0).toBe(0);

    const extractedTexts = await extractPdfPagesText(redactedBytes);
    expect(extractedTexts[0] ?? "").not.toContain("RAHASIA_RAHASIA");
    expect(extractedTexts[1] ?? "").toContain("AMAN_HALAMAN_DUA");

    const metaPdf = await createTextPdf(["Uji Metadata"], {
      title: "Judul Rahasia",
      author: "Penulis",
    });
    await page.goto("/metadata");
    await uploadPdf(
      page.locator('input[type="file"]'),
      metaPdf,
      "meta_test.pdf",
    );

    await expect(page.getByLabel("Judul (Title)")).toHaveValue("Judul Rahasia");
    await expect(page.getByLabel("Penulis (Author)")).toHaveValue("Penulis");
    await page.getByRole("button", { name: "Hapus semua metadata" }).click();
    const clearMetaDialog = page.getByRole("dialog");
    await expect(clearMetaDialog).toBeVisible();
    await clearMetaDialog
      .getByRole("button", { name: "Hapus Metadata" })
      .click();
    await expect(clearMetaDialog).toBeHidden();
    await expect(
      page.getByText("Seluruh metadata dokumen berhasil dibersihkan."),
    ).toBeVisible();

    const { bytes: cleanedMetaBytes } = await downloadFromRelayBar(page);
    const cleanedDoc = await PDFDocument.load(cleanedMetaBytes);
    expect(cleanedDoc.getTitle() ?? "").toBe("");
    expect(cleanedDoc.getAuthor() ?? "").toBe("");

    let qpdfLoaded = false;
    page.on("request", (req) => {
      if (/qpdf/i.test(req.url())) {
        qpdfLoaded = true;
      }
    });

    const plainPdf = await createTextPdf(["Halaman 1", "Halaman 2"]);
    await page.goto("/protect");
    await uploadPdf(page.locator('input[type="file"]'), plainPdf, "plain.pdf");
    await page.getByLabel("Kata Sandi Buka Dokumen (Wajib)").fill("rahasia123");
    await page.getByRole("button", { name: "Kunci PDF" }).click();

    const { bytes: encryptedBytes } = await downloadFromRelayBar(page);
    expect(qpdfLoaded).toBe(true);
    await expect(PDFDocument.load(encryptedBytes)).rejects.toThrow();

    await page.goto("/unlock");
    await uploadPdf(
      page.locator('input[type="file"]'),
      Buffer.from(encryptedBytes),
      "plain_protected.pdf",
    );
    await page.getByLabel("Kata Sandi PDF").fill("rahasia123");
    await page.getByRole("button", { name: "Buka Kunci PDF" }).click();

    const { bytes: unlockedBytes } = await downloadFromRelayBar(page);
    const unlockedDoc = await PDFDocument.load(unlockedBytes);
    expect(unlockedDoc.getPageCount()).toBe(2);
  });

  test("5. Productivity and utilities (resize, split, organize, header/footer, numbers, form/flatten, sign, edit, compare, convert, local wipe)", async ({
    page,
  }) => {
    const mixedPdf = await createTextPdf(["Kecil", "Besar"], {
      pageSizes: [
        [300, 400],
        [700, 900],
      ],
    });
    await page.goto("/resize");
    await uploadPdf(page.locator('input[type="file"]'), mixedPdf, "mixed.pdf");
    await page.getByRole("button", { name: "Ubah Ukuran Halaman" }).click();
    const { bytes: resizedBytes } = await downloadFromRelayBar(page);
    const resizedDoc = await PDFDocument.load(resizedBytes);
    expect(resizedDoc.getPageCount()).toBe(2);
    expect(Math.abs(resizedDoc.getPage(0).getWidth() - 595.28)).toBeLessThan(2);

    await page.getByRole("button", { name: "Susun N-up" }).first().click();
    await page.getByRole("button", { name: "Susun N-up" }).last().click();
    const { bytes: nupBytes } = await downloadFromRelayBar(page);
    const nupDoc = await PDFDocument.load(nupBytes);
    expect(nupDoc.getPageCount()).toBe(1);

    const threePagePdf = await createTextPdf(["Hal 1", "Hal 2", "Hal 3"]);
    await page.goto("/split");
    await uploadPdf(
      page.locator('input[type="file"]'),
      threePagePdf,
      "three.pdf",
    );
    await page.getByLabel(/Rentang halaman/).fill("1, 3");
    await page.getByRole("button", { name: "Ekstrak Halaman" }).click();
    const { bytes: splitBytes } = await downloadFromRelayBar(page);
    expect((await PDFDocument.load(splitBytes)).getPageCount()).toBe(2);

    const twoPagePdf = await createTextPdf(["Satu", "Dua"]);
    await page.goto("/organize");
    await uploadPdf(
      page.locator('input[type="file"]'),
      twoPagePdf,
      "organize.pdf",
    );
    await expect(page.getByAltText("Thumbnail halaman 1")).toBeVisible();
    await page
      .getByRole("button", { name: "Putar halaman 1 90 derajat" })
      .click();
    await page.getByRole("button", { name: "Terapkan Perubahan" }).click();
    await expect(
      page.getByRole("region", { name: "Hasil proses dan estafet alat" }),
    ).toBeVisible();

    await page.goto("/header-footer");
    await uploadPdf(page.locator('input[type="file"]'), twoPagePdf, "hf.pdf");
    await page.getByLabel("Bawah Tengah").fill("{page} / {total}");
    await page
      .getByRole("button", { name: "Terapkan Header & Footer" })
      .click();
    const { bytes: hfBytes } = await downloadFromRelayBar(page);
    expect((await PDFDocument.load(hfBytes)).getPageCount()).toBe(2);

    await page.goto("/page-numbers");
    await uploadPdf(page.locator('input[type="file"]'), twoPagePdf, "pn.pdf");
    await page.getByRole("button", { name: "Terapkan Nomor Halaman" }).click();
    const { bytes: pnBytes } = await downloadFromRelayBar(page);
    expect((await PDFDocument.load(pnBytes)).getPageCount()).toBe(2);

    const formPdf = await createFormPdf("nama");
    await page.goto("/fill-form");
    await uploadPdf(page.locator('input[type="file"]'), formPdf, "form.pdf");
    await page.getByLabel("nama").fill("Budi");
    await page.getByRole("button", { name: "Simpan Isian Formulir" }).click();
    const { bytes: filledBytes } = await downloadFromRelayBar(page);
    const filledDoc = await PDFDocument.load(filledBytes);
    expect(filledDoc.getForm().getTextField("nama").getText()).toBe("Budi");

    await page.goto("/flatten");
    await uploadPdf(
      page.locator('input[type="file"]'),
      Buffer.from(filledBytes),
      "filled.pdf",
    );
    await page
      .getByRole("main")
      .getByRole("button", { name: "Ratakan PDF" })
      .click();
    const { bytes: flattenedBytes } = await downloadFromRelayBar(page);
    const flattenedDoc = await PDFDocument.load(flattenedBytes);
    expect(flattenedDoc.getForm().getFields().length).toBe(0);

    await page.goto("/sign");
    await page.getByRole("button", { name: "Ketik" }).click();
    await page.getByLabel("Nama tanda tangan").fill("TTD Budi");
    await page.getByRole("button", { name: /Simpan ke Daftar/ }).click();
    await expect(page.getByText("TTD Budi")).toBeVisible();
    await page.reload();
    await expect(page.getByText("Tersimpan Lokal")).toBeVisible();
    await expect(page.getByText("TTD Budi")).toBeVisible();

    await page.goto("/edit");
    await uploadPdf(page.locator('input[type="file"]'), twoPagePdf, "edit.pdf");
    await expect(
      page.getByRole("paragraph").filter({ hasText: "edit.pdf" }),
    ).toBeVisible();
    const editOverlay = page.locator("canvas.cursor-crosshair");
    await waitForCanvasSized(editOverlay);
    await page.getByRole("button", { name: "Kotak" }).click();
    const editBox = await editOverlay.boundingBox();
    if (!editBox) {
      throw new Error("Edit overlay canvas bounding box unavailable");
    }
    await page.mouse.move(editBox.x + 30, editBox.y + 30);
    await page.mouse.down();
    await page.mouse.move(editBox.x + 150, editBox.y + 120, { steps: 4 });
    await page.mouse.up();

    const undoBtn = page.getByRole("button", { name: "Undo" });
    await expect(undoBtn).toBeEnabled();
    await page.keyboard.press("Control+z");
    await expect(undoBtn).toBeDisabled();
    await page.getByRole("button", { name: "Terapkan ke PDF" }).click();
    await expect(
      page.getByRole("region", { name: "Hasil proses dan estafet alat" }),
    ).toBeVisible();

    const compA = await createTextPdf(["Versi Asli"]);
    const compB = await createTextPdf(["Versi Revisi"]);
    await page.goto("/compare");
    await uploadPdf(
      page.locator('input[type="file"]').first(),
      compA,
      "comp-a.pdf",
    );
    await expect(page.getByText("comp-a.pdf", { exact: true })).toBeVisible();
    await uploadPdf(
      page.locator('input[type="file"]').first(),
      compB,
      "comp-b.pdf",
    );
    await expect(page.getByText("comp-b.pdf", { exact: true })).toBeVisible();

    await waitForCanvasSized(page.locator("canvas").nth(0));
    await waitForCanvasSized(page.locator("canvas").nth(1));

    await page.getByRole("button", { name: "Selisih Piksel" }).click();
    await waitForCanvasSized(page.locator("canvas").first());
    await expect(page.getByText(/Perbedaan piksel:/)).toBeVisible();

    await page.goto("/convert");
    await uploadPdf(
      page.locator('input[type="file"][accept*=".pdf"]').first(),
      twoPagePdf,
      "convert.pdf",
    );
    await expect(page.getByText("2 halaman berhasil dirender")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Unduh Semua (ZIP)" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Ekstrak Gambar Tertanam" }).click();
    await uploadPdf(
      page.locator('input[type="file"][accept*=".pdf"]').first(),
      twoPagePdf,
      "extract.pdf",
    );
    await expect(
      page
        .getByText(
          "Tidak ada gambar tertanam yang ditemukan pada dokumen PDF ini.",
        )
        .first(),
    ).toBeVisible();

    await page.getByRole("button", { name: /Keluar & Bersihkan Data/ }).click();
    const exitDialog = page.getByRole("dialog", {
      name: "Konfirmasi hapus data lokal",
    });
    await expect(exitDialog).toBeVisible();
    await exitDialog.getByRole("button", { name: "Hapus & Keluar" }).click();
    await expect(exitDialog).toBeHidden();
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/sign");
    await expect(
      page.getByRole("button", { name: "Simpan ke Daftar (0/8)" }),
    ).toBeVisible();
    await expect(page.getByText("TTD Budi")).toHaveCount(0);
  });

  test("6. Calm theme toggle, sidebar collapse, mobile 390px drawer, tablet 768px, and zoom 90%/110% overflow check", async ({
    page,
  }) => {
    await page.goto("/");

    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "light");

    await page.getByRole("button", { name: "Ubah ke mode gelap" }).click();
    await expect(html).toHaveAttribute("data-theme", "dark");
    await page.reload();
    await expect(html).toHaveAttribute("data-theme", "dark");
    await page.getByRole("button", { name: "Ubah ke mode terang" }).click();
    await expect(html).toHaveAttribute("data-theme", "light");

    const collapseBtn = page.getByRole("button", { name: "Ciutkan sidebar" });
    await expect(collapseBtn).toHaveAttribute("aria-expanded", "true");
    await collapseBtn.click();
    const expandBtn = page.getByRole("button", { name: "Perluas sidebar" });
    await expect(expandBtn).toHaveAttribute("aria-expanded", "false");
    await expandBtn.click();

    for (const zoomValue of ["1.1", "0.9", "1"]) {
      await page.evaluate((z) => {
        document.documentElement.style.zoom = z;
      }, zoomValue);
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
    }

    await page.setViewportSize({ width: 768, height: 1024 });
    const tabletOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(tabletOverflow).toBe(false);

    await page.setViewportSize({ width: 390, height: 844 });
    const sampleDoc = await createTextPdf(["Uji Mobile"]);
    await uploadPdf(
      page.locator('input[type="file"]'),
      sampleDoc,
      "dokumen_panjang_mobile.pdf",
    );
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(mobileOverflow).toBe(false);

    const menuTrigger = page.getByRole("button", {
      name: "Buka menu navigasi",
    });
    const activePill = page.getByRole("button", {
      name: /dokumen_panjang_mobile\.pdf/,
    });
    const menuBox = await menuTrigger.boundingBox();
    const pillBox = await activePill.boundingBox();
    expect(menuBox).not.toBeNull();
    expect(pillBox).not.toBeNull();
    if (menuBox && pillBox) {
      expect(pillBox.x).toBeGreaterThanOrEqual(menuBox.x + menuBox.width);
    }
    await menuTrigger.click();
    await expect(
      page.getByRole("button", { name: "Tutup sidebar" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menuTrigger).toBeFocused();
  });

  test("7. AI-assisted features (PII auto-redact, Viewer search, OCR Markdown option, Sign background cleanup)", async ({
    page,
  }) => {
    const piiPdf = await createTextPdf([
      "Kontak: rahasia@contoh.id",
      "Telepon: 081234567890",
      "Lampiran klausa pembayaran kontrak ketiga",
    ]);

    await page.goto("/redact");
    await uploadPdf(page.locator('input[type="file"]'), piiPdf, "pii.pdf");
    await waitForCanvasSized(page.locator("canvas").first());
    await page
      .getByRole("button", { name: "Pindai PII Instan (Regex)" })
      .click();
    await expect(page.getByText(/EMAIL_ADDRESS/i)).toBeVisible();
    await expect(page.getByText(/PHONE_NUMBER/i)).toBeVisible();
    await expect(page.getByText(/2 kotak redaksi ditandai/i)).toBeVisible();

    await page
      .getByRole("button", { name: "Terapkan Redaksi Permanen" })
      .click();
    const { bytes: redactedPiiBytes } = await downloadFromRelayBar(page);
    const extracted = await extractPdfPagesText(redactedPiiBytes);
    expect(extracted[0] ?? "").not.toContain("rahasia@contoh.id");
    expect(extracted[1] ?? "").not.toContain("081234567890");
    expect(extracted[2] ?? "").toContain("Lampiran klausa pembayaran");

    await page.goto("/viewer");
    await uploadPdf(page.locator('input[type="file"]'), piiPdf, "cari.pdf");
    await waitForCanvasSized(page.locator("canvas").first());
    const searchBox = page.getByLabel("Cari teks atau makna di PDF");
    await searchBox.fill("klausa pembayaran");
    await page.getByRole("button", { name: "Cari Kata" }).click();
    const jumpBtn = page.getByRole("button", { name: /Halaman 3/i }).first();
    await expect(jumpBtn).toBeVisible();
    await jumpBtn.click();
    await expect(page.getByLabel("Nomor halaman")).toHaveValue("3");

    await page.goto("/ocr");
    await uploadPdf(page.locator('input[type="file"]'), piiPdf, "ocr-md.pdf");
    await page.getByRole("button", { name: "Tingkatkan Kontras" }).click();
    await expect(
      page.getByRole("button", { name: /Markdown Terstruktur \(\.md\)/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Tabel ke Spreadsheet \(\.csv\)/ }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: /Markdown Terstruktur \(\.md\)/ })
      .click();

    await page.goto("/sign");
    await uploadPdf(
      page.locator('input[type="file"][accept*=".pdf"]'),
      piiPdf,
      "qr-doc.pdf",
    );
    await page.getByRole("button", { name: "QR SHA-256" }).click();
    await page.getByLabel("Catatan verifikasi (opsional)").fill("Sah 2026");
    await page.getByRole("button", { name: "Buat Stempel QR SHA-256" }).click();
    await expect(page.getByText(/SHA-256:/i)).toBeVisible();

    await page.getByRole("button", { name: "Unggah Gambar" }).click();
    const pngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADklEQVR4nGP4z8DwH4kBAL7fB/2pY2uLAAAAAElFTkSuQmCC";
    await page.locator('input[type="file"][accept*="image/"]').setInputFiles({
      name: "ttd-kertas.png",
      mimeType: "image/png",
      buffer: Buffer.from(pngBase64, "base64"),
    });
    const cleanBtn = page.getByRole("button", {
      name: "Bersihkan Latar Putih (Instan)",
    });
    await expect(cleanBtn).toBeVisible();
    await cleanBtn.click();
    await expect(
      page.getByRole("button", { name: "Hapus Latar AI (MODNet)" }),
    ).toBeVisible();

    await page.goto("/watermark");
    await page.getByRole("button", { name: "SALINAN SESUAI ASLI" }).click();
    await expect(page.getByLabel("Teks Watermark")).toHaveValue(
      "SALINAN SESUAI ASLI",
    );

    await page.goto("/header-footer");
    await page.getByRole("button", { name: "Dokumen Rahasia" }).click();
    await expect(page.getByLabel("Atas Kiri")).toHaveValue("RAHASIA");

    await page.goto("/compare");
    await uploadPdf(
      page.locator('input[type="file"]').first(),
      piiPdf,
      "align-a.pdf",
    );
    await expect(page.getByText("align-a.pdf", { exact: true })).toBeVisible();
    await uploadPdf(
      page.locator('input[type="file"]').first(),
      piiPdf,
      "align-b.pdf",
    );
    await expect(page.getByText("align-b.pdf", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Cocokkan Halaman Terdekat (AI)" }),
    ).toBeVisible();
  });

  test("8. Construction & precast workflows (Takeoff, Red/Blue overlay, Poster tiling, Engineering stamps & cloud, Sidebar filter)", async ({
    page,
  }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Navigasi alat PDF" });
    const sidebarFilter = page.getByPlaceholder("Filter alat...");
    await sidebarFilter.fill("Takeoff");
    await expect(
      nav.getByRole("button", { name: "Ukur & Takeoff", exact: true }),
    ).toBeVisible();
    await expect(
      nav.getByRole("button", { name: "Kompres", exact: true }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "Bersihkan filter alat" }).click();
    await expect(
      nav.getByRole("button", { name: "Kompres", exact: true }),
    ).toBeVisible();

    const keamananGroupBtn = nav.getByRole("button", {
      name: "KEAMANAN",
      exact: true,
    });
    await expect(keamananGroupBtn).toHaveAttribute("aria-expanded", "true");
    await keamananGroupBtn.click();
    await expect(keamananGroupBtn).toHaveAttribute("aria-expanded", "false");
    await expect(
      nav.getByRole("button", { name: "Redaksi", exact: true }),
    ).toHaveCount(0);
    await keamananGroupBtn.click();
    await expect(keamananGroupBtn).toHaveAttribute("aria-expanded", "true");
    await expect(
      nav.getByRole("button", { name: "Redaksi", exact: true }),
    ).toBeVisible();

    const takeoffPdf = await createTextPdf(["DENAH PRECAST LANTAI 1"]);
    await page.goto("/takeoff");
    await uploadPdf(
      page.locator('input[type="file"]'),
      takeoffPdf,
      "denah-precast.pdf",
    );
    const takeoffOverlay = page.locator("canvas.cursor-crosshair");
    await waitForCanvasSized(page.locator("canvas").first());
    await waitForCanvasSized(takeoffOverlay);

    await page.getByRole("button", { name: "1:100", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Skala aktif: 1:100");

    const thicknessInput = page.getByLabel("Tebal / Tinggi (mm)");
    await thicknessInput.fill("-50");
    await expect(page.getByRole("alert")).toBeVisible();
    await thicknessInput.fill("200");
    await expect(page.getByRole("alert")).toHaveCount(0);

    await page.getByRole("button", { name: /Luas & Volume/ }).click();
    const takeoffBox = await takeoffOverlay.boundingBox();
    if (!takeoffBox) {
      throw new Error("Takeoff overlay bounding box unavailable");
    }
    await page.mouse.click(
      takeoffBox.x + takeoffBox.width * 0.2,
      takeoffBox.y + takeoffBox.height * 0.25,
    );
    await page.mouse.click(
      takeoffBox.x + takeoffBox.width * 0.6,
      takeoffBox.y + takeoffBox.height * 0.25,
    );
    await page.mouse.click(
      takeoffBox.x + takeoffBox.width * 0.6,
      takeoffBox.y + takeoffBox.height * 0.55,
    );
    await page.mouse.click(
      takeoffBox.x + takeoffBox.width * 0.2,
      takeoffBox.y + takeoffBox.height * 0.55,
    );
    await page.getByRole("button", { name: "Tutup Poligon" }).click();

    await page.getByLabel("Piece Mark / Label").fill("W-01");
    await page.getByRole("button", { name: /Hitung Unit/ }).click();
    await page.mouse.click(
      takeoffBox.x + takeoffBox.width * 0.4,
      takeoffBox.y + takeoffBox.height * 0.4,
    );

    const takeoffTable = page
      .locator("table")
      .filter({ hasText: "Hasil Ukur" });
    await expect(takeoffTable).toBeVisible();
    await expect(takeoffTable).toContainText(/\d+\.\d{3} m2/);
    await expect(takeoffTable).toContainText(/\d+\.\d{3} m3/);
    await expect(takeoffTable).toContainText(/\d+\.\d{3} ton/);
    await expect(takeoffTable).not.toContainText("0.000 m2");
    await expect(takeoffTable).not.toContainText("0.000 m3");
    await expect(takeoffTable).not.toContainText("0.000 ton");
    await expect(takeoffTable).toContainText("1 unit");

    const csvDownloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Unduh Rekap CSV" }).click();
    const csvDownload = await csvDownloadPromise;
    expect(csvDownload.suggestedFilename()).toMatch(/\.csv$/i);
    const csvPath = await csvDownload.path();
    if (!csvPath) {
      throw new Error("Takeoff CSV download path unavailable");
    }
    const csvContent = await readFile(csvPath, "utf8");
    expect(csvContent).toContain("W-01");
    expect(csvContent).toContain("TOTAL");

    await page.getByRole("button", { name: "Simpan PDF Terukur" }).click();
    const { bytes: takeoffSavedBytes } = await downloadFromRelayBar(page);
    const takeoffSavedDoc = await PDFDocument.load(takeoffSavedBytes);
    expect(takeoffSavedDoc.getPageCount()).toBe(1);

    const overlayPdfA = await createTextPdf(["PANEL PC-101 REV A"]);
    const overlayPdfB = await createTextPdf(["PANEL PC-101 REV B"]);
    await page.goto("/compare");
    await uploadPdf(
      page.locator('input[type="file"]').first(),
      overlayPdfA,
      "overlay-a.pdf",
    );
    await expect(
      page.getByText("overlay-a.pdf", { exact: true }),
    ).toBeVisible();
    await uploadPdf(
      page.locator('input[type="file"]').first(),
      overlayPdfB,
      "overlay-b.pdf",
    );
    await expect(
      page.getByText("overlay-b.pdf", { exact: true }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Overlay Merah/Biru" }).click();
    await expect(
      page.getByText("Hanya di Dokumen A (Lama / Dihapus)"),
    ).toBeVisible();
    await expect(
      page.getByText("Hanya di Dokumen B (Baru / Ditambah)"),
    ).toBeVisible();
    await waitForCanvasSized(page.locator("canvas").first());

    await page.getByRole("button", { name: "Geser kanan 1 piksel" }).click();
    await expect(page.getByText("+1 px")).toBeVisible();
    const resetPosBtn = page.getByRole("button", { name: "Reset Posisi" });
    await expect(resetPosBtn).toBeEnabled();
    await resetPosBtn.click();
    await expect(resetPosBtn).toBeDisabled();

    const saveOverlayBtn = page.getByRole("button", {
      name: "Simpan Overlay PDF",
    });
    await expect(saveOverlayBtn).toBeEnabled();
    await saveOverlayBtn.click();
    const { bytes: overlaySavedBytes } = await downloadFromRelayBar(page);
    const overlaySavedDoc = await PDFDocument.load(overlaySavedBytes);
    expect(overlaySavedDoc.getPageCount()).toBe(1);

    const a1Pdf = await createTextPdf(["SHOP DRAWING PC-W101"], {
      pageSizes: [[2383.94, 1683.78]],
    });
    await page.goto("/resize");
    await uploadPdf(page.locator('input[type="file"]'), a1Pdf, "shop-a1.pdf");
    await page.getByRole("button", { name: "Poster Tile" }).click();
    await page.getByLabel("Kertas Cetak Target").selectOption("A3");
    await expect(page.getByText(/akan dibagi menjadi/i)).toBeVisible();
    await expect(page.getByText(/lembar A3 per halaman/i)).toBeVisible();
    await page.getByRole("button", { name: "Buat Poster Tile" }).click();
    const { bytes: tiledBytes } = await downloadFromRelayBar(page);
    const tiledDoc = await PDFDocument.load(tiledBytes);
    expect(tiledDoc.getPageCount()).toBeGreaterThanOrEqual(4);

    const stampPdf = await createTextPdf(["DETAIL SAMBUNGAN BALOK"]);
    await page.goto("/edit");
    await uploadPdf(
      page.locator('input[type="file"]'),
      stampPdf,
      "revisi-balok.pdf",
    );
    const editOverlay = page.locator("canvas.cursor-crosshair");
    await waitForCanvasSized(editOverlay);

    await page.getByRole("button", { name: "Awan Revisi" }).click();
    const editBox = await editOverlay.boundingBox();
    if (!editBox) {
      throw new Error("Edit overlay canvas bounding box unavailable");
    }
    await page.mouse.move(
      editBox.x + editBox.width * 0.15,
      editBox.y + editBox.height * 0.2,
    );
    await page.mouse.down();
    await page.mouse.move(
      editBox.x + editBox.width * 0.55,
      editBox.y + editBox.height * 0.45,
      { steps: 5 },
    );
    await page.mouse.up();

    await page.getByRole("button", { name: "Cap Teknik" }).click();
    await page.getByRole("button", { name: "APPROVED", exact: true }).click();
    await page.getByLabel("Nama Pemeriksa").fill("QA-PRECAST");
    await editOverlay.click({
      position: {
        x: editBox.width * 0.35,
        y: editBox.height * 0.65,
      },
    });

    await page.getByRole("button", { name: "Terapkan ke PDF" }).click();
    const { bytes: stampedBytes } = await downloadFromRelayBar(page);
    const stampedTexts = await extractPdfPagesText(stampedBytes);
    expect(stampedTexts[0] ?? "").toContain("APPROVED");
    expect(stampedTexts[0] ?? "").toContain("QA-PRECAST");
  });

  test("9. Direct /sign load, canvas interaction, SW v2 stale-asset guard, and chunk-load recovery", async ({
    page,
    context,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/sign");
    await expect(
      page.getByRole("heading", { name: "Tanda Tangan PDF" }),
    ).toBeVisible();

    const drawCanvas = page.locator("canvas.cursor-crosshair");
    await waitForCanvasSized(drawCanvas);

    const saveBtn = page.getByRole("button", { name: /Simpan ke Daftar/ });
    await expect(saveBtn).toBeDisabled();

    const drawBox = await drawCanvas.boundingBox();
    if (!drawBox) {
      throw new Error("Sign draw canvas bounding box unavailable");
    }
    await page.mouse.move(
      drawBox.x + drawBox.width * 0.2,
      drawBox.y + drawBox.height * 0.4,
    );
    await page.mouse.down();
    await page.mouse.move(
      drawBox.x + drawBox.width * 0.8,
      drawBox.y + drawBox.height * 0.6,
      { steps: 5 },
    );
    await page.mouse.up();

    await expect(saveBtn).toBeEnabled();
    await page.getByLabel("Nama tanda tangan").fill("Coretan Langsung");
    await saveBtn.click();
    await expect(page.getByText("Coretan Langsung")).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);

    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await expect
      .poll(() =>
        page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
      )
      .toBe(true);

    const cacheKeys = await page.evaluate(() => caches.keys());
    expect(cacheKeys).toContain("pdf-studio-v3");
    expect(cacheKeys).not.toContain("pdf-studio-v2");
    expect(cacheKeys).not.toContain("pdf-studio-v1");

    const staleFallbackHtml =
      "<!doctype html><html><body>SPA fallback</body></html>";
    await context.route("**/assets/stale-*-chunk-test.js", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: staleFallbackHtml,
      });
    });

    const swGuardResult = await page.evaluate(async () => {
      const cache = await caches.open("pdf-studio-v3");
      await cache.put(
        "/assets/stale-cached-chunk-test.js",
        new Response("<html>poisoned</html>", {
          status: 200,
          headers: { "Content-Type": "text/html" },
        }),
      );

      const uncachedRes = await fetch("/assets/stale-old-chunk-test.js");
      const uncachedBody = await uncachedRes.text();
      const uncachedStored = await caches.match(
        "/assets/stale-old-chunk-test.js",
      );

      const poisonedRes = await fetch("/assets/stale-cached-chunk-test.js");
      const poisonedBody = await poisonedRes.text();
      const poisonedStored = await caches.match(
        "/assets/stale-cached-chunk-test.js",
      );

      return {
        uncachedStatus: uncachedRes.status,
        uncachedContentType: uncachedRes.headers.get("content-type"),
        uncachedBody,
        uncachedStored: Boolean(uncachedStored),
        poisonedStatus: poisonedRes.status,
        poisonedContentType: poisonedRes.headers.get("content-type"),
        poisonedBody,
        poisonedStored: Boolean(poisonedStored),
      };
    });

    expect(swGuardResult.uncachedStatus).toBe(404);
    expect(swGuardResult.uncachedContentType).toContain("text/plain");
    expect(swGuardResult.uncachedBody).toBe("Stale deployment asset");
    expect(swGuardResult.uncachedStored).toBe(false);

    expect(swGuardResult.poisonedStatus).toBe(404);
    expect(swGuardResult.poisonedContentType).toContain("text/plain");
    expect(swGuardResult.poisonedBody).toBe("Stale deployment asset");
    expect(swGuardResult.poisonedStored).toBe(false);

    await context.unroute("**/assets/stale-*-chunk-test.js");

    let redactChunkAttempts = 0;
    await context.route("**/assets/RedactPage-*.js", async (route) => {
      redactChunkAttempts += 1;
      if (redactChunkAttempts === 1) {
        await route.fulfill({
          status: 200,
          contentType: "text/html",
          body: staleFallbackHtml,
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/redact");
    await expect(
      page.getByRole("heading", { name: "Redaksi Permanen" }),
    ).toBeVisible();
    expect(redactChunkAttempts).toBe(2);
    const reloadFlagAfterRecovery = await page.evaluate(() =>
      sessionStorage.getItem("pdf-studio-chunk-reload"),
    );
    expect(reloadFlagAfterRecovery).toBeNull();
    await context.unroute("**/assets/RedactPage-*.js");

    await context.route("**/assets/UnlockPage-*.js", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: staleFallbackHtml,
      });
    });

    await page.goto("/unlock");
    await expect(
      page.getByRole("heading", { name: "Halaman gagal dimuat" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Muat Ulang Halaman" }),
    ).toBeVisible();
    const goHomeBtn = page.getByRole("button", { name: "Kembali ke Beranda" });
    await expect(goHomeBtn).toBeVisible();

    await goHomeBtn.click();
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("heading", { name: "Studio PDF Privat di Browser Anda" }),
    ).toBeVisible();

    await page.goto("/unlock");
    await expect(
      page.getByRole("heading", { name: "Halaman gagal dimuat" }),
    ).toBeVisible();
    await context.unroute("**/assets/UnlockPage-*.js");
    await page.getByRole("button", { name: "Muat Ulang Halaman" }).click();
    await expect(page).toHaveURL(/\/unlock$/);
    await expect(
      page.getByRole("heading", { name: "Buka Kunci PDF" }),
    ).toBeVisible();
  });

  test("10. Active document X delete, reusable ConfirmDialog, Sonner toasts, and Indonesian LPSE/PHO workflows", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const sampleDoc = await createTextPdf(["Halaman Satu", "Halaman Dua"]);

    await page.goto("/");
    await uploadPdf(
      page.locator('input[type="file"]'),
      sampleDoc,
      "dokumen_lelang.pdf",
    );
    await expect(
      page.getByText('"dokumen_lelang.pdf" siap diproses di semua alat.'),
    ).toBeVisible();

    await page.goto("/split");
    await expect(page.getByText("Dokumen aktif tersedia")).toBeVisible();
    const useActiveBtn = page.getByRole("button", {
      name: "Gunakan dokumen aktif: dokumen_lelang.pdf",
    });
    await expect(useActiveBtn).toBeVisible();
    const deleteActiveBtn = page.getByRole("button", {
      name: "Hapus dokumen aktif",
      exact: true,
    });
    await expect(deleteActiveBtn).toBeVisible();

    await deleteActiveBtn.click();
    const confirmDialog = page.getByRole("dialog");
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole("button", { name: "Batal" }).click();
    await expect(confirmDialog).toBeHidden();
    await expect(useActiveBtn).toBeVisible();

    await deleteActiveBtn.click();
    await expect(confirmDialog).toBeVisible();
    await confirmDialog
      .getByRole("button", { name: "Hapus", exact: true })
      .click();
    await expect(confirmDialog).toBeHidden();
    await expect(page.getByText("Dokumen aktif tersedia")).toHaveCount(0);
    await expect(page.getByText("Dokumen aktif dihapus.")).toBeVisible();

    await page.reload();
    await expect(page.getByText("Dokumen aktif tersedia")).toHaveCount(0);

    await page.goto("/merge");
    await page
      .getByRole("tab", { name: "Paket Dokumen (Lelang / PHO)" })
      .click();
    await uploadPdf(
      page.getByLabel(/Unggah PDF untuk 01-ADM/),
      await createTextPdf(["Dokumen Administrasi"]),
      "adm.pdf",
    );
    await uploadPdf(
      page.getByLabel(/Unggah PDF untuk 06-RAB/),
      await createTextPdf(["Rencana Anggaran Biaya"]),
      "rab.pdf",
    );
    await expect(
      page.getByLabel("Tambahkan Halaman Daftar Isi (TOC)"),
    ).toBeChecked();
    await page.getByRole("button", { name: "Susun Paket Dokumen PDF" }).click();
    await expect(page.getByLabel("Indikator Kepatuhan LPSE")).toContainText(
      "Lolos",
    );

    const { bytes: packBytes } = await downloadFromRelayBar(page);
    const packPages = await extractPdfPagesText(packBytes);
    expect(packPages[0] ?? "").toContain("DAFTAR ISI PAKET DOKUMEN LELANG");
    expect(packPages[0] ?? "").toContain("01-ADM");
    expect(packPages[0] ?? "").toContain("LELANG-0001");

    const titleBlockDoc = await PDFDocument.create();
    const tbFont = await titleBlockDoc.embedFont(StandardFonts.Helvetica);
    for (const entry of [
      { no: "PC-W101", rev: "R2", mark: "W-01" },
      { no: "PC-W102", rev: "R1", mark: "W-02" },
    ]) {
      const tbPage = titleBlockDoc.addPage([595, 842]);
      tbPage.drawText(`NO. GAMBAR: ${entry.no}`, {
        x: 380,
        y: 140,
        size: 10,
        font: tbFont,
      });
      tbPage.drawText(`REV: ${entry.rev}`, {
        x: 380,
        y: 120,
        size: 10,
        font: tbFont,
      });
      tbPage.drawText(`PIECE MARK: ${entry.mark}`, {
        x: 380,
        y: 100,
        size: 10,
        font: tbFont,
      });
    }
    const titleBlockPdf = Buffer.from(await titleBlockDoc.save());

    await page.goto("/split");
    await uploadPdf(
      page.locator('input[type="file"]'),
      titleBlockPdf,
      "shop_drawing.pdf",
    );
    await page
      .getByRole("button", { name: "Kop Gambar / Title Block (ZIP)" })
      .click();
    await page.getByRole("button", { name: "Pindai Kop Gambar" }).click();
    await expect(page.getByLabel("Kode Gambar halaman 1")).toHaveValue(
      "PC-W101",
    );
    await expect(page.getByLabel("Revisi halaman 1")).toHaveValue("R2");
    await expect(page.getByLabel("Piece Mark halaman 1")).toHaveValue("W-01");

    await page.getByRole("button", { name: "Batas Ukuran LPSE (ZIP)" }).click();
    await page.getByRole("button", { name: "10 MB", exact: true }).click();
    await page.getByRole("button", { name: "Pecah Batas LPSE (ZIP)" }).click();
    const relayBar = page.getByRole("region", {
      name: "Hasil proses dan estafet alat",
    });
    await expect(relayBar).toBeVisible();
    await expect(relayBar.getByLabel("Nama file output")).toHaveValue(
      /\.zip$/i,
    );

    await page.goto("/compress");
    await uploadPdf(
      page.locator('input[type="file"]'),
      sampleDoc,
      "compress_lpse.pdf",
    );
    await page.getByRole("button", { name: "Kompres PDF" }).click();
    await expect(relayBar).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByText(/Lolos Syarat Unggah LPSE <= 10 MB/),
    ).toBeVisible();
    await expect(page.getByText(/Ukuran Hasil:.*MB/)).toBeVisible();

    await page.goto("/ocr");
    await uploadPdf(
      page.locator('input[type="file"]'),
      sampleDoc,
      "ocr_precast.pdf",
    );
    await page
      .getByRole("button", { name: /Tabel ke Spreadsheet \(\.csv\)/ })
      .click();
    const bbsPresetBtn = page.getByRole("button", {
      name: /Pembesian \/ BBS \(SNI\)/,
    });
    const docketPresetBtn = page.getByRole("button", {
      name: /Surat Jalan Beton Ready-Mix/,
    });
    await expect(bbsPresetBtn).toBeVisible();
    await expect(docketPresetBtn).toBeVisible();
    await bbsPresetBtn.click();
    await expect(bbsPresetBtn).toHaveClass(/border-indigo-500/);
    await docketPresetBtn.click();
    await expect(docketPresetBtn).toHaveClass(/border-indigo-500/);

    await page.goto("/edit");
    await uploadPdf(
      page.locator('input[type="file"]'),
      sampleDoc,
      "pho_punch.pdf",
    );
    const editOverlay = page.locator("canvas.cursor-crosshair");
    await waitForCanvasSized(editOverlay);
    await page.getByRole("button", { name: "Punch List" }).click();
    await page.getByLabel(/Catatan temuan/).fill("Gompal sudut kolom");
    const editBox = await editOverlay.boundingBox();
    if (!editBox) {
      throw new Error("Edit overlay canvas bounding box unavailable");
    }
    await editOverlay.click({
      position: {
        x: editBox.width * 0.4,
        y: editBox.height * 0.4,
      },
    });
    await expect(page.getByText("Total temuan Punch List: 1")).toBeVisible();
    await page.getByRole("button", { name: "Terapkan ke PDF" }).click();
    const { bytes: punchBytes } = await downloadFromRelayBar(page);
    const punchPages = await extractPdfPagesText(punchBytes);
    const lastPunchPage = punchPages[punchPages.length - 1] ?? "";
    expect(lastPunchPage).toContain("REKAP DAFTAR CACAT / PUNCH LIST PHO");
    expect(lastPunchPage).toContain("Gompal sudut kolom");

    await page.goto("/watermark");
    await page.getByRole("button", { name: "DOKUMEN PENAWARAN" }).click();
    await expect(page.getByLabel("Teks Watermark")).toHaveValue(
      "DOKUMEN PENAWARAN",
    );

    await page.goto("/header-footer");
    await page.getByRole("button", { name: "Paket Lelang / Proyek" }).click();
    await expect(page.getByLabel("Atas Kiri")).toHaveValue("{filename}");
    await expect(page.getByLabel("Atas Kanan")).toHaveValue("{date}");
    await expect(page.getByLabel("Bawah Tengah")).toHaveValue(
      "Hal {page} dari {total}",
    );
  });

  test("11. New modules: Audit Lelang, Proses Massal ZIP, Pembuat Formulir, bookmarks, paraf banyak halaman", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Navigasi alat PDF" });
    for (const label of ["Audit Lelang", "Proses Massal", "Pembuat Formulir"]) {
      await expect(
        nav.getByRole("button", { name: label, exact: true }),
      ).toBeVisible();
    }

    const cleanPdf = await createTextPdf([
      "Dokumen penawaran lelang dengan teks yang cukup panjang untuk audit",
    ]);
    const scanLikePdf = await createTextPdf([""], {
      author: "Budi Santoso",
    });

    await page.goto("/audit");
    await expect(
      page.getByRole("heading", { name: "Audit Kesiapan Lelang" }),
    ).toBeVisible();
    const auditInput = page.locator('input[type="file"]').first();
    await auditInput.setInputFiles([
      { name: "siap.pdf", mimeType: "application/pdf", buffer: cleanPdf },
      { name: "scan.pdf", mimeType: "application/pdf", buffer: scanLikePdf },
    ]);
    await expect(page.getByText("siap.pdf", { exact: true })).toBeVisible();
    await expect(page.getByText("scan.pdf", { exact: true })).toBeVisible();
    await expect(page.getByText(/Scan tanpa teks OCR/).first()).toBeVisible();
    await expect(
      page.getByText(/Metadata identitas masih tersimpan/).first(),
    ).toBeVisible();
    const csvDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: /Unduh Laporan/ }).click();
    const csvFile = await csvDownload;
    expect(csvFile.suggestedFilename()).toMatch(/\.csv$/);

    await page.goto("/batch");
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles([
        { name: "a.pdf", mimeType: "application/pdf", buffer: cleanPdf },
        { name: "b.pdf", mimeType: "application/pdf", buffer: cleanPdf },
      ]);
    await expect(page.getByText("a.pdf", { exact: true })).toBeVisible();
    await page.getByLabel("Watermark", { exact: true }).check();
    await page.getByLabel("Teks watermark").fill("DOKUMEN PENAWARAN");
    await page.getByRole("button", { name: "Jalankan", exact: true }).click();
    const batchRelay = page.getByRole("region", {
      name: "Hasil proses dan estafet alat",
    });
    await expect(batchRelay).toBeVisible({ timeout: 30000 });
    const batchDownload = page.waitForEvent("download");
    await batchRelay
      .getByRole("button", { name: "Unduh", exact: true })
      .click();
    expect((await batchDownload).suggestedFilename()).toMatch(/\.zip$/);

    await page.goto("/form-builder");
    await uploadPdf(
      page.locator('input[type="file"]').first(),
      cleanPdf,
      "checklist.pdf",
    );
    await page.getByRole("button", { name: /Checklist Pre-Pour/ }).click();
    await expect(page.getByText("PrePour_Bekisting_OK").first()).toBeVisible();
    await page.getByRole("button", { name: /Simpan Formulir/ }).click();
    const formDl = await downloadFromRelayBar(page);
    const formDoc = await PDFDocument.load(formDl.bytes);
    const fieldNames = formDoc
      .getForm()
      .getFields()
      .map((f) => f.getName());
    expect(fieldNames).toContain("PrePour_Bekisting_OK");
    expect(fieldNames.length).toBeGreaterThanOrEqual(6);

    await page.goto("/merge");
    await page
      .getByRole("tab", { name: /Paket Dokumen \(Lelang \/ PHO\)/ })
      .click();
    await expect(
      page.getByLabel("Tambahkan bookmark PDF (navigasi cepat)"),
    ).toBeChecked();

    expect(consoleErrors).toEqual([]);
  });

  test("12. Proyek & Lelang group: Rekap RAB, Kurva-S, Tracker Revisi, BAST, Laporan Foto", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Navigasi alat PDF" });
    await expect(
      nav.getByRole("heading", { name: "PROYEK", exact: true }),
    ).toBeVisible();
    for (const label of [
      "Ukur & Takeoff",
      "Rekap RAB",
      "Kurva-S",
      "Tracker Revisi",
      "Pembuat BAST",
      "Laporan Foto",
      "Audit Lelang",
    ]) {
      await expect(
        nav.getByRole("button", { name: label, exact: true }),
      ).toBeVisible();
    }

    // --- Rekap RAB ---
    const takeoffCsv = [
      "No,Dokumen,Halaman,Tipe,Piece Mark / Label,Panjang (m),Luas (m2),Tebal (mm),Volume Beton (m3),Estimasi Berat (ton),Jumlah Unit,Kategori RAB",
      "1,denah.pdf,1,area,PD-1,,10,,,,,Pondasi",
      "2,denah.pdf,1,area,PW-1,,5,,,,,Panel Dinding Precast",
      "TOTAL,,,,,,15,,,,,",
    ].join("\n");
    await page.goto("/rab");
    await page.locator('input[type="file"]').setInputFiles({
      name: "takeoff.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(takeoffCsv, "utf8"),
    });
    await expect(page.getByLabel("Uraian baris 1")).toHaveValue("Pondasi");
    await expect(page.getByLabel("Uraian baris 2")).toHaveValue(
      "Panel Dinding Precast",
    );
    const rabProject = "Gedung Serbaguna Uji RAB";
    await page.getByLabel("Nama Proyek", { exact: true }).fill(rabProject);
    await page.getByLabel("Paket Pekerjaan", { exact: true }).fill("Paket A");
    await page.getByLabel("Disusun oleh", { exact: true }).fill("Budi");
    await page.getByLabel("Harga satuan baris 1").fill("100000");
    await page.getByLabel("Harga satuan baris 2").fill("200000");
    await expect(
      page
        .locator("dt", { hasText: /^Total$/ })
        .locator("xpath=following-sibling::dd"),
    ).toContainText("Rp");
    await expect(page.getByText(/Terbilang:/)).toBeVisible();
    await expect(page.getByText(/Terbilang:\s*\S+/)).toBeVisible();
    await page.getByRole("button", { name: "Buat PDF RAB" }).click();
    const rabDl = await downloadFromRelayBar(page);
    const rabText = (await extractPdfPagesText(rabDl.bytes)).join(" ");
    expect(rabText).toContain(rabProject);

    // --- Kurva-S ---
    await page.goto("/kurva-s");
    await page.getByLabel(/^Nama proyek/).fill("Proyek Kurva Uji");
    await page.getByLabel(/^Nama paket/).fill("Paket S");
    await page.getByLabel(/Durasi \(minggu/).fill("4");
    await page.getByLabel("Uraian item 1").fill("Struktur");
    await page.getByLabel("Bobot item 1").fill("60");
    await page.getByLabel("Minggu mulai item 1").fill("1");
    await page.getByLabel("Minggu selesai item 1").fill("4");
    await page.getByRole("button", { name: /Tambah item/ }).click();
    await page.getByLabel("Uraian item 2").fill("Arsitektur");
    await page.getByLabel("Bobot item 2").fill("40");
    await page.getByLabel("Minggu mulai item 2").fill("1");
    await page.getByLabel("Minggu selesai item 2").fill("4");
    await page.getByLabel(/Laporan sampai minggu ke-/).fill("2");
    await page.getByLabel("Minggu 1 (%)").fill("10");
    await page.getByLabel("Minggu 2 (%)").fill("30");
    await expect(
      page.getByRole("img", { name: "Grafik Kurva-S rencana dan realisasi" }),
    ).toBeVisible();
    await expect(page.getByText(/Total bobot:/)).toContainText("100.00%");
    await page
      .getByRole("button", { name: /Buat PDF Laporan Kurva-S/ })
      .click();
    const scurveDl = await downloadFromRelayBar(page);
    const scurveDoc = await PDFDocument.load(scurveDl.bytes);
    expect(scurveDoc.getPageCount()).toBeGreaterThanOrEqual(2);

    // --- Tracker Revisi ---
    const createTitleBlockPdf = async (rev: string): Promise<Buffer> => {
      const doc = await PDFDocument.create();
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const pg = doc.addPage([595, 842]);
      pg.drawText("NO. GAMBAR: PC-W101", { x: 380, y: 140, size: 10, font });
      pg.drawText("JUDUL: PANEL DINDING", { x: 380, y: 120, size: 10, font });
      pg.drawText(`REV: ${rev}`, { x: 380, y: 100, size: 10, font });
      return Buffer.from(await doc.save());
    };
    await page.goto("/revisi");
    await page.getByRole("button", { name: "Bandingkan Dua Paket" }).click();
    const revInputs = page.locator('input[type="file"]');
    await uploadPdf(
      revInputs.nth(0),
      await createTitleBlockPdf("R1"),
      "lama.pdf",
    );
    await expect(page.getByText("lama.pdf", { exact: true })).toBeVisible();
    await uploadPdf(
      revInputs.nth(1),
      await createTitleBlockPdf("R2"),
      "baru.pdf",
    );
    await expect(page.getByText("baru.pdf", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Pindai Kop Gambar" }).click();
    await expect(page.getByText("Revisi Berubah (1)")).toBeVisible();
    await expect(page.getByText(/PC-W101/).first()).toBeVisible();

    // --- BAST ---
    const bastNomor = "BA/PHO/001/2026";
    await page.goto("/bast");
    await page
      .getByLabel("Jenis Dokumen")
      .selectOption({ label: "BAST I / PHO (Provisional Hand Over)" });
    await page.getByLabel("Nomor BA", { exact: true }).fill(bastNomor);
    await page.getByLabel("Lokasi", { exact: true }).fill("Jakarta");
    await page.getByLabel("Nama Proyek", { exact: true }).fill("Proyek BAST");
    await page.getByLabel("Paket Pekerjaan", { exact: true }).fill("Paket B");
    await page.getByLabel("Nomor Kontrak", { exact: true }).fill("KTR-77");
    const pihak1 = page.getByRole("group", { name: "Pihak Pertama" });
    await pihak1.getByLabel("Nama", { exact: true }).fill("Andi");
    await pihak1.getByLabel("Instansi", { exact: true }).fill("Dinas PU");
    const pihak2 = page.getByRole("group", { name: "Pihak Kedua" });
    await pihak2.getByLabel("Nama", { exact: true }).fill("Siti");
    await pihak2.getByLabel("Perusahaan", { exact: true }).fill("PT Beton");
    await expect(
      page.getByRole("heading", {
        name: "BERITA ACARA SERAH TERIMA PERTAMA PEKERJAAN (PHO)",
      }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Buat PDF BAST" }).click();
    const bastDl = await downloadFromRelayBar(page);
    const bastText = (await extractPdfPagesText(bastDl.bytes)).join(" ");
    expect(bastText).toContain("BERITA ACARA");
    expect(bastText).toContain(bastNomor);

    // --- Laporan Foto ---
    const pngBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADklEQVR4nGP4z8DwH4kBAL7fB/2pY2uLAAAAAElFTkSuQmCC",
      "base64",
    );
    await page.goto("/laporan");
    await page.getByLabel(/^Nama proyek/).fill("Proyek Foto");
    await page.getByLabel(/^Paket/).fill("Paket F");
    await page.getByLabel(/^Lokasi/).fill("Bandung");
    await page.getByLabel(/^Kontraktor/).fill("PT Kontraktor");
    await page.getByLabel(/^Konsultan pengawas/).fill("PT Konsultan");
    const photoInput = page.locator('input[type="file"]');
    await photoInput.setInputFiles({
      name: "foto1.png",
      mimeType: "image/png",
      buffer: pngBytes,
    });
    await expect(page.getByAltText("Foto 1")).toBeVisible();
    await photoInput.setInputFiles({
      name: "foto2.png",
      mimeType: "image/png",
      buffer: pngBytes,
    });
    await expect(page.getByAltText("Foto 2")).toBeVisible();
    await page.getByLabel("Keterangan").first().fill("Pengecoran kolom");
    await page.getByRole("button", { name: "Buat Laporan PDF" }).click();
    const laporanDl = await downloadFromRelayBar(page);
    const laporanDoc = await PDFDocument.load(laporanDl.bytes);
    expect(laporanDoc.getPageCount()).toBeGreaterThanOrEqual(2);
    const laporanText = (await extractPdfPagesText(laporanDl.bytes)).join(" ");
    expect(laporanText).toContain("LAPORAN HARIAN");

    expect(consoleErrors).toEqual([]);
  });

  test("13. Improved modules: paraf banyak halaman + Meterai, Compare ringkasan, palette document search, batch presets, viewer bookmarks", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    // --- Paraf banyak halaman + Meterai ---
    const threePagePdf = await createTextPdf(["Satu", "Dua", "Tiga"]);
    await page.goto("/sign");
    await uploadPdf(
      page.locator('input[type="file"]').first(),
      threePagePdf,
      "tiga.pdf",
    );
    await page.getByRole("button", { name: "Ketik", exact: true }).click();
    await page.getByLabel("Ketik nama atau paraf").fill("AB");
    await expect(page.getByAltText("Pratinjau ketik")).toBeVisible();
    await page.getByRole("button", { name: "Paraf Banyak Halaman" }).click();
    await page.getByLabel("Mode halaman").selectOption("all");
    await expect(page.getByLabel("Posisi Meterai")).toBeVisible();
    await expect(page.getByLabel("Halaman Meterai")).toBeVisible();
    await page.getByLabel("Tampilkan panduan area Meterai").check();
    await page
      .getByRole("button", { name: "Terapkan Paraf ke Banyak Halaman" })
      .click();
    const parafDl = await downloadFromRelayBar(page);
    const parafDoc = await PDFDocument.load(parafDl.bytes);
    expect(parafDoc.getPageCount()).toBe(3);

    // --- Compare: Ringkasan Perubahan ---
    const compA = await createTextPdf(["Versi Asli"]);
    const compB = await createTextPdf(["Versi Revisi Berbeda"]);
    await page.goto("/compare");
    await uploadPdf(
      page.locator('input[type="file"]').first(),
      compA,
      "ca.pdf",
    );
    await expect(page.getByText("ca.pdf", { exact: true })).toBeVisible();
    await uploadPdf(
      page.locator('input[type="file"]').first(),
      compB,
      "cb.pdf",
    );
    await expect(page.getByText("cb.pdf", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Ringkasan Perubahan" }).click();
    await expect(page.getByText("Tabel Ringkasan Perubahan")).toBeVisible();
    await expect(
      page
        .locator("tbody tr td")
        .filter({ hasText: /^(Sama|Berubah|Banyak Berubah)$/ })
        .first(),
    ).toBeVisible({ timeout: 30000 });

    // --- Palette document search ---
    const searchPdf = await createTextPdf(["Anggaran Pondasi Kolom Utama"]);
    await page.goto("/");
    await uploadPdf(
      page.locator('input[type="file"]').first(),
      searchPdf,
      "cari-palet.pdf",
    );
    await expect(page.getByText("cari-palet.pdf").first()).toBeVisible();
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", {
      name: "Palet perintah navigasi",
    });
    await expect(palette).toBeVisible();
    await palette.getByPlaceholder(/Cari alat PDF/i).fill("Pondasi");
    const docSection = palette.getByRole("region", {
      name: "Di dokumen aktif",
    });
    await expect(docSection).toBeVisible();
    await docSection.getByRole("button", { name: /Halaman 1/ }).click();
    await expect(page).toHaveURL(/\/viewer$/);

    // --- Batch presets ---
    await page.goto("/batch");
    await page.getByLabel("Nama preset").fill("Preset Uji E2E");
    await page.getByRole("button", { name: "Simpan Preset" }).click();
    await expect(
      page.getByLabel("Muat preset").locator("option", {
        hasText: "Preset Uji E2E",
      }),
    ).toHaveCount(1);
    await page.getByLabel("Muat preset").selectOption("Paket Lelang Standar");
    await expect(page.getByLabel("Watermark", { exact: true })).toBeChecked();
    await expect(page.getByLabel("Teks watermark")).toHaveValue(
      "DOKUMEN PENAWARAN",
    );

    // --- Viewer bookmarks ---
    const outlineDoc = await PDFDocument.create();
    outlineDoc.addPage([595, 842]);
    outlineDoc.addPage([595, 842]);
    applyPdfOutlines(outlineDoc, [
      { title: "Bab Pendahuluan", pageIndex: 0 },
      { title: "Bab Penutup", pageIndex: 1 },
    ]);
    const outlinePdf = Buffer.from(await outlineDoc.save());
    await page.goto("/viewer");
    await uploadPdf(
      page.locator('input[type="file"]'),
      outlinePdf,
      "outline.pdf",
    );
    await expect(page.getByRole("button", { name: /Bookmark/ })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Bab Pendahuluan/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Bab Penutup/ }),
    ).toBeVisible();

    // --- OCR RAB preset + skew slider ---
    await page.goto("/ocr");
    await uploadPdf(
      page.locator('input[type="file"]'),
      threePagePdf,
      "ocr_rab.pdf",
    );
    await page
      .getByRole("button", { name: /Tabel ke Spreadsheet \(\.csv\)/ })
      .click();
    await expect(
      page.getByRole("button", { name: /RAB \/ Daftar Kuantitas/ }),
    ).toBeVisible();
    await expect(page.getByLabel(/Luruskan miring/)).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });

  test("14. JSA K3 & Design/Print modules (JSA, Booklet, Bleed, Grayscale DPI, Contact Sheet)", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    const permitNo = "PTW-K3-2026-09";
    await page.goto("/jsa");
    await expect(
      page.getByRole("heading", { name: "Pembuat JSA & Izin Kerja K3" }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Kerja Ketinggian/ }).click();
    await page.getByLabel("Nomor Izin", { exact: true }).fill(permitNo);
    await page
      .getByLabel("Nama Proyek", { exact: true })
      .fill("Proyek Erection Precast");
    await page
      .getByLabel("Lokasi / Zona Kerja", { exact: true })
      .fill("Zona B Lantai 4");
    await page
      .getByLabel("Kontraktor / Subkontraktor", { exact: true })
      .fill("PT Karya Beton");
    await page
      .getByLabel("Pengawas K3 (HSE Officer)", { exact: true })
      .fill("Budi Santoso");
    await page
      .getByLabel("Pelaksana Lapangan", { exact: true })
      .fill("Andi Wijaya");
    await page
      .getByLabel("Penanggung Jawab Area", { exact: true })
      .fill("Hendra Pratama");
    await page
      .getByLabel("Ringkasan Pekerjaan", { exact: true })
      .fill("Pemasangan panel dinding precast pada ketinggian 8 meter.");
    await page.getByRole("button", { name: "Buat PDF JSA & Izin K3" }).click();
    const { bytes: jsaBytes } = await downloadFromRelayBar(page);
    const jsaText = (await extractPdfPagesText(jsaBytes)).join(" ");
    expect(jsaText).toContain("JOB SAFETY ANALYSIS");
    expect(jsaText).toContain(permitNo);

    const sixPagePdf = await createTextPdf([
      "H1",
      "H2",
      "H3",
      "H4",
      "H5",
      "H6",
    ]);
    await page.goto("/booklet");
    await uploadPdf(
      page.locator('input[type="file"]'),
      sixPagePdf,
      "brosur-6hal.pdf",
    );
    await expect(
      page.getByRole("heading", { name: "Urutan Lembar Cetak" }),
    ).toBeVisible();
    await expect(page.locator("table tbody tr")).toHaveCount(4);
    await page.getByRole("button", { name: "Buat PDF Booklet" }).click();
    const { bytes: bookletBytes } = await downloadFromRelayBar(page);
    const bookletDoc = await PDFDocument.load(bookletBytes);
    expect(bookletDoc.getPageCount()).toBe(4);

    const a4Pdf = await createTextPdf(["Desain Brosur A4"], {
      pageSizes: [[595.28, 841.89]],
    });
    await page.goto("/bleed");
    await uploadPdf(page.locator('input[type="file"]'), a4Pdf, "desain-a4.pdf");
    await page.getByRole("button", { name: /3 mm Standar Brosur/ }).click();
    await page
      .getByRole("button", { name: "Tambahkan Bleed & Garis Potong" })
      .click();
    const { bytes: bleedBytes } = await downloadFromRelayBar(page);
    const bleedDoc = await PDFDocument.load(bleedBytes);
    expect(bleedDoc.getPageCount()).toBe(1);
    const bleedSize = bleedDoc.getPage(0).getSize();
    expect(bleedSize.width).toBeGreaterThan(595.28);
    expect(bleedSize.height).toBeGreaterThan(841.89);

    const vectorPdf = await createTextPdf(["Dokumen Vektor Preflight"]);
    await page.goto("/print-check");
    await uploadPdf(
      page.locator('input[type="file"]'),
      vectorPdf,
      "vektor.pdf",
    );
    await page.getByRole("button", { name: "Periksa Resolusi Gambar" }).click();
    await expect(
      page.getByText(
        "PDF berbasis vektor penuh (tajam di semua ukuran cetak).",
      ),
    ).toBeVisible();
    const graySection = page.getByRole("region", {
      name: "Konversi ke Grayscale atau Hitam Putih",
    });
    await graySection
      .getByRole("button", { name: "150 DPI", exact: true })
      .click();
    await graySection
      .getByRole("button", { name: "Konversi ke Grayscale PDF" })
      .click();
    const { bytes: grayBytes } = await downloadFromRelayBar(page);
    const grayDoc = await PDFDocument.load(grayBytes);
    expect(grayDoc.getPageCount()).toBe(1);

    const pngBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADklEQVR4nGP4z8DwH4kBAL7fB/2pY2uLAAAAAElFTkSuQmCC",
      "base64",
    );
    await page.goto("/contact-sheet");
    await page.locator('input[type="file"][accept*="image/"]').setInputFiles([
      { name: "mood-1.png", mimeType: "image/png", buffer: pngBytes },
      { name: "mood-2.png", mimeType: "image/png", buffer: pngBytes },
    ]);
    await expect(page.getByText("Daftar Item (2)")).toBeVisible();
    await page.getByRole("button", { name: "Buat PDF Contact Sheet" }).click();
    const { bytes: contactSheetBytes } = await downloadFromRelayBar(page);
    const contactSheetDoc = await PDFDocument.load(contactSheetBytes);
    expect(contactSheetDoc.getPageCount()).toBe(1);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("15. Academic & student modules (Format Skripsi, Slide ke Catatan, Pisah Buku Scan, Flashcard Belajar)", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    const skripsiPdf = await createTextPdf([
      "Sampul",
      "Pengesahan",
      "Kata Pengantar",
      "BAB I PENDAHULUAN",
    ]);
    await page.goto("/skripsi");
    await uploadPdf(
      page.locator('input[type="file"]'),
      skripsiPdf,
      "naskah-skripsi.pdf",
    );
    await expect(page.getByText("Hal 2:").locator("..")).toContainText("ii");
    await expect(page.getByText("Hal 3:").locator("..")).toContainText("iii");
    await expect(page.getByText("Hal 4:").locator("..")).toContainText("1");
    await page.getByRole("button", { name: "Terapkan Format Skripsi" }).click();
    const { bytes: skripsiBytes } = await downloadFromRelayBar(page);
    const skripsiTexts = await extractPdfPagesText(skripsiBytes);
    expect(skripsiTexts).toHaveLength(4);
    expect(skripsiTexts[1] ?? "").toContain("ii");
    expect(skripsiTexts[3] ?? "").toContain("1");

    const slidesPdf = await createTextPdf([
      "Slide 1",
      "Slide 2",
      "Slide 3",
      "Slide 4",
    ]);
    await page.goto("/handout");
    await uploadPdf(
      page.locator('input[type="file"]'),
      slidesPdf,
      "kuliah-4slide.pdf",
    );
    await page.getByRole("button", { name: "Buat Lembar Catatan PDF" }).click();
    const { bytes: handoutBytes } = await downloadFromRelayBar(page);
    const handoutDoc = await PDFDocument.load(handoutBytes);
    expect(handoutDoc.getPageCount()).toBe(Math.ceil(4 / 3));

    const scanBookDoc = await PDFDocument.create();
    const scanFont = await scanBookDoc.embedFont(StandardFonts.HelveticaBold);
    const spreadPage = scanBookDoc.addPage([1190, 842]);
    // Dark body blocks ensure page 1 stays well above the 0.4% blank-page ink threshold.
    spreadPage.drawRectangle({
      x: 80,
      y: 200,
      width: 400,
      height: 180,
      color: rgb(0.15, 0.15, 0.15),
    });
    spreadPage.drawRectangle({
      x: 700,
      y: 200,
      width: 400,
      height: 180,
      color: rgb(0.15, 0.15, 0.15),
    });
    spreadPage.drawText("HALAMAN KIRI", {
      x: 100,
      y: 700,
      size: 28,
      font: scanFont,
    });
    spreadPage.drawText("HALAMAN KANAN", {
      x: 700,
      y: 700,
      size: 28,
      font: scanFont,
    });
    scanBookDoc.addPage([595, 842]);
    const scanBookPdf = Buffer.from(await scanBookDoc.save());

    await page.goto("/book-split");
    await uploadPdf(
      page.locator('input[type="file"]'),
      scanBookPdf,
      "buku-scan.pdf",
    );
    await page.getByRole("button", { name: "Pindai Halaman Kosong" }).click();
    await expect(
      page.getByText("1 dari 2 halaman ditandai untuk dihapus"),
    ).toBeVisible();
    await expect(page.getByText("Hal. 2")).toBeVisible();
    await page.getByRole("button", { name: "Proses Buku Scan" }).click();
    const { bytes: bookSplitBytes } = await downloadFromRelayBar(page);
    const bookSplitDoc = await PDFDocument.load(bookSplitBytes);
    expect(bookSplitDoc.getPageCount()).toBe(2);

    const flashcardSrcDoc = await PDFDocument.create();
    const fcFont = await flashcardSrcDoc.embedFont(StandardFonts.Helvetica);
    const fcPage = flashcardSrcDoc.addPage([595, 842]);
    fcPage.drawText(
      "Beton Pracetak: Elemen beton yang dicetak di pabrik sebelum dipasang.",
      { x: 48, y: 740, size: 12, font: fcFont },
    );
    fcPage.drawText(
      "Slump Test: Pengujian kelecakan beton segar sebelum pengecoran.",
      { x: 48, y: 710, size: 12, font: fcFont },
    );
    const flashcardSrcPdf = Buffer.from(await flashcardSrcDoc.save());

    await page.goto("/flashcard");
    await uploadPdf(
      page.locator('input[type="file"]'),
      flashcardSrcPdf,
      "materi-beton.pdf",
    );
    await expect(
      page.getByLabel("Depan (Pertanyaan / Istilah)").first(),
    ).toHaveValue("Beton Pracetak");
    await expect(
      page.getByLabel("Depan (Pertanyaan / Istilah)").nth(1),
    ).toHaveValue("Slump Test");

    const ankiCsvPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Unduh CSV Anki (.csv)" }).click();
    const ankiCsvDownload = await ankiCsvPromise;
    expect(ankiCsvDownload.suggestedFilename()).toMatch(/\.csv$/i);

    await page
      .getByRole("button", { name: "Buat PDF Kartu Cetak (Duplex)" })
      .click();
    const { bytes: flashcardBytes } = await downloadFromRelayBar(page);
    const flashcardDoc = await PDFDocument.load(flashcardBytes);
    expect(flashcardDoc.getPageCount()).toBe(2);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("16. One-click sample PDF loaders across academic and project tools", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/skripsi");
    await page.getByRole("button", { name: "Muat Contoh PDF" }).click();
    await expect(page.getByText("6 halaman", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Terapkan Format Skripsi" }).click();
    const { bytes: skripsiBytes } = await downloadFromRelayBar(page);
    const skripsiDoc = await PDFDocument.load(skripsiBytes);
    expect(skripsiDoc.getPageCount()).toBe(6);

    await page.goto("/takeoff");
    await page.getByRole("button", { name: "Muat Contoh PDF" }).click();
    await waitForCanvasSized(page.locator("canvas").first());
    await waitForCanvasSized(page.locator("canvas.cursor-crosshair"));

    await page.goto("/audit");
    await page.getByRole("button", { name: "Muat Contoh 3 File LPSE" }).click();
    await expect(page.locator("table tbody tr")).toHaveCount(3);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("17. Academic tools: Revisi Dosen, Mode Baca & Slide, and Jurnal ke HP", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/revisi-dosen");
    await page.getByRole("button", { name: "Muat Contoh PDF" }).click();
    const noteItems = page.getByRole("main").locator("ul > li");
    await expect(noteItems).toHaveCount(4);
    await expect(noteItems.filter({ hasText: "Dr. Budi Santoso" })).toHaveCount(
      4,
    );
    await expect(page.getByText("0 / 4 selesai")).toBeVisible();
    await noteItems.first().locator('input[type="checkbox"]').check();
    await expect(page.getByText("1 / 4 selesai")).toBeVisible();
    await page
      .getByRole("button", { name: "Buat PDF Checklist Revisi" })
      .click();
    const { bytes: advisorBytes } = await downloadFromRelayBar(page);
    const advisorText = (await extractPdfPagesText(advisorBytes)).join(" ");
    expect(advisorText).toContain("Dr. Budi Santoso");
    expect(advisorText).toContain("[x]");

    await page.goto("/invert-pdf");
    await page.getByRole("button", { name: "Muat Contoh PDF" }).click();
    await waitForCanvasSized(page.locator("canvas").nth(0));
    await waitForCanvasSized(page.locator("canvas").nth(1));
    await page
      .getByRole("button", { name: "Konversi Semua Halaman (3 Hal.)" })
      .click();
    const { bytes: colorModeBytes } = await downloadFromRelayBar(page);
    const colorModeDoc = await PDFDocument.load(colorModeBytes);
    expect(colorModeDoc.getPageCount()).toBe(3);

    await page.goto("/jurnal-mobile");
    await page.getByRole("button", { name: "Muat Contoh PDF" }).click();
    await expect(page.getByText(/2 halaman sumber/)).toBeVisible();
    await page
      .getByRole("button", { name: "Konversi ke PDF Layar HP" })
      .click();
    const { bytes: mobileBytes } = await downloadFromRelayBar(page);
    const mobileDoc = await PDFDocument.load(mobileBytes);
    expect(mobileDoc.getPageCount()).toBeGreaterThan(2);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("18. Academic tools: Sitasi & DOI, Ringkasan Ujian, Pembuat Ujian, and Ekstrak Jurnal", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/sitasi");
    await page.getByRole("button", { name: "Muat Contoh PDF" }).click();
    await expect(
      page.getByRole("button", { name: /10\.1109\/JSEN\.2025\.004218/ }),
    ).toBeVisible();
    const citationPreview = page.getByRole("main").locator("pre");
    await page.getByRole("tab", { name: "BibTeX" }).click();
    await expect(citationPreview).toContainText(/@(?:article|book|misc)\{/);
    await expect(citationPreview).toContainText("10.1109/JSEN.2025.004218");
    await page.getByRole("tab", { name: "RIS" }).click();
    await expect(citationPreview).toContainText("TY  -");
    await expect(citationPreview).toContainText("ER  -");
    await page.getByRole("button", { name: "Buat PDF Daftar Pustaka" }).click();
    const { bytes: citationPdfBytes } = await downloadFromRelayBar(page);
    const citationDoc = await PDFDocument.load(citationPdfBytes);
    expect(citationDoc.getPageCount()).toBeGreaterThanOrEqual(1);

    await page.goto("/cheat-sheet");
    await page
      .getByRole("button", { name: "Muat Contoh Materi Ujian" })
      .click();
    await page
      .getByRole("button", { name: "Buat PDF Lembar Ringkasan" })
      .click();
    const { bytes: cheatSheetBytes } = await downloadFromRelayBar(page);
    const cheatSheetDoc = await PDFDocument.load(cheatSheetBytes);
    expect(cheatSheetDoc.getPageCount()).toBeGreaterThanOrEqual(1);

    await page.goto("/lembar-ujian");
    await page.getByRole("button", { name: "Muat Contoh Soal Ujian" }).click();
    await page.getByLabel(/Buat Paket B/).check();
    await page.getByLabel(/Sertakan Lembar Jawaban \(LJK\)/).check();
    await page
      .getByRole("button", { name: "Buat Lembar Ujian & Kunci Jawaban" })
      .click();
    const { bytes: paketABytes } = await downloadFromRelayBar(page);
    const paketADoc = await PDFDocument.load(paketABytes);
    expect(paketADoc.getPageCount()).toBeGreaterThanOrEqual(2);

    const answerKeyPromise = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Unduh Kunci Jawaban (PDF)" })
      .click();
    const answerKeyDownload = await answerKeyPromise;
    const answerKeyPath = await answerKeyDownload.path();
    if (!answerKeyPath) {
      throw new Error("Answer key downloaded file path is unavailable");
    }
    const answerKeyBytes = new Uint8Array(await readFile(answerKeyPath));
    const answerKeyDoc = await PDFDocument.load(answerKeyBytes);
    expect(answerKeyDoc.getPageCount()).toBeGreaterThanOrEqual(1);

    await page.goto("/ekstrak-jurnal");
    await page.getByRole("button", { name: "Muat Contoh PDF" }).click();
    await expect(
      page.getByRole("heading", {
        name: /Struktur Bagian Jurnal \([1-9]\d*\)/,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: /Tabel Angka Terdeteksi \([1-9]\d*\)/,
      }),
    ).toBeVisible();
    const extractedTable = page.getByRole("main").locator("table").first();
    await expect(extractedTable).toBeVisible();
    await expect(extractedTable).toContainText("ResNet-50");
    const mdPreview = page.getByLabel("Pratinjau Markdown hasil ekstraksi");
    await expect(mdPreview).toBeVisible();
    const mdValue = await mdPreview.inputValue();
    expect(mdValue).toMatch(/Abstract|Abstrak/i);
    expect(mdValue).toMatch(/Methodology|Metodologi/i);
    expect(mdValue).toMatch(/Results|Hasil/i);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("19. Dedicated Gambar ke PDF, Convert tab reuse, and maximal Compress PDF modes", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/image-to-pdf");
    await expect(
      page.getByRole("heading", { name: "Gambar ke PDF" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Muat Contoh 4 Gambar" }).click();
    await expect(
      page.getByRole("button", { name: "Konversi ke PDF (4 gambar)" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Putar contoh-01-sampul.png" })
      .click();
    await page
      .getByRole("button", { name: "Konversi ke PDF (4 gambar)" })
      .click();
    const { bytes: imgPdfBytes } = await downloadFromRelayBar(page);
    const imgDoc = await PDFDocument.load(imgPdfBytes);
    expect(imgDoc.getPageCount()).toBe(4);
    const p1 = imgDoc.getPage(0).getSize();
    const p2 = imgDoc.getPage(1).getSize();
    expect(p1.width).toBeGreaterThan(p1.height);
    expect(p2.width).toBeGreaterThan(p2.height);

    await page.goto("/convert");
    await page.getByRole("button", { name: "Gambar ke PDF" }).click();
    await expect(
      page.getByRole("button", { name: "Muat Contoh 4 Gambar" }),
    ).toBeVisible();

    const samplePdf = await createTextPdf(["Uji Kompres Target 1 MB"]);
    await page.goto("/compress");
    await uploadPdf(
      page.locator('input[type="file"]'),
      samplePdf,
      "kompres-target.pdf",
    );
    await page.getByRole("button", { name: /Target Ukuran/ }).click();
    await page.getByRole("button", { name: /^1 MB\b/ }).click();
    await page.getByRole("button", { name: "Kompres PDF" }).click();
    const { bytes: targetBytes } = await downloadFromRelayBar(page);
    const targetDoc = await PDFDocument.load(targetBytes);
    expect(targetDoc.getPageCount()).toBe(1);
    await expect(page.getByText(/Lolos Target Ukuran <= 1 MB/)).toBeVisible();

    await page.getByRole("button", { name: /Kuat \(Scan & Gambar\)/ }).click();
    await expect(page.getByLabel(/Ubah ke Grayscale/)).toBeVisible();
    await page.getByRole("button", { name: "Kompres PDF" }).click();
    const { bytes: rasterBytes } = await downloadFromRelayBar(page);
    const rasterDoc = await PDFDocument.load(rasterBytes);
    expect(rasterDoc.getPageCount()).toBe(1);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("20. Welcome guide modal, don't ask again, Daftar Fitur TOC, and AI Agent docs page", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/");
    const welcomeDialog = page.getByRole("dialog", {
      name: "Selamat Datang di PDF Studio",
    });
    await expect(welcomeDialog).toBeVisible();
    await welcomeDialog.getByLabel("Jangan tanyakan lagi").check();
    await welcomeDialog
      .getByRole("button", { name: "Buka Dokumentasi AI Agent" })
      .click();
    await expect(welcomeDialog).toBeHidden();
    await expect(page).toHaveURL(/\/ai-docs$/);
    await expect(
      page.getByRole("heading", { name: "Panduan & Dokumentasi AI Agent" }),
    ).toBeVisible();

    await page.reload();
    await expect(welcomeDialog).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Panduan & Dokumentasi AI Agent" }),
    ).toBeVisible();

    await page
      .getByRole("button", { name: /Browser Bridge/ })
      .first()
      .click();
    await expect(page.getByText("compress_target").first()).toBeVisible();

    await page.getByRole("button", { name: "Lihat Daftar Fitur" }).click();
    await expect(page).toHaveURL(/\/fitur$/);
    await expect(
      page.getByRole("heading", { name: "Daftar Fitur & Daftar Isi" }),
    ).toBeVisible();
    await expect(page.getByText(/54 alat/).first()).toBeVisible();

    await page.getByRole("button", { name: "Panduan penggunaan" }).click();
    await expect(welcomeDialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(welcomeDialog).toBeHidden();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("21. New tools: Invoice & Kwitansi, Pembuat CV ATS, Cover Skripsi, and Audit Skripsi", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/invoice");
    await expect(
      page.getByRole("heading", { name: "Pembuat Invoice & Kwitansi PDF" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Muat Contoh Invoice" }).click();
    await page.getByRole("button", { name: "Buat Invoice PDF" }).click();
    const { bytes: invoiceBytes } = await downloadFromRelayBar(page);
    const invoiceDoc = await PDFDocument.load(invoiceBytes);
    expect(invoiceDoc.getPageCount()).toBeGreaterThanOrEqual(1);
    const invoiceText = (await extractPdfPagesText(invoiceBytes)).join(" ");
    expect(invoiceText).toContain("INV/BPN/2026/12/042");
    expect(invoiceText).toContain("PT Beton Pracetak Nusantara");

    await page.getByRole("tab", { name: "Kwitansi Pembayaran" }).click();
    await page.getByRole("button", { name: "Muat Contoh Kwitansi" }).click();
    await page.getByRole("button", { name: "Buat Kwitansi PDF" }).click();
    const { bytes: kwitansiBytes } = await downloadFromRelayBar(page);
    const kwitansiDoc = await PDFDocument.load(kwitansiBytes);
    expect(kwitansiDoc.getPageCount()).toBeGreaterThanOrEqual(1);
    const kwitansiText = (await extractPdfPagesText(kwitansiBytes)).join(" ");
    expect(kwitansiText).toContain("KWT/BPN/2026/12/019");

    await page.goto("/cv-ats");
    await expect(
      page.getByRole("heading", { name: "Pembuat CV ATS-Friendly" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Muat Contoh CV" }).click();
    await page.getByRole("button", { name: "Buat CV PDF" }).click();
    const { bytes: cvBytes } = await downloadFromRelayBar(page);
    const cvDoc = await PDFDocument.load(cvBytes);
    expect(cvDoc.getPageCount()).toBeGreaterThanOrEqual(1);
    const cvText = (await extractPdfPagesText(cvBytes)).join(" ");
    expect(cvText).toMatch(/RINGKASAN|PENGALAMAN/);

    await page.goto("/cover-skripsi");
    await expect(
      page.getByRole("heading", {
        name: "Pembuat Cover & Lembar Pengesahan",
      }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Muat Contoh Data Skripsi" })
      .click();
    await page
      .getByRole("button", { name: "Buat Cover & Lembar Pengesahan (PDF)" })
      .click();
    const { bytes: coverBytes } = await downloadFromRelayBar(page);
    const coverDoc = await PDFDocument.load(coverBytes);
    expect(coverDoc.getPageCount()).toBe(3);
    for (const coverPage of coverDoc.getPages()) {
      const { width, height } = coverPage.getSize();
      expect(Math.abs(width - 595.28)).toBeLessThan(2);
      expect(Math.abs(height - 841.89)).toBeLessThan(2);
    }

    await page.goto("/audit-skripsi");
    await expect(
      page.getByRole("heading", {
        name: "Audit Kesiapan Skripsi & Turnitin",
      }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Muat Contoh PDF" }).click();
    await expect(
      page.getByRole("heading", { name: /^(Siap Unggah|Perlu Perbaikan)$/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Checklist Kesiapan" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Buat Laporan Audit (PDF)" })
      .click();
    const { bytes: auditBytes } = await downloadFromRelayBar(page);
    const auditDoc = await PDFDocument.load(auditBytes);
    expect(auditDoc.getPageCount()).toBeGreaterThanOrEqual(1);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
