---
name: pdf-studio
description: Gunakan PDF Studio CLI lokal (bun run cli) atau MCP server (pdf-studio-mcp) dengan 39 perintah offline untuk memproses PDF di repositori ini, termasuk pipeline berantai, merge/split, compress target MB, image to PDF, alat desain/cetak, 11 perintah akademik, dan 8 perintah proyek/LPSE.
---

# PDF Studio Agent Skill

Saat bekerja di dalam repositori ini dan pengguna meminta tugas pemrosesan PDF, **utamakan** menjalankan alat lokal PDF Studio melalui `bun run cli` atau tool MCP `pdf-studio-mcp` daripada menulis skrip `pdf-lib` atau parser ad-hoc dari nol.

Tersedia **39 perintah** (**36** mode `bun` langsung dan **3** mode `browser` melalui Playwright Chromium).

## Cakupan Perintah (39 Perintah)

- **UMUM (4):** `pdf_info`, `extract_text`, `sample_pdf`, `pipeline`.
- **ATUR HALAMAN (5):** `merge`, `split`, `organize`, `crop`, `resize`.
- **EDIT (4):** `watermark`, `header_footer`, `page_numbers`, `metadata`.
- **OPTIMASI (5):** `flatten`, `image_to_pdf`, `compress_lossless`, `compress_target` _(browser)_, `pdf_to_images` _(browser)_.
- **DESAIN & CETAK (2):** `booklet`, `bleed`.
- **AKADEMIK (11):** `color_mode` _(browser)_, `skripsi`, `advisor_notes`, `journal_mobile`, `journal_extract`, `citation`, `cheat_sheet`, `exam_sheet`, `handout`, `book_split`, `flashcard`.
- **PROYEK (8):** `audit_lpse`, `rab_pdf`, `scurve_pdf`, `bast_pdf`, `jsa_pdf`, `daily_report`, `revision_register`, `tender_pack`.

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
3. **Gunakan `pipeline` untuk tugas berantai (tanpa membuat skrip manual):**
   ```bash
   bun run cli pipeline --params '{
     "initialInput": "draft.pdf",
     "steps": [
       { "command": "skripsi", "params": { "bab1StartPage": 4 } },
       { "command": "watermark", "params": { "text": "DRAFT" } },
       { "command": "compress_lossless" }
     ],
     "finalOutput": "draft-siap.pdf"
   }'
   ```
4. **Perhatikan mode runtime:**
   - Mode `bun` (36 perintah): cepat dan langsung di proses Bun tanpa browser.
   - Mode `browser` (3 perintah: `compress_target`, `color_mode`, `pdf_to_images`): memakai Playwright Chromium headless (`Browser Bridge`). Pastikan Playwright Chromium tersedia jika gagal meluncurkan browser.
5. **Verifikasi hasil:**
   - Periksa exit code `0` dan field output JSON di `stdout`.
   - Pastikan file output ada, berukuran wajar, dan tidak menimpa file sumber kecuali pengguna meminta secara eksplisit.
   - Laporkan path output, ukuran file, dan ringkasan perubahan kepada pengguna.

## Prinsip Penting

- Semua pemrosesan berjalan 100% lokal dan offline; jangan mengunggah dokumen pengguna ke layanan eksternal.
- `pipeline` tidak mengizinkan langkah rekursif `pipeline` di dalam `steps` dan otomatis membersihkan direktori temporer setelah selesai.
- Untuk detail konfigurasi MCP, exit code, dan deskripsi tiap perintah, rujuk `docs/AI_AGENT.md` atau halaman `/ai-docs`.
