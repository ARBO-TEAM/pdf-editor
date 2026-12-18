import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  rgb,
  StandardFonts,
} from "pdf-lib";
import { z } from "zod";

export const JSA_PERMIT_TYPES = [
  "crane",
  "height",
  "confined",
  "hotwork",
] as const;
export type JsaPermitType = (typeof JSA_PERMIT_TYPES)[number];

export const JSA_RISK_LEVELS = ["Rendah", "Sedang", "Tinggi"] as const;
export type JsaRiskLevel = (typeof JSA_RISK_LEVELS)[number];

export const APD_OPTIONS = [
  "Helm Proyek",
  "Rompi Reflektif",
  "Sepatu Safety",
  "Sarung Tangan",
  "Kacamata Safety",
  "Full Body Harness",
  "Pelindung Telinga",
  "Masker / Respirator",
  "Kedok Las",
  "APAR Siaga",
] as const;
export type ApdOption = (typeof APD_OPTIONS)[number];

export const JSA_EMERGENCY_CHECKLIST: readonly string[] = [
  "Safety briefing / Toolbox Meeting selesai diikuti seluruh pekerja",
  "Nomor darurat proyek, tim P3K, dan akses ambulans dalam kondisi siaga",
  "APAR, kotak P3K, dan tandu evakuasi tersedia di radius area kerja",
  "Jalur evakuasi dan titik kumpul (muster point) bebas dari hambatan",
];

const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const BULAN = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

function parseIsoDate(
  iso: string,
): { hari: string; tanggal: number; bulan: string; tahun: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return {
    hari: HARI[d.getUTCDay()] as string,
    tanggal: day,
    bulan: BULAN[month - 1] as string,
    tahun: year,
  };
}

export function formatTanggalIndonesia(iso: string): string {
  const p = parseIsoDate(iso);
  if (!p) return "";
  return `${p.hari}, ${p.tanggal} ${p.bulan} ${p.tahun}`;
}

const requiredText = (label: string) =>
  z.string().trim().min(1, `${label} wajib diisi.`);

export const jsaStepSchema = z.object({
  tahapan: requiredText("Tahapan pekerjaan"),
  potensiBahaya: requiredText("Potensi bahaya"),
  risiko: z.enum(JSA_RISK_LEVELS),
  pengendalian: requiredText("Tindakan pengendalian"),
});

export type JsaStep = z.infer<typeof jsaStepSchema>;

export const jsaHeaderSchema = z.object({
  nomorIzin: requiredText("Nomor izin"),
  jenisIzin: z.enum(JSA_PERMIT_TYPES),
  tanggalPelaksanaan: z
    .string()
    .refine(
      (v) => parseIsoDate(v) !== null,
      "Tanggal pelaksanaan tidak valid.",
    ),
  jamBerlaku: requiredText("Jam berlaku"),
  namaProyek: requiredText("Nama proyek"),
  lokasiZona: requiredText("Lokasi / zona kerja"),
  kontraktor: requiredText("Kontraktor / subkontraktor"),
  pengawasK3: requiredText("Pengawas K3 (HSE Officer)"),
  pelaksanaLapangan: requiredText("Pelaksana lapangan"),
  penanggungJawabArea: requiredText("Penanggung jawab area"),
  ringkasanPekerjaan: requiredText("Ringkasan pekerjaan"),
});

export type JsaHeaderValues = z.infer<typeof jsaHeaderSchema>;

export const jsaDocumentSchema = z.object({
  header: jsaHeaderSchema,
  apd: z.array(z.string()),
  steps: z
    .array(jsaStepSchema)
    .min(1, "Minimal satu langkah JSA wajib tersedia."),
});

export type JsaDocumentData = z.infer<typeof jsaDocumentSchema>;

export interface JsaPreset {
  type: JsaPermitType;
  shortLabel: string;
  label: string;
  defaultApd: readonly ApdOption[];
  defaultSteps: readonly JsaStep[];
}

