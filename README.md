# PDF Studio

Editor PDF privat yang berjalan 100% di browser tanpa mengunggah dokumen ke server eksternal. Dibangun dengan React 19, TypeScript 7, Tailwind CSS 4, Zod 4, `pdf-lib`, `pdfjs-dist`, `@mssio/qpdf-wasm`, dan `ppu-indra-ocr` di atas runtime Bun.

![Beranda PDF Studio](docs/screenshots/home.png)

---

## Ringkasan Arsitektur & Keunggulan

- **Privasi Total di Browser**: Seluruh proses baca, sunting, redaksi, enkripsi, dan OCR berlangsung lokal di memori dan Web Worker browser. Tidak ada upload ke backend maupun pelacakan.
- **Validasi Realtime dengan Zod v4**: Setiap input file, rentang halaman, margin crop, ukuran kertas kustom, kata sandi enkripsi, template header/footer, dan nama file output divalidasi langsung saat mengetik melalui `useZodForm` dan skema di `src/lib/schemas.ts`.
- **Estafet Dokumen Tanpa Unduh-Ulang (`ActiveDocumentContext`)**: Hasil dari satu alat disimpan sebagai `ArrayBuffer` di memori dan disinkronkan ke `IndexedDB`, sehingga alur kerja seperti `Gabung -> Watermark -> Kompres -> Viewer` berjalan berantai dalam satu klik.
- **Lazy Chunking Ketat**: Modul berat seperti `@mssio/qpdf-wasm` (`/protect`, `/unlock`, `/compress`) dan `ppu-indra-ocr` + `onnxruntime-web` (`/ocr`) dimuat secara malas hanya saat fitur terkait digunakan, sehingga bundle awal `/` tetap ringan.
- **Siap Offline (PWA)**: Dilengkapi `public/manifest.json` dan Service Worker (`public/sw.js`) untuk caching app shell serta worker PDF.js.

---

## Daftar Fitur (22 Route / 5 Grup Sidebar)

### 1. UMUM

| Alat           | Route      | Kemampuan Utama                                                                                                                                            |
| :------------- | :--------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Beranda**    | `/`        | Dasbor 5 kategori alat, unggah cepat PDF, indikator status dokumen aktif & offline                                                                         |
| **Viewer**     | `/viewer`  | Penampil multi-halaman `pdfjs-dist`, zoom (`+`/`-`), navigasi keyboard, pencarian kata & pencarian semantik lokal (`Xenova/all-MiniLM-L6-v2`)              |
| **Bandingkan** | `/compare` | Perbandingan 2 PDF berdampingan, mode **Selisih Piksel**, sinkronisasi scroll & zoom, serta pencocokan halaman bergeser via AI (`Xenova/all-MiniLM-L6-v2`) |

### 2. ATUR HALAMAN

| Alat            | Route       | Kemampuan Utama                                                                                                                                |
| :-------------- | :---------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| **Gabung**      | `/merge`    | Penggabungan multi-PDF dengan pengurutan ulang halaman/dokumen                                                                                 |
| **Pisah**       | `/split`    | Pemisahan berdasarkan rentang halaman atau setiap N halaman (output PDF tunggal / ZIP `fflate`)                                                |
| **Kelola**      | `/organize` | Grid pratinjau visual untuk mengurutkan, memutar 90°, dan menghapus halaman                                                                    |
| **Crop**        | `/crop`     | Pemotongan margin atas, kanan, bawah, dan kiri dalam satuan `mm` beserta pratinjau                                                             |
| **Ubah ukuran** | `/resize`   | Standarisasi ke **A4**, **F4/Folio** (`215 × 330 mm`), **Letter**, atau ukuran kustom (`fit`/`fill`) + tab **Susun N-up** (2, 4, 6 per lembar) |

### 3. EDIT

