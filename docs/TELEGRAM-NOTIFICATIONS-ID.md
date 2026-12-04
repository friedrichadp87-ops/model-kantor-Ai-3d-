# Notifikasi Telegram · Kantor AI 3D

## Konfigurasi di aplikasi

1. Masuk ke Kantor AI 3D menggunakan akun Google pemilik.
2. Buka **Pengaturan → Notifikasi Telegram**.
3. Buat bot Telegram melalui BotFather, lalu tempel Bot Token dan isi Chat ID.
4. Tekan **Simpan**, lalu **Tes Kirim Pesan**.
5. Setelah pesan uji masuk, aktifkan toggle **Notifikasi Aktif**.

Bot Token dan Chat ID aplikasi disimpan di dokumen rahasia privat milik akun Google pada Firestore, di bawah users/{uid}/providerSecrets/apiKeys. Server hanya mengembalikan status konfigurasi; browser tidak pernah meminta nilai token yang sudah tersimpan. Status toggle aktif/nonaktif disimpan di localStorage browser dengan key **kantor-ai.telegram.enabled**. Toggle harus diaktifkan pada tiap browser/perangkat yang ingin mengirim laporan dari sesi tersebut.

## Event yang dikirim

- Tugas agen manual: dimulai, selesai, atau gagal.
- Riset renungan Lantai 1: mulai/selesai/gagal untuk agen riset.
- Setiap tahap Production Orchestrator: mulai, selesai, peringatan, atau gagal untuk agen pemimpin tahap, termasuk naskah, storyboard, SEO, narasi/TTS, render, dan pemeriksaan akhir jika tahap tersebut mengirim event.
- Produksi Shorts: ringkasan awal/akhir/gagal untuk agen yang terlibat.
- Media Studio: saat aset gambar/video berhasil dibuat.
- Modul uploader YouTube Worker yang ada di repository: mulai, selesai, dan gagal ketika modul tersebut benar-benar dipakai.

Alur Cloud Only paket produksi yang saat ini berakhir dengan unduhan ZIP dan unggah manual lewat YouTube Studio tetap manual. Notifikasi tidak mengaktifkan auto-upload yang belum tersedia.

## Keamanan dan environment

- Jangan pernah menambahkan Bot Token atau Chat ID asli ke GitHub, source code, screenshot, atau log publik.
- Pengaturan dalam aplikasi memakai vault Firestore privat akun Google dan hanya bisa dipakai melalui endpoint server terautentikasi.
- Jika ingin memakai environment fallback pada Netlify, atur Site configuration → Environment variables:
  - TELEGRAM_BOT_TOKEN
  - TELEGRAM_CHAT_ID
- File root .env.example hanya memuat nama variabel tanpa nilai. File lokal .env diabaikan oleh Git.
- Untuk worker_edge_tts.py (worker lama/opsional), letakkan variabel di environment proses atau file .env lokal di direktori script. Worker membaca kedua variabel itu dan mengirim laporan audio mulai/selesai/gagal. Token tidak dibaca dari browser.

## Catatan Firestore

Daftar field Telegram sudah ditambahkan ke validator Firestore Rules pada repository. Setelah perubahan ini dideploy, buka Firebase Console → Firestore Database → Rules dan publikasikan isi terbaru firestore.rules sebelum menyimpan Bot Token/Chat ID pertama kali.

## Format pesan

Pesan dikirim melalui Telegram Bot API sendMessage dengan parse_mode Markdown, waktu Asia/Jakarta (WIB), dan ringkasan detail yang dibatasi agar laporan tetap ringkas. Kegagalan pengiriman ditangkap dan tidak menggagalkan proses produksi.
