import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  AGENT_COMMAND_CATALOG,
  getAgentCommandsForRoute,
} from "../src/agent/catalog";
import { executeAgentCommand, listAgentCommands } from "../src/agent/registry";
import { generateSampleImageFiles } from "../src/lib/image-to-pdf";
import { APP_ROUTES } from "../src/routes";

let tempDir = "";
let skripsiPath = "";
let advisorPath = "";
let journalPath = "";
let formPath = "";
let samplePngPath = "";

const CLI_ENTRY = path.resolve(process.cwd(), "src/agent/cli.ts");
const MCP_ENTRY = path.resolve(process.cwd(), "src/agent/mcp-server.ts");

async function runCli(args: string[]): Promise<{
  exitCode: number;
  stdout: string;
  stderr: string;
}> {
  const proc = Bun.spawn(["bun", CLI_ENTRY, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { exitCode, stdout, stderr };
}

async function runMcpSession(
  messages: unknown[],
): Promise<Array<Record<string, unknown>>> {
  const proc = Bun.spawn(["bun", MCP_ENTRY], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  const payload = `${messages.map((msg) => JSON.stringify(msg)).join("\n")}\n`;
  proc.stdin.write(payload);
  proc.stdin.end();
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  expect(exitCode).toBe(0);
  expect(stderr).toBe("");
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), "pdf-studio-agent-"));
  skripsiPath = path.join(tempDir, "skripsi.pdf");
  advisorPath = path.join(tempDir, "advisor.pdf");
  journalPath = path.join(tempDir, "journal.pdf");
  formPath = path.join(tempDir, "form.pdf");
  samplePngPath = path.join(tempDir, "sample.png");

  await executeAgentCommand("sample_pdf", {
    id: "skripsi-draft",
    output: skripsiPath,
  });
  await executeAgentCommand("sample_pdf", {
    id: "advisor-annotated",
    output: advisorPath,
  });
  await executeAgentCommand("sample_pdf", {
    id: "two-column-journal",
    output: journalPath,
  });
  await executeAgentCommand("sample_pdf", {
    id: "form-sample",
    output: formPath,
  });

  const sampleImages = generateSampleImageFiles();
  const firstImg = sampleImages[0];
  if (!firstImg) {
    throw new Error("Sample image fixture missing.");
  }
  await writeFile(samplePngPath, new Uint8Array(await firstImg.arrayBuffer()));
});

afterAll(async () => {
  if (tempDir) {
    await rm(tempDir, { recursive: true, force: true });
  }
});

