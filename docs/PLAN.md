## 8. Ekspansi Fitur Tambahan

### Pembaruan Grup Sidebar

- **UMUM**: `Beranda`, `Viewer`, `Bandingkan` (`/compare`)
- **ATUR HALAMAN**: `Gabung`, `Pisah`, `Kelola`, `Crop`, `Ubah ukuran` (`/resize`)
- **EDIT**: `Edit`, `Tanda tangan` (`/sign`), `Header & footer` (`/header-footer`), `Nomor halaman`, `Watermark`, `Isi formulir`
- **KEAMANAN** _(grup baru)_: `Redaksi` (`/redact`), `Kunci` (`/protect`), `Buka kunci` (`/unlock`), `Metadata` (`/metadata`)
- **OPTIMASI**: `Kompres`, `Ratakan PDF` (`/flatten`), `Konversi`, `OCR` (`/ocr`) _(opsional)_

### Fase 8 — Keamanan & Privasi

- [ ] **Redaksi permanen (`/redact`)**: berbeda dari kotak penutup di menu `Edit`. Pada whiteout biasa, teks asli tetap bisa disalin dari struktur file. Untuk redaksi permanen, terapkan kotak hitam pada area pilihan lalu rasterisasi halaman yang terdampak agar teks di balik kotak benar-benar hilang, sementara halaman lain tetap vektor.
- [ ] **Editor & pembersih metadata (`/metadata`)**: tampilkan dan ubah `Title`, `Author`, `Subject`, `Keywords`, `Creator`, serta `Producer`. Sediakan tombol **Hapus semua metadata** dalam satu klik sebelum dokumen dibagikan.
- [ ] **Kunci & buka kunci PDF (`/protect`, `/unlock`)**: gunakan modul WASM berbasis `qpdf` yang dimuat secara lazy hanya saat route dibuka, karena `pdf-lib` standar belum mendukung enkripsi kata sandi secara native. Verifikasi ketersediaan paket WASM stabil sebelum menginstal. Sediakan opsi kata sandi buka dokumen, kata sandi izin, serta larangan cetak atau salin.
- **Kriteria selesai**: teks yang sudah direduksi tidak muncul lagi saat dibuka di alat ekstrak teks maupun `Ctrl+F`, dan PDF hasil proteksi meminta kata sandi di viewer standar.

### Fase 9 — Produktivitas & Utilitas Lanjutan

- [ ] **Tanda tangan tersimpan (`/sign`)**: pisahkan dari `Edit` menjadi alur cepat yang mendukung coretan kanvas, unggahan PNG transparan, dan teks bergaya tulisan tangan. Simpan maksimal beberapa tanda tangan serta paraf di `IndexedDB` lokal perangkat, lengkap dengan fitur stempel tanggal dan tombol hapus data tersimpan.
- [ ] **Header & footer (`/header-footer`)**: pengaturan 6 zona teks untuk atas dan bawah sekaligus, mendukung variabel otomatis `{page}`, `{total}`, `{date}`, dan `{filename}`. Dapat berbagi logika layout dengan `Nomor halaman`.
- [ ] **Ubah ukuran & N-up (`/resize`)**: standarisasi semua halaman ke **A4**, **F4/Folio** (`215 x 330 mm`), **Letter**, atau ukuran kustom dengan mode _fit_ maupun _fill_. Tambahkan tab **Susun N-up** untuk menggabungkan 2, 4, atau 6 halaman dalam satu lembar agar hemat cetak.
- [ ] **Ratakan PDF (`/flatten`)**: satukan seluruh anotasi, field formulir, dan overlay menjadi satu halaman statis siap cetak atau siap unggah ke portal administrasi yang sering menolak formulir interaktif.
- [ ] **Bandingkan PDF (`/compare`)**: terima 2 file PDF dengan tampilan berdampingan atau mode selisih piksel per halaman memakai `pdfjs-dist`, lengkap dengan sinkronisasi scroll dan zoom antar kanvas.
- [ ] **Ekstrak gambar tertanam** _(tambahan di `/convert`)_: ambil gambar asli di dalam objek PDF via operator list `pdfjs-dist`, tampilkan galeri pratinjau beserta dimensinya, lalu unduh satuan atau sebagai ZIP via `fflate`.
- **Kriteria selesai**: seluruh hasil ekspor dapat dibuka normal dan file yang memiliki halaman campuran dapat distandarisasi ke A4 atau F4 tanpa terpotong.

