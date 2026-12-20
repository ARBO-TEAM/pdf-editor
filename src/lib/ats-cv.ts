import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  rgb,
  StandardFonts,
} from "pdf-lib";
import { z } from "zod";

export const CV_ACCENT_THEMES = ["slate", "teal", "navy", "charcoal"] as const;
export type CvAccentTheme = (typeof CV_ACCENT_THEMES)[number];

export const CV_FONT_SIZES = [9, 9.5, 10, 10.5] as const;
export type CvFontSize = (typeof CV_FONT_SIZES)[number];

export const CV_LANGUAGES = ["id", "en"] as const;
export type CvLanguage = (typeof CV_LANGUAGES)[number];

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN_X = 46;
const MARGIN_TOP = 44;
const MARGIN_BOTTOM = 42;
const CONTENT_WIDTH = A4_WIDTH - MARGIN_X * 2;

const THEME_PALETTES: Record<
  CvAccentTheme,
  { accent: ReturnType<typeof rgb>; muted: ReturnType<typeof rgb> }
> = {
  slate: {
    accent: rgb(0.2, 0.25, 0.33),
    muted: rgb(0.39, 0.45, 0.55),
  },
  teal: {
    accent: rgb(0.11, 0.37, 0.37),
    muted: rgb(0.3, 0.43, 0.43),
  },
  navy: {
    accent: rgb(0.11, 0.22, 0.42),
    muted: rgb(0.3, 0.38, 0.52),
  },
  charcoal: {
    accent: rgb(0.13, 0.13, 0.13),
    muted: rgb(0.36, 0.36, 0.36),
  },
};

export const CV_THEME_META: Record<
  CvAccentTheme,
  { label: string; swatch: string }
> = {
  slate: { label: "Slate", swatch: "#334155" },
  teal: { label: "Teal", swatch: "#1d5f5f" },
  navy: { label: "Navy", swatch: "#1c386b" },
  charcoal: { label: "Charcoal", swatch: "#222222" },
};

const SECTION_HEADINGS: Record<
  CvLanguage,
  {
    summary: string;
    experience: string;
    education: string;
    projects: string;
    skills: string;
    certifications: string;
  }
> = {
  id: {
    summary: "RINGKASAN",
    experience: "PENGALAMAN",
    education: "PENDIDIKAN",
    projects: "PROYEK",
    skills: "KEAHLIAN",
    certifications: "SERTIFIKASI",
  },
  en: {
    summary: "SUMMARY",
    experience: "EXPERIENCE",
    education: "EDUCATION",
    projects: "PROJECTS",
    skills: "SKILLS",
    certifications: "CERTIFICATIONS",
  },
};

