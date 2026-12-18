import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import {
  APD_OPTIONS,
  clonePresetApd,
  clonePresetSteps,
  computeRiskSummary,
  defaultJsaHeader,
  formatTanggalIndonesia,
  JSA_PERMIT_TYPES,
  JSA_PRESETS,
  type JsaDocumentData,
  type JsaHeaderValues,
  type JsaPermitType,
  type JsaStep,
  jsaDocumentSchema,
  jsaHeaderSchema,
  jsaStepSchema,
  renderJsaPdf,
  toWinAnsiSafe,
} from "../src/lib/jsa";

function sampleHeader(
  overrides: Partial<JsaHeaderValues> = {},
): JsaHeaderValues {
  return {
    ...defaultJsaHeader("2026-12-18", "crane"),
    namaProyek: "Pembangunan Gedung Precast Tahap II",
    lokasiZona: "Zona B - Erection Panel Lantai 3",
    kontraktor: "PT Karya Beton Nusantara",
    pengawasK3: "Budi Santoso, S.T.",
    pelaksanaLapangan: "Andi Wijaya",
    penanggungJawabArea: "Ir. Hendra Pratama",
    ringkasanPekerjaan:
      "Pengangkatan dan pemasangan 12 panel dinding precast menggunakan mobile crane 50 ton.",
    ...overrides,
  };
}

function sampleDocument(
  type: JsaPermitType = "crane",
  stepOverrides?: JsaStep[],
): JsaDocumentData {
  return {
    header: sampleHeader({ jenisIzin: type }),
    apd: clonePresetApd(type),
    steps: stepOverrides ?? clonePresetSteps(type),
  };
}

describe("JSA_PRESETS", () => {
  test("all 4 presets define valid non-empty steps and APD from APD_OPTIONS", () => {
    expect(JSA_PERMIT_TYPES).toEqual([
      "crane",
      "height",
      "confined",
      "hotwork",
    ]);

    const apdSet = new Set<string>(APD_OPTIONS);
    for (const type of JSA_PERMIT_TYPES) {
      const preset = JSA_PRESETS[type];
      expect(preset.type).toBe(type);
      expect(preset.label.trim().length).toBeGreaterThan(0);
      expect(preset.shortLabel.trim().length).toBeGreaterThan(0);
      expect(preset.defaultSteps.length).toBeGreaterThanOrEqual(4);
      expect(preset.defaultApd.length).toBeGreaterThan(0);

      for (const item of preset.defaultApd) {
        expect(apdSet.has(item)).toBe(true);
      }
      for (const step of preset.defaultSteps) {
        expect(jsaStepSchema.safeParse(step).success).toBe(true);
      }
    }
  });
});

describe("computeRiskSummary", () => {
  test("counts Tinggi, Sedang, Rendah, and total accurately", () => {
    const steps: JsaStep[] = [
      {
        tahapan: "Langkah 1",
        potensiBahaya: "Bahaya A",
        risiko: "Tinggi",
        pengendalian: "Kontrol A",
      },
      {
        tahapan: "Langkah 2",
        potensiBahaya: "Bahaya B",
        risiko: "Tinggi",
        pengendalian: "Kontrol B",
      },
      {
        tahapan: "Langkah 3",
        potensiBahaya: "Bahaya C",
        risiko: "Sedang",
        pengendalian: "Kontrol C",
      },
      {
        tahapan: "Langkah 4",
        potensiBahaya: "Bahaya D",
        risiko: "Rendah",
        pengendalian: "Kontrol D",
      },
    ];
    expect(computeRiskSummary(steps)).toEqual({
      tinggi: 2,
      sedang: 1,
      rendah: 1,
      total: 4,
    });
    expect(computeRiskSummary([])).toEqual({
      tinggi: 0,
      sedang: 0,
      rendah: 0,
      total: 0,
    });
  });
});

describe("JSA schemas", () => {
  test("accepts complete valid header, step, and document", () => {
    const doc = sampleDocument("height");
    expect(jsaHeaderSchema.safeParse(doc.header).success).toBe(true);
    expect(jsaDocumentSchema.safeParse(doc).success).toBe(true);
  });

  test("rejects empty required header fields and invalid dates", () => {
    expect(
      jsaHeaderSchema.safeParse(sampleHeader({ nomorIzin: "   " })).success,
    ).toBe(false);
    expect(
      jsaHeaderSchema.safeParse(sampleHeader({ namaProyek: "" })).success,
    ).toBe(false);
    expect(
      jsaHeaderSchema.safeParse(sampleHeader({ pengawasK3: "" })).success,
    ).toBe(false);
    expect(
      jsaHeaderSchema.safeParse(sampleHeader({ ringkasanPekerjaan: "" }))
        .success,
    ).toBe(false);
    expect(
      jsaHeaderSchema.safeParse(
        sampleHeader({ tanggalPelaksanaan: "2026-02-31" }),
      ).success,
    ).toBe(false);
  });

  test("rejects empty step fields and empty steps list", () => {
    expect(
      jsaStepSchema.safeParse({
        tahapan: "",
        potensiBahaya: "Jatuh",
        risiko: "Tinggi",
        pengendalian: "Harness",
      }).success,
    ).toBe(false);
    expect(
      jsaStepSchema.safeParse({
        tahapan: "Angkat",
        potensiBahaya: "Sling putus",
        risiko: "Tinggi",
        pengendalian: "   ",
      }).success,
    ).toBe(false);
    expect(
      jsaDocumentSchema.safeParse(sampleDocument("crane", [])).success,
    ).toBe(false);
  });
});

describe("formatTanggalIndonesia & toWinAnsiSafe", () => {
  test("formats valid ISO dates and sanitizes non-WinAnsi characters", () => {
    expect(formatTanggalIndonesia("2026-12-18")).toBe(
      "Jumat, 18 Desember 2026",
    );
    expect(formatTanggalIndonesia("2026-02-30")).toBe("");
    expect(toWinAnsiSafe("≥ 1.8 m — “Aman” … ✅")).toBe(
      '>= 1.8 m - "Aman" ...',
    );
  });
});

describe("renderJsaPdf", () => {
  test("renders a valid A4 landscape PDF for every preset", async () => {
    for (const type of JSA_PERMIT_TYPES) {
      const bytes = await renderJsaPdf(sampleDocument(type));
      expect(bytes.byteLength).toBeGreaterThan(500);
      const doc = await PDFDocument.load(bytes);
      expect(doc.getPageCount()).toBe(1);
      const { width, height } = doc.getPage(0).getSize();
      expect(Math.round(width)).toBe(842);
      expect(Math.round(height)).toBe(595);
    }
  });

  test("paginates cleanly into multiple pages when steps exceed one page", async () => {
    const manySteps: JsaStep[] = Array.from({ length: 18 }, (_, i) => ({
      tahapan: `Tahapan erection precast ke-${i + 1} pada lantai elevasi tinggi`,
      potensiBahaya:
        "Beban precast berayun, pekerja terjepit sambungan kolom, sling aus, atau cuaca angin kencang melebihi batas operasional crane",
      risiko: i % 3 === 0 ? "Tinggi" : i % 3 === 1 ? "Sedang" : "Rendah",
      pengendalian:
        "Gunakan dua tag line, rigger bersertifikat dengan komunikasi HT khusus, periksa load chart crane dan pasang barikade radius jatuh secara penuh",
    }));

    const bytes = await renderJsaPdf(sampleDocument("crane", manySteps));
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
    for (const page of doc.getPages()) {
      const { width, height } = page.getSize();
      expect(Math.round(width)).toBe(842);
      expect(Math.round(height)).toBe(595);
    }
  });
});