### Fase 10 — Alur Kerja, UX & Offline Penuh

- [ ] **Alur estafet antar-alat**: buat `ActiveDocumentContext` yang menyimpan `ArrayBuffer` hasil proses terakhir sementara di memori. Setelah selesai memproses di satu alat, tampilkan tombol lanjutan seperti **"Lanjut ke Kompres"**, **"Tambahkan Watermark"**, atau **"Buka di Viewer"** agar pengguna tidak perlu mengunduh dan mengunggah ulang file.
- [ ] **Nama file output & preset ukuran**: tambahkan kolom ubah nama file tepat sebelum unduh dengan pola default otomatis per alat, misalnya `{nama}_merged.pdf` atau `{nama}_redacted.pdf`.
- [ ] **Draft sesi lokal (`IndexedDB`)**: simpan state sementara anotasi pada menu `Edit` dan file kerja aktif agar tidak hilang bila tab tidak sengaja dimuat ulang. Pastikan tombol **Keluar** di sidebar menawarkan opsi hapus seluruh draft lokal dan tanda tangan tersimpan.
- [ ] **Pintasan keyboard & command palette (`Ctrl+K`)**: modal pencarian cepat berbasis `<dialog>` native untuk berpindah antar alat, serta pintasan `Ctrl+Z` / `Ctrl+Y` untuk undo/redo dan `+` / `-` untuk zoom.
- [ ] **Mode PWA offline**: tambahkan `manifest.json` dan Service Worker untuk caching aset statis serta worker PDF.js sehingga aplikasi bisa dipasang di desktop dan tetap bekerja tanpa koneksi internet.
- [ ] **OCR lokal (`/ocr`) — Opsional**: gunakan `tesseract.js` yang dimuat via dynamic import hanya saat route dibuka, dukung paket bahasa `ind` dan `eng`, serta tampilkan indikator progres unduh data bahasa dan pemrosesan per halaman. Hasil berupa unduhan `.txt` atau PDF berlapis teks tersembunyi.
- **Kriteria selesai**: pengguna dapat merangkai proses `Gabung -> Watermark -> Kompres` tanpa satu kali pun menyentuh dialog unggah ulang, dan aplikasi tetap berjalan saat mode offline aktif.

---

## 9. Batas Lingkup yang Sengaja Ditunda

Agar eksekusi agent lokal tetap fokus dan tidak terjebak kompleksitas tinggi di browser murni, hindari fitur berikut pada versi awal:

- **Edit reflow teks asli seperti Word**: mengubah paragraf asli langsung di dalam PDF sangat rentan merusak susunan spasi dan subset font.
- **Konversi DOCX, XLSX, atau PPTX ke PDF dengan akurasi identik**: membutuhkan engine besar setara LibreOffice atau server eksternal.
- **Tanda tangan sertifikat digital PKI atau e-Meterai resmi**: membutuhkan otoritas penerbit dan validasi jaringan eksternal.
- **Sinkronisasi cloud atau akun pengguna**: bertentangan dengan prinsip privasi penuh di browser.

---

## 10. Pengujian & Verifikasi Tambahan

- [ ] Tambah unit test di `tests/` untuk parser variabel header/footer, kalkulasi skala ukuran kertas `A4`/`F4`/`Letter`, tata letak N-up, serta pola penamaan file output menggunakan `bun test`.
- [ ] Verifikasi ukuran bundle utama tetap ramping: modul WASM `qpdf` dan `tesseract.js` wajib masuk chunk terpisah dan tidak pernah terunduh saat pengguna hanya membuka halaman `/`.
- [ ] Jalankan ulang pipeline native Bun:
  ```bash
  bun fmt --check && bun run lint && bun check && bun test && bun run build
  ```

