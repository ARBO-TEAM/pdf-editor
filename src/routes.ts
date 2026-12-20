export type SidebarGroup =
  | "UMUM"
  | "PROYEK"
  | "DESAIN & CETAK"
  | "AKADEMIK"
  | "ATUR HALAMAN"
  | "EDIT"
  | "KEAMANAN"
  | "OPTIMASI";

export interface AppRoute {
  path: string;
  label: string;
  group: SidebarGroup;
  description: string;
  keywords: string[];
}

export const SIDEBAR_GROUPS: readonly SidebarGroup[] = [
  "UMUM",
  "PROYEK",
  "DESAIN & CETAK",
  "AKADEMIK",
  "ATUR HALAMAN",
  "EDIT",
  "KEAMANAN",
  "OPTIMASI",
];

export const APP_ROUTES: AppRoute[] = [
  {
    path: "/",
    label: "Beranda",
    group: "UMUM",
    description: "Ringkasan alat dan mulai cepat dokumen PDF",
    keywords: ["home", "beranda", "mulai", "dashboard"],
  },
  {
    path: "/viewer",
    label: "Viewer",
    group: "UMUM",
    description: "Baca, zoom, dan navigasi halaman PDF secara privat",
    keywords: ["baca", "lihat", "preview", "view", "zoom"],
  },
  {
    path: "/compare",
    label: "Bandingkan",
    group: "UMUM",
    description: "Bandingkan dua file PDF berdampingan atau selisih piksel",
    keywords: ["compare", "diff", "selisih", "bandingkan"],
  },
  {
    path: "/fitur",
    label: "Daftar Fitur",
    group: "UMUM",
    description:
      "Daftar isi lengkap seluruh alat PDF Studio beserta deskripsi singkat dan tautan cepat",
    keywords: [
      "daftar fitur",
      "daftar isi",
      "toc",
      "semua alat",
      "index",
      "katalog",
    ],
  },
  {
    path: "/ai-docs",
    label: "Panduan AI Agent",
    group: "UMUM",
    description:
      "Dokumentasi CLI JSON, server MCP stdio, dan perintah otomatis bagi agen AI",
    keywords: [
      "ai",
      "agent",
      "mcp",
      "cli",
      "json",
      "otomasi",
      "api",
      "dokumentasi",
      "skill",
    ],
  },
  {
    path: "/invoice",
    label: "Invoice & Kwitansi",
    group: "UMUM",
    description:
      "Buat invoice dan kwitansi PDF dengan PPN, terbilang otomatis, QR code, dan rekap CSV",
    keywords: [
      "invoice",
      "kwitansi",
      "tagihan",
      "faktur",
      "ppn",
      "terbilang",
      "pembayaran",
    ],
  },
  {
    path: "/cv-ats",
    label: "Pembuat CV ATS",
    group: "UMUM",
    description:
      "Susun CV satu kolom berbasis teks vektor murni yang ramah sistem seleksi ATS",
    keywords: ["cv", "resume", "ats", "lamaran", "kerja", "karir", "mahasiswa"],
  },
  {
    path: "/takeoff",
    label: "Ukur & Takeoff",
    group: "PROYEK",
    description:
      "Kalibrasi skala gambar teknik, ukur panjang, luas, volume beton, dan hitung unit precast",
    keywords: [
      "takeoff",
      "ukur",
      "skala",
      "kalibrasi",
      "precast",
      "beton",
      "volume",
      "rab",
      "m3",
    ],
  },
  {
    path: "/rab",
    label: "Rekap RAB",
    group: "PROYEK",
    description:
      "Susun rekap kuantitas dari CSV Takeoff menjadi RAB dengan harga satuan, PPN, dan total",
    keywords: ["rab", "rekap", "harga satuan", "anggaran", "boq", "biaya"],
  },
  {
    path: "/kurva-s",
    label: "Kurva-S",
    group: "PROYEK",
    description:
      "Hitung dan gambar Kurva-S rencana vs realisasi dari bobot pekerjaan mingguan",
    keywords: [
      "kurva s",
      "progres",
      "jadwal",
      "bobot",
      "mingguan",
      "realisasi",
    ],
  },
  {
    path: "/revisi",
    label: "Tracker Revisi",
    group: "PROYEK",
    description:
      "Daftar gambar dan revisinya dari Kop Gambar, plus laporan perubahan antar revisi",
    keywords: ["revisi", "gambar", "drawing", "register", "rev", "kop gambar"],
  },
  {
    path: "/bast",
    label: "Pembuat BAST",
    group: "PROYEK",
    description:
      "Buat Berita Acara PHO, FHO, atau opname dengan kop, nomor, dan kolom tanda tangan",
    keywords: ["bast", "berita acara", "pho", "fho", "serah terima", "opname"],
  },
  {
    path: "/laporan",
    label: "Laporan Foto",
    group: "PROYEK",
    description:
      "Susun foto lapangan dengan keterangan dan tanggal menjadi laporan harian atau mingguan",
    keywords: [
      "laporan",
      "foto",
      "harian",
      "mingguan",
      "dokumentasi",
      "lapangan",
    ],
  },
  {
    path: "/jsa",
    label: "JSA & Izin K3",
    group: "PROYEK",
    description:
      "Susun Job Safety Analysis dan izin kerja berisiko tinggi seperti crane dan kerja ketinggian",
    keywords: [
      "jsa",
      "k3",
      "rkk",
      "smk3",
      "izin kerja",
      "ptw",
      "keselamatan",
      "crane",
    ],
  },
  {
    path: "/booklet",
    label: "Booklet Cetak",
    group: "DESAIN & CETAK",
    description:
      "Susun urutan halaman lipat saddle-stitch untuk cetak brosur atau buku bolak-balik",
    keywords: [
      "booklet",
      "imposition",
      "lipat",
      "brosur",
      "saddle",
      "cetak",
      "buku",
    ],
  },
  {
    path: "/bleed",
    label: "Bleed & Crop Mark",
    group: "DESAIN & CETAK",
    description:
      "Tambahkan area bleed, garis potong sudut, dan tanda registrasi untuk percetakan",
    keywords: [
      "bleed",
      "crop mark",
      "trim",
      "registrasi",
      "percetakan",
      "desain",
    ],
  },
  {
    path: "/print-check",
    label: "Grayscale & Cek DPI",
    group: "DESAIN & CETAK",
    description:
      "Konversi PDF ke grayscale hemat tinta dan periksa resolusi gambar di bawah 300 DPI",
    keywords: [
      "grayscale",
      "hitam putih",
      "dpi",
      "resolusi",
      "preflight",
      "cetak",
    ],
  },
  {
    path: "/contact-sheet",
    label: "Contact Sheet",
    group: "DESAIN & CETAK",
    description:
      "Susun banyak gambar atau halaman PDF menjadi lembar portofolio dan moodboard rapi",
    keywords: [
      "contact sheet",
      "moodboard",
      "portofolio",
      "katalog",
      "grid",
      "galeri",
    ],
  },
  {
    path: "/skripsi",
    label: "Format Skripsi",
    group: "AKADEMIK",
    description:
      "Atur margin 4-4-3-3 cm serta nomor halaman Romawi awal dan Arab isi untuk skripsi",
    keywords: [
      "skripsi",
      "makalah",
      "tugas akhir",
      "margin",
      "romawi",
      "kampus",
      "mahasiswa",
    ],
  },
  {
    path: "/handout",
    label: "Slide ke Catatan",
    group: "AKADEMIK",
    description:
      "Ubah slide kuliah PDF menjadi lembar belajar dengan baris catatan kosong di sampingnya",
    keywords: [
      "slide",
      "handout",
      "catatan",
      "kuliah",
      "notes",
      "cornell",
      "presentasi",
    ],
  },
  {
    path: "/book-split",
    label: "Pisah Buku Scan",
    group: "AKADEMIK",
    description:
      "Belah halaman buku scan dua muka menjadi tunggal dan hapus halaman putih kosong otomatis",
    keywords: [
      "buku",
      "scan",
      "split",
      "dua muka",
      "kosong",
      "blank",
      "perpustakaan",
    ],
  },
  {
    path: "/flashcard",
    label: "Flashcard Belajar",
    group: "AKADEMIK",
    description:
      "Ekstrak istilah dan poin penting PDF menjadi kartu flashcard cetak atau CSV Anki",
    keywords: [
      "flashcard",
      "anki",
      "kartu belajar",
      "ringkasan",
      "belajar",
      "jurnal",
      "ujian",
    ],
  },
  {
    path: "/revisi-dosen",
    label: "Revisi Dosen",
    group: "AKADEMIK",
    description:
      "Ekstrak komentar dan sorotan dosen dari PDF bimbingan menjadi checklist revisi dan CSV",
    keywords: [
      "revisi",
      "dosen",
      "komentar",
      "anotasi",
      "bimbingan",
      "skripsi",
      "catatan",
    ],
  },
  {
    path: "/invert-pdf",
    label: "Mode Baca & Slide",
    group: "AKADEMIK",
    description:
      "Ubah PDF ke mode baca malam atau balik slide gelap menjadi terang hemat tinta cetak",
    keywords: [
      "invert",
      "dark mode",
      "mode malam",
      "sepia",
      "slide gelap",
      "hemat tinta",
    ],
  },
  {
    path: "/jurnal-mobile",
    label: "Jurnal ke HP",
    group: "AKADEMIK",
    description:
      "Potong jurnal ilmiah dua kolom menjadi satu kolom vertikal agar nyaman dibaca di ponsel",
    keywords: ["jurnal", "kolom", "mobile", "hp", "ieee", "springer", "sinta"],
  },
  {
    path: "/sitasi",
    label: "Sitasi & DOI",
    group: "AKADEMIK",
    description:
      "Ekstrak DOI, ISBN, dan daftar pustaka ke format APA 7, IEEE, BibTeX, dan RIS Zotero",
    keywords: [
      "sitasi",
      "doi",
      "isbn",
      "bibtex",
      "ris",
      "zotero",
      "mendeley",
      "daftar pustaka",
    ],
  },
  {
    path: "/cheat-sheet",
    label: "Ringkasan Ujian",
    group: "AKADEMIK",
    description:
      "Susun rumus dan poin penting menjadi lembar ringkasan padat 2 atau 3 kolom siap cetak",
    keywords: [
      "ringkasan",
      "cheat sheet",
      "rumus",
      "uts",
      "uas",
      "ujian",
      "belajar",
    ],
  },
  {
    path: "/lembar-ujian",
    label: "Pembuat Ujian",
    group: "AKADEMIK",
    description:
      "Buat naskah soal ujian Paket A dan B teracak lengkap dengan LJK dan kunci jawaban",
    keywords: [
      "ujian",
      "soal",
      "kuis",
      "ljk",
      "kunci jawaban",
      "dosen",
      "guru",
      "paket",
    ],
  },
  {
    path: "/ekstrak-jurnal",
    label: "Ekstrak Jurnal",
    group: "AKADEMIK",
    description:
      "Ekstrak bagian Abstrak, Metode, Hasil, dan tabel angka jurnal PDF ke Markdown dan CSV",
    keywords: [
      "ekstrak",
      "jurnal",
      "markdown",
      "notion",
      "obsidian",
      "tabel",
      "csv",
      "excel",
    ],
  },
  {
    path: "/cover-skripsi",
    label: "Cover & Pengesahan",
    group: "AKADEMIK",
    description:
      "Buat sampul, lembar pengesahan, dan pernyataan keaslian bermeterai margin 4-4-3-3 cm",
    keywords: [
      "cover",
      "sampul",
      "pengesahan",
      "pernyataan",
      "meterai",
      "skripsi",
      "tesis",
    ],
  },
  {
    path: "/audit-skripsi",
    label: "Audit Skripsi",
    group: "AKADEMIK",
    description:
      "Periksa ukuran A4, halaman kosong, teks aktif Turnitin, kata, ukuran, dan metadata skripsi",
    keywords: [
      "audit",
      "skripsi",
      "turnitin",
      "repository",
      "cek",
      "kampus",
      "a4",
    ],
  },
  {
    path: "/merge",
    label: "Gabung",
    group: "ATUR HALAMAN",
    description: "Gabungkan beberapa file PDF menjadi satu dokumen",
    keywords: ["merge", "combine", "gabung", "satukan"],
  },
  {
    path: "/split",
    label: "Pisah",
    group: "ATUR HALAMAN",
    description: "Ekstrak rentang halaman atau pecah PDF per halaman",
    keywords: ["split", "extract", "pisah", "pecah"],
  },
  {
    path: "/organize",
    label: "Kelola",
    group: "ATUR HALAMAN",
    description: "Urutkan ulang, putar, duplikasi, atau hapus halaman PDF",
    keywords: ["organize", "reorder", "rotate", "kelola", "putar", "hapus"],
  },
  {
    path: "/crop",
    label: "Crop",
    group: "ATUR HALAMAN",
    description: "Potong margin halaman PDF secara presisi",
    keywords: ["crop", "trim", "potong", "margin"],
  },
  {
    path: "/resize",
    label: "Ubah ukuran",
    group: "ATUR HALAMAN",
    description: "Standarisasi ke A4, F4, Letter, atau susun N-up cetak hemat",
    keywords: ["resize", "a4", "f4", "folio", "letter", "n-up", "ukuran"],
  },
  {
    path: "/edit",
    label: "Edit",
    group: "EDIT",
    description: "Tambahkan teks, bentuk, sorotan, dan anotasi bebas",
    keywords: ["edit", "annotate", "teks", "coret", "highlight"],
  },
  {
    path: "/sign",
    label: "Tanda tangan",
    group: "EDIT",
    description: "Buat, simpan lokal, dan tempelkan tanda tangan atau paraf",
    keywords: ["sign", "signature", "tanda tangan", "paraf", "ttd"],
  },
  {
    path: "/header-footer",
    label: "Header & footer",
    group: "EDIT",
    description: "Atur 6 zona teks atas dan bawah dengan variabel otomatis",
    keywords: ["header", "footer", "kop", "catatan kaki"],
  },
  {
    path: "/page-numbers",
    label: "Nomor halaman",
    group: "EDIT",
    description: "Sisipkan penomoran halaman dengan format kustom",
    keywords: ["page numbers", "nomor", "halaman", "pagination"],
  },
  {
    path: "/watermark",
    label: "Watermark",
    group: "EDIT",
    description: "Tambahkan cap teks atau gambar transparan di halaman PDF",
    keywords: ["watermark", "cap", "stempel", "rahasia"],
  },
  {
    path: "/fill-form",
    label: "Isi formulir",
    group: "EDIT",
    description: "Isi kolom AcroForm interaktif langsung di browser",
    keywords: ["form", "acroform", "formulir", "isi"],
  },
  {
    path: "/form-builder",
    label: "Pembuat Formulir",
    group: "EDIT",
    description:
      "Tambahkan kolom isian, kotak centang, dan dropdown ke PDF datar untuk checklist QC",
    keywords: ["builder", "checklist", "qc", "itp", "formulir", "kolom"],
  },
  {
    path: "/redact",
    label: "Redaksi",
    group: "KEAMANAN",
    description: "Sensor teks dan area sensitif secara permanen dari PDF",
    keywords: ["redact", "redaksi", "sensor", "hitamkan", "privasi"],
  },
  {
    path: "/protect",
    label: "Kunci",
    group: "KEAMANAN",
    description: "Lindungi PDF dengan kata sandi buka dan pembatasan izin",
    keywords: ["protect", "encrypt", "password", "kunci", "sandi"],
  },
  {
    path: "/unlock",
    label: "Buka kunci",
    group: "KEAMANAN",
    description: "Hapus kata sandi dari PDF yang terenkripsi",
    keywords: ["unlock", "decrypt", "buka kunci", "hapus sandi"],
  },
  {
    path: "/metadata",
    label: "Metadata",
    group: "KEAMANAN",
    description: "Lihat, ubah, atau bersihkan seluruh metadata dokumen PDF",
    keywords: ["metadata", "author", "title", "bersihkan", "exif"],
  },
  {
    path: "/compress",
    label: "Kompres",
    group: "OPTIMASI",
    description: "Perkecil ukuran file PDF dengan kontrol kualitas gambar",
    keywords: ["compress", "optimize", "kompres", "kecilkan", "ukuran"],
  },
  {
    path: "/audit",
    label: "Audit Lelang",
    group: "PROYEK",
    description:
      "Cek kesiapan unggah LPSE: ukuran, kata sandi, teks OCR, dan metadata banyak file sekaligus",
    keywords: ["audit", "lelang", "lpse", "spse", "preflight", "pho", "cek"],
  },
  {
    path: "/batch",
    label: "Proses Massal",
    group: "OPTIMASI",
    description:
      "Kompres, watermark, header, ratakan, atau kunci banyak PDF sekaligus lalu unduh ZIP",
    keywords: ["batch", "massal", "zip", "folder", "banyak", "bulk"],
  },
  {
    path: "/flatten",
    label: "Ratakan PDF",
    group: "OPTIMASI",
    description: "Satukan formulir dan anotasi menjadi halaman statis",
    keywords: ["flatten", "ratakan", "statis", "cetak"],
  },
  {
    path: "/image-to-pdf",
    label: "Gambar ke PDF",
    group: "OPTIMASI",
    description:
      "Gabungkan banyak gambar PNG, JPG, atau WebP menjadi satu PDF dengan atur kertas, margin, dan rotasi",
    keywords: [
      "image to pdf",
      "gambar ke pdf",
      "jpg ke pdf",
      "png ke pdf",
      "webp ke pdf",
      "foto ke pdf",
      "scan",
      "gabung gambar",
    ],
  },
  {
    path: "/convert",
    label: "Konversi",
    group: "OPTIMASI",
    description: "Ekspor halaman ke gambar, gambar ke PDF, atau ekstrak gambar",
    keywords: [
      "convert",
      "png",
      "jpg",
      "zip",
      "ekstrak",
      "konversi",
      "gambar ke pdf",
      "image to pdf",
      "webp",
    ],
  },
  {
    path: "/ocr",
    label: "OCR",
    group: "OPTIMASI",
    description: "Kenali teks dari PDF hasil pindaian secara lokal (id/en)",
    keywords: ["ocr", "scan", "teks", "tesseract", "pindai"],
  },
];

export function findRoute(path: string): AppRoute | undefined {
  return APP_ROUTES.find((route) => route.path === path);
}
