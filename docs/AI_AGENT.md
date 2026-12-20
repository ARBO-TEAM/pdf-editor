# Panduan AI Agent — PDF Studio

PDF Studio menyediakan antarmuka otomasi 100% lokal bagi agen AI (Antigravity, Claude Code, Codex, Cursor) maupun skrip terminal tanpa mengunggah dokumen ke server mana pun. Saat ini tersedia **39 perintah** (**36** mode `bun` langsung dan **3** mode `browser` melalui Playwright Chromium).

Untuk katalog interaktif dan filter perintah langsung di aplikasi web, buka halaman **`/ai-docs`** (atau **`/fitur`** untuk daftar isi seluruh 54 alat).

## 3 Mode Interaksi

1. **CLI Lokal JSON (`bun run cli`)**
   Menjalankan perintah langsung lewat Bun dan mengembalikan hasil JSON terstruktur ke `stdout`. Mendukung `--list`, `--params`, `--params-file`, `--input`, `--inputs` (dipisah koma), `--output`, dan `--help`.
2. **MCP Server Stdio (`bun run mcp`)**
   Server Model Context Protocol berbasis JSON-RPC 2.0 tanpa dependensi tambahan dengan skema parameter otomatis dari Zod v4 `toJSONSchema`.
3. **Browser Bridge (Playwright Chromium)**
   Otomatis digunakan oleh 3 perintah yang membutuhkan canvas rendering browser identik dengan UI web: `compress_target`, `color_mode`, dan `pdf_to_images`.

## Prasyarat

- **Bun** terpasang dan tersedia di `PATH`.
- **Playwright Chromium** terpasang apabila menjalankan perintah mode `browser` (`bunx playwright install chromium`).

## Penggunaan CLI & Chaining `pipeline`

Lihat daftar seluruh 39 perintah yang tersedia:

```bash
bun run cli --list
```

Jalankan satu perintah dengan parameter JSON atau shortcut flag:

```bash
# Buat PDF contoh lokal
bun run cli sample_pdf --params '{"id":"skripsi-draft","output":"contoh.pdf"}'

# Gabung beberapa PDF dengan flag ringkas
bun run cli merge --inputs a.pdf,b.pdf --output gabungan.pdf

# Kompres PDF ke target ukuran MB (Browser Bridge)
bun run cli compress_target --params '{"input":"besar.pdf","mode":"target","targetMb":1,"output":"kecil.pdf"}'
```

### Merangkai Perintah dengan `pipeline`

Perintah `pipeline` menjalankan beberapa langkah berurutan, meneruskan file PDF output langkah sebelumnya ke langkah berikutnya lewat direktori temporer OS, lalu membersihkan file temporer secara otomatis.

Field parameter `pipeline`:

- `steps` _(wajib, min 1)_: array `{ "command": string, "params"?: object }`. Pemanggilan rekursif `pipeline` di dalam `steps` ditolak.
- `initialInput` _(opsional)_: path PDF awal untuk langkah pertama.
- `finalOutput` _(opsional)_: path tujuan salinan output PDF akhir.

Contoh `pipeline` (buat contoh skripsi → format margin 4-4-3-3 cm → beri watermark → kompres lossless):

```bash
bun run cli pipeline --params '{
  "steps": [
    { "command": "sample_pdf", "params": { "id": "skripsi-draft" } },
    { "command": "skripsi", "params": { "bab1StartPage": 4 } },
    { "command": "watermark", "params": { "text": "DRAFT" } },
    { "command": "compress_lossless" }
  ],
  "finalOutput": "hasil-skripsi-draft.pdf"
}'
```

Contoh `pipeline` dengan `initialInput`:

```bash
bun run cli pipeline --params '{
  "initialInput": "dokumen-mentah.pdf",
  "steps": [
    { "command": "crop", "params": { "topMm": 5, "rightMm": 5, "bottomMm": 5, "leftMm": 5 } },
    { "command": "page_numbers", "params": { "format": "page-of-total", "position": "bottom-center" } },
    { "command": "metadata", "params": { "clear": true } }
  ],
  "finalOutput": "dokumen-siap-kirim.pdf"
}'
```

### Exit Codes

| Kode | Arti                                                                                                                                 |
| :--- | :----------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | Sukses. Respons JSON tertulis di `stdout`.                                                                                           |
| `1`  | Kesalahan eksekusi, parameter tidak valid, file tidak ditemukan, atau perintah gagal diproses. Detail error dikembalikan dalam JSON. |

