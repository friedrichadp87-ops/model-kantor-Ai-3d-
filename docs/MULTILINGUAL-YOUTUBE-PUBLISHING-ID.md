# Panduan Publikasi YouTube Multibahasa (ID / EN / ES)

## Pengaturan per channel

Buka **Kantor AI 3D → Shorts Factory → Manajemen Template Channel**. Pilih masing-masing channel lalu atur:

- **Bahasa Utama Video**: Indonesia (ID) atau English (EN).
- **Aktifkan Paket Multibahasa (ID, EN, ES)**: aktif secara default.

Pengaturan disimpan bersama template channel melalui sinkronisasi workspace Firestore. Template lama akan memperoleh nilai bawaan ID + paket multibahasa aktif.

## Alur produksi

1. Pipeline menghasilkan naskah dan audio sebagaimana biasa.
2. SEO Publisher mengeluarkan title, description, tags, serta segmen subtitle untuk setiap bahasa yang aktif. Judul ditranscreate (bukan terjemahan kata per kata), sedangkan deskripsi berisi hook, ringkasan, CTA, dan 3–5 hashtag bahasa lokal.
3. Generator membuat tiga file SRT dengan timestamp identik di ketiga bahasa berdasarkan timeline adegan/audio yang sama. Satu adegan menjadi satu cue sinkron; segmen subtitle maksimal 84 karakter, dibatasi paling banyak dua baris sekitar 42 karakter per baris.
4. Di **Final QC**, pilih Indonesia, English, atau Español. Judul, deskripsi, dan isi SRT dapat diedit sebelum upload. Tombol Unduh tersedia untuk setiap trek.
5. Upload default menggunakan visibilitas **Unlisted** dan dikirim melalui Windows Production Worker.

## Persyaratan Windows Production Worker

- Jalankan versi Worker yang memuat endpoint `/api/youtube/upload/file` dan `/api/youtube/upload` (source `public/assets/aistudio/worker_edb38dc6.py`, versi 1.6.6).
- Isi URL Worker pada Pengaturan Provider / Edge-TTS. Untuk akses dari luar komputer Worker, gunakan tunnel HTTPS yang telah dipasangkan ke akun Firebase pemilik.
- Setiap channel harus sudah terhubung melalui **Desktop OAuth** pada Windows Production Worker. Jalur upload ini tidak memakai Web OAuth browser dan tidak membaca refresh token Web OAuth dari Firestore.
- Setelah memperbarui Worker ini, hubungkan ulang masing-masing channel melalui Desktop OAuth satu kali agar izin baru `youtube.force-ssl` disetujui. Izin ini diperlukan untuk mengirim caption YouTube. Token Desktop OAuth tetap disimpan lokal dengan Windows DPAPI.
- Pastikan YouTube Data API v3 aktif pada Google Cloud project OAuth Desktop yang sudah digunakan Worker.

## Bahasa audio sumber

Pengaturan **Bahasa Utama Video** memilih judul/deskripsi default YouTube. Untuk pipeline saat ini, audio narasi tetap dibuat dalam Bahasa Indonesia, sehingga `defaultAudioLanguage` dikirim sebagai `id` walaupun bahasa utama metadata dipilih EN. Fitur ini belum menerjemahkan atau mengganti audio narasi menjadi bahasa Inggris/Spanyol dan tidak mengaktifkan auto-dubbing secara otomatis.

## Kegagalan subtitle dan percobaan ulang

Video utama dianggap berhasil segera setelah YouTube mengembalikan Video ID. Setiap trek caption dikirim secara terpisah. Kegagalan salah satu trek dicatat sebagai warning pada Worker log, Firestore upload history, dan Log Aktivitas Kantor AI 3D. Tombol **Coba Ulang Subtitle** menggunakan manifest lokal berdasarkan akun dan Run ID sehingga tidak mengunggah ulang video utama; hanya trek yang gagal yang dicoba kembali.

Bila Worker belum memiliki izin caption, sambungkan ulang channel melalui Desktop OAuth lalu coba ulang subtitle. File MP4 sementara dan file SRT disimpan dalam folder staging lokal pemilik dan dibersihkan setelah pemrosesan.