export const JSA_PRESETS: Record<JsaPermitType, JsaPreset> = {
  crane: {
    type: "crane",
    shortLabel: "Pengangkatan Crane",
    label: "Izin Pengangkatan Crane & Erection Precast",
    defaultApd: [
      "Helm Proyek",
      "Rompi Reflektif",
      "Sepatu Safety",
      "Sarung Tangan",
      "Kacamata Safety",
      "Pelindung Telinga",
    ],
    defaultSteps: [
      {
        tahapan: "Inspeksi sling/rigging & kapasitas crane",
        potensiBahaya:
          "Sling putus, shackle aus, atau beban melebihi kapasitas SWL pada radius kerja",
        risiko: "Tinggi",
        pengendalian:
          "Periksa SILO/SIA crane & SIO operator, cek visual sling/shackle bersertifikat, verifikasi lifting plan & load chart",
      },
      {
        tahapan: "Penempatan outrigger & barikade area jatuh",
        potensiBahaya:
          "Crane amblas/terguling di tanah lunak dan pekerja melintas di bawah radius swing",
        risiko: "Tinggi",
        pengendalian:
          "Pasang pelat baja (steel plate) di bawah outrigger, pastikan tanah padat & level, pasang safety line serta rambu larangan melintas",
      },
      {
        tahapan: "Pengangkatan & pemasangan elemen precast",
        potensiBahaya:
          "Beban berayun tak terkendali, pekerja terjepit antar panel, atau komunikasi rigger terputus",
        risiko: "Tinggi",
        pengendalian:
          "Gunakan 2 tag line untuk mengarahkan elemen, ikuti satu komando rigger bersertifikat dengan HT, hentikan angkat jika angin kencang",
      },
      {
        tahapan: "Lepas kait & pembersihan area",
        potensiBahaya:
          "Elemen precast belum terkunci sempurna bergeser, pekerja terpeleset atau tertimpa alat rigging",
        risiko: "Sedang",
        pengendalian:
          "Pastikan bracing/grouting sementara terpasang sebelum melepas kait, simpan sling di rak, dan bersihkan sisa material kerja",
      },
    ],
  },
  height: {
    type: "height",
    shortLabel: "Kerja Ketinggian",
    label: "Izin Kerja di Ketinggian (> 1.8 meter)",
    defaultApd: [
      "Helm Proyek",
      "Rompi Reflektif",
      "Sepatu Safety",
      "Sarung Tangan",
      "Kacamata Safety",
      "Full Body Harness",
    ],
    defaultSteps: [
      {
        tahapan: "Pemasangan perancah/lifeline",
        potensiBahaya:
          "Perancah roboh, papan kerja tidak terikat, atau titik angkur lifeline tidak kuat menahan beban jatuh",
        risiko: "Tinggi",
        pengendalian:
          "Dirikan perancah oleh scaffolder bersertifikat, pasang guardrail & toe board, pastikan tag hijau dan angkur minimal 15 kN",
      },
      {
        tahapan: "Inspeksi full body harness",
        potensiBahaya:
          "Webbing sobek, carabiner macet, atau lanyard terlalu panjang sehingga membentur lantai bawah",
        risiko: "Sedang",
        pengendalian:
          "Periksa harness double lanyard & shock absorber sebelum dipakai, pakai helm dengan tali dagu terpasang rapat",
      },
      {
        tahapan: "Pelaksanaan pekerjaan tepi/elevasi",
        potensiBahaya:
          "Pekerja jatuh dari ketinggian atau perkakas tangan jatuh menimpa pekerja di area bawah",
        risiko: "Tinggi",
        pengendalian:
          "Terapkan 100% tie-off setiap berpindah posisi, ikat perkakas dengan tool lanyard, dan barikade zona jatuh di bawah",
      },
      {
        tahapan: "Pembongkaran & housekeeping",
        potensiBahaya:
          "Material bongkaran jatuh, terjepit pipa perancah, atau tersandung sisa material di akses tangga",
        risiko: "Rendah",
        pengendalian:
          "Turunkan komponen secara teratur menggunakan tali katrol, tidak melempar material, dan rapikan akses kerja",
      },
    ],
  },
  confined: {
    type: "confined",
    shortLabel: "Ruang Terbatas",
    label: "Izin Kerja Ruang Terbatas (Box Culvert / Sump Pit)",
    defaultApd: [
      "Helm Proyek",
      "Rompi Reflektif",
      "Sepatu Safety",
      "Sarung Tangan",
      "Kacamata Safety",
      "Full Body Harness",
      "Masker / Respirator",
    ],
    defaultSteps: [
      {
        tahapan: "Uji gas O2/LEL/H2S & ventilasi blower",
        potensiBahaya:
          "Kekurangan oksigen (<19.5%), akumulasi gas beracun H2S/CO, atau gas mudah meledak di dalam pit",
        risiko: "Tinggi",
        pengendalian:
          "Ukur gas terkalibrasi (O2 19.5-23.5%, LEL <10%, H2S <10 ppm) sebelum masuk, operasikan blower ventilasi terus-menerus",
      },
      {
        tahapan: "Penempatan standby man & komunikasi",
        potensiBahaya:
          "Pekerja pingsan di dalam ruang terbatas tanpa terdeteksi atau terlambat mendapatkan pertolongan",
        risiko: "Tinggi",
        pengendalian:
          "Siagakan standby man di mulut manhole dengan daftar hadir, radio komunikasi aktif, tripod rescue, dan harness penyelamat",
      },
      {
        tahapan: "Pelaksanaan kerja di ruang terbatas",
        potensiBahaya:
          "Terpeleset permukaan licin, sengatan listrik dari lampu basah, atau kelelahan akibat suhu lembap",
        risiko: "Sedang",
        pengendalian:
          "Gunakan penerangan tegangan rendah (<=24V) tahan air, pantau gas berkala tiap 30 menit, dan atur rotasi kerja berkala",
      },
      {
        tahapan: "Evakuasi & penutupan lubang",
        potensiBahaya:
          "Pekerja atau peralatan tertinggal di dalam pit serta lubang manhole terbuka membahayakan pejalan kaki",
        risiko: "Rendah",
        pengendalian:
          "Hitung ulang jumlah personel & alat keluar, tutup rapat manhole dengan pengunci, dan cabut izin kerja setelah verifikasi HSE",
      },
    ],
  },
  hotwork: {
    type: "hotwork",
    shortLabel: "Pekerjaan Panas",
    label: "Izin Pekerjaan Panas (Pengelasan & Pemotongan Pelat Embed)",
    defaultApd: [
      "Helm Proyek",
      "Rompi Reflektif",
      "Sepatu Safety",
      "Sarung Tangan",
      "Kacamata Safety",
      "Masker / Respirator",
      "Kedok Las",
      "APAR Siaga",
    ],
    defaultSteps: [
      {
        tahapan: "Bersihkan bahan mudah terbakar & siapkan APAR",
        potensiBahaya:
          "Percikan api las menyambar bekisting kayu, solar, cat, atau material kemasan dalam radius 11 meter",
        risiko: "Tinggi",
        pengendalian:
          "Singkirkan bahan mudah terbakar sejauh >=11 m, tutup area sekitar dengan fire blanket, siagakan APAR ABC 6 kg terkalibrasi",
      },
      {
        tahapan: "Pemeriksaan kabel las & grounding",
        potensiBahaya:
          "Sengatan listrik akibat isolasi kabel terkelupas, klem massa longgar, atau genangan air di sekitar trafo las",
        risiko: "Sedang",
        pengendalian:
          "Inspeksi kabel power, stang las, dan ELCB/RCCB panel distribusi, pastikan klem grounding menempel kuat di benda kerja",
      },
      {
        tahapan: "Pengelasan sambungan embed precast",
        potensiBahaya:
          "Radiasi busur listrik (arc eye), paparan asap logam (welding fume), dan luka bakar akibat slag panas",
        risiko: "Tinggi",
        pengendalian:
          "Gunakan kedok las gelap, sarung tangan kulit & apron las, masker respirator asap las, serta pasang tabir pelindung busur",
      },
      {
        tahapan: "Fire watch 30 menit pasca kerja",
        potensiBahaya:
          "Bara api tersembunyi di celah bekisting atau sambungan precast memicu kebakaran setelah pekerja pulang",
        risiko: "Sedang",
        pengendalian:
          "Matikan mesin las & cabut sumber listrik, lakukan pemantauan api minimal 30 menit pasca kerja sebelum menutup izin",
      },
    ],
  },
};