export const atsCvProfileSchema = z.object({
  fullName: z.string().trim().min(1, "Nama lengkap wajib diisi."),
  headline: z.string().trim(),
  email: z
    .string()
    .trim()
    .refine(
      (v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
      "Format email tidak valid.",
    ),
  phone: z.string().trim(),
  location: z.string().trim(),
  linkedinUrl: z.string().trim(),
  portfolioUrl: z.string().trim(),
  summary: z.string().trim(),
  accentTheme: z.enum(CV_ACCENT_THEMES),
  fontSize: z.union([
    z.literal(9),
    z.literal(9.5),
    z.literal(10),
    z.literal(10.5),
  ]),
  language: z.enum(CV_LANGUAGES),
});

export type AtsCvProfile = z.infer<typeof atsCvProfileSchema>;

export interface CvExperienceItem {
  id: string;
  role: string;
  company: string;
  location: string;
  period: string;
  bullets: string[];
}

export interface CvEducationItem {
  id: string;
  degree: string;
  institution: string;
  period: string;
  gpa: string;
  details: string;
}

export interface CvProjectItem {
  id: string;
  name: string;
  techStack: string;
  period: string;
  description: string;
}

export interface AtsCvData {
  profile: AtsCvProfile;
  experience: CvExperienceItem[];
  education: CvEducationItem[];
  projects: CvProjectItem[];
  skills: string[];
  certifications: string[];
}

export interface AtsCvPdfResult {
  bytes: Uint8Array;
  pageCount: number;
  wordCount: number;
}

export const EMPTY_ATS_CV_DATA: AtsCvData = {
  profile: {
    fullName: "",
    headline: "",
    email: "",
    phone: "",
    location: "",
    linkedinUrl: "",
    portfolioUrl: "",
    summary: "",
    accentTheme: "teal",
    fontSize: 9.5,
    language: "id",
  },
  experience: [],
  education: [],
  projects: [],
  skills: [],
  certifications: [],
};

export const SAMPLE_ATS_CV_DATA: AtsCvData = {
  profile: {
    fullName: "Rizky Pratama Wijaya",
    headline: "Civil & Structural Engineer | Automation & BIM Developer",
    email: "rizky.pratama@example.co.id",
    phone: "+62 812-3456-7890",
    location: "Bandung, Indonesia",
    linkedinUrl: "linkedin.com/in/rizkypratama",
    portfolioUrl: "github.com/rizkypratama-eng",
    summary:
      "Lulusan Teknik Sipil dengan pengalaman merancang elemen beton pracetak (U-Ditch, Box Culvert, Half-Slab) sesuai SNI 2847:2019 serta mengembangkan skrip otomasi shop drawing dan kalkulasi volume menggunakan TypeScript dan Python. Terbiasa berkolaborasi dengan tim proyek, konsultan pengawas, dan pabrik precast untuk menekan waktu pembuatan dokumen hingga 45%.",
    accentTheme: "teal",
    fontSize: 9.5,
    language: "id",
  },
  experience: [
    {
      id: "exp-1",
      role: "Junior Structural Engineer (Precast)",
      company: "PT Beton Pracetak Nusantara",
      location: "Bekasi, Jawa Barat",
      period: "Agu 2024 - Sekarang",
      bullets: [
        "Menyusun analisa struktur dan shop drawing 120+ elemen U-Ditch, Box Culvert, dan panel pagar pracetak sesuai SNI 2847:2019 dan SNI 1726:2019.",
        "Mengotomatisasi perhitungan bar bending schedule (BBS) dan rekap volume beton dengan TypeScript sehingga mempercepat revisi BQ sebesar 45%.",
        "Berkoordinasi dengan tim QC pabrikasi untuk memvalidasi mutu beton K-350 hingga K-500 serta toleransi pemasangan di lapangan.",
      ],
    },
    {
      id: "exp-2",
      role: "Engineering Intern - BIM & Quantity Takeoff",
      company: "PT Karya Infrastruktur Mandiri",
      location: "Bandung, Jawa Barat",
      period: "Jan 2024 - Jun 2024",
      bullets: [
        "Membantu pemodelan 3D struktur jembatan dan drainase pada Autodesk Revit serta ekstraksi daftar kuantitas material otomatis.",
        "Menyiapkan paket dokumen tender teknis, kurva-S, dan checklist ITP untuk 3 proyek jalan nasional senilai lebih dari Rp 18 miliar.",
      ],
    },
  ],
  education: [
    {
      id: "edu-1",
      degree: "S1 Teknik Sipil (Rekayasa Struktur)",
      institution: "Institut Teknologi Bandung",
      period: "2020 - 2024",
      gpa: "3.78 / 4.00",
      details:
        "Skripsi: Optimasi Tulangan Box Culvert Pracetak Berbasis Python untuk Beban Gandar 20 Ton. Asisten Laboratorium Mekanika Bahan (2022 - 2024).",
    },
  ],
  projects: [
    {
      id: "prj-1",
      name: "Kalkulator Rebar & Export BBS PDF Otomatis",
      techStack: "TypeScript, React, pdf-lib, Zod",
      period: "2025",
      description:
        "Aplikasi web lokal untuk menghitung berat tulangan standar SNI, panjang potong optimal, dan mencetak laporan PDF siap tender tanpa unggah ke server.",
    },
    {
      id: "prj-2",
      name: "Script Pemeriksaan Title Block Shop Drawing",
      techStack: "Python, PyMuPDF, CSV",
      period: "2024",
      description:
        "Alat CLI untuk mengekstrak nomor gambar, revisi, dan kode elemen pracetak dari ratusan halaman PDF as-built ke format CSV terstruktur.",
    },
  ],
  skills: [
    "Analisis Struktur (SAP2000, ETABS)",
    "Autodesk AutoCAD & Revit (BIM)",
    "SNI 2847:2019 & SNI 1726:2019",
    "Desain Beton Pracetak & BBS",
    "TypeScript / React",
    "Python (Otomasi Data & PDF)",
    "Quantity Takeoff & BQ/RAB",
    "Microsoft Excel (VBA / Power Query)",
  ],
  certifications: [
    "SKK Ahli Muda Teknik Bangunan Gedung - LPJK (2024)",
    "Autodesk Certified User: Revit Architecture & Structure (2023)",
    "Pelatihan K3 Konstruksi Dasar - Kemnaker RI (2023)",
  ],
};

function toWinAnsiSafe(input: string): string {
  const normalized = input
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014\u2015]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[\u2022\u2023\u25E6\u2043]/g, "-")
    .replace(/\u00A0/g, " ")
    .replace(/[\u200B-\u200D\uFEFF]/g, "");
  let out = "";
  for (const ch of normalized) {
    const code = ch.charCodeAt(0);
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xa0 && code <= 0xff)
    ) {
      out += ch;
    }
  }
  return out;
}

