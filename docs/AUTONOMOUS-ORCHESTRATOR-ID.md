# Autonomous 1-Command Workflow Orchestrator

Branch implementasi: `experiment/cloudflare-worker`. Konfigurasi Pages/Netlify (`wrangler.jsonc`) tidak diubah; Queue, Cron, dan handler baru hanya berada pada Worker config `wrangler.worker.jsonc`.

## 1. Alur satu perintah

Satu perintah membuat job Firestore `production_jobs/{jobId}` lalu mengirim `{ jobId, floorId, step: 1, revisionCount: 0 }` ke Cloudflare Queue `kantor-ai-agent-queue`.

Setiap job menjalankan 13 peran berurutan untuk lantainya:

1. CEO
2. Trend Researcher
3. Bible Researcher
4. Scriptwriter
5. Theological Guardian
6. Pastoral Checker
7. Storyboard Artist
8. Visual Curator
9. Video Composer
10. Voice Artist
11. Video Editor
12. SEO & Publisher
13. Community / Prayer Manager (cron setelah publikasi)

Registry resmi 39 nama dan system prompt ada di `cloudflare/employees-roster.js`. Gaya channel berbeda per lantai. Semua jawaban provider harus memenuhi envelope JSON `status`, `output`, dan `handoffNote`.

### Revisi

Jika Step 5 atau 6 mengembalikan `REVISION_NEEDED`, job mengulang dari Step 4 dengan `revisionCount` bertambah. Maksimum dua siklus; penolakan berikutnya berakhir pada `NEEDS_HUMAN_REVIEW` dan Telegram menerima ringkasannya.

### Jam istirahat

Default: Minggu 06:00–15:00 WIB (Asia/Jakarta). Atur Worker Variables bila perlu:

- `ORCHESTRATOR_PAUSE_SUNDAY=true|false`
- `ORCHESTRATOR_SUNDAY_BREAK_START=06:00`
- `ORCHESTRATOR_SUNDAY_BREAK_END=15:00`

Saat jendela istirahat aktif, pesan diantrekan ulang dengan `delaySeconds`; job tidak ditandai gagal.

## 2. Buat Cloudflare Queues

Jalankan sekali pada akun Cloudflare yang terhubung ke Workers Builds:

```bash
npx wrangler queues create kantor-ai-agent-queue
npx wrangler queues create kantor-ai-agent-dlq
```

Jika Queue sudah ada, jangan membuat nama baru: samakan nama dengan `wrangler.worker.jsonc`.

Konfigurasi Worker:

- Producer binding: `AGENT_QUEUE`
- Queue: `kantor-ai-agent-queue`
- Consumer: `max_batch_size: 1`
- Retry maksimum: 3
- Dead-letter Queue: `kantor-ai-agent-dlq`
- Cron: setiap 15 menit (`*/15 * * * *`)

Deploy Worker dari branch ini menggunakan:

```bash
npx wrangler deploy --config wrangler.worker.jsonc
```

Jangan menyalin queue binding ke `wrangler.jsonc`; file tersebut tetap dipakai untuk Cloudflare Pages dan Service Binding yang sudah ada.

## 3. Secrets dan akses Firebase

Di Cloudflare Worker → Settings → Variables and Secrets, tambahkan:

| Secret / Variable | Kegunaan |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT_JSON` | JSON service account project Firebase baru; wajib untuk Queue/cron membaca Firestore |
| `TELEGRAM_BOT_TOKEN` | Token bot untuk notifikasi dan perintah |
| `TELEGRAM_CHAT_ID` | Chat/grup Telegram yang diizinkan |
| `TELEGRAM_WEBHOOK_SECRET` | Secret header untuk memverifikasi webhook Telegram |
| `ORCHESTRATOR_OWNER_UID` | Firebase UID pemilik untuk perintah Telegram |
| `GEMINI_API_KEY` | Gemini fallback global, opsional jika tersimpan di Firestore |
| `OPENROUTER_API_KEY` | OpenRouter fallback, opsional jika tersimpan di Firestore |
| `GROQ_API_KEY` | Groq fallback, opsional jika tersimpan di Firestore |

Setiap key provider juga dapat disimpan di **API Provider Manager** dalam Firestore privat akun Google. Slot OpenRouter dan Groq sudah ditambahkan. Worker membaca dokumen `users/{uid}/providerSecrets/apiKeys` melalui service account; token Firebase pengguna tidak pernah ditempel ke pesan Queue.

Ambil service-account JSON dari project `kantor-ai-3d-8ba51`, berikan service account izin Firestore/Datastore baca-tulis (mis. peran `Cloud Datastore User` sesuai kebijakan IAM), lalu simpan sebagai secret Worker. Jangan commit JSON tersebut ke repository, jangan tempel di kode frontend, dan jangan kirim JSON service account melalui Telegram.

Cara menambahkan secret melalui Wrangler:

```bash
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON --config wrangler.worker.jsonc
npx wrangler secret put TELEGRAM_BOT_TOKEN --config wrangler.worker.jsonc
npx wrangler secret put TELEGRAM_CHAT_ID --config wrangler.worker.jsonc
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET --config wrangler.worker.jsonc
npx wrangler secret put ORCHESTRATOR_OWNER_UID --config wrangler.worker.jsonc
```

Aktifkan Google provider dan Firestore pada project Firebase baru, lalu publish file `firestore.rules` dari branch ini. Collection `production_jobs` dan `orchestrator_employee_status` hanya dapat dibaca oleh pemilik Google yang UID-nya cocok; client tidak dapat menulis keduanya. Worker service account melakukan penulisan.

## 4. Telegram webhook

Atur webhook bot ke:

`https://<alamat-worker-anda>/api/orchestrator/telegram`