## 8. Ekspansi Fitur Tambahan

### Pembaruan Grup Sidebar

- **UMUM**: `Beranda`, `Viewer`, `Bandingkan` (`/compare`)
- **ATUR HALAMAN**: `Gabung`, `Pisah`, `Kelola`, `Crop`, `Ubah ukuran` (`/resize`)
- **EDIT**: `Edit`, `Tanda tangan` (`/sign`), `Header & footer` (`/header-footer`), `Nomor halaman`, `Watermark`, `Isi formulir`
- **KEAMANAN** _(grup baru)_: `Redaksi` (`/redact`), `Kunci` (`/protect`), `Buka kunci` (`/unlock`), `Metadata` (`/metadata`)
- **OPTIMASI**: `Kompres`, `Ratakan PDF` (`/flatten`), `Konversi`, `OCR` (`/ocr`) _(opsional)_

### Fase 8 — Keamanan & Privasi

- [ ] **Redaksi permanen (`/redact`)**: berbeda dari kotak penutup di menu `Edit`. Pada whiteout biasa, teks asli tetap bisa disalin dari struktur file. Untuk redaksi permanen, terapkan kotak hitam pada area pilihan lalu rasterisasi halaman yang terdampak agar teks di balik kotak benar-benar hilang, sementara halaman lain tetap vektor.
- [ ] **Editor & pembersih metadata (`/metadata`)**: tampilkan dan ubah `Title`, `Author`, `Subject`, `Keywords`, `Creator`, serta `Producer`. Sediakan tombol **Hapus semua metadata** dalam satu klik sebelum dokumen dibagikan.
- [ ] **Kunci & buka kunci PDF (`/protect`, `/unlock`)**: gunakan modul WASM berbasis `qpdf` yang dimuat secara lazy hanya saat route dibuka, karena `pdf-lib` standar belum mendukung enkripsi kata sandi secara native. Verifikasi ketersediaan paket WASM stabil sebelum menginstal. Sediakan opsi kata sandi buka dokumen, kata sandi izin, serta larangan cetak atau salin.
- **Kriteria selesai**: teks yang sudah direduksi tidak muncul lagi saat dibuka di alat ekstrak teks maupun `Ctrl+F`, dan PDF hasil proteksi meminta kata sandi di viewer standar.

### Fase 9 — Produktivitas & Utilitas Lanjutan

- [ ] **Tanda tangan tersimpan (`/sign`)**: pisahkan dari `Edit` menjadi alur cepat yang mendukung coretan kanvas, unggahan PNG transparan, dan teks bergaya tulisan tangan. Simpan maksimal beberapa tanda tangan serta paraf di `IndexedDB` lokal perangkat, lengkap dengan fitur stempel tanggal dan tombol hapus data tersimpan.
- [ ] **Header & footer (`/header-footer`)**: pengaturan 6 zona teks untuk atas dan bawah sekaligus, mendukung variabel otomatis `{page}`, `{total}`, `{date}`, dan `{filename}`. Dapat berbagi logika layout dengan `Nomor halaman`.
- [ ] **Ubah ukuran & N-up (`/resize`)**: standarisasi semua halaman ke **A4**, **F4/Folio** (`215 x 330 mm`), **Letter**, atau ukuran kustom dengan mode _fit_ maupun _fill_. Tambahkan tab **Susun N-up** untuk menggabungkan 2, 4, atau 6 halaman dalam satu lembar agar hemat cetak.
- [ ] **Ratakan PDF (`/flatten`)**: satukan seluruh anotasi, field formulir, dan overlay menjadi satu halaman statis siap cetak atau siap unggah ke portal administrasi yang sering menolak formulir interaktif.
- [ ] **Bandingkan PDF (`/compare`)**: terima 2 file PDF dengan tampilan berdampingan atau mode selisih piksel per halaman memakai `pdfjs-dist`, lengkap dengan sinkronisasi scroll dan zoom antar kanvas.
- [ ] **Ekstrak gambar tertanam** _(tambahan di `/convert`)_: ambil gambar asli di dalam objek PDF via operator list `pdfjs-dist`, tampilkan galeri pratinjau beserta dimensinya, lalu unduh satuan atau sebagai ZIP via `fflate`.
- **Kriteria selesai**: seluruh hasil ekspor dapat dibuka normal dan file yang memiliki halaman campuran dapat distandarisasi ke A4 atau F4 tanpa terpotong.

