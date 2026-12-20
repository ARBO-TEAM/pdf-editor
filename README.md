# PDF Studio

Editor dan ruang kerja PDF privat yang berjalan 100% di browser tanpa mengunggah dokumen ke server eksternal.

- **Demo langsung**: [pdf-studio-f4z.pages.dev](https://pdf-studio-f4z.pages.dev)
- **Skala saat ini**: 54 alat dalam 8 grup sidebar, plus 39 perintah otomasi agen AI (CLI JSON, server MCP stdio, dan Browser Bridge).

![Beranda PDF Studio](docs/screenshots/home.png)

---

## Keunggulan Utama

- **54 Alat Terintegrasi dalam 8 Grup**: Mencakup alur umum, manajemen proyek konstruksi & LPSE, desain & cetak, kebutuhan akademik/skripsi, pengaturan halaman, penyuntingan, keamanan, dan optimasi.
- **100% Lokal di Browser**: Seluruh proses baca, sunting, redaksi, enkripsi, kompresi target MB, dan OCR berjalan di memori dan Web Worker browser tanpa upload ke backend.
- **Validasi Realtime Zod v4**: Input file, rentang halaman, margin, ukuran kertas kustom, kata sandi enkripsi, template header/footer, dan nama output divalidasi saat mengetik.
- **Estafet Dokumen Tanpa Unduh-Ulang**: Hasil dari satu alat disimpan di memori dan disinkronkan ke `IndexedDB`, sehingga rangkaian kerja seperti `Gabung -> Watermark -> Kompres -> Viewer` berjalan mulus.
- **Contoh PDF & Data Bawaan**: Tersedia file contoh dan tombol _Muat Contoh_ langsung di banyak alat agar fitur dapat dicoba dalam satu klik tanpa menyiapkan file pribadi.
- **PWA v3 Siap Offline**: Menggunakan Service Worker `pdf-studio-v3` (`public/sw.js`), ikon PNG (`192px`, `512px`, `maskable`, `apple-touch-icon`), dan _shortcuts_ cepat ke Kompres, Gambar ke PDF, Gabung, serta Format Skripsi.
- **Otomasi Agen AI (39 Perintah)**: Menyediakan CLI JSON (`bun run cli`), server MCP stdio (`bun run mcp`), perintah berantai `pipeline`, dan Browser Bridge Playwright Chromium untuk operasi canvas (`compress_target`, `color_mode`, `pdf_to_images`).

---

## Daftar Lengkap 54 Alat (8 Grup Sidebar)

### 1. UMUM (7 alat)

| Alat                   | Route      | Deskripsi                                                                             |
| :--------------------- | :--------- | :------------------------------------------------------------------------------------ |
| **Beranda**            | `/`        | Ringkasan alat dan mulai cepat dokumen PDF                                            |
| **Viewer**             | `/viewer`  | Baca, zoom, dan navigasi halaman PDF secara privat                                    |
| **Bandingkan**         | `/compare` | Bandingkan dua file PDF berdampingan atau selisih piksel                              |
| **Daftar Fitur**       | `/fitur`   | Daftar isi lengkap seluruh alat PDF Studio beserta deskripsi singkat dan tautan cepat |
| **Panduan AI Agent**   | `/ai-docs` | Dokumentasi CLI JSON, server MCP stdio, dan perintah otomatis bagi agen AI            |
| **Invoice & Kwitansi** | `/invoice` | Buat invoice dan kwitansi PDF dengan PPN, terbilang otomatis, QR code, dan rekap CSV  |
| **Pembuat CV ATS**     | `/cv-ats`  | Susun CV satu kolom berbasis teks vektor murni yang ramah sistem seleksi ATS          |

### 2. PROYEK (8 alat)

| Alat               | Route      | Deskripsi                                                                                   |
| :----------------- | :--------- | :------------------------------------------------------------------------------------------ |
| **Ukur & Takeoff** | `/takeoff` | Kalibrasi skala gambar teknik, ukur panjang, luas, volume beton, dan hitung unit precast    |
| **Rekap RAB**      | `/rab`     | Susun rekap kuantitas dari CSV Takeoff menjadi RAB dengan harga satuan, PPN, dan total      |
| **Kurva-S**        | `/kurva-s` | Hitung dan gambar Kurva-S rencana vs realisasi dari bobot pekerjaan mingguan                |
| **Tracker Revisi** | `/revisi`  | Daftar gambar dan revisinya dari Kop Gambar, plus laporan perubahan antar revisi            |
| **Pembuat BAST**   | `/bast`    | Buat Berita Acara PHO, FHO, atau opname dengan kop, nomor, dan kolom tanda tangan           |
| **Laporan Foto**   | `/laporan` | Susun foto lapangan dengan keterangan dan tanggal menjadi laporan harian atau mingguan      |
| **JSA & Izin K3**  | `/jsa`     | Susun Job Safety Analysis dan izin kerja berisiko tinggi seperti crane dan kerja ketinggian |
| **Audit Lelang**   | `/audit`   | Cek kesiapan unggah LPSE: ukuran, kata sandi, teks OCR, dan metadata banyak file sekaligus  |

### 3. DESAIN & CETAK (4 alat)

| Alat                    | Route            | Deskripsi                                                                          |
| :---------------------- | :--------------- | :--------------------------------------------------------------------------------- |
| **Booklet Cetak**       | `/booklet`       | Susun urutan halaman lipat saddle-stitch untuk cetak brosur atau buku bolak-balik  |
| **Bleed & Crop Mark**   | `/bleed`         | Tambahkan area bleed, garis potong sudut, dan tanda registrasi untuk percetakan    |
| **Grayscale & Cek DPI** | `/print-check`   | Konversi PDF ke grayscale hemat tinta dan periksa resolusi gambar di bawah 300 DPI |
| **Contact Sheet**       | `/contact-sheet` | Susun banyak gambar atau halaman PDF menjadi lembar portofolio dan moodboard rapi  |

### 4. AKADEMIK (13 alat)

| Alat                   | Route             | Deskripsi                                                                                  |
| :--------------------- | :---------------- | :----------------------------------------------------------------------------------------- |
| **Format Skripsi**     | `/skripsi`        | Atur margin 4-4-3-3 cm serta nomor halaman Romawi awal dan Arab isi untuk skripsi          |
| **Slide ke Catatan**   | `/handout`        | Ubah slide kuliah PDF menjadi lembar belajar dengan baris catatan kosong di sampingnya     |
| **Pisah Buku Scan**    | `/book-split`     | Belah halaman buku scan dua muka menjadi tunggal dan hapus halaman putih kosong otomatis   |
| **Flashcard Belajar**  | `/flashcard`      | Ekstrak istilah dan poin penting PDF menjadi kartu flashcard cetak atau CSV Anki           |
| **Revisi Dosen**       | `/revisi-dosen`   | Ekstrak komentar dan sorotan dosen dari PDF bimbingan menjadi checklist revisi dan CSV     |
| **Mode Baca & Slide**  | `/invert-pdf`     | Ubah PDF ke mode baca malam atau balik slide gelap menjadi terang hemat tinta cetak        |
| **Jurnal ke HP**       | `/jurnal-mobile`  | Potong jurnal ilmiah dua kolom menjadi satu kolom vertikal agar nyaman dibaca di ponsel    |
| **Sitasi & DOI**       | `/sitasi`         | Ekstrak DOI, ISBN, dan daftar pustaka ke format APA 7, IEEE, BibTeX, dan RIS Zotero        |
| **Ringkasan Ujian**    | `/cheat-sheet`    | Susun rumus dan poin penting menjadi lembar ringkasan padat 2 atau 3 kolom siap cetak      |
| **Pembuat Ujian**      | `/lembar-ujian`   | Buat naskah soal ujian Paket A dan B teracak lengkap dengan LJK dan kunci jawaban          |
| **Ekstrak Jurnal**     | `/ekstrak-jurnal` | Ekstrak bagian Abstrak, Metode, Hasil, dan tabel angka jurnal PDF ke Markdown dan CSV      |
| **Cover & Pengesahan** | `/cover-skripsi`  | Buat sampul, lembar pengesahan, dan pernyataan keaslian bermeterai margin 4-4-3-3 cm       |
| **Audit Skripsi**      | `/audit-skripsi`  | Periksa ukuran A4, halaman kosong, teks aktif Turnitin, kata, ukuran, dan metadata skripsi |

### 5. ATUR HALAMAN (5 alat)

| Alat            | Route       | Deskripsi                                                   |
| :-------------- | :---------- | :---------------------------------------------------------- |
| **Gabung**      | `/merge`    | Gabungkan beberapa file PDF menjadi satu dokumen            |
| **Pisah**       | `/split`    | Ekstrak rentang halaman atau pecah PDF per halaman          |
| **Kelola**      | `/organize` | Urutkan ulang, putar, duplikasi, atau hapus halaman PDF     |
| **Crop**        | `/crop`     | Potong margin halaman PDF secara presisi                    |
| **Ubah ukuran** | `/resize`   | Standarisasi ke A4, F4, Letter, atau susun N-up cetak hemat |

### 6. EDIT (7 alat)

| Alat                 | Route            | Deskripsi                                                                          |
| :------------------- | :--------------- | :--------------------------------------------------------------------------------- |
| **Edit**             | `/edit`          | Tambahkan teks, bentuk, sorotan, dan anotasi bebas                                 |
| **Tanda tangan**     | `/sign`          | Buat, simpan lokal, dan tempelkan tanda tangan atau paraf                          |
| **Header & footer**  | `/header-footer` | Atur 6 zona teks atas dan bawah dengan variabel otomatis                           |
| **Nomor halaman**    | `/page-numbers`  | Sisipkan penomoran halaman dengan format kustom                                    |
| **Watermark**        | `/watermark`     | Tambahkan cap teks atau gambar transparan di halaman PDF                           |
| **Isi formulir**     | `/fill-form`     | Isi kolom AcroForm interaktif langsung di browser                                  |
| **Pembuat Formulir** | `/form-builder`  | Tambahkan kolom isian, kotak centang, dan dropdown ke PDF datar untuk checklist QC |

### 7. KEAMANAN (4 alat)

| Alat           | Route       | Deskripsi                                                |
| :------------- | :---------- | :------------------------------------------------------- |
| **Redaksi**    | `/redact`   | Sensor teks dan area sensitif secara permanen dari PDF   |
| **Kunci**      | `/protect`  | Lindungi PDF dengan kata sandi buka dan pembatasan izin  |
| **Buka kunci** | `/unlock`   | Hapus kata sandi dari PDF yang terenkripsi               |
| **Metadata**   | `/metadata` | Lihat, ubah, atau bersihkan seluruh metadata dokumen PDF |

### 8. OPTIMASI (6 alat)

| Alat              | Route           | Deskripsi                                                                                           |
| :---------------- | :-------------- | :-------------------------------------------------------------------------------------------------- |
| **Kompres**       | `/compress`     | Perkecil ukuran file PDF dengan kontrol kualitas gambar                                             |
| **Proses Massal** | `/batch`        | Kompres, watermark, header, ratakan, atau kunci banyak PDF sekaligus lalu unduh ZIP                 |
| **Ratakan PDF**   | `/flatten`      | Satukan formulir dan anotasi menjadi halaman statis                                                 |
| **Gambar ke PDF** | `/image-to-pdf` | Gabungkan banyak gambar PNG, JPG, atau WebP menjadi satu PDF dengan atur kertas, margin, dan rotasi |
| **Konversi**      | `/convert`      | Ekspor halaman ke gambar, gambar ke PDF, atau ekstrak gambar                                        |
| **OCR**           | `/ocr`          | Kenali teks dari PDF hasil pindaian secara lokal (id/en)                                            |

---

## Galeri Tangkapan Layar

|             Daftar Fitur (54 Alat)             |          Panduan AI Agent (39 Perintah)           |
| :--------------------------------------------: | :-----------------------------------------------: |
| ![Daftar Fitur](docs/screenshots/features.png) | ![Panduan AI Agent](docs/screenshots/ai-docs.png) |

|             Kompres Target Ukuran             |                    Gambar ke PDF                    |
| :-------------------------------------------: | :-------------------------------------------------: |
| ![Kompres PDF](docs/screenshots/compress.png) | ![Gambar ke PDF](docs/screenshots/image-to-pdf.png) |

|                 Invoice & Kwitansi                  |                 Pembuat CV ATS                 |
| :-------------------------------------------------: | :--------------------------------------------: |
| ![Invoice & Kwitansi](docs/screenshots/invoice.png) | ![Pembuat CV ATS](docs/screenshots/cv-ats.png) |

|                Cover & Pengesahan Skripsi                |                    Audit Skripsi                    |
| :------------------------------------------------------: | :-------------------------------------------------: |
| ![Cover & Pengesahan](docs/screenshots/thesis-cover.png) | ![Audit Skripsi](docs/screenshots/thesis-audit.png) |

|            Mode Gelap (Calm Slate)            |           Tampilan Mobile (`390×844`)           |
| :-------------------------------------------: | :---------------------------------------------: |
| ![Mode Gelap](docs/screenshots/home-dark.png) | ![Tampilan Mobile](docs/screenshots/mobile.png) |

|                 Viewer PDF                 |                 Redaksi Permanen                 |
| :----------------------------------------: | :----------------------------------------------: |
| ![Viewer PDF](docs/screenshots/viewer.png) | ![Redaksi Permanen](docs/screenshots/redact.png) |

|                   Susun N-up & Resize                    |            Bandingkan Selisih Piksel            |
| :------------------------------------------------------: | :---------------------------------------------: |
| ![Ubah Ukuran dan N-up](docs/screenshots/resize-nup.png) | ![Bandingkan PDF](docs/screenshots/compare.png) |

|         OCR Lokal (Indra OCR)          |                Command Palette (`Ctrl+K`)                |
| :------------------------------------: | :------------------------------------------------------: |
| ![OCR Lokal](docs/screenshots/ocr.png) | ![Command Palette](docs/screenshots/command-palette.png) |

---

## Otomasi CLI & MCP (Agen AI)

PDF Studio menyertakan 39 perintah otomasi lokal (36 langsung di Bun, 3 melalui Browser Bridge Playwright Chromium). Panduan lengkap tersedia di [docs/AI_AGENT.md](docs/AI_AGENT.md) dan halaman **`/ai-docs`**.

```bash
# Lihat seluruh 39 perintah beserta metadata JSON
bun run cli --list

# Rangkai beberapa perintah berurutan dengan pipeline
bun run cli pipeline --params '{
  "steps": [
    { "command": "sample_pdf", "params": { "id": "skripsi-draft" } },
    { "command": "skripsi", "params": { "bab1StartPage": 4 } },
    { "command": "watermark", "params": { "text": "DRAFT" } }
  ],
  "finalOutput": "skripsi-draft-watermark.pdf"
}'
```

Konfigurasi cepat server MCP stdio untuk Antigravity, Cursor, atau Claude Desktop:

```json
{
  "mcpServers": {
    "pdf-studio": {
      "command": "bun",
      "args": ["run", "mcp"],
      "cwd": "<PATH_ABSOLUT_REPO_PDF_EDITOR>"
    }
  }
}
```

---

## Teknologi & Versi Paket

| Kategori           | Paket / Runtime                              | Versi                                       |
| :----------------- | :------------------------------------------- | :------------------------------------------ |
| Runtime & Tooling  | Bun (`fmt`, `lint`, `check`, `test`)         | `1.5.0`                                     |
| Bundler & Compiler | Vite / TypeScript                            | `^8.4.4` / `^7.1.2`                         |
| UI & Styling       | React / Tailwind CSS / Lucide React / Sonner | `^19.3.1` / `^4.3.5` / `^1.94.0` / `^2.0.8` |
| Validasi Realtime  | Zod                                          | `^4.6.7`                                    |
| PDF Engine         | `pdf-lib` / `pdfjs-dist` / `fflate`          | `^1.17.1` / `^6.5.438` / `^0.8.4`           |
| Enkripsi WASM      | `@mssio/qpdf-wasm`                           | `^1.1.0`                                    |
| OCR Lokal          | `ppu-indra-ocr` / `onnxruntime-web`          | `^0.3.2` / `^1.31.1`                        |
| AI Browser Lokal   | `@huggingface/transformers`                  | `^4.3.2`                                    |
| QR Code Generator  | `qrcode`                                     | `^1.5.4`                                    |
| E2E Testing        | `@playwright/test`                           | `^1.66.1`                                   |

---

## Pengembangan Lokal

```bash
bun install
bun run dev
```

Perintah utama:

```bash
# Format, lint, type check, unit test, build produksi, dan E2E
bun fmt --check && bun run lint && bun check
bun test
bun run build
bun run test:e2e
```
