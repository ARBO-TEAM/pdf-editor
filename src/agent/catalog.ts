export type AgentRuntimeMode = "bun" | "browser";

export type AgentCommandGroup =
  | "UMUM"
  | "ATUR HALAMAN"
  | "EDIT"
  | "OPTIMASI"
  | "DESAIN & CETAK"
  | "AKADEMIK"
  | "PROYEK";

export interface AgentCommandMeta {
  name: string;
  label: string;
  group: AgentCommandGroup;
  mode: AgentRuntimeMode;
  routePath: string;
  description: string;
  exampleCli: string;
  exampleJson: string;
}

export const AGENT_COMMAND_CATALOG: readonly AgentCommandMeta[] = [
  {
    name: "pdf_info",
    label: "Info PDF",
    group: "UMUM",
    mode: "bun",
    routePath: "/viewer",
    description:
      "Inspect page count, page dimensions in pt and mm, metadata, encryption, and AcroForm status.",
    exampleCli: "bun run cli pdf_info --input dokumen.pdf",
    exampleJson: '{"input":"dokumen.pdf"}',
  },
  {
    name: "extract_text",
    label: "Ekstrak Teks",
    group: "UMUM",
    mode: "bun",
    routePath: "/viewer",
    description:
      "Extract text per page from a PDF using pdfjs-dist with an optional page range.",
    exampleCli:
      'bun run cli extract_text --params \'{"input":"dokumen.pdf","pages":"1-3"}\'',
    exampleJson: '{"input":"dokumen.pdf","pages":"1-3"}',
  },
  {
    name: "sample_pdf",
    label: "Contoh PDF",
    group: "UMUM",
    mode: "bun",
    routePath: "/",
    description:
      "Generate any built-in sample PDF fixture from the catalog to disk.",
    exampleCli:
      'bun run cli sample_pdf --params \'{"id":"skripsi-draft","output":"sample.pdf"}\'',
    exampleJson: '{"id":"skripsi-draft","output":"sample.pdf"}',
  },
  {
    name: "merge",
    label: "Gabung PDF",
    group: "ATUR HALAMAN",
    mode: "bun",
    routePath: "/merge",
    description:
      "Merge multiple PDF files into one document with optional bookmark outlines.",
    exampleCli: "bun run cli merge --inputs a.pdf,b.pdf --output gabungan.pdf",
    exampleJson:
      '{"inputs":["a.pdf","b.pdf"],"output":"gabungan.pdf","autoOutlines":true}',
  },
  {
    name: "split",
    label: "Pisah PDF",
    group: "ATUR HALAMAN",
    mode: "bun",
    routePath: "/split",
    description: "Extract selected page ranges into a new PDF file.",
    exampleCli:
      'bun run cli split --params \'{"input":"dokumen.pdf","pages":"1-2,4","output":"hasil.pdf"}\'',
    exampleJson: '{"input":"dokumen.pdf","pages":"1-2,4","output":"hasil.pdf"}',
  },
  {
    name: "organize",
    label: "Kelola Halaman",
    group: "ATUR HALAMAN",
    mode: "bun",
    routePath: "/organize",
    description:
      "Reorder pages and apply per-page clockwise rotations in degrees.",
    exampleCli:
      'bun run cli organize --params \'{"input":"in.pdf","order":[2,1],"rotations":{"2":90},"output":"out.pdf"}\'',
    exampleJson:
      '{"input":"in.pdf","order":[2,1],"rotations":{"2":90},"output":"out.pdf"}',
  },
  {
    name: "crop",
    label: "Crop Margin",
    group: "ATUR HALAMAN",
    mode: "bun",
    routePath: "/crop",
    description: "Trim page margins in millimeters on all four edges.",
    exampleCli:
      'bun run cli crop --params \'{"input":"in.pdf","topMm":10,"rightMm":10,"bottomMm":10,"leftMm":10,"output":"out.pdf"}\'',
    exampleJson:
      '{"input":"in.pdf","topMm":10,"rightMm":10,"bottomMm":10,"leftMm":10,"output":"out.pdf"}',
  },
  {
    name: "resize",
    label: "Ubah Ukuran",
    group: "ATUR HALAMAN",
    mode: "bun",
    routePath: "/resize",
    description:
      "Resize pages to A4, F4, Letter, A3, or A5 in portrait or landscape orientation.",
    exampleCli:
      'bun run cli resize --params \'{"input":"in.pdf","paperSize":"A4","orientation":"portrait","mode":"fit","output":"out.pdf"}\'',
    exampleJson:
      '{"input":"in.pdf","paperSize":"A4","orientation":"portrait","mode":"fit","output":"out.pdf"}',
  },
  {
    name: "watermark",
    label: "Watermark",
    group: "EDIT",
    mode: "bun",
    routePath: "/watermark",
    description: "Stamp a diagonal translucent text watermark on every page.",
    exampleCli:
      'bun run cli watermark --params \'{"input":"in.pdf","text":"DRAFT","output":"out.pdf"}\'',
    exampleJson:
      '{"input":"in.pdf","text":"DRAFT","opacity":0.25,"rotation":45,"output":"out.pdf"}',
  },
  {
    name: "header_footer",
    label: "Header & Footer",
    group: "EDIT",
    mode: "bun",
    routePath: "/header-footer",
    description:
      "Stamp six header and footer text zones supporting {page}, {total}, {date}, and {filename}.",
    exampleCli:
      'bun run cli header_footer --params \'{"input":"in.pdf","bottomRight":"Hal {page}/{total}","output":"out.pdf"}\'',
    exampleJson:
      '{"input":"in.pdf","topLeft":"Dokumen Proyek","bottomRight":"Hal {page}/{total}","output":"out.pdf"}',
  },
  {
    name: "page_numbers",
    label: "Nomor Halaman",
    group: "EDIT",
    mode: "bun",
    routePath: "/page-numbers",
    description:
      "Stamp formatted page numbers at top or bottom left, center, or right.",
    exampleCli:
      'bun run cli page_numbers --params \'{"input":"in.pdf","format":"page-of-total","position":"bottom-center","output":"out.pdf"}\'',
    exampleJson:
      '{"input":"in.pdf","format":"page-of-total","position":"bottom-center","startFrom":1,"output":"out.pdf"}',
  },
  {
    name: "metadata",
    label: "Metadata PDF",
    group: "EDIT",
    mode: "bun",
    routePath: "/metadata",
    description:
      "Read, update, or clear PDF title, author, subject, keywords, creator, and producer.",
    exampleCli:
      'bun run cli metadata --params \'{"input":"in.pdf","clear":true,"output":"clean.pdf"}\'',
    exampleJson: '{"input":"in.pdf","clear":true,"output":"clean.pdf"}',
  },
  {
    name: "flatten",
    label: "Ratakan PDF",
    group: "OPTIMASI",
    mode: "bun",
    routePath: "/flatten",
    description:
      "Flatten interactive AcroForm fields into static page content.",
    exampleCli: "bun run cli flatten --input form.pdf --output flat.pdf",
    exampleJson: '{"input":"form.pdf","output":"flat.pdf"}',
  },
  {
    name: "image_to_pdf",
    label: "Gambar ke PDF",
    group: "OPTIMASI",
    mode: "bun",
    routePath: "/image-to-pdf",
    description:
      "Combine PNG and JPEG files into a PDF with configurable paper size, orientation, margin, fit mode, and rotation.",
    exampleCli:
      'bun run cli image_to_pdf --params \'{"inputs":["a.png","b.jpg"],"paperSize":"A4","output":"album.pdf"}\'',
    exampleJson:
      '{"inputs":["a.png","b.jpg"],"paperSize":"A4","orientation":"auto","marginMm":10,"fitMode":"contain","rotation":0,"output":"album.pdf"}',
  },
  {
    name: "compress_lossless",
    label: "Kompres Lossless",
    group: "OPTIMASI",
    mode: "bun",
    routePath: "/compress",
    description:
      "Optimize PDF object streams losslessly with pdf-lib and report byte savings.",
    exampleCli:
      "bun run cli compress_lossless --input in.pdf --output compressed.pdf",
    exampleJson: '{"input":"in.pdf","output":"compressed.pdf"}',
  },
  {
    name: "compress_target",
    label: "Kompres Target / Kuat",
    group: "OPTIMASI",
    mode: "browser",
    routePath: "/compress",
    description:
      "Run /compress in headless Chromium for Target Ukuran or Kuat (Scan & Gambar) raster compression.",
    exampleCli:
      'bun run cli compress_target --params \'{"input":"in.pdf","mode":"target","targetMb":1,"output":"small.pdf"}\'',
    exampleJson:
      '{"input":"in.pdf","mode":"target","targetMb":1,"output":"small.pdf"}',
  },
  {
    name: "color_mode",
    label: "Mode Baca & Slide",
    group: "AKADEMIK",
    mode: "browser",
    routePath: "/invert-pdf",
    description:
      "Run /invert-pdf in headless Chromium for dark-night, dark-sepia, light-sepia, or slide-dark-to-light conversion.",
    exampleCli:
      'bun run cli color_mode --params \'{"input":"slide.pdf","mode":"slide-dark-to-light","output":"hemat.pdf"}\'',
    exampleJson:
      '{"input":"slide.pdf","mode":"slide-dark-to-light","output":"hemat.pdf"}',
  },
  {
    name: "pdf_to_images",
    label: "PDF ke Gambar ZIP",
    group: "OPTIMASI",
    mode: "browser",
    routePath: "/convert",
    description:
      "Run /convert in headless Chromium to render PDF pages to PNG or JPEG and download a ZIP archive.",
    exampleCli:
      'bun run cli pdf_to_images --params \'{"input":"in.pdf","format":"png","scale":1.5,"output":"pages.zip"}\'',
    exampleJson:
      '{"input":"in.pdf","format":"png","scale":1.5,"output":"pages.zip"}',
  },
  {
    name: "booklet",
    label: "Booklet Cetak",
    group: "DESAIN & CETAK",
    mode: "bun",
    routePath: "/booklet",
    description:
      "Impose pages into saddle-stitch duplex booklet spreads with fold lines and gutter margins.",
    exampleCli:
      'bun run cli booklet --params \'{"input":"brosur.pdf","paperPreset":"A4","output":"booklet.pdf"}\'',
    exampleJson:
      '{"input":"brosur.pdf","paperPreset":"A4","binding":"left","output":"booklet.pdf"}',
  },
  {
    name: "bleed",
    label: "Bleed & Crop Mark",
    group: "DESAIN & CETAK",
    mode: "bun",
    routePath: "/bleed",
    description:
      "Add print bleed area, crop marks, registration marks, and CMYK color bars.",
    exampleCli:
      'bun run cli bleed --params \'{"input":"poster.pdf","bleedMm":3,"output":"print.pdf"}\'',
    exampleJson:
      '{"input":"poster.pdf","bleedMm":3,"addCropMarks":true,"output":"print.pdf"}',
  },
  {
    name: "skripsi",
    label: "Format Skripsi",
    group: "AKADEMIK",
    mode: "bun",
    routePath: "/skripsi",
    description:
      "Format thesis margins (4-4-3-3 cm default) with Roman preliminary and Arabic body numbering.",
    exampleCli:
      'bun run cli skripsi --params \'{"input":"draft.pdf","bab1StartPage":4,"output":"skripsi.pdf"}\'',
    exampleJson:
      '{"input":"draft.pdf","topCm":4,"leftCm":4,"bottomCm":3,"rightCm":3,"bab1StartPage":4,"output":"skripsi.pdf"}',
  },
  {
    name: "advisor_notes",
    label: "Revisi Dosen",
    group: "AKADEMIK",
    mode: "bun",
    routePath: "/revisi-dosen",
    description:
      "Extract PDF annotations into JSON and optionally write a CSV register and A4 checklist PDF.",
    exampleCli:
      'bun run cli advisor_notes --params \'{"input":"revisi.pdf","outputCsv":"revisi.csv","outputPdf":"checklist.pdf"}\'',
    exampleJson:
      '{"input":"revisi.pdf","outputCsv":"revisi.csv","outputPdf":"checklist.pdf"}',
  },
  {
    name: "journal_mobile",
    label: "Jurnal ke HP",
    group: "AKADEMIK",
    mode: "bun",
    routePath: "/jurnal-mobile",
    description:
      "Slice multi-column academic journal PDFs into single-column pages sized for phone or e-reader screens.",
    exampleCli:
      'bun run cli journal_mobile --params \'{"input":"jurnal.pdf","targetDevice":"phone","output":"mobile.pdf"}\'',
    exampleJson:
      '{"input":"jurnal.pdf","columns":2,"targetDevice":"phone","output":"mobile.pdf"}',
  },
  {
    name: "journal_extract",
    label: "Ekstrak Jurnal",
    group: "AKADEMIK",
    mode: "bun",
    routePath: "/ekstrak-jurnal",
    description:
      "Detect IMRaD sections and numeric tables from a journal PDF and export Markdown and optional table CSVs.",
    exampleCli:
      'bun run cli journal_extract --params \'{"input":"jurnal.pdf","output":"jurnal.md"}\'',
    exampleJson: '{"input":"jurnal.pdf","output":"jurnal.md"}',
  },
  {
    name: "citation",
    label: "Sitasi & DOI",
    group: "AKADEMIK",
    mode: "bun",
    routePath: "/sitasi",
    description:
      "Extract DOIs, ISBNs, primary citation metadata, and bibliography entries formatted as APA 7, IEEE, BibTeX, and RIS.",
    exampleCli: "bun run cli citation --input jurnal.pdf",
    exampleJson: '{"input":"jurnal.pdf"}',
  },
  {
    name: "cheat_sheet",
    label: "Ringkasan Ujian",
    group: "AKADEMIK",
    mode: "bun",
    routePath: "/cheat-sheet",
    description:
      "Build a dense 2- or 3-column exam cheat sheet PDF from supplied sections, PDF text, or built-in sample content.",
    exampleCli:
      'bun run cli cheat_sheet --params \'{"columns":2,"output":"ringkasan.pdf"}\'',
    exampleJson: '{"columns":2,"paperSize":"A4","output":"ringkasan.pdf"}',
  },
  {
    name: "exam_sheet",
    label: "Pembuat Ujian",
    group: "AKADEMIK",
    mode: "bun",
    routePath: "/lembar-ujian",
    description:
      "Generate shuffled Paket A/B exam PDFs with LJK answer sheets and answer keys bundled as a ZIP.",
    exampleCli:
      'bun run cli exam_sheet --params \'{"output":"paket-ujian.zip"}\'',
    exampleJson:
      '{"generatePaketB":true,"includeLjkSheet":true,"output":"paket-ujian.zip"}',
  },
  {
    name: "audit_lpse",
    label: "Audit Lelang LPSE",
    group: "PROYEK",
    mode: "bun",
    routePath: "/audit",
    description:
      "Audit one or more PDFs for LPSE size limit, encryption, OCR text presence, and lingering metadata.",
    exampleCli:
      'bun run cli audit_lpse --params \'{"inputs":["a.pdf","b.pdf"],"limitMb":10}\'',
    exampleJson: '{"inputs":["a.pdf","b.pdf"],"limitMb":10}',
  },
  {
    name: "rab_pdf",
    label: "Rekap RAB PDF",
    group: "PROYEK",
    mode: "bun",
    routePath: "/rab",
    description:
      "Generate a formatted RAB PDF and optional CSV from bill-of-quantities items and tax/overhead settings.",
    exampleCli:
      'bun run cli rab_pdf --params \'{"items":[{"uraian":"Beton K-300","volume":10,"satuan":"m3","harga":1200000}],"output":"rab.pdf"}\'',
    exampleJson:
      '{"items":[{"uraian":"Beton K-300","volume":10,"satuan":"m3","harga":1200000}],"output":"rab.pdf"}',
  },
  {
    name: "scurve_pdf",
    label: "Kurva-S PDF",
    group: "PROYEK",
    mode: "bun",
    routePath: "/kurva-s",
    description:
      "Compute planned and actual S-Curve progress rows and export a landscape Kurva-S PDF and optional CSV.",
    exampleCli:
      'bun run cli scurve_pdf --params \'{"durationWeeks":4,"items":[{"name":"Pondasi","weight":50,"startWeek":1,"endWeek":2},{"name":"Struktur","weight":50,"startWeek":3,"endWeek":4}],"output":"kurva-s.pdf"}\'',
    exampleJson:
      '{"durationWeeks":4,"items":[{"name":"Pondasi","weight":50,"startWeek":1,"endWeek":2},{"name":"Struktur","weight":50,"startWeek":3,"endWeek":4}],"output":"kurva-s.pdf"}',
  },
  {
    name: "bast_pdf",
    label: "Berita Acara BAST",
    group: "PROYEK",
    mode: "bun",
    routePath: "/bast",
    description:
      "Generate Berita Acara Pemeriksaan, PHO, FHO, or Opname PDF with formal Indonesian phrasing and signature blocks.",
    exampleCli:
      'bun run cli bast_pdf --params \'{"type":"pho","nomor":"001/BAST/2026","namaProyek":"Jalan Tol","output":"bast.pdf"}\'',
    exampleJson:
      '{"type":"pho","nomor":"001/BAST/2026","namaProyek":"Jalan Tol","output":"bast.pdf"}',
  },
  {
    name: "jsa_pdf",
    label: "JSA & Izin Kerja K3",
    group: "PROYEK",
    mode: "bun",
    routePath: "/jsa",
    description:
      "Generate a JSA and high-risk work permit K3 PDF using built-in presets or custom hazard steps.",
    exampleCli:
      'bun run cli jsa_pdf --params \'{"presetId":"crane","header":{"namaProyek":"Erection Precast"},"output":"jsa.pdf"}\'',
    exampleJson:
      '{"presetId":"crane","header":{"namaProyek":"Erection Precast"},"output":"jsa.pdf"}',
  },
  {
    name: "daily_report",
    label: "Laporan Foto Lapangan",
    group: "PROYEK",
    mode: "bun",
    routePath: "/laporan",
    description:
      "Generate a daily or weekly field photo report PDF with weather, manpower, and optional PNG/JPEG photos.",
    exampleCli:
      'bun run cli daily_report --params \'{"jenis":"Harian","namaProyek":"Gedung A","output":"laporan.pdf"}\'',
    exampleJson:
      '{"jenis":"Harian","namaProyek":"Gedung A","perPage":4,"output":"laporan.pdf"}',
  },
  {
    name: "revision_register",
    label: "Register Revisi Gambar",
    group: "PROYEK",
    mode: "bun",
    routePath: "/revisi",
    description:
      "Group drawing revision rows by code, mark latest vs superseded revisions, and export PDF and optional CSV.",
    exampleCli:
      'bun run cli revision_register --params \'{"rows":[{"file":"a.pdf","page":1,"drawingNo":"STR-01","revision":"R0","pieceMark":"B1","title":"Balok"}],"output":"revisi.pdf"}\'',
    exampleJson:
      '{"rows":[{"file":"a.pdf","page":1,"drawingNo":"STR-01","revision":"R0","pieceMark":"B1","title":"Balok"}],"output":"revisi.pdf"}',
  },
  {
    name: "handout",
    label: "Slide ke Handout",
    group: "AKADEMIK",
    mode: "bun",
    routePath: "/handout",
    description:
      "Convert lecture slide PDFs into A4 note-taking handouts with side-notes or Cornell layout.",
    exampleCli:
      'bun run cli handout --params \'{"input":"slides.pdf","slidesPerPage":3,"layoutStyle":"side-notes","output":"handout.pdf"}\'',
    exampleJson:
      '{"input":"slides.pdf","slidesPerPage":3,"layoutStyle":"side-notes","output":"handout.pdf"}',
  },
  {
    name: "book_split",
    label: "Pisah Buku Scan",
    group: "AKADEMIK",
    mode: "bun",
    routePath: "/book-split",
    description:
      "Split 2-up landscape scanned book spreads into single pages with configurable reading order and ratio.",
    exampleCli:
      'bun run cli book_split --params \'{"input":"scan.pdf","readingOrder":"ltr","output":"single.pdf"}\'',
    exampleJson:
      '{"input":"scan.pdf","readingOrder":"ltr","splitRatioPercent":50,"output":"single.pdf"}',
  },
  {
    name: "flashcard",
    label: "Flashcard Belajar",
    group: "AKADEMIK",
    mode: "bun",
    routePath: "/flashcard",
    description:
      "Extract flashcards from PDF text or explicit cards and export duplex printable A4 PDF and/or Anki CSV.",
    exampleCli:
      'bun run cli flashcard --params \'{"cards":[{"front":"Beton","back":"Campuran semen dan agregat"}],"output":"cards.pdf","outputCsv":"cards.csv"}\'',
    exampleJson:
      '{"cards":[{"front":"Beton","back":"Campuran semen dan agregat"}],"output":"cards.pdf","outputCsv":"cards.csv"}',
  },
  {
    name: "tender_pack",
    label: "Paket Tender / PHO",
    group: "PROYEK",
    mode: "bun",
    routePath: "/merge",
    description:
      "Assemble categorized PDF slots into an LPSE or PHO/FHO pack with TOC, dividers, outlines, and Bates numbering.",
    exampleCli:
      'bun run cli tender_pack --params \'{"packType":"lpse","slots":[{"code":"01-ADM","label":"Administrasi","inputs":["adm.pdf"]}],"output":"tender.pdf"}\'',
    exampleJson:
      '{"packType":"lpse","slots":[{"code":"01-ADM","label":"Administrasi","inputs":["adm.pdf"]}],"output":"tender.pdf"}',
  },
  {
    name: "pipeline",
    label: "Pipeline Otomasi",
    group: "UMUM",
    mode: "bun",
    routePath: "/ai-docs",
    description:
      "Chain multiple agent commands sequentially, forwarding output PDFs via temporary files and cleaning up afterward.",
    exampleCli:
      'bun run cli pipeline --params \'{"steps":[{"command":"sample_pdf","params":{"id":"skripsi-draft"}},{"command":"watermark","params":{"text":"DRAFT"}}],"finalOutput":"out.pdf"}\'',
    exampleJson:
      '{"steps":[{"command":"sample_pdf","params":{"id":"skripsi-draft"}},{"command":"watermark","params":{"text":"DRAFT"}}],"finalOutput":"out.pdf"}',
  },
];

export function getAgentCommandsForRoute(
  routePath: string,
): AgentCommandMeta[] {
  return AGENT_COMMAND_CATALOG.filter((cmd) => cmd.routePath === routePath);
}
