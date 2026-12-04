# Telegram Bot Dua Arah · Kantor AI 3D

Fitur ini menambahkan webhook Telegram Netlify Functions pada:

`https://officecontent.netlify.app/.netlify/functions/telegram-webhook`

Webhook hanya memproses pesan dari satu chat yang diizinkan, memeriksa secret header Telegram, dan selalu mengembalikan HTTP 200 agar Telegram tidak mengulang update yang gagal diproses.

## 1. Atur Environment Variables di Netlify

Buka Netlify → pilih site `officecontent` → Site configuration → Environment variables. Tambahkan variabel berikut untuk konteks Production (dan Deploy Preview bila memang ingin menguji di preview).

| Environment variable | Wajib | Kegunaan |
|---|---:|---|
| `TELEGRAM_BOT_TOKEN` | Ya | Token bot dari BotFather. Dipakai webhook untuk membalas dan fitur notifikasi keluar |
| `TELEGRAM_ALLOWED_CHAT_ID` | Ya | Satu-satunya Chat ID yang boleh mengirim perintah ke bot |
| `TELEGRAM_WEBHOOK_SECRET` | Ya | Secret untuk header `X-Telegram-Bot-Api-Secret-Token` |
| `GEMINI_API_KEY` | Untuk AI | API key Gemini khusus webhook |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Opsional | Isi lengkap service-account JSON Firebase sebagai satu nilai rahasia |
| `FIREBASE_OWNER_UID` | Opsional untuk sinkronisasi | UID pemilik dari Firebase Authentication → Users |
| `TELEGRAM_CHAT_ID` | Opsional | Chat tujuan notifikasi keluar; boleh sama dengan `TELEGRAM_ALLOWED_CHAT_ID` |
| `GEMINI_TELEGRAM_MODEL` | Opsional | Model Gemini; default `gemini-3.5-flash-lite` |

Gunakan secret yang kuat untuk `TELEGRAM_WEBHOOK_SECRET`, hanya karakter huruf, angka, garis bawah, dan tanda hubung (1–256 karakter). Jangan menaruh nilai asli ke repository, source code, screenshot, atau chat publik.

Webhook sengaja fail-closed: kalau Bot Token, Allowed Chat ID, atau Webhook Secret belum diatur, request tetap dijawab HTTP 200 tetapi update tidak diproses. Untuk perintah AI, `GEMINI_API_KEY` harus tersedia. Untuk Firestore, kedua variabel `FIREBASE_SERVICE_ACCOUNT_JSON` dan `FIREBASE_OWNER_UID` harus tersedia.

### Menyiapkan Firebase Admin

1. Buka Firebase Console → Project settings → Service accounts.
2. Buat/download service-account JSON untuk project `kantor-ai-agent-creator`.
3. Tempel seluruh JSON sebagai nilai Environment Variable Netlify bernama `FIREBASE_SERVICE_ACCOUNT_JSON` dan tandai sebagai secret.
4. Buka Firebase Console → Authentication → Users, lalu salin UID akun Google pemilik Kantor AI 3D ke `FIREBASE_OWNER_UID`.
5. Jangan commit file service-account JSON ke GitHub.

Firebase Admin berjalan hanya di server Netlify. Firestore Security Rules tidak diubah untuk memberi akses publik; Admin SDK menggunakan kredensial service account. Draft Telegram dibuat di:
- `users/{uid}/telegramTasks/{taskId}`
- `users/{uid}/shortsQueue/{taskId}` dengan tahap awal `Ide`
- `users/{uid}/workHistory/{historyId}` agar catatan dan draf muncul pada riwayat dasbor.

Perintah persetujuan mengubah status Telegram task menjadi `approved`, mengubah item antrean menjadi `Dalam Produksi`, dan menambahkan entri riwayat baru. Dokumen riwayat lama tetap append-only.

### Kredensial Telegram versi lama