### Fase 10 — Alur Kerja, UX & Offline Penuh

- [ ] **Alur estafet antar-alat**: buat `ActiveDocumentContext` yang menyimpan `ArrayBuffer` hasil proses terakhir sementara di memori. Setelah selesai memproses di satu alat, tampilkan tombol lanjutan seperti **"Lanjut ke Kompres"**, **"Tambahkan Watermark"**, atau **"Buka di Viewer"** agar pengguna tidak perlu mengunduh dan mengunggah ulang file.
- [ ] **Nama file output & preset ukuran**: tambahkan kolom ubah nama file tepat sebelum unduh dengan pola default otomatis per alat, misalnya `{nama}_merged.pdf` atau `{nama}_redacted.pdf`.
- [ ] **Draft sesi lokal (`IndexedDB`)**: simpan state sementara anotasi pada menu `Edit` dan file kerja aktif agar tidak hilang bila tab tidak sengaja dimuat ulang. Pastikan tombol **Keluar** di sidebar menawarkan opsi hapus seluruh draft lokal dan tanda tangan tersimpan.
- [ ] **Pintasan keyboard & command palette (`Ctrl+K`)**: modal pencarian cepat berbasis `<dialog>` native untuk berpindah antar alat, serta pintasan `Ctrl+Z` / `Ctrl+Y` untuk undo/redo dan `+` / `-` untuk zoom.
- [ ] **Mode PWA offline**: tambahkan `manifest.json` dan Service Worker untuk caching aset statis serta worker PDF.js sehingga aplikasi bisa dipasang di desktop dan tetap bekerja tanpa koneksi internet.
- [ ] **OCR lokal (`/ocr`) — Opsional**: gunakan `tesseract.js` yang dimuat via dynamic import hanya saat route dibuka, dukung paket bahasa `ind` dan `eng`, serta tampilkan indikator progres unduh data bahasa dan pemrosesan per halaman. Hasil berupa unduhan `.txt` atau PDF berlapis teks tersembunyi.
- **Kriteria selesai**: pengguna dapat merangkai proses `Gabung -> Watermark -> Kompres` tanpa satu kali pun menyentuh dialog unggah ulang, dan aplikasi tetap berjalan saat mode offline aktif.

---

## 9. Batas Lingkup yang Sengaja Ditunda

Agar eksekusi agent lokal tetap fokus dan tidak terjebak kompleksitas tinggi di browser murni, hindari fitur berikut pada versi awal:

- **Edit reflow teks asli seperti Word**: mengubah paragraf asli langsung di dalam PDF sangat rentan merusak susunan spasi dan subset font.
- **Konversi DOCX, XLSX, atau PPTX ke PDF dengan akurasi identik**: membutuhkan engine besar setara LibreOffice atau server eksternal.
- **Tanda tangan sertifikat digital PKI atau e-Meterai resmi**: membutuhkan otoritas penerbit dan validasi jaringan eksternal.
- **Sinkronisasi cloud atau akun pengguna**: bertentangan dengan prinsip privasi penuh di browser.

---

## 10. Pengujian & Verifikasi Tambahan

- [ ] Tambah unit test di `tests/` untuk parser variabel header/footer, kalkulasi skala ukuran kertas `A4`/`F4`/`Letter`, tata letak N-up, serta pola penamaan file output menggunakan `bun test`.
- [ ] Verifikasi ukuran bundle utama tetap ramping: modul WASM `qpdf` dan `tesseract.js` wajib masuk chunk terpisah dan tidak pernah terunduh saat pengguna hanya membuka halaman `/`.
- [ ] Jalankan ulang pipeline native Bun:
  ```bash
  bun fmt --check && bun run lint && bun check && bun test && bun run build
  ```
