# Kalender Publikasi Mingguan 3 Lantai

## Struktur jadwal

Kalender mingguan memakai 21 dokumen slot independen: tujuh hari dikalikan tiga lantai.

| Lantai | Channel | Default WIB | Prioritas |
|---|---|---:|---|
| L1 | Daily Faith / Renungan Harian | 05:00 setiap hari | Prioritas harian |
| L2 | Bible Stories 3D | 17:00 setiap hari | Reguler |
| L3 | Bible Facts & Mysteries | 20:00 setiap hari | Reguler |

Slot baru dibuat aktif secara default. Setiap slot memiliki jam, status aktif, mode antrean, dan pilihan konten sendiri.

## Penyimpanan Firestore

Dokumen kalender disimpan pada:

\`users/{uid}/schedules/weekly-{hari}-{channelId}\`

Contoh:

\`users/{uid}/schedules/weekly-senin-daily-faith-inspiration\`

Data menggunakan field yang telah diterima oleh validasi \`validSchedule()\` pada \`firestore.rules\`:

- \`contentId\`: ID antrean manual atau sentinel \`__AUTO_NEXT__\`.
- \`channelId\`: ID salah satu dari tiga channel yang sudah didaftarkan.
- \`scheduledAt\`: timestamp kejadian mingguan berikutnya dalam UTC, dikonversi dari jam Asia/Jakarta.
- \`timezone\`: selalu \`Asia/Jakarta\`.
- \`status\`: \`scheduled\` ketika aktif, \`paused\` ketika nonaktif.
- \`createdAt\` dan \`updatedAt\`: timestamp Firestore.

ID dokumen yang diawali \`weekly-\` adalah milik kalender berulang. Dokumen jadwal satu kali yang lama tidak dihapus, tidak diubah, dan tidak diinterpretasikan sebagai slot mingguan.

## Migrasi

Saat aplikasi dimuat, data localStorage lama (jika ditemukan) diubah ke 21 slot. Jika akun sudah login, aplikasi berlangganan koleksi schedules milik akun tersebut:
- Jika belum ada slot mingguan, kalender lokal/default dimigrasikan dan ditulis sebagai 21 dokumen.
- Jika sudah ada sebagian slot, dokumen yang valid digabungkan dengan data lokal dan slot yang belum ada dilengkapi.
- Jika ada dokumen jadwal satu kali, dokumen itu tetap diabaikan oleh parser kalender mingguan.
- Kegagalan parsing localStorage tidak menghentikan aplikasi; aplikasi kembali ke default 21 slot.

Aturan Firestore tidak perlu dilonggarkan atau diganti untuk format dokumen di atas. Browser hanya menulis data jadwal milik UID yang sedang login melalui Firebase SDK yang sudah ada. Data API key dan kredensial provider tidak disertakan dalam dokumen jadwal.

## Istirahat Minggu

Jam 06:00 sampai sebelum 15:00 WIB pada hari Minggu ditandai sebagai konflik. UI memberi peringatan dan menyediakan pilihan 05:00 atau 15:00. Slot tidak dinonaktifkan atau dibatalkan diam-diam.

## Batas eksekusi upload saat ini

Refactor ini membuat kalender multi-slot dapat diedit dan disimpan lintas perangkat. **Kalender belum menjadi mesin upload background.** Pada branch sebelum refactor, Cloudflare Worker utama hanya menangani \`fetch()\` dan tidak memiliki Cron Trigger; Windows Production Worker lama menjalankan scheduler lokal terpisah dengan \`dailyHour\`, bukan membaca dokumen kalender mingguan ini.

Selain itu, hasil video pipeline React saat ini berada pada data URL/state browser dan belum menjadi aset final durable yang dapat diambil oleh Cron Worker tanpa sesi browser. Karena itu perubahan kalender ini tidak boleh dianggap sudah mengaktifkan upload YouTube otomatis pada jam yang ditampilkan.

Agar upload otomatis benar-benar berjalan, tahap integrasi terpisah masih diperlukan:
1. Worker terjadwal harus membaca dokumen \`weekly-*\` secara server-side menggunakan Service Account yang sudah dikonfigurasi pada Worker.
2. Scheduler harus mengklaim slot secara idempoten agar satu slot tidak diproses dua kali, menghormati status \`paused\`, dan menolak/menunda slot Minggu 06:00–15:00.
3. Pipeline harus menyediakan file video final yang tahan restart (misalnya penyimpanan objek) dan kontrak tugas yang bisa diambil Worker uploader.
4. Worker uploader harus menggunakan koneksi YouTube yang sudah ada tanpa pernah mengirim refresh token atau API key ke browser.

Jangan mengaktifkan upload publik hanya karena suatu slot aktif. Konten tetap harus tersedia, memenuhi gerbang Guardian/QC, dan memiliki otorisasi channel yang sah.