Versi aplikasi sebelumnya menyediakan penyimpanan Bot Token dan Chat ID di vault Firestore. Fitur dua arah yang baru tidak lagi membaca kedua nilai itu. Setelah deploy, pemuatan vault berikutnya akan menulis ulang dokumen provider rahasia tanpa field Telegram lama. Untuk memastikan tidak ada kredensial Telegram lama tertinggal, login ke aplikasi setelah deployment dan periksa bahwa status Settings hanya membaca Environment Variables Netlify. Jangan menyalin kembali token lama ke Firestore.

## 2. Daftarkan webhook Telegram

Setelah Netlify berhasil deploy, daftarkan URL webhook dengan Bot API `setWebhook`. Dari PowerShell, masukkan Bot Token dan Webhook Secret ketika diminta (jangan simpan nilainya ke file):

```powershell
$BotToken = Read-Host "Bot Token Telegram"
$WebhookSecret = Read-Host "Telegram Webhook Secret"
$Body = @{
  url = "https://officecontent.netlify.app/.netlify/functions/telegram-webhook"
  secret_token = $WebhookSecret
  allowed_updates = '["message"]'
}
Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$BotToken/setWebhook" -Body $Body
```

Jawaban Telegram seharusnya menunjukkan `ok: true`. Pastikan variable `TELEGRAM_WEBHOOK_SECRET` yang disetel di Netlify sama dengan secret yang digunakan untuk `setWebhook`. Jika secret diganti, jalankan `setWebhook` lagi dengan nilai baru.

## 3. Perintah bot yang tersedia

| Perintah | Fungsi |
|---|---|
| `/start` atau `/bantu` | Panduan perintah |
| `/status` | Status 100% AI Cloud, ketersediaan GEMINI_API_KEY, Firebase Admin, antrean Shorts dan tugas agen terbaru jika Firestore aktif |
| `/renungan [tema]` | Membuat draf Daily Faith & Inspiration, referensi Alkitab, refleksi, doa, dan judul SEO ID/EN/ES |
| `/ide [nama_channel]` | Menghasilkan 5 ide judul video untuk Daily Faith & Inspiration, Bible Stories 3D, atau Bible Facts & Mysteries |
| `/setujui [id_tugas]` | Mengubah draf Telegram menjadi `approved` dan antrean dasbor menjadi `Dalam Produksi` |

Contoh:
- `/renungan Pengharapan saat menghadapi masa sulit`
- `/ide Daily Faith & Inspiration`
- `/ide Bible Stories 3D`
- `/ide Bible Facts & Mysteries`
- `/setujui tg_xxxxx`

## 4. Sinkronisasi dasbor dan mode tanpa Firebase Admin

Saat Firebase Admin aktif, draf dan antrean ditulis ke Firestore sehingga antrean Shorts dan riwayat dasbor memperbarui diri melalui listener Firestore yang sudah ada.

Jika `FIREBASE_SERVICE_ACCOUNT_JSON` atau `FIREBASE_OWNER_UID` belum tersedia:
- `/bantu`, `/status`, `/ide`, dan `/renungan` tetap membalas Telegram;
- `/status` menandai Firebase Admin tidak aktif;
- hasil `/renungan` tetap menampilkan ID draf, tetapi diberi label belum tersinkronisasi;
- `/setujui` tidak mengubah apa pun dan menjelaskan bahwa Firestore belum aktif.

## 5. Pengamanan dan batas waktu

- Webhook memeriksa secret Telegram terlebih dahulu, lalu membandingkan `String(message.chat.id) === String(process.env.TELEGRAM_ALLOWED_CHAT_ID)`. Chat lain diabaikan dan tidak boleh menjalankan Gemini.
- Semua jalur webhook mengembalikan HTTP 200, termasuk input tidak valid, pesan dari chat yang tidak diizinkan, dan kegagalan internal.
- API Gemini menggunakan model Flash-Lite secara default dengan batas waktu request singkat agar sesuai dengan durasi synchronous Netlify Functions.
- Pesan Telegram dibatasi di bawah batas panjang pesan Bot API.
- Environment Variable Telegram/Gemini/Service Account tidak pernah dikirim ke browser.
- Tes CI memakai token dummy dan mock; uji kirim sungguhan baru dapat dilakukan setelah kamu mengisi Environment Variables Netlify dan mendaftarkan webhook.