| Alat                | Route            | Kemampuan Utama                                                                                                                                                                                         |
| :------------------ | :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Edit**            | `/edit`          | Kanvas anotasi (`Teks`, `Sorot`, `Whiteout`, `Kotak`, `Coretan`), `Ctrl+Z`/`Ctrl+Y` undo/redo, auto-save draft ke `IndexedDB`                                                                           |
| **Tanda tangan**    | `/sign`          | Coretan kanvas, unggah PNG/JPG/WebP dengan pembersihan latar instan & AI (`Xenova/modnet`), tulisan tangan, stempel QR verifikasi SHA-256, stempel tanggal, simpan hingga 8 tanda tangan di `IndexedDB` |
| **Header & footer** | `/header-footer` | 6 zona teks atas & bawah dengan preset tata letak cepat & variabel dinamis `{page}`, `{total}`, `{date}`, `{filename}`                                                                                  |
| **Nomor halaman**   | `/page-numbers`  | Penomoran halaman otomatis berbagi engine layout dengan Header & Footer                                                                                                                                 |
| **Watermark**       | `/watermark`     | Stempel teks dengan preset cepat (`RAHASIA`, `DRAFT`, `SALINAN SESUAI ASLI`), opasitas, ukuran font, rotasi, dan warna hex                                                                              |
| **Isi formulir**    | `/fill-form`     | Deteksi & pengisian field AcroForm (`PDFTextField`, `PDFCheckBox`, `PDFDropdown`, `PDFRadioGroup`)                                                                                                      |

### 4. KEAMANAN

| Alat           | Route       | Kemampuan Utama                                                                                                                                                            |
| :------------- | :---------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Redaksi**    | `/redact`   | Redaksi permanen dengan asisten deteksi PII instan (Regex) & AI (`bert-small-pii-detection-ONNX`), lalu merasterisasi hanya halaman terdampak agar teks tersembunyi musnah |
| **Kunci**      | `/protect`  | Enkripsi AES-256 / AES-128 via `@mssio/qpdf-wasm` dengan kata sandi buka, kata sandi izin, dan pembatasan cetak/salin/ubah                                                 |
| **Buka kunci** | `/unlock`   | Dekripsi PDF terproteksi kata sandi via `@mssio/qpdf-wasm`                                                                                                                 |
| **Metadata**   | `/metadata` | Sunting `Title`, `Author`, `Subject`, `Keywords`, `Creator`, `Producer` atau bersihkan seluruh metadata dalam 1 klik                                                       |

### 5. OPTIMASI

| Alat            | Route       | Kemampuan Utama                                                                                                                                                                                     |
| :-------------- | :---------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Kompres**     | `/compress` | Optimasi ukuran PDF melalui object stream `pdf-lib` atau kompresi flate `qpdf-wasm` dengan laporan persentase pengurangan                                                                           |
| **Ratakan PDF** | `/flatten`  | Mengunci seluruh field formulir dan anotasi menjadi halaman statis siap cetak/portal administrasi                                                                                                   |
| **Konversi**    | `/convert`  | PDF ke PNG/JPEG (ZIP), Gambar ke PDF, serta **Ekstrak Gambar Tertanam** dari operator list `pdfjs-dist`                                                                                             |
| **OCR**         | `/ocr`      | Pengenalan teks lokal menggunakan `ppu-indra-ocr` (`IndraOcrService` + pra-pemrosesan kontras/hitam-putih), output `.txt`, Markdown (`.md`), tabel CSV (`.csv`), atau PDF berlapis teks tersembunyi |

---

## Pratinjau Antarmuka

|                 Viewer PDF                 |                 Redaksi Permanen                 |
| :----------------------------------------: | :----------------------------------------------: |
| ![Viewer PDF](docs/screenshots/viewer.png) | ![Redaksi Permanen](docs/screenshots/redact.png) |

|                   Susun N-up & Resize                    |            Bandingkan Selisih Piksel            |
| :------------------------------------------------------: | :---------------------------------------------: |
| ![Ubah Ukuran dan N-up](docs/screenshots/resize-nup.png) | ![Bandingkan PDF](docs/screenshots/compare.png) |

|         OCR Lokal (Indra OCR)          |                Command Palette (`Ctrl+K`)                |
| :------------------------------------: | :------------------------------------------------------: |
| ![OCR Lokal](docs/screenshots/ocr.png) | ![Command Palette](docs/screenshots/command-palette.png) |

|            Mode Gelap (Calm Slate)            |            Tampilan Mobile (`390px`)            |
| :-------------------------------------------: | :---------------------------------------------: |
| ![Mode Gelap](docs/screenshots/home-dark.png) | ![Tampilan Mobile](docs/screenshots/mobile.png) |

---

## Teknologi & Versi Paket

