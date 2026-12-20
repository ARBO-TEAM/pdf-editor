---
name: pdf-studio
description: Gunakan PDF Studio CLI lokal (bun run cli) atau MCP server (pdf-studio-mcp) untuk memproses file PDF secara offline di repositori ini, termasuk merge, split, compress target MB, image to PDF, header/footer, watermark, alat akademik, dan audit LPSE.
---

# PDF Studio Agent Skill

Saat bekerja di dalam repositori ini dan pengguna meminta tugas pemrosesan PDF, **utamakan** menjalankan alat lokal PDF Studio melalui `bun run cli` atau tool MCP `pdf-studio-mcp` daripada menulis skrip `pdf-lib` atau parser ad-hoc dari nol.

## Kapan Digunakan

- Gabung (`merge`), pisah (`split`), urutkan/putar/hapus halaman, crop, resize.
- Kompres PDF ke target MB (`compress_target`), mode warna (`color_mode`), ekspor halaman ke gambar (`pdf_to_images`).
- Konversi gambar (PNG/JPG/WebP) ke PDF (`image_to_pdf`).
- Watermark, header/footer, nomor halaman, flatten, metadata.
- Alat akademik (format skripsi, handout, pisah buku scan, dll.).
- Alat proyek dan audit kesiapan unggah LPSE/SPSE.
- Pembuatan PDF contoh untuk pengujian (`sample_pdf`).

## Alur Kerja

1. **Cek katalog perintah terbaru:**
   ```bash
   bun run cli --list
   ```
   Atau baca `src/agent/catalog.ts` / daftar tool dari MCP server `pdf-studio-mcp`.
2. **Jalankan perintah dengan JSON terstruktur:**
   ```bash
   bun run cli <perintah> --params '<json>'
   ```
   Jika MCP `pdf-studio` aktif, panggil tool MCP yang sesuai langsung.
3. **Perhatikan mode runtime:**
   - Mode `bun`: cepat dan langsung di proses Bun tanpa browser.
   - Mode `browser` (`compress_target`, `color_mode`, `pdf_to_images`): memakai Playwright Chromium headless (`Browser Bridge`). Pastikan Playwright Chromium tersedia jika gagal meluncurkan browser.
4. **Verifikasi hasil:**
   - Periksa exit code `0` dan field output JSON di `stdout`.
   - Pastikan file output ada, berukuran wajar, dan tidak menimpa file sumber kecuali pengguna meminta secara eksplisit.
   - Laporkan path output, ukuran file, dan ringkasan perubahan kepada pengguna.

## Prinsip Penting

- Semua pemrosesan berjalan 100% lokal dan offline; jangan mengunggah dokumen pengguna ke layanan eksternal.
- Untuk detail konfigurasi MCP, exit code, dan contoh JSON lengkap, rujuk `docs/AI_AGENT.md` atau halaman `/ai-docs`.
