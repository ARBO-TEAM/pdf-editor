# Panduan AI Agent — PDF Studio

PDF Studio menyediakan antarmuka otomasi 100% lokal bagi AI Agent (Antigravity, Claude Code, Codex, Cursor) maupun skrip terminal tanpa mengunggah dokumen ke server mana pun.

Untuk katalog interaktif dan filter perintah langsung di aplikasi web, buka halaman **`/ai-docs`** (atau **`/fitur`** untuk daftar isi seluruh alat).

## 3 Mode Interaksi

1. **CLI Lokal JSON (`bun run cli`)**
   Menjalankan perintah langsung lewat Bun dan mengembalikan hasil JSON terstruktur ke `stdout`.
2. **MCP Server Stdio (`bun run mcp`)**
   Server Model Context Protocol berbasis JSON-RPC 2.0 tanpa dependensi tambahan dengan skema parameter otomatis dari Zod v4 `toJSONSchema`.
3. **Browser Bridge (Playwright Chromium)**
   Otomatis digunakan oleh perintah yang membutuhkan canvas rendering browser identik dengan UI web: `compress_target`, `color_mode`, dan `pdf_to_images`.

## Prasyarat

- **Bun** terpasang dan tersedia di `PATH`.
- **Playwright Chromium** terpasang apabila menjalankan perintah mode `browser` (`bunx playwright install chromium`).

## Penggunaan CLI

Lihat daftar seluruh perintah yang tersedia:

```bash
bun run cli --list
```

Jalankan perintah dengan parameter JSON:

```bash
bun run cli <perintah> --params '<json>'
```

Contoh cepat:

```bash
# Buat PDF contoh lokal
bun run cli sample_pdf --params '{"output":"contoh.pdf"}'

# Gabung beberapa PDF
bun run cli merge --params '{"inputs":["a.pdf","b.pdf"],"output":"gabung.pdf"}'

# Kompres PDF ke target ukuran MB (Browser Bridge)
bun run cli compress_target --params '{"input":"besar.pdf","output":"kecil.pdf","targetMb":2}'
```

### Exit Codes

| Kode | Arti                                                                                                                                 |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------ |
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

## Mode Runtime: Bun vs Browser Bridge

- **`bun` (Bun Langsung):** Eksekusi cepat langsung di proses Bun tanpa membuka browser. Cocok untuk manipulasi struktur PDF, metadata, merge, split, organize, crop, resize, watermark, header/footer, nomor halaman, flatten, gambar ke PDF, audit LPSE, dan utilitas akademik/proyek berbasis `pdf-lib`/matematika murni.
- **`browser` (Browser Bridge):** Menjalankan pipeline browser di Playwright Chromium headless untuk tugas rasterisasi/rendering canvas seperti `compress_target`, `color_mode`, dan `pdf_to_images`.

## Ringkasan Grup Perintah

Katalog lengkap dan selalu sinkron dengan kode berada di `src/agent/catalog.ts`, `bun run cli --list`, dan halaman `/ai-docs`.

- **UMUM:** PDF contoh dan inspeksi dasar.
- **ATUR HALAMAN:** Gabung (`merge`), pisah, atur ulang/putar/hapus, crop, dan ubah ukuran.
- **EDIT:** Header & footer, nomor halaman, watermark.
- **OPTIMASI:** Kompres target MB (`compress_target`), ratakan PDF, gambar ke PDF, konversi halaman ke gambar (`pdf_to_images`), dan proses massal.
- **DESAIN & CETAK:** Booklet, bleed & crop mark, contact sheet, dan mode warna (`color_mode`).
- **AKADEMIK:** Format skripsi, slide ke catatan, pisah buku scan, ringkasan/alat belajar, dan ekstraksi terkait.
- **PROYEK:** Audit kesiapan lelang/LPSE dan dokumen proyek.

## Catatan Privasi & Keamanan

- Semua operasi CLI, MCP, dan Browser Bridge berjalan lokal di mesin pengguna.
- Hindari menimpa file input sumber kecuali diminta eksplisit; gunakan path `output` terpisah.
- Jangan meneruskan path file sensitif ke layanan eksternal.