describe("AGENT_COMMAND_CATALOG", () => {
  test("contains 39 unique commands with valid routes and modes", () => {
    const validRoutes = new Set(APP_ROUTES.map((route) => route.path));
    const names = AGENT_COMMAND_CATALOG.map((cmd) => cmd.name);
    const uniqueNames = new Set(names);

    expect(AGENT_COMMAND_CATALOG.length).toBe(39);
    expect(uniqueNames.size).toBe(AGENT_COMMAND_CATALOG.length);

    for (const cmd of AGENT_COMMAND_CATALOG) {
      expect(validRoutes.has(cmd.routePath)).toBe(true);
      expect(["bun", "browser"]).toContain(cmd.mode);
      expect(cmd.description.length).toBeGreaterThan(5);
      expect(cmd.exampleCli.length).toBeGreaterThan(5);
      expect(() => JSON.parse(cmd.exampleJson)).not.toThrow();
    }
  });

  test("matches registry commands and stays browser-safe", async () => {
    const registryNames = listAgentCommands().map((cmd) => cmd.meta.name);
    const catalogNames = AGENT_COMMAND_CATALOG.map((cmd) => cmd.name);
    expect(registryNames).toEqual(catalogNames);

    const compressCommands = getAgentCommandsForRoute("/compress");
    expect(compressCommands.map((cmd) => cmd.name)).toEqual([
      "compress_lossless",
      "compress_target",
    ]);

    const catalogSource = await readFile(
      path.resolve(process.cwd(), "src/agent/catalog.ts"),
      "utf8",
    );
    expect(catalogSource).not.toContain("node:");
    expect(catalogSource).not.toMatch(/from\s+["']bun["']/);
  });
});

describe("Agent command registry execution", () => {
  test("pdf_info, watermark, merge, split, and extract_text workflow", async () => {
    const info = await executeAgentCommand("pdf_info", { input: skripsiPath });
    expect(info.pageCount).toBe(6);
    expect(info.isEncrypted).toBe(false);
    expect(Array.isArray(info.pages)).toBe(true);

    const watermarkedPath = path.join(tempDir, "watermarked.pdf");
    const watermarkRes = await executeAgentCommand("watermark", {
      input: skripsiPath,
      output: watermarkedPath,
      text: "DRAFT TEST",
    });
    expect(watermarkRes.pageCount).toBe(6);
    expect(existsSync(watermarkedPath)).toBe(true);

    const mergedPath = path.join(tempDir, "merged.pdf");
    const mergeRes = await executeAgentCommand("merge", {
      inputs: [skripsiPath, watermarkedPath],
      output: mergedPath,
      autoOutlines: true,
    });
    expect(mergeRes.pageCount).toBe(12);
    expect(mergeRes.outlineCount).toBe(2);

    const splitPath = path.join(tempDir, "split.pdf");
    const splitRes = await executeAgentCommand("split", {
      input: mergedPath,
      pages: "1-2,7",
      output: splitPath,
    });
    expect(splitRes.pageCount).toBe(3);

    const textRes = await executeAgentCommand("extract_text", {
      input: splitPath,
      pages: "1",
    });
    expect(textRes.pageCount).toBe(3);
    expect(String(textRes.fullText).toUpperCase()).toContain("SKRIPSI");
  });

  test("organize, crop, resize, header_footer, page_numbers, metadata, and flatten", async () => {
    const organizedPath = path.join(tempDir, "organized.pdf");
    const orgRes = await executeAgentCommand("organize", {
      input: skripsiPath,
      order: [2, 1],
      rotations: { "2": 90 },
      output: organizedPath,
    });
    expect(orgRes.pageCount).toBe(2);
    const orgInfo = await executeAgentCommand("pdf_info", {
      input: organizedPath,
    });
    const orgPages = orgInfo.pages as Array<{ rotation: number }>;
    expect(orgPages[0]?.rotation).toBe(90);

    const croppedPath = path.join(tempDir, "cropped.pdf");
    const cropRes = await executeAgentCommand("crop", {
      input: organizedPath,
      topMm: 5,
      rightMm: 5,
      bottomMm: 5,
      leftMm: 5,
      output: croppedPath,
    });
    expect(cropRes.pageCount).toBe(2);

    const resizedPath = path.join(tempDir, "resized.pdf");
    const resizeRes = await executeAgentCommand("resize", {
      input: croppedPath,
      paperSize: "A4",
      orientation: "landscape",
      mode: "fit",
      output: resizedPath,
    });
    expect(resizeRes.pageCount).toBe(2);

    const hfPath = path.join(tempDir, "hf.pdf");
    await executeAgentCommand("header_footer", {
      input: resizedPath,
      topLeft: "Header Test",
      bottomRight: "Hal {page}/{total}",
      output: hfPath,
    });
    expect(existsSync(hfPath)).toBe(true);

    const numberedPath = path.join(tempDir, "numbered.pdf");
    await executeAgentCommand("page_numbers", {
      input: hfPath,
      format: "page-of-total",
      position: "bottom-center",
      output: numberedPath,
    });
    expect(existsSync(numberedPath)).toBe(true);

    const metaPath = path.join(tempDir, "meta.pdf");
    const setMeta = await executeAgentCommand("metadata", {
      input: numberedPath,
      title: "Judul Uji",
      author: "Agent Tester",
      output: metaPath,
    });
    expect((setMeta.metadata as { title: string }).title).toBe("Judul Uji");

    const cleanMetaPath = path.join(tempDir, "meta-clean.pdf");
    const clearMeta = await executeAgentCommand("metadata", {
      input: metaPath,
      clear: true,
      output: cleanMetaPath,
    });
    expect((clearMeta.metadata as { author: string }).author).toBe("");

    const flatPath = path.join(tempDir, "flat.pdf");
    const flatRes = await executeAgentCommand("flatten", {
      input: formPath,
      output: flatPath,
    });
    expect(Number(flatRes.fieldCount)).toBeGreaterThan(0);
    const flatInfo = await executeAgentCommand("pdf_info", { input: flatPath });
    expect(flatInfo.hasForm).toBe(false);
  });

  test("image_to_pdf, compress_lossless, booklet, bleed, skripsi, and journal_mobile", async () => {
    const imgPdfPath = path.join(tempDir, "from-image.pdf");
    const imgRes = await executeAgentCommand("image_to_pdf", {
      inputs: [samplePngPath],
      output: imgPdfPath,
      paperSize: "A4",
      orientation: "auto",
      marginMm: 10,
      fitMode: "contain",
      rotation: 0,
    });
    expect(imgRes.pageCount).toBe(1);

    const compressedPath = path.join(tempDir, "compressed.pdf");
    const compRes = await executeAgentCommand("compress_lossless", {
      input: skripsiPath,
      output: compressedPath,
    });
    expect(Number(compRes.afterBytes)).toBeGreaterThan(0);

    const bookletPath = path.join(tempDir, "booklet.pdf");
    const bookletRes = await executeAgentCommand("booklet", {
      input: skripsiPath,
      output: bookletPath,
    });
    expect(Number(bookletRes.sheetCount)).toBe(2);

    const bleedPath = path.join(tempDir, "bleed.pdf");
    const bleedRes = await executeAgentCommand("bleed", {
      input: imgPdfPath,
      bleedMm: 3,
      output: bleedPath,
    });
    expect(bleedRes.pageCount).toBe(1);

    const skripsiOutPath = path.join(tempDir, "skripsi-formatted.pdf");
    const skripsiRes = await executeAgentCommand("skripsi", {
      input: skripsiPath,
      output: skripsiOutPath,
    });
    expect(skripsiRes.pageCount).toBe(6);

    const mobilePath = path.join(tempDir, "journal-mobile.pdf");
    const mobileRes = await executeAgentCommand("journal_mobile", {
      input: journalPath,
      output: mobilePath,
    });
    expect(Number(mobileRes.outputPages)).toBeGreaterThan(
      Number(mobileRes.sourcePages),
    );
  });

  test("citation, journal_extract, advisor_notes, cheat_sheet, exam_sheet, and audit_lpse", async () => {
    const citRes = await executeAgentCommand("citation", {
      input: journalPath,
    });
    expect(typeof citRes.apa7).toBe("string");
    expect(typeof citRes.ieee).toBe("string");
    expect(String(citRes.bibtex)).toContain("@");
    expect(String(citRes.ris)).toContain("TY  - ");

    const mdPath = path.join(tempDir, "journal.md");
    const extractRes = await executeAgentCommand("journal_extract", {
      input: journalPath,
      output: mdPath,
    });
    expect(Number(extractRes.sectionCount)).toBeGreaterThan(0);
    expect(existsSync(mdPath)).toBe(true);

    const notesJson = path.join(tempDir, "notes.json");
    const notesCsv = path.join(tempDir, "notes.csv");
    const notesPdf = path.join(tempDir, "notes.pdf");
    const notesRes = await executeAgentCommand("advisor_notes", {
      input: advisorPath,
      outputJson: notesJson,
      outputCsv: notesCsv,
      outputPdf: notesPdf,
    });
    expect(Number(notesRes.count)).toBeGreaterThan(0);
    expect(existsSync(notesJson)).toBe(true);
    expect(existsSync(notesCsv)).toBe(true);
    expect(existsSync(notesPdf)).toBe(true);

    const cheatPath = path.join(tempDir, "cheat-sheet.pdf");
    const cheatRes = await executeAgentCommand("cheat_sheet", {
      columns: 2,
      output: cheatPath,
    });
    expect(Number(cheatRes.pageCount)).toBeGreaterThanOrEqual(1);
    expect(Number(cheatRes.itemCount)).toBeGreaterThan(0);

    const examZipPath = path.join(tempDir, "exam.zip");
    const examDir = path.join(tempDir, "exam-files");
    const examRes = await executeAgentCommand("exam_sheet", {
      output: examZipPath,
      outputDir: examDir,
    });
    expect(existsSync(examZipPath)).toBe(true);
    expect(Number(examRes.paketAPageCount)).toBeGreaterThanOrEqual(1);
    expect(Number(examRes.paketBPageCount)).toBeGreaterThanOrEqual(1);

    const auditCsv = path.join(tempDir, "audit.csv");
    const auditRes = await executeAgentCommand("audit_lpse", {
      inputs: [skripsiPath, journalPath],
      limitMb: 10,
      outputCsv: auditCsv,
    });
    expect(auditRes.totalFiles).toBe(2);
    expect(existsSync(auditCsv)).toBe(true);
  });

  test("rab_pdf, scurve_pdf, bast_pdf, jsa_pdf, daily_report, and revision_register", async () => {
    const assertPdfFile = async (filePath: string) => {
      expect(existsSync(filePath)).toBe(true);
      const bytes = await readFile(filePath);
      expect(bytes.byteLength).toBeGreaterThan(200);
      expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe("%PDF-");
    };

    const rabPdfPath = path.join(tempDir, "rab.pdf");
    const rabCsvPath = path.join(tempDir, "rab.csv");
    const rabRes = await executeAgentCommand("rab_pdf", {
      items: [
        { uraian: "Beton K-300", volume: 12.5, satuan: "m3", harga: 1200000 },
        { uraian: "Besi Ulir", volume: 800, satuan: "kg", harga: 15000 },
      ],
      settings: { projectName: "Gedung Uji", ppnPercent: 11 },
      output: rabPdfPath,
      outputCsv: rabCsvPath,
    });
    expect(rabRes.itemCount).toBe(2);
    expect((rabRes.totals as { total: number }).total).toBeGreaterThan(0);
    await assertPdfFile(rabPdfPath);
    expect(await readFile(rabCsvPath, "utf8")).toContain("Beton K-300");

    const scurvePdfPath = path.join(tempDir, "scurve.pdf");
    const scurveCsvPath = path.join(tempDir, "scurve.csv");
    const scurveRes = await executeAgentCommand("scurve_pdf", {
      projectName: "Jembatan Precast",
      packageName: "Paket 1",
      durationWeeks: 4,
      items: [
        { name: "Pondasi", weight: 40, startWeek: 1, endWeek: 2 },
        { name: "Struktur Atas", weight: 60, startWeek: 3, endWeek: 4 },
      ],
      actual: [20, 42],
      output: scurvePdfPath,
      outputCsv: scurveCsvPath,
    });
    expect(scurveRes.rowCount).toBe(4);
    expect(scurveRes.totalWeight).toBe(100);
    await assertPdfFile(scurvePdfPath);
    expect(await readFile(scurveCsvPath, "utf8")).toContain(
      "Rencana Kumulatif %",
    );

    const bastPdfPath = path.join(tempDir, "bast.pdf");
    const bastRes = await executeAgentCommand("bast_pdf", {
      type: "pho",
      nomor: "001/BAST/2026",
      namaProyek: "Pembangunan Box Culvert",
      lokasi: "Bandung",
      nilaiKontrak: 500000000,
      pihak1Nama: "Budi Santoso",
      pihak1Instansi: "Dinas PU",
      pihak2Nama: "Andi Wijaya",
      pihak2Perusahaan: "PT Konstruksi Jaya",
      output: bastPdfPath,
    });
    expect(bastRes.type).toBe("pho");
    await assertPdfFile(bastPdfPath);

    const jsaPdfPath = path.join(tempDir, "jsa.pdf");
    const jsaRes = await executeAgentCommand("jsa_pdf", {
      presetId: "crane",
      header: {
        nomorIzin: "PTW-K3-099",
        namaProyek: "Erection Girder",
        lokasiZona: "Span 2",
        kontraktor: "PT Konstruksi Jaya",
      },
      output: jsaPdfPath,
    });
    expect(jsaRes.presetId).toBe("crane");
    expect(Number(jsaRes.stepCount)).toBeGreaterThan(0);
    await assertPdfFile(jsaPdfPath);

    const reportPdfPath = path.join(tempDir, "laporan.pdf");
    const reportRes = await executeAgentCommand("daily_report", {
      jenis: "Harian",
      namaProyek: "Gedung Uji",
      paket: "Struktur",
      lokasi: "Jakarta",
      kontraktor: "PT Maju",
      konsultan: "PT Pengawas",
      jumlahPekerja: 24,
      ringkasan: "Pengecoran pelat lantai 2 selesai.",
      perPage: 2,
      photos: [
        {
          path: samplePngPath,
          caption: "Dokumentasi lapangan",
          area: "Zona A",
        },
      ],
      output: reportPdfPath,
    });
    expect(reportRes.photoCount).toBe(1);
    expect(Number(reportRes.pageCount)).toBeGreaterThanOrEqual(2);
    await assertPdfFile(reportPdfPath);

    const revPdfPath = path.join(tempDir, "revisi.pdf");
    const revCsvPath = path.join(tempDir, "revisi.csv");
    const revRes = await executeAgentCommand("revision_register", {
      rows: [
        {
          file: "str-01-r0.pdf",
          page: 1,
          drawingNo: "STR-01",
          revision: "R0",
          pieceMark: "B1",
          title: "Balok Induk",
        },
        {
          file: "str-01-r1.pdf",
          page: 1,
          drawingNo: "STR-01",
          revision: "R1",
          pieceMark: "B1",
          title: "Balok Induk",
        },
      ],
      projectLine: "Proyek Uji",
      output: revPdfPath,
      outputCsv: revCsvPath,
    });
    expect(revRes.rowCount).toBe(2);
    expect(revRes.groupCount).toBe(1);
    await assertPdfFile(revPdfPath);
    expect(await readFile(revCsvPath, "utf8")).toContain("STR-01");
  });

  test("handout, book_split, flashcard, and tender_pack", async () => {
    const assertPdfFile = async (filePath: string) => {
      expect(existsSync(filePath)).toBe(true);
      const bytes = await readFile(filePath);
      expect(bytes.byteLength).toBeGreaterThan(200);
      expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe("%PDF-");
    };

    const handoutPath = path.join(tempDir, "handout.pdf");
    const handoutRes = await executeAgentCommand("handout", {
      input: skripsiPath,
      slidesPerPage: 3,
      layoutStyle: "cornell",
      headerTitle: "Kuliah Struktur",
      output: handoutPath,
    });
    expect(handoutRes.slideCount).toBe(6);
    expect(handoutRes.outputPages).toBe(2);
    await assertPdfFile(handoutPath);

    const landscapePath = path.join(tempDir, "spread.pdf");
    await executeAgentCommand("resize", {
      input: skripsiPath,
      paperSize: "A4",
      orientation: "landscape",
      mode: "fit",
      output: landscapePath,
    });
    const bookSplitPath = path.join(tempDir, "book-split.pdf");
    const bookSplitRes = await executeAgentCommand("book_split", {
      input: landscapePath,
      readingOrder: "ltr",
      output: bookSplitPath,
    });
    expect(bookSplitRes.splitCount).toBe(6);
    expect(bookSplitRes.outputPages).toBe(12);
    await assertPdfFile(bookSplitPath);

    const cardsPdfPath = path.join(tempDir, "flashcards.pdf");
    const cardsCsvPath = path.join(tempDir, "flashcards.csv");
    const cardsRes = await executeAgentCommand("flashcard", {
      cards: [
        { front: "Slump Test", back: "Uji kekentalan beton segar", tag: "QC" },
        {
          front: "K-300",
          back: "Mutu beton kuat tekan karakteristik 300 kg/cm2",
          tag: "Beton",
        },
      ],
      title: "Ujian Beton",
      output: cardsPdfPath,
      outputCsv: cardsCsvPath,
    });
    expect(cardsRes.cardCount).toBe(2);
    expect(cardsRes.pageCount).toBe(2);
    await assertPdfFile(cardsPdfPath);
    expect(await readFile(cardsCsvPath, "utf8")).toContain("Slump Test");

    const extractedCardsCsv = path.join(tempDir, "flashcards-extracted.csv");
    const extractedCardsRes = await executeAgentCommand("flashcard", {
      input: journalPath,
      defaultTag: "Jurnal",
      outputCsv: extractedCardsCsv,
    });
    expect(Number(extractedCardsRes.cardCount)).toBeGreaterThan(0);
    expect(existsSync(extractedCardsCsv)).toBe(true);

    const tenderPath = path.join(tempDir, "tender-pack.pdf");
    const tenderRes = await executeAgentCommand("tender_pack", {
      packType: "lpse",
      slots: [
        {
          code: "01-ADM",
          label: "Administrasi",
          inputs: [skripsiPath],
        },
        {
          code: "02-TEK",
          label: "Teknis",
          inputs: [journalPath],
        },
      ],
      output: tenderPath,
    });
    expect(tenderRes.slotCount).toBe(2);
    expect(Number(tenderRes.totalPages)).toBeGreaterThan(6);
    await assertPdfFile(tenderPath);
  });

  test("pipeline chains sample_pdf -> watermark -> compress_lossless -> pdf_info and rejects recursion", async () => {
    const finalPdfPath = path.join(tempDir, "pipeline-final.pdf");
    const pipeRes = await executeAgentCommand("pipeline", {
      steps: [
        { command: "sample_pdf", params: { id: "skripsi-draft" } },
        { command: "watermark", params: { text: "PIPELINE" } },
        { command: "compress_lossless" },
        { command: "pdf_info" },
      ],
      finalOutput: finalPdfPath,
    });

    expect(pipeRes.stepCount).toBe(4);
    expect(pipeRes.finalOutputPath).toBe(path.resolve(finalPdfPath));
    expect(existsSync(finalPdfPath)).toBe(true);

    const steps = pipeRes.steps as Array<{
      index: number;
      command: string;
      outputPath: string | null;
      result: Record<string, unknown>;
    }>;
    expect(steps[0]?.outputPath).toBeTruthy();
    expect(existsSync(steps[0]?.outputPath ?? "")).toBe(false);
    expect(steps[3]?.command).toBe("pdf_info");
    expect(steps[3]?.result.pageCount).toBe(6);

    const finalInfo = await executeAgentCommand("pdf_info", {
      input: finalPdfPath,
    });
    expect(finalInfo.pageCount).toBe(6);

    await expect(
      executeAgentCommand("pipeline", {
        steps: [
          {
            command: "pipeline",
            params: {
              steps: [{ command: "sample_pdf", params: { id: "form-sample" } }],
            },
          },
        ],
      }),
    ).rejects.toThrow(/recursive/i);

    await expect(
      executeAgentCommand("pipeline", {
        steps: [{ command: "nonexistent_cmd" }],
      }),
    ).rejects.toThrow(/unknown command/i);
  });
});

describe("CLI entrypoint", () => {
  test("--list returns catalog JSON", async () => {
    const res = await runCli(["--list"]);
    expect(res.exitCode).toBe(0);
    const parsed = JSON.parse(res.stdout) as {
      ok: boolean;
      commands: Array<{ name: string }>;
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.commands.length).toBe(39);
  });

  test("executes pdf_info via shorthand flag and returns error JSON on unknown command", async () => {
    const okRun = await runCli(["pdf_info", "--input", skripsiPath]);
    expect(okRun.exitCode).toBe(0);
    const okJson = JSON.parse(okRun.stdout) as {
      ok: boolean;
      command: string;
      result: { pageCount: number };
    };
    expect(okJson.ok).toBe(true);
    expect(okJson.command).toBe("pdf_info");
    expect(okJson.result.pageCount).toBe(6);

    const badRun = await runCli(["does_not_exist"]);
    expect(badRun.exitCode).toBe(1);
    const badJson = JSON.parse(badRun.stderr) as {
      ok: boolean;
      error: string;
    };
    expect(badJson.ok).toBe(false);
    expect(badJson.error).toContain("Unknown command");
  });
});

describe("MCP stdio server", () => {
  test("handles initialize, tools/list, tools/call, and error cases", async () => {
    const responses = await runMcpSession([
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "test-client", version: "1.0.0" },
        },
      },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "ping" },
      { jsonrpc: "2.0", id: 3, method: "tools/list" },
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "pdf_info",
          arguments: { input: skripsiPath },
        },
      },
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "pdf_info",
          arguments: {},
        },
      },
      {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "unknown_tool",
          arguments: {},
        },
      },
      { jsonrpc: "2.0", id: 7, method: "nonexistent/method" },
    ]);

    expect(responses.length).toBe(7);

    const initResp = responses[0]?.result as {
      protocolVersion: string;
      serverInfo: { name: string };
    };
    expect(initResp.protocolVersion).toBe("2024-11-05");
    expect(initResp.serverInfo.name).toBe("pdf-studio-mcp");

    expect(responses[1]?.result).toEqual({});

    const toolsResp = responses[2]?.result as {
      tools: Array<{ name: string; inputSchema: { type: string } }>;
    };
    expect(toolsResp.tools.length).toBe(39);
    expect(
      toolsResp.tools.every((tool) => tool.inputSchema.type === "object"),
    ).toBe(true);

    const callOk = responses[3]?.result as {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
    };
    expect(callOk.isError).toBeUndefined();
    const okPayload = JSON.parse(callOk.content[0]?.text ?? "{}") as {
      pageCount: number;
    };
    expect(okPayload.pageCount).toBe(6);

    const callInvalidArgs = responses[4]?.result as { isError?: boolean };
    expect(callInvalidArgs.isError).toBe(true);

    const callUnknown = responses[5]?.result as { isError?: boolean };
    expect(callUnknown.isError).toBe(true);

    const unknownMethod = responses[6]?.error as { code: number };
    expect(unknownMethod.code).toBe(-32601);
  });
});