| Kategori           | Paket                                | Versi                          |
| :----------------- | :----------------------------------- | :----------------------------- |
| Runtime & Tooling  | Bun (`fmt`, `lint`, `check`, `test`) | `1.4.6`                        |
| Bundler & Compiler | Vite / TypeScript                    | `8.4.4` / `7.1.2`              |
| UI & Styling       | React / Tailwind CSS / Lucide React  | `19.3.1` / `4.3.5` / `1.94.0`  |
| Validasi Realtime  | Zod                                  | `4.6.7`                        |
| PDF Engine         | `pdf-lib` / `pdfjs-dist` / `fflate`  | `1.17.1` / `6.5.438` / `0.8.4` |
| Enkripsi WASM      | `@mssio/qpdf-wasm`                   | `1.1.0`                        |
| OCR Lokal          | `ppu-indra-ocr` + `onnxruntime-web`  | `0.3.2` / `1.31.1`             |
| AI Browser Lokal   | `@huggingface/transformers`          | `4.3.2`                        |
| QR Code Generator  | `qrcode`                             | `1.5.4`                        |
| E2E Testing        | `@playwright/test`                   | `1.66.1`                       |

---

## Instalasi & Perintah Pengembangan

Pastikan [Bun](https://bun.sh) terpasang, lalu jalankan:

```bash
bun install
bun run dev
```

### Pipeline Verifikasi & Build

```bash
# Format check, native lint, dan type check
bun fmt --check && bun run lint && bun check

# Unit test (parser template, skala A4/F4/Letter, N-up, pola nama file, skema Zod)
bun test

# Build produksi
bun run build

# End-to-end Playwright test terhadap server preview
bun run test:e2e
```

---

## Struktur Proyek

```text
├── docs/
│   ├── PLAN.md                     # Spesifikasi fitur Fase 8–10
│   └── screenshots/                # Tangkapan layar UI terverifikasi
├── DESIGN.md                       # Arah visual tenang (Calm Paper & Calm Slate)
├── e2e/
│   └── pdf-editor.spec.ts          # Pengujian E2E Playwright (7 skenario penuh)
├── public/
│   ├── icon.svg                    # Ikon aplikasi
│   ├── manifest.json               # Manifest PWA
│   └── sw.js                       # Service Worker offline cache
├── scripts/
│   └── capture-screenshots.mjs     # Skrip otomatis pengambilan screenshot UI
├── src/
│   ├── components/                 # AppShell, CommandPalette, PdfDropzone, OutputRelayBar
│   ├── context/                    # ActiveDocumentContext (estafet memori + IndexedDB)
│   ├── hooks/                      # useZodForm (validasi realtime Zod v4)
│   ├── lib/                        # pdf-math, schemas, pdf-worker, qpdf-lazy, ocr-lazy/worker, storage
│   ├── pages/                      # 22 halaman alat PDF (lazy-loaded per route)
│   ├── App.tsx
│   ├── main.tsx
│   └── routes.ts
├── tests/                          # Unit test Bun untuk math & skema validasi
├── playwright.config.ts
├── tsconfig.json
└── vite.config.ts
```

---

## Verifikasi Terakhir

- `bun fmt --check`: lolos tanpa perbedaan format.
- `bun run lint`: lolos tanpa error atau warning.
- `bun check`: lolos tanpa galat tipe TypeScript.
- `bun test`: 41 dari 41 unit test lulus (`tests/pdf-math.test.ts`, `tests/schemas.test.ts`, `tests/ai-helpers.test.ts`, `tests/ocr-table.test.ts`).
- `bun run build`: berhasil membangun chunk terpisah untuk `qpdf-wasm`, `ocr-worker`, `ai-worker`, dan `qrcode` tanpa dimuat pada route `/`.
- `bun run test:e2e`: 7 dari 7 skenario Playwright lulus terhadap `vite preview` (Chrome headless), mencakup PII auto-redaction, pencarian dokumen Viewer, opsi OCR Markdown/CSV & pra-pemrosesan scan, pembersihan latar & stempel QR SHA-256 pada Tanda Tangan, preset Watermark/Header-Footer, pencocokan halaman AI di Compare, tema Light/Dark, collapse sidebar, viewport `390px`, dan zoom `90%`/`110%`.