## Setup MCP Server Stdio

Tambahkan entri berikut ke konfigurasi MCP klien Anda (Antigravity, Cursor, Claude Desktop, atau klien MCP stdio lain). Ganti `cwd` dengan path absolut repositori PDF Studio:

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

Untuk **Codex** (`config.toml`):

```toml
[mcp_servers.pdf-studio]
command = "bun"
args = ["run", "mcp"]
cwd = "<PATH_ABSOLUT_REPO_PDF_EDITOR>"
```

## Katalog Lengkap 39 Perintah

Katalog ini disinkronkan dari `src/agent/catalog.ts`.

### UMUM (4)

| Perintah       | Mode  | Route UI   | Deskripsi                                                                              |
| :------------- | :---- | :--------- | :------------------------------------------------------------------------------------- |
| `pdf_info`     | `bun` | `/viewer`  | Periksa jumlah halaman, dimensi (pt/mm), metadata, enkripsi, dan status AcroForm.      |
| `extract_text` | `bun` | `/viewer`  | Ekstrak teks per halaman menggunakan `pdfjs-dist` dengan opsi rentang halaman.         |
| `sample_pdf`   | `bun` | `/`        | Hasilkan file PDF contoh dari katalog bawaan ke disk.                                  |
| `pipeline`     | `bun` | `/ai-docs` | Rangkai beberapa perintah berurutan dengan penerusan PDF lewat file temporer otomatis. |

### ATUR HALAMAN (5)

| Perintah   | Mode  | Route UI    | Deskripsi                                                                |
| :--------- | :---- | :---------- | :----------------------------------------------------------------------- |
| `merge`    | `bun` | `/merge`    | Gabungkan banyak PDF menjadi satu dokumen dengan opsi bookmark outline.  |
| `split`    | `bun` | `/split`    | Ekstrak rentang halaman tertentu menjadi PDF baru.                       |
| `organize` | `bun` | `/organize` | Urutkan ulang halaman dan terapkan rotasi searah jarum jam per halaman.  |
| `crop`     | `bun` | `/crop`     | Potong margin halaman (mm) pada keempat sisi.                            |
| `resize`   | `bun` | `/resize`   | Ubah ukuran halaman ke A4, F4, Letter, A3, atau A5 (portrait/landscape). |

### EDIT (4)

| Perintah        | Mode  | Route UI         | Deskripsi                                                                                 |
| :-------------- | :---- | :--------------- | :---------------------------------------------------------------------------------------- |
| `watermark`     | `bun` | `/watermark`     | Tambahkan stempel teks diagonal transparan di setiap halaman.                             |
| `header_footer` | `bun` | `/header-footer` | Isi 6 zona header/footer dengan variabel `{page}`, `{total}`, `{date}`, dan `{filename}`. |
| `page_numbers`  | `bun` | `/page-numbers`  | Tambahkan nomor halaman terformat di atas/bawah kiri, tengah, atau kanan.                 |
| `metadata`      | `bun` | `/metadata`      | Baca, perbarui, atau bersihkan seluruh metadata PDF.                                      |

### OPTIMASI (5)

| Perintah            | Mode      | Route UI        | Deskripsi                                                                                                 |
| :------------------ | :-------- | :-------------- | :-------------------------------------------------------------------------------------------------------- |
| `flatten`           | `bun`     | `/flatten`      | Ratakan field AcroForm interaktif menjadi konten halaman statis.                                          |
| `image_to_pdf`      | `bun`     | `/image-to-pdf` | Gabungkan file PNG dan JPEG ke PDF dengan atur kertas, orientasi, margin, fit mode, dan rotasi.           |
| `compress_lossless` | `bun`     | `/compress`     | Optimalkan object stream PDF secara lossless dengan `pdf-lib` dan laporkan penghematan byte.              |
| `compress_target`   | `browser` | `/compress`     | Jalankan `/compress` di Chromium headless untuk kompresi **Target Ukuran** atau **Kuat (Scan & Gambar)**. |
| `pdf_to_images`     | `browser` | `/convert`      | Jalankan `/convert` di Chromium headless untuk merender halaman ke PNG/JPEG dalam arsip ZIP.              |

### DESAIN & CETAK (2)

| Perintah  | Mode  | Route UI   | Deskripsi                                                                                 |
| :-------- | :---- | :--------- | :---------------------------------------------------------------------------------------- |
| `booklet` | `bun` | `/booklet` | Susun imposition halaman lipat _saddle-stitch_ bolak-balik dengan garis lipat dan gutter. |
| `bleed`   | `bun` | `/bleed`   | Tambahkan area bleed, _crop mark_, _registration mark_, dan color bar CMYK.               |