export interface JsaRiskSummary {
  tinggi: number;
  sedang: number;
  rendah: number;
  total: number;
}

export function computeRiskSummary(
  steps: readonly Pick<JsaStep, "risiko">[],
): JsaRiskSummary {
  let tinggi = 0;
  let sedang = 0;
  let rendah = 0;
  for (const step of steps) {
    if (step.risiko === "Tinggi") {
      tinggi++;
    } else if (step.risiko === "Sedang") {
      sedang++;
    } else {
      rendah++;
    }
  }
  return { tinggi, sedang, rendah, total: steps.length };
}

export function defaultJsaHeader(
  today: string,
  type: JsaPermitType = "crane",
): JsaHeaderValues {
  return {
    nomorIzin: "PTW-K3-001",
    jenisIzin: type,
    tanggalPelaksanaan: today,
    jamBerlaku: "08:00 - 17:00",
    namaProyek: "",
    lokasiZona: "",
    kontraktor: "",
    pengawasK3: "",
    pelaksanaLapangan: "",
    penanggungJawabArea: "",
    ringkasanPekerjaan: "",
  };
}

export function clonePresetSteps(type: JsaPermitType): JsaStep[] {
  return JSA_PRESETS[type].defaultSteps.map((step) => ({ ...step }));
}

export function clonePresetApd(type: JsaPermitType): ApdOption[] {
  return [...JSA_PRESETS[type].defaultApd];
}

