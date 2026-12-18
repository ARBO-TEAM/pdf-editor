export type SidebarGroup =
  "UMUM" | "PROYEK" | "ATUR HALAMAN" | "EDIT" | "KEAMANAN" | "OPTIMASI";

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
    path: "/convert",
    label: "Konversi",
    group: "OPTIMASI",
    description: "Ekspor halaman ke gambar, gambar ke PDF, atau ekstrak gambar",
    keywords: ["convert", "png", "jpg", "zip", "ekstrak", "konversi"],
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