### AKADEMIK (11)

| Perintah          | Mode      | Route UI          | Deskripsi                                                                                                       |
| :---------------- | :-------- | :---------------- | :-------------------------------------------------------------------------------------------------------------- |
| `color_mode`      | `browser` | `/invert-pdf`     | Jalankan `/invert-pdf` di Chromium headless (`dark-night`, `dark-sepia`, `light-sepia`, `slide-dark-to-light`). |
| `skripsi`         | `bun`     | `/skripsi`        | Format margin skripsi (default 4-4-3-3 cm) dengan penomoran Romawi awal dan Arab isi.                           |
| `advisor_notes`   | `bun`     | `/revisi-dosen`   | Ekstrak anotasi PDF dosen ke JSON, opsional CSV register dan PDF checklist A4.                                  |
| `journal_mobile`  | `bun`     | `/jurnal-mobile`  | Potong jurnal multi-kolom menjadi satu kolom untuk layar ponsel atau e-reader.                                  |
| `journal_extract` | `bun`     | `/ekstrak-jurnal` | Deteksi bagian IMRaD dan tabel angka jurnal lalu ekspor ke Markdown dan CSV opsional.                           |
| `citation`        | `bun`     | `/sitasi`         | Ekstrak DOI, ISBN, metadata sitasi, dan daftar pustaka ke APA 7, IEEE, BibTeX, dan RIS.                         |
| `cheat_sheet`     | `bun`     | `/cheat-sheet`    | Susun lembar ringkasan ujian 2 atau 3 kolom dari bagian kustom, teks PDF, atau materi contoh.                   |
| `exam_sheet`      | `bun`     | `/lembar-ujian`   | Buat naskah soal Paket A/B teracak lengkap dengan LJK dan kunci jawaban dalam ZIP.                              |
| `handout`         | `bun`     | `/handout`        | Ubah PDF slide kuliah menjadi handout A4 dengan tata letak _side-notes_ atau Cornell.                           |
| `book_split`      | `bun`     | `/book-split`     | Belah hasil scan buku dua muka landscape menjadi halaman tunggal sesuai arah baca dan rasio.                    |
| `flashcard`       | `bun`     | `/flashcard`      | Ekstrak kartu belajar dari teks PDF atau daftar kartu ke PDF duplex A4 dan/atau CSV Anki.                       |

### PROYEK (8)

| Perintah            | Mode  | Route UI   | Deskripsi                                                                                             |
| :------------------ | :---- | :--------- | :---------------------------------------------------------------------------------------------------- |
| `audit_lpse`        | `bun` | `/audit`   | Audit banyak PDF untuk batas ukuran LPSE, enkripsi, keberadaan teks OCR, dan metadata.                |
| `rab_pdf`           | `bun` | `/rab`     | Buat PDF rekap RAB (dan CSV opsional) dari item volume, harga satuan, pajak, dan overhead.            |
| `scurve_pdf`        | `bun` | `/kurva-s` | Hitung progres Kurva-S rencana vs realisasi dan ekspor PDF landscape (plus CSV opsional).             |
| `bast_pdf`          | `bun` | `/bast`    | Buat Berita Acara Pemeriksaan, PHO, FHO, atau Opname dengan blok tanda tangan formal.                 |
| `jsa_pdf`           | `bun` | `/jsa`     | Buat dokumen JSA dan izin kerja K3 berisiko tinggi dari preset bawaan atau langkah kustom.            |
| `daily_report`      | `bun` | `/laporan` | Buat laporan foto lapangan harian atau mingguan dengan cuaca, tenaga kerja, dan foto PNG/JPEG.        |
| `revision_register` | `bun` | `/revisi`  | Kelompokkan revisi gambar per kode, tandai terbaru vs superseded, lalu ekspor PDF dan CSV.            |
| `tender_pack`       | `bun` | `/merge`   | Susun slot PDF ke paket LPSE atau PHO/FHO lengkap dengan TOC, pembatas, outline, dan penomoran Bates. |

## Catatan Privasi & Keamanan

- Semua operasi CLI, MCP, `pipeline`, dan Browser Bridge berjalan lokal di mesin pengguna.
- Hindari menimpa file input sumber kecuali diminta eksplisit; gunakan path `output` atau `finalOutput` terpisah.
- Jangan meneruskan path file sensitif ke layanan eksternal.