function wrapLines(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
): string[] {
  const cleaned = toWinAnsiSafe(text)
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
  if (!cleaned.trim()) return [];
  const result: string[] = [];

  for (const para of cleaned.split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        if (current) result.push(current);
        if (font.widthOfTextAtSize(word, size) <= maxWidth) {
          current = word;
        } else {
          let chunk = "";
          for (const ch of word) {
            const next = chunk + ch;
            if (chunk && font.widthOfTextAtSize(next, size) > maxWidth) {
              result.push(chunk);
              chunk = ch;
            } else {
              chunk = next;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) result.push(current);
  }
  return result;
}

export function countCvWords(data: AtsCvData): number {
  const parts: string[] = [
    data.profile.fullName,
    data.profile.headline,
    data.profile.summary,
    ...data.experience.flatMap((e) => [
      e.role,
      e.company,
      e.location,
      e.period,
      ...e.bullets,
    ]),
    ...data.education.flatMap((ed) => [
      ed.degree,
      ed.institution,
      ed.period,
      ed.gpa,
      ed.details,
    ]),
    ...data.projects.flatMap((p) => [
      p.name,
      p.techStack,
      p.period,
      p.description,
    ]),
    ...data.skills,
    ...data.certifications,
  ];
  return parts
    .join(" ")
    .split(/\s+/)
    .filter((t) => t.trim().length > 0).length;
}

export function estimateCvPages(data: AtsCvData): number {
  const words = countCvWords(data);
  const scale = data.profile.fontSize / 9.5;
  const effectiveWords = words * scale;
  const entryCount =
    data.experience.length +
    data.education.length +
    data.projects.length +
    data.certifications.length * 0.4;
  if (effectiveWords <= 460 && entryCount <= 9) return 1;
  if (effectiveWords <= 940) return 2;
  return Math.max(2, Math.ceil(effectiveWords / 470));
}

export async function buildAtsCvPdf(data: AtsCvData): Promise<AtsCvPdfResult> {
  const profile = atsCvProfileSchema.parse(data.profile);
  const palette = THEME_PALETTES[profile.accentTheme];
  const headings = SECTION_HEADINGS[profile.language];
  const baseSize = profile.fontSize;
  const lineH = baseSize * 1.38;
  const ink = rgb(0.11, 0.13, 0.16);
  const inkSoft = rgb(0.26, 0.3, 0.35);

  const doc = await PDFDocument.create();
  doc.setTitle(toWinAnsiSafe(`${profile.fullName} - CV`));
  doc.setAuthor(toWinAnsiSafe(profile.fullName));
  doc.setSubject(toWinAnsiSafe(profile.headline || "Curriculum Vitae"));

  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await doc.embedFont(StandardFonts.HelveticaOblique);

  let page: PDFPage = doc.addPage([A4_WIDTH, A4_HEIGHT]);
  let y = A4_HEIGHT - MARGIN_TOP;

  const ensureSpace = (needed: number) => {
    if (y - needed < MARGIN_BOTTOM) {
      page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
      y = A4_HEIGHT - MARGIN_TOP;
    }
  };

  const drawSectionHeading = (title: string, minContentHeight = 32) => {
    ensureSpace(22 + minContentHeight);
    y -= 6;
    page.drawText(title, {
      x: MARGIN_X,
      y,
      size: baseSize + 0.6,
      font: fontBold,
      color: palette.accent,
    });
    y -= 4;
    page.drawLine({
      start: { x: MARGIN_X, y },
      end: { x: A4_WIDTH - MARGIN_X, y },
      thickness: 0.9,
      color: palette.accent,
    });
    y -= baseSize * 1.35;
  };

  const drawLeftRightRow = (
    leftText: string,
    rightText: string,
    size: number,
    leftFont: PDFFont,
    rightFont: PDFFont,
    leftColor = ink,
    rightColor = palette.muted,
  ) => {
    const safeRight = toWinAnsiSafe(rightText).trim();
    const rightW = safeRight ? rightFont.widthOfTextAtSize(safeRight, size) : 0;
    const maxLeftW = safeRight ? CONTENT_WIDTH - rightW - 14 : CONTENT_WIDTH;
    const leftLines = wrapLines(leftText, leftFont, size, maxLeftW);

    const firstLeft = leftLines[0] ?? "";
    page.drawText(firstLeft, {
      x: MARGIN_X,
      y,
      size,
      font: leftFont,
      color: leftColor,
    });
    if (safeRight) {
      page.drawText(safeRight, {
        x: A4_WIDTH - MARGIN_X - rightW,
        y,
        size: size - 0.3,
        font: rightFont,
        color: rightColor,
      });
    }
    y -= lineH * 0.96;

    for (let i = 1; i < leftLines.length; i++) {
      ensureSpace(lineH);
      page.drawText(leftLines[i]!, {
        x: MARGIN_X,
        y,
        size,
        font: leftFont,
        color: leftColor,
      });
      y -= lineH * 0.96;
    }
  };

  const drawBulletLine = (text: string) => {
    const indent = 11;
    const lines = wrapLines(text, font, baseSize - 0.1, CONTENT_WIDTH - indent);
    if (lines.length === 0) return;
    ensureSpace(lines.length * (lineH * 0.94));
    page.drawText("-", {
      x: MARGIN_X + 2,
      y,
      size: baseSize,
      font: fontBold,
      color: palette.accent,
    });
    for (const line of lines) {
      page.drawText(line, {
        x: MARGIN_X + indent,
        y,
        size: baseSize - 0.1,
        font,
        color: ink,
      });
      y -= lineH * 0.94;
    }
  };

  const nameText = toWinAnsiSafe(profile.fullName).toUpperCase();
  const nameSize = baseSize + 9;
  page.drawText(nameText, {
    x: MARGIN_X,
    y,
    size: nameSize,
    font: fontBold,
    color: palette.accent,
  });
  y -= nameSize * 0.72 + 6;

  if (profile.headline) {
    for (const hl of wrapLines(
      profile.headline,
      fontBold,
      baseSize + 1,
      CONTENT_WIDTH,
    )) {
      page.drawText(hl, {
        x: MARGIN_X,
        y,
        size: baseSize + 1,
        font: fontBold,
        color: inkSoft,
      });
      y -= baseSize + 3.5;
    }
  }

  const contactItems = [
    profile.location,
    profile.phone,
    profile.email,
    profile.linkedinUrl,
    profile.portfolioUrl,
  ]
    .map((s) => s.trim())
    .filter(Boolean);

  if (contactItems.length > 0) {
    const contactLine = contactItems.join("  |  ");
    for (const cl of wrapLines(
      contactLine,
      font,
      baseSize - 0.7,
      CONTENT_WIDTH,
    )) {
      page.drawText(cl, {
        x: MARGIN_X,
        y,
        size: baseSize - 0.7,
        font,
        color: palette.muted,
      });
      y -= baseSize + 2.5;
    }
  }

  y -= 2;
  page.drawLine({
    start: { x: MARGIN_X, y },
    end: { x: A4_WIDTH - MARGIN_X, y },
    thickness: 1.4,
    color: palette.accent,
  });
  y -= 8;

  if (profile.summary.trim()) {
    const summaryLines = wrapLines(
      profile.summary,
      font,
      baseSize,
      CONTENT_WIDTH,
    );
    drawSectionHeading(
      headings.summary,
      Math.min(4, summaryLines.length) * lineH,
    );
    for (const sl of summaryLines) {
      ensureSpace(lineH);
      page.drawText(sl, {
        x: MARGIN_X,
        y,
        size: baseSize,
        font,
        color: ink,
      });
      y -= lineH * 0.96;
    }
    y -= 4;
  }

  const experience = data.experience.filter(
    (e) => e.role.trim() || e.company.trim(),
  );
  if (experience.length > 0) {
    drawSectionHeading(headings.experience, 40);
    for (const item of experience) {
      ensureSpace(lineH * 3);
      drawLeftRightRow(
        item.role || "-",
        item.period,
        baseSize + 0.3,
        fontBold,
        font,
        ink,
        palette.muted,
      );
      const subParts = [item.company, item.location]
        .map((s) => s.trim())
        .filter(Boolean);
      if (subParts.length > 0) {
        page.drawText(toWinAnsiSafe(subParts.join(" - ")), {
          x: MARGIN_X,
          y,
          size: baseSize - 0.2,
          font: fontItalic,
          color: inkSoft,
        });
        y -= lineH * 0.98;
      }
      for (const bullet of item.bullets) {
        const trimmed = bullet.trim();
        if (!trimmed) continue;
        drawBulletLine(trimmed);
      }
      y -= 5;
    }
  }

  const education = data.education.filter(
    (ed) => ed.degree.trim() || ed.institution.trim(),
  );
  if (education.length > 0) {
    drawSectionHeading(headings.education, 34);
    for (const ed of education) {
      ensureSpace(lineH * 2.5);
      drawLeftRightRow(
        ed.degree || "-",
        ed.period,
        baseSize + 0.3,
        fontBold,
        font,
        ink,
        palette.muted,
      );
      const gpaLabel = profile.language === "id" ? "IPK" : "GPA";
      const metaParts = [
        ed.institution.trim(),
        ed.gpa.trim() ? `${gpaLabel}: ${ed.gpa.trim()}` : "",
      ].filter(Boolean);
      if (metaParts.length > 0) {
        page.drawText(toWinAnsiSafe(metaParts.join("  |  ")), {
          x: MARGIN_X,
          y,
          size: baseSize - 0.1,
          font: fontItalic,
          color: inkSoft,
        });
        y -= lineH * 0.96;
      }
      if (ed.details.trim()) {
        for (const dl of wrapLines(
          ed.details,
          font,
          baseSize - 0.2,
          CONTENT_WIDTH,
        )) {
          ensureSpace(lineH);
          page.drawText(dl, {
            x: MARGIN_X,
            y,
            size: baseSize - 0.2,
            font,
            color: ink,
          });
          y -= lineH * 0.94;
        }
      }
      y -= 5;
    }
  }

  const projects = data.projects.filter(
    (p) => p.name.trim() || p.description.trim(),
  );
  if (projects.length > 0) {
    drawSectionHeading(headings.projects, 32);
    for (const prj of projects) {
      ensureSpace(lineH * 2.5);
      drawLeftRightRow(
        prj.name || "-",
        prj.period,
        baseSize + 0.2,
        fontBold,
        font,
        ink,
        palette.muted,
      );
      if (prj.techStack.trim()) {
        page.drawText(toWinAnsiSafe(prj.techStack), {
          x: MARGIN_X,
          y,
          size: baseSize - 0.4,
          font: fontItalic,
          color: palette.muted,
        });
        y -= lineH * 0.94;
      }
      if (prj.description.trim()) {
        for (const dl of wrapLines(
          prj.description,
          font,
          baseSize - 0.1,
          CONTENT_WIDTH,
        )) {
          ensureSpace(lineH);
          page.drawText(dl, {
            x: MARGIN_X,
            y,
            size: baseSize - 0.1,
            font,
            color: ink,
          });
          y -= lineH * 0.94;
        }
      }
      y -= 5;
    }
  }

  const skills = data.skills.map((s) => s.trim()).filter(Boolean);
  if (skills.length > 0) {
    const skillLines = wrapLines(
      skills.join("  |  "),
      font,
      baseSize,
      CONTENT_WIDTH,
    );
    drawSectionHeading(headings.skills, skillLines.length * lineH);
    for (const sl of skillLines) {
      ensureSpace(lineH);
      page.drawText(sl, {
        x: MARGIN_X,
        y,
        size: baseSize,
        font,
        color: ink,
      });
      y -= lineH * 0.95;
    }
    y -= 4;
  }

  const certs = data.certifications.map((c) => c.trim()).filter(Boolean);
  if (certs.length > 0) {
    drawSectionHeading(headings.certifications, lineH * 1.5);
    for (const cert of certs) {
      drawBulletLine(cert);
    }
  }

  const bytes = await doc.save();
  return {
    bytes: new Uint8Array(bytes),
    pageCount: doc.getPageCount(),
    wordCount: countCvWords(data),
  };
}