export function toWinAnsiSafe(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u2264/g, "<=")
    .replace(/\u2265/g, ">=")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
): string[] {
  const safeWidth = Math.max(maxWidth, size);
  const lines: string[] = [];
  let line = "";
  for (const word of toWinAnsiSafe(text).split(" ")) {
    if (!word) continue;
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= safeWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    let rest = word;
    while (font.widthOfTextAtSize(rest, size) > safeWidth && rest.length > 1) {
      let cut = rest.length - 1;
      while (
        cut > 1 &&
        font.widthOfTextAtSize(rest.slice(0, cut), size) > safeWidth
      ) {
        cut--;
      }
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    line = rest;
  }
  if (line) lines.push(line);
  return lines.length > 0 ? lines : ["-"];
}

const PAGE_W = 841.89;
const PAGE_H = 595.28;
const MARGIN_X = 32;
const MARGIN_TOP = 22;
const MARGIN_BOTTOM = 28;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

const COLOR_INK = rgb(0.11, 0.14, 0.18);
const COLOR_MUTED = rgb(0.36, 0.41, 0.48);
const COLOR_BORDER = rgb(0.76, 0.8, 0.85);
const COLOR_SURFACE = rgb(0.96, 0.97, 0.98);
const COLOR_TABLE_HEAD = rgb(0.14, 0.18, 0.24);
const COLOR_RED_STRIPE = rgb(0.76, 0.16, 0.16);
const COLOR_AMBER_STRIPE = rgb(0.86, 0.54, 0.08);
const COLOR_WHITE = rgb(1, 1, 1);

const RISK_STYLE: Record<
  JsaRiskLevel,
  { bg: ReturnType<typeof rgb>; fg: ReturnType<typeof rgb> }
> = {
  Tinggi: {
    bg: rgb(0.99, 0.9, 0.9),
    fg: rgb(0.68, 0.12, 0.12),
  },
  Sedang: {
    bg: rgb(0.99, 0.95, 0.84),
    fg: rgb(0.6, 0.35, 0.04),
  },
  Rendah: {
    bg: rgb(0.9, 0.96, 0.92),
    fg: rgb(0.11, 0.42, 0.24),
  },
};

const TABLE_COLS = [
  { key: "no", label: "No", width: 28 },
  { key: "tahapan", label: "Tahapan Pekerjaan", width: 164 },
  { key: "bahaya", label: "Potensi Bahaya", width: 202 },
  { key: "risiko", label: "Tingkat Risiko", width: 78 },
  {
    key: "pengendalian",
    label: "Tindakan Pengendalian",
    width: CONTENT_W - 472,
  },
] as const;

export async function renderJsaPdf(data: JsaDocumentData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const preset = JSA_PRESETS[data.header.jenisIzin];
  doc.setTitle(toWinAnsiSafe(`JSA & Izin Kerja K3 - ${data.header.nomorIzin}`));

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  let page: PDFPage = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN_TOP;

  const drawTextAt = (
    target: PDFPage,
    text: string,
    x: number,
    baselineY: number,
    font: PDFFont,
    size: number,
    color = COLOR_INK,
  ) => {
    target.drawText(toWinAnsiSafe(text), {
      x,
      y: baselineY,
      size,
      font,
      color,
    });
  };

  const drawSectionBar = (title: string) => {
    const barH = 15;
    page.drawRectangle({
      x: MARGIN_X,
      y: y - barH,
      width: CONTENT_W,
      height: barH,
      color: COLOR_SURFACE,
      borderColor: COLOR_BORDER,
      borderWidth: 0.7,
    });
    page.drawRectangle({
      x: MARGIN_X,
      y: y - barH,
      width: 4,
      height: barH,
      color: COLOR_AMBER_STRIPE,
    });
    drawTextAt(page, title, MARGIN_X + 10, y - 10.8, bold, 8, COLOR_INK);
    y -= barH;
  };

  const drawContinuationHeader = () => {
    page.drawRectangle({
      x: MARGIN_X,
      y: y - 4,
      width: CONTENT_W,
      height: 4,
      color: COLOR_RED_STRIPE,
    });
    page.drawRectangle({
      x: MARGIN_X,
      y: y - 6,
      width: CONTENT_W,
      height: 2,
      color: COLOR_AMBER_STRIPE,
    });
    y -= 6;
    const bandH = 22;
    page.drawRectangle({
      x: MARGIN_X,
      y: y - bandH,
      width: CONTENT_W,
      height: bandH,
      color: COLOR_SURFACE,
      borderColor: COLOR_BORDER,
      borderWidth: 0.7,
    });
    drawTextAt(
      page,
      `JOB SAFETY ANALYSIS (JSA) & IZIN KERJA K3 (Lanjutan) - ${preset.label}`,
      MARGIN_X + 8,
      y - 14.5,
      bold,
      9,
      COLOR_INK,
    );
    const rightText = toWinAnsiSafe(`No. Izin: ${data.header.nomorIzin}`);
    const rw = bold.widthOfTextAtSize(rightText, 8.5);
    drawTextAt(
      page,
      rightText,
      MARGIN_X + CONTENT_W - rw - 8,
      y - 14.5,
      bold,
      8.5,
      COLOR_RED_STRIPE,
    );
    y -= bandH + 8;
  };

  const drawTableHeader = () => {
    const headH = 18;
    page.drawRectangle({
      x: MARGIN_X,
      y: y - headH,
      width: CONTENT_W,
      height: headH,
      color: COLOR_TABLE_HEAD,
    });
    let cx = MARGIN_X;
    for (const col of TABLE_COLS) {
      const text = toWinAnsiSafe(col.label);
      const isCentered = col.key === "no" || col.key === "risiko";
      const tw = bold.widthOfTextAtSize(text, 8);
      const tx = isCentered ? cx + (col.width - tw) / 2 : cx + 6;
      drawTextAt(page, text, tx, y - 12, bold, 8, COLOR_WHITE);
      cx += col.width;
    }
    y -= headH;
  };

  const addNewPage = (withTableHeader: boolean) => {
    page = doc.addPage([PAGE_W, PAGE_H]);
    y = PAGE_H - MARGIN_TOP;
    drawContinuationHeader();
    if (withTableHeader) {
      drawTableHeader();
    }
  };

  page.drawRectangle({
    x: MARGIN_X,
    y: y - 4.5,
    width: CONTENT_W,
    height: 4.5,
    color: COLOR_RED_STRIPE,
  });
  page.drawRectangle({
    x: MARGIN_X,
    y: y - 6.5,
    width: CONTENT_W,
    height: 2,
    color: COLOR_AMBER_STRIPE,
  });
  y -= 6.5;

  const titleBandH = 38;
  page.drawRectangle({
    x: MARGIN_X,
    y: y - titleBandH,
    width: CONTENT_W,
    height: titleBandH,
    color: COLOR_SURFACE,
    borderColor: COLOR_BORDER,
    borderWidth: 0.7,
  });

  drawTextAt(
    page,
    "JOB SAFETY ANALYSIS (JSA) & IZIN KERJA K3",
    MARGIN_X + 10,
    y - 16,
    bold,
    12.5,
    COLOR_INK,
  );
  drawTextAt(
    page,
    "Dokumen Rencana Keselamatan Konstruksi (RKK) / SMK3 Konstruksi & Precast",
    MARGIN_X + 10,
    y - 29,
    regular,
    8,
    COLOR_MUTED,
  );

  const permitLabel = toWinAnsiSafe(`No. Izin: ${data.header.nomorIzin}`);
  const workBadgeText = toWinAnsiSafe(preset.label);
  const badgeW = Math.min(
    330,
    Math.max(
      bold.widthOfTextAtSize(workBadgeText, 7.6) + 16,
      bold.widthOfTextAtSize(permitLabel, 9) + 16,
    ),
  );
  const badgeX = MARGIN_X + CONTENT_W - badgeW - 8;

  const permitW = bold.widthOfTextAtSize(permitLabel, 9);
  drawTextAt(
    page,
    permitLabel,
    MARGIN_X + CONTENT_W - permitW - 10,
    y - 14,
    bold,
    9,
    COLOR_RED_STRIPE,
  );

  page.drawRectangle({
    x: badgeX,
    y: y - 33,
    width: badgeW,
    height: 14,
    color: rgb(0.99, 0.94, 0.85),
    borderColor: COLOR_AMBER_STRIPE,
    borderWidth: 0.6,
  });
  const fittedBadge = wrapText(workBadgeText, bold, 7.6, badgeW - 10)[0] ?? "";
  const fittedW = bold.widthOfTextAtSize(fittedBadge, 7.6);
  drawTextAt(
    page,
    fittedBadge,
    badgeX + (badgeW - fittedW) / 2,
    y - 28.5,
    bold,
    7.6,
    rgb(0.55, 0.28, 0.02),
  );

  y -= titleBandH + 5;

  const tanggalDisplay =
    formatTanggalIndonesia(data.header.tanggalPelaksanaan) ||
    data.header.tanggalPelaksanaan;
  const metaRows: ReadonlyArray<
    readonly [
      { label: string; value: string },
      { label: string; value: string },
    ]
  > = [
    [
      { label: "Nama Proyek", value: data.header.namaProyek },
      { label: "Lokasi / Zona Kerja", value: data.header.lokasiZona },
    ],
    [
      { label: "Tanggal Pelaksanaan", value: tanggalDisplay },
      { label: "Jam Berlaku Izin", value: data.header.jamBerlaku },
    ],
    [
      { label: "Kontraktor / Subkontraktor", value: data.header.kontraktor },
      { label: "Pengawas K3 (HSE Officer)", value: data.header.pengawasK3 },
    ],
    [
      { label: "Pelaksana Lapangan", value: data.header.pelaksanaLapangan },
      {
        label: "Penanggung Jawab Area",
        value: data.header.penanggungJawabArea,
      },
    ],
  ];

  const halfW = CONTENT_W / 2;
  const labelW = 122;
  const valueW = halfW - labelW - 12;

  for (const [leftCell, rightCell] of metaRows) {
    const leftLines = wrapText(leftCell.value, regular, 8, valueW);
    const rightLines = wrapText(rightCell.value, regular, 8, valueW);
    const maxLines = Math.max(leftLines.length, rightLines.length, 1);
    const rowH = Math.max(15, maxLines * 9.5 + 5);

    for (let colIdx = 0; colIdx < 2; colIdx++) {
      const cell = colIdx === 0 ? leftCell : rightCell;
      const lines = colIdx === 0 ? leftLines : rightLines;
      const cellX = MARGIN_X + colIdx * halfW;

      page.drawRectangle({
        x: cellX,
        y: y - rowH,
        width: halfW,
        height: rowH,
        borderColor: COLOR_BORDER,
        borderWidth: 0.6,
      });
      page.drawRectangle({
        x: cellX,
        y: y - rowH,
        width: labelW,
        height: rowH,
        color: COLOR_SURFACE,
        borderColor: COLOR_BORDER,
        borderWidth: 0.6,
      });
      drawTextAt(page, cell.label, cellX + 6, y - 10.5, bold, 7.8, COLOR_MUTED);
      lines.forEach((line, idx) => {
        drawTextAt(
          page,
          line,
          cellX + labelW + 6,
          y - 10.5 - idx * 9.5,
          regular,
          8,
          COLOR_INK,
        );
      });
    }
    y -= rowH;
  }

  const summary = computeRiskSummary(data.steps);
  const summaryLines = wrapText(
    data.header.ringkasanPekerjaan,
    regular,
    8,
    CONTENT_W - labelW - 220,
  );
  const summaryH = Math.max(17, summaryLines.length * 9.5 + 6);

  page.drawRectangle({
    x: MARGIN_X,
    y: y - summaryH,
    width: CONTENT_W,
    height: summaryH,
    borderColor: COLOR_BORDER,
    borderWidth: 0.6,
  });
  page.drawRectangle({
    x: MARGIN_X,
    y: y - summaryH,
    width: labelW,
    height: summaryH,
    color: COLOR_SURFACE,
    borderColor: COLOR_BORDER,
    borderWidth: 0.6,
  });
  drawTextAt(
    page,
    "Ringkasan Pekerjaan",
    MARGIN_X + 6,
    y - 11,
    bold,
    7.8,
    COLOR_MUTED,
  );
  summaryLines.forEach((line, idx) => {
    drawTextAt(
      page,
      line,
      MARGIN_X + labelW + 6,
      y - 11 - idx * 9.5,
      regular,
      8,
      COLOR_INK,
    );
  });

  const riskBadgeText = `Risiko: ${summary.tinggi} Tinggi | ${summary.sedang} Sedang | ${summary.rendah} Rendah`;
  const rbW = bold.widthOfTextAtSize(riskBadgeText, 7.6) + 12;
  page.drawRectangle({
    x: MARGIN_X + CONTENT_W - rbW - 6,
    y: y - summaryH + (summaryH - 12) / 2,
    width: rbW,
    height: 12,
    color: COLOR_SURFACE,
    borderColor: COLOR_BORDER,
    borderWidth: 0.6,
  });
  drawTextAt(
    page,
    riskBadgeText,
    MARGIN_X + CONTENT_W - rbW,
    y - summaryH + (summaryH - 12) / 2 + 3.2,
    bold,
    7.6,
    COLOR_INK,
  );
  y -= summaryH + 5;

  drawSectionBar("ALAT PELINDUNG DIRI (APD) & PERLENGKAPAN WAJIB");
  const checkedSet = new Set(data.apd);
  const apdCols = 5;
  const apdRows = Math.ceil(APD_OPTIONS.length / apdCols);
  const apdColW = CONTENT_W / apdCols;
  const apdRowH = 15;
  const apdBoxH = apdRows * apdRowH;

  page.drawRectangle({
    x: MARGIN_X,
    y: y - apdBoxH,
    width: CONTENT_W,
    height: apdBoxH,
    borderColor: COLOR_BORDER,
    borderWidth: 0.6,
  });

  APD_OPTIONS.forEach((item, index) => {
    const col = index % apdCols;
    const row = Math.floor(index / apdCols);
    const cellX = MARGIN_X + col * apdColW;
    const cellY = y - (row + 1) * apdRowH;
    const checked = checkedSet.has(item);
    const mark = checked ? "[X]" : "[ ]";
    drawTextAt(
      page,
      `${mark} ${item}`,
      cellX + 7,
      cellY + 4.5,
      checked ? bold : regular,
      7.8,
      checked ? COLOR_INK : COLOR_MUTED,
    );
  });
  y -= apdBoxH + 5;

  drawSectionBar("ANALISIS KESELAMATAN PEKERJAAN (JOB SAFETY ANALYSIS)");
  drawTableHeader();

  const cellPadX = 6;
  const cellPadY = 4;
  const cellFontSize = 7.8;
  const cellLeading = 9.8;

  data.steps.forEach((step, idx) => {
    const tahapanLines = wrapText(
      step.tahapan,
      bold,
      cellFontSize,
      TABLE_COLS[1].width - cellPadX * 2,
    );
    const bahayaLines = wrapText(
      step.potensiBahaya,
      regular,
      cellFontSize,
      TABLE_COLS[2].width - cellPadX * 2,
    );
    const pengendalianLines = wrapText(
      step.pengendalian,
      regular,
      cellFontSize,
      TABLE_COLS[4].width - cellPadX * 2,
    );

    const maxLines = Math.max(
      tahapanLines.length,
      bahayaLines.length,
      pengendalianLines.length,
      1,
    );
    const rowH = Math.max(24, maxLines * cellLeading + cellPadY * 2);

    if (y - rowH < MARGIN_BOTTOM) {
      addNewPage(true);
    }

    const rowBottom = y - rowH;
    if (idx % 2 === 1) {
      page.drawRectangle({
        x: MARGIN_X,
        y: rowBottom,
        width: CONTENT_W,
        height: rowH,
        color: rgb(0.985, 0.988, 0.992),
      });
    }

    let cx = MARGIN_X;
    for (const col of TABLE_COLS) {
      page.drawRectangle({
        x: cx,
        y: rowBottom,
        width: col.width,
        height: rowH,
        borderColor: COLOR_BORDER,
        borderWidth: 0.6,
      });
      cx += col.width;
    }

    const numStr = String(idx + 1);
    const numW = bold.widthOfTextAtSize(numStr, cellFontSize);
    drawTextAt(
      page,
      numStr,
      MARGIN_X + (TABLE_COLS[0].width - numW) / 2,
      y - cellPadY - cellFontSize,
      bold,
      cellFontSize,
      COLOR_INK,
    );

    const x1 = MARGIN_X + TABLE_COLS[0].width;
    tahapanLines.forEach((ln, lineIdx) => {
      drawTextAt(
        page,
        ln,
        x1 + cellPadX,
        y - cellPadY - cellFontSize - lineIdx * cellLeading,
        bold,
        cellFontSize,
        COLOR_INK,
      );
    });

    const x2 = x1 + TABLE_COLS[1].width;
    bahayaLines.forEach((ln, lineIdx) => {
      drawTextAt(
        page,
        ln,
        x2 + cellPadX,
        y - cellPadY - cellFontSize - lineIdx * cellLeading,
        regular,
        cellFontSize,
        COLOR_INK,
      );
    });

    const x3 = x2 + TABLE_COLS[2].width;
    const style = RISK_STYLE[step.risiko];
    const pillW = TABLE_COLS[3].width - 14;
    const pillH = 14;
    const pillX = x3 + 7;
    const pillY = rowBottom + (rowH - pillH) / 2;
    page.drawRectangle({
      x: pillX,
      y: pillY,
      width: pillW,
      height: pillH,
      color: style.bg,
      borderColor: style.fg,
      borderWidth: 0.5,
    });
    const rText = toWinAnsiSafe(step.risiko.toUpperCase());
    const rTextW = bold.widthOfTextAtSize(rText, 7.5);
    drawTextAt(
      page,
      rText,
      pillX + (pillW - rTextW) / 2,
      pillY + 4,
      bold,
      7.5,
      style.fg,
    );

    const x4 = x3 + TABLE_COLS[3].width;
    pengendalianLines.forEach((ln, lineIdx) => {
      drawTextAt(
        page,
        ln,
        x4 + cellPadX,
        y - cellPadY - cellFontSize - lineIdx * cellLeading,
        regular,
        cellFontSize,
        COLOR_INK,
      );
    });

    y -= rowH;
  });

  y -= 6;

  const emergencyBoxH = 15 + 32;
  const sigBoxH = 82;
  const bottomBlockH = emergencyBoxH + 6 + sigBoxH;

  if (y - bottomBlockH < MARGIN_BOTTOM) {
    addNewPage(false);
  }

  drawSectionBar("DAFTAR PERIKSA KESIAPAN DARURAT & PRA-KERJA");
  const checkBodyH = 32;
  page.drawRectangle({
    x: MARGIN_X,
    y: y - checkBodyH,
    width: CONTENT_W,
    height: checkBodyH,
    borderColor: COLOR_BORDER,
    borderWidth: 0.6,
  });

  JSA_EMERGENCY_CHECKLIST.forEach((item, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const cx = MARGIN_X + col * halfW + 8;
    const cy = y - 11 - row * 14.5;
    drawTextAt(page, `[ ] ${item}`, cx, cy, regular, 7.6, COLOR_INK);
  });
  y -= checkBodyH + 6;

  const sigColW = CONTENT_W / 3;
  const signers: ReadonlyArray<{
    title: string;
    name: string;
    subtitle: string;
  }> = [
    {
      title: "Pelaksana Pekerjaan",
      name: data.header.pelaksanaLapangan,
      subtitle: data.header.kontraktor,
    },
    {
      title: "HSE / Ahli K3",
      name: data.header.pengawasK3,
      subtitle: "Pengawas Keselamatan & Kesehatan Kerja",
    },
    {
      title: "Disetujui Direksi / PPK",
      name: data.header.penanggungJawabArea,
      subtitle: "Penanggung Jawab Area / Pemberi Izin",
    },
  ];

  signers.forEach((signer, i) => {
    const sx = MARGIN_X + i * sigColW;
    const center = sx + sigColW / 2;

    page.drawRectangle({
      x: sx,
      y: y - sigBoxH,
      width: sigColW,
      height: sigBoxH,
      borderColor: COLOR_BORDER,
      borderWidth: 0.7,
    });
    page.drawRectangle({
      x: sx,
      y: y - 16,
      width: sigColW,
      height: 16,
      color: COLOR_SURFACE,
      borderColor: COLOR_BORDER,
      borderWidth: 0.7,
    });

    const titleText = toWinAnsiSafe(signer.title);
    const titleW = bold.widthOfTextAtSize(titleText, 8.2);
    drawTextAt(
      page,
      titleText,
      center - titleW / 2,
      y - 11,
      bold,
      8.2,
      COLOR_INK,
    );

    const nameText = toWinAnsiSafe(signer.name || ".........................");
    const nameW = bold.widthOfTextAtSize(nameText, 8.5);
    const nameY = y - sigBoxH + 19;
    drawTextAt(page, nameText, center - nameW / 2, nameY, bold, 8.5, COLOR_INK);

    const lineW = Math.max(nameW + 16, 120);
    page.drawLine({
      start: { x: center - lineW / 2, y: nameY - 2.5 },
      end: { x: center + lineW / 2, y: nameY - 2.5 },
      thickness: 0.6,
      color: COLOR_INK,
    });

    const subText =
      wrapText(signer.subtitle, regular, 7.3, sigColW - 16)[0] ?? "";
    const subW = regular.widthOfTextAtSize(subText, 7.3);
    drawTextAt(
      page,
      subText,
      center - subW / 2,
      nameY - 11,
      regular,
      7.3,
      COLOR_MUTED,
    );
  });

  const pages = doc.getPages();
  pages.forEach((p, idx) => {
    const leftFooter = toWinAnsiSafe(
      `No. Izin: ${data.header.nomorIzin} | ${data.header.namaProyek}`,
    );
    const maxFooterW = CONTENT_W - 90;
    const fittedLeft = wrapText(leftFooter, regular, 7.8, maxFooterW)[0] ?? "";
    drawTextAt(p, fittedLeft, MARGIN_X, 13, regular, 7.8, COLOR_MUTED);

    const pageText = `Hal ${idx + 1} dari ${pages.length}`;
    const pageW = regular.widthOfTextAtSize(pageText, 8);
    drawTextAt(
      p,
      pageText,
      MARGIN_X + CONTENT_W - pageW,
      13,
      regular,
      8,
      COLOR_MUTED,
    );
  });

  return doc.save();
}