Saat mengatur webhook, sertakan nilai `TELEGRAM_WEBHOOK_SECRET` sebagai properti Telegram `secret_token`. Worker hanya menerima chat yang ID-nya sama dengan `TELEGRAM_CHAT_ID` dan membuat job atas `ORCHESTRATOR_OWNER_UID`.

Contoh perintah:

```text
/produksi lantai1 Renungan tentang pengampunan dan pemulihan
/produksi lantai2 Kisah Daud menghadapi Goliat
/produksi lantai3 Fakta sejarah kota Yerikho
/produksi semua Tema pengharapan di tengah kesulitan
/status
/stop job_<jobId>
/resume job_<jobId>
```

Webhook memiliki marker `update_id` untuk mencegah update Telegram yang terkirim ulang membuat job ganda.

## 5. API dan Studio Media handoff

Semua endpoint kontrol kecuali webhook Telegram membutuhkan Firebase ID token akun Google:

- `POST /api/orchestrator/start` — body: `{"floorId":1,"topic":"..." }`; `floorId` juga menerima `2`, `3`, atau `"all"`.
- `GET /api/orchestrator/status` — daftar job milik akun.
- `POST /api/orchestrator/stop` — body: `{"jobId":"job_..."}`.
- `POST /api/orchestrator/resume` — body: `{"jobId":"job_..."}`.
- `POST /api/orchestrator/resume-after-render` — setelah MP4 siap, body: `{"jobId":"job_...","videoUrl":"https://.../video.mp4"}`.
- Setelah upload YouTube manual berhasil, panggil endpoint yang sama dengan tambahan `"publishedVideoId":"VIDEO_ID"`; status menjadi `PUBLISHED` dan cron Community Manager mulai memantau komentar.

### Adapter eksternal opsional

| Variable | Fungsi |
|---|---|
| `AUDIO_STORAGE_ENDPOINT` / `AUDIO_STORAGE_TOKEN` | Penyimpanan MP3 hasil ElevenLabs; endpoint wajib HTTPS |
| `ELEVENLABS_API_KEY` atau slot per lantai | Generate narasi audio |
| `RENDER_API_URL` / `RENDER_API_TOKEN` | Adapter render MP4; dikirim idempotency key |
| `YOUTUBE_PUBLISH_API_URL` / `YOUTUBE_PUBLISH_API_TOKEN` | Adapter upload/publikasi YouTube |
| `YOUTUBE_COMMENTS_API_URL` / `YOUTUBE_COMMENTS_API_TOKEN` | Adapter membaca komentar video |
| `YOUTUBE_ACCESS_TOKEN` | Token YouTube Data API alternatif untuk komentar; gunakan adapter refresh token untuk produksi jangka panjang |

Jika `AUDIO_STORAGE_ENDPOINT` belum diisi, Voice Artist menyimpan script TTS dan durasi dengan status `READY_FOR_STUDIO_TTS`, bukan membuat file MP3 yang tidak dapat disimpan. Jika render adapter tidak disiapkan, job berhenti pada `READY_FOR_STUDIO_RENDER` dan menunggu `resume-after-render`. Jika publisher tidak disiapkan, job berhenti pada `READY_FOR_YOUTUBE_PUBLISH` sampai publikasi YouTube dikonfirmasi.

Community / Prayer Manager hanya membuat **draf** balasan komentar di Firestore dan mengirim notifikasi Telegram. Tidak ada balasan komentar yang diposting otomatis.

## 6. Pengujian dari UI Web

Pada aplikasi Kantor AI 3D, pilih workflow lantai dan gunakan panel **Autonomous Workflow · 1 Perintah**:

1. Lantai 1 → isi topik renungan (opsional) → klik **Mulai Produksi Otomatis (1 Klik)**.
2. Lantai 2 → isi topik cerita Alkitab (opsional) → klik tombol yang sama pada panel Lantai 2.
3. Lantai 3 → isi topik fakta/sejarah Alkitab (opsional) → klik tombol yang sama pada panel Lantai 3.
4. Untuk semua channel sekaligus, Telegram menyediakan `/produksi semua [topik]`.

Panel memantau `production_jobs` secara real-time. Tekan **Stop** untuk rem darurat pada job lantai yang aktif. Status dan nama karyawan aktif, tahap 1–13, revisi, dan waktu update ditampilkan dari Firestore.

## 7. Batasan dan keamanan

- Branch ini menyiapkan source/config; Queue resource, Worker Secrets, Firebase IAM, Firestore Rules dan Telegram webhook tetap harus disiapkan pada akun layanan.
- Jangan letakkan service account JSON, bot token, API keys, render token, atau OAuth refresh token di file repository.
- Adapter render/publish harus memakai HTTPS dan mendukung idempotency key yang diterima Worker agar percobaan ulang tidak menggandakan efek eksternal.
- Draf komentar hanya disimpan untuk tinjauan manusia.
- Branch `main`, konfigurasi Netlify, dan Pages `wrangler.jsonc` tidak termasuk perubahan branch eksperimen ini.
