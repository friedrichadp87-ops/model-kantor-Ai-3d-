# Deployment Kantor AI 3D: Netlify, Cloudflare Pages, dan Cloudflare Workers

Repository ini menyediakan tiga target deployment dari satu source React/Vite:

1. **Netlify** — frontend `dist/` + Netlify Functions melalui `netlify/functions/api.ts`.
2. **Cloudflare Pages** — frontend `dist/` + Pages Function sebagai gateway melalui Service Binding ke API Worker.
3. **Cloudflare Workers** — frontend `dist/` sebagai Static Assets + Express API pada `cloudflare/worker.ts`.

Netlify dan Cloudflare Worker menjalankan Express API yang sama di `server.ts`. Cloudflare Pages sengaja hanya menjadi frontend/gateway, lalu meneruskan `/api/*` ke Worker melalui Service Binding privat. Pola ini menghindari keterbatasan Node `http.createServer()` pada Pages Functions dan mencegah duplikasi backend.

## 1. Netlify

Gunakan konfigurasi yang sudah ada di `netlify.toml`.

| Pengaturan | Nilai |
|---|---|
| Build command | `npm run build` |
| Publish directory | `dist` |
| Functions directory | `netlify/functions` |
| Node.js | 24 |

Jangan menghapus redirect `/api/*` ke Netlify Functions.

## 2. Cloudflare Pages

Di Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git:

| Pengaturan | Nilai |
|---|---|
| Framework preset | Vite |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Root directory | `/` |
| Node.js compatibility | Compatibility date dari `wrangler.jsonc` |

Repository menyertakan `wrangler.jsonc` dengan `pages_build_output_dir: ./dist` dan Service Binding bernama `KANTOR_API` yang terhubung ke Worker `kantor-ai-3d`. Pages Function di `functions/api/[[path]].ts` meneruskan semua permintaan `/api/*` ke Worker tersebut.

**Urutan deployment wajib:** deploy Cloudflare Worker terlebih dahulu, kemudian deploy Cloudflare Pages. Service Binding produksi diatur melalui `wrangler.jsonc` atau Cloudflare Dashboard → Pages project → Settings → Bindings → Add → Service binding; Variable name `KANTOR_API`, Service `kantor-ai-3d`. Setelah menambahkan/mengubah binding di Dashboard, deploy ulang Pages.

Untuk pengujian lokal, jalankan pada dua terminal:

```bash
npm ci
npm run build
npm run dev:cloudflare:worker
```

Pada terminal kedua:

```bash
npm run dev:cloudflare:pages
```

Skrip Pages dev otomatis menghubungkan binding `KANTOR_API` ke Worker lokal.

## 3. Cloudflare Workers + Static Assets

Target Workers memakai file terpisah `wrangler.worker.jsonc`; jangan mengganti konfigurasi Pages.

| Pengaturan | Nilai |
|---|---|
| Build command | `npm run build` |
| Worker entrypoint | `cloudflare/worker.ts` |
| Static assets | `dist/` |
| API route | `/api/*` |

Jalankan lokal:

```bash
npm ci
npm run build
npm run dev:cloudflare:worker
```

Deploy setelah login Wrangler:

```bash
npm run deploy:cloudflare:worker
```

Untuk deploy Pages lewat CLI setelah Worker tersedia:

```bash
npm run deploy:cloudflare:pages
```

Atau gunakan integrasi Git Cloudflare Pages dengan build output `dist`. Pastikan Service Binding `KANTOR_API` aktif di environment Production dan Preview bila keduanya dipakai.

## 4. Environment variables dan Firebase

Setiap target hosting memiliki pengaturan environment sendiri. Jangan commit API key atau token.

API key dan secret backend cukup dipasang pada Cloudflare Worker karena Pages meneruskan permintaan API melalui Service Binding. Cloudflare Pages hanya memerlukan binding `KANTOR_API`. Di Worker → Settings → Variables and Secrets, konfigurasi nilai backend berikut:

| Nama | Jenis | Keterangan |
|---|---|---|
| `APP_URL` | Variable | URL HTTPS deployment yang sedang dipakai. Wajib disesuaikan per target untuk redirect YouTube OAuth. |
| `FIREBASE_PROJECT_ID` | Variable | `kantor-ai-agent-creator` |
| `GEMINI_API_KEY` | Secret | Opsional fallback bila API key tidak dikelola melalui Firestore. |
| `OPENAI_API_KEY` | Secret | Opsional, untuk fallback/model yang dikonfigurasi. |
| `ELEVENLABS_API_KEY` | Secret | Opsional fallback TTS. |
| `TELEGRAM_BOT_TOKEN` | Secret | Hanya bila memakai integrasi Telegram server-side. |
| `TELEGRAM_WEBHOOK_SECRET` | Secret | Hanya bila mengaktifkan Telegram webhook. |

API key utama tetap dapat dikelola melalui API Key Manager / Firestore sesuai mekanisme aplikasi. Jangan menaruh secret dalam `vars` biasa atau kode frontend.

Tambahkan hostname Cloudflare Pages (`<project>.pages.dev`) ke Firebase Authentication → Authorized domains. Setel `APP_URL` pada Worker ke URL Pages yang dipakai pengguna agar redirect Google/YouTube OAuth kembali ke frontend Pages. Daftarkan Redirect URI itu di Google Cloud Console.

## 5. Catatan fitur media/FFmpeg

Cloudflare Worker menjalankan Express melalui adapter Node HTTP resmi. **Cloudflare Workers bukan mesin Windows/Linux dengan proses FFmpeg lokal**. `node:child_process` tersedia sebagai non-functional stub pada Workers; karena itu adapter Worker sengaja mengembalikan status FFmpeg tidak tersedia daripada menjalankan perintah proses yang tidak didukung. Cloudflare Pages tidak menjalankan Express; ia meneruskan API ke Worker melalui Service Binding.

- Render yang memang berjalan di browser tetap dapat digunakan pada Cloudflare.
- Fitur yang membutuhkan FFmpeg server-side untuk menggabungkan beberapa klip MP4 memerlukan native media worker terpisah (misalnya Windows Worker/host media) atau renderer browser yang mendukung alur tersebut.
- Jangan menganggap tes API health berarti proses FFmpeg, Ollama PC, atau akses perangkat lokal telah diuji.

Netlify tetap memakai adapter Netlify yang lama. Status FFmpeg di Netlify juga bergantung pada apakah binary FFmpeg benar-benar tersedia pada runtime Functions yang dipakai. Pages bergantung pada Worker API, jadi pastikan Worker dan Service Binding aktif.

## 6. Sinkronisasi dependency

Cloudflare mendeteksi `bun.lock` dan menggunakan `bun install --frozen-lockfile`. Workflow kualitas repository kini memperbarui `package-lock.json` dan `bun.lock` dari `package.json` secara berurutan sebelum menjalankan test, type-check, dan build. Ini mencegah error seperti:

`dependencies in package.json changed since bun.lock was saved`.

## 7. Alur verifikasi

Sebelum mengubah branch utama, jalankan:

```bash
npm ci
npm test
npm run lint
npm run build
npm run validate:cloudflare:worker
```

Kemudian verifikasi `GET /api/health` pada URL Netlify, Pages, dan Workers. Tes ini memeriksa adapter/API dasar; OAuth Google, provider AI, Firestore Rules, TTS, serta rendering media native perlu diuji terpisah dengan konfigurasi deployment masing-masing.

## 8. Perintah deploy Cloudflare Workers Builds

Cloudflare Workers Builds dan Cloudflare Pages adalah dua jalur deployment yang berbeda. Log yang menampilkan `Executing user build command` dan `Executing user deploy command` berasal dari Workers Builds. Pengaturan build/deploy command tersimpan di Cloudflare Dashboard (Settings → Build), bukan di `wrangler.jsonc`.

Untuk project **Cloudflare Worker** (misalnya target `kantor-ai-3d`), isi pengaturan Workers Builds seperti ini:

| Pengaturan Workers Builds | Nilai yang benar |
|---|---|
| Production branch | `main` |
| Root directory | `/` |
| Build command | `npm run build` |
| Deploy command | `npm run deploy` |
| Preview command (bila Preview aktif) | `npx wrangler preview --config wrangler.worker.jsonc` |

`npm run deploy` menjalankan `scripts/deploy-cloudflare-worker.mjs`, lalu menjalankan `wrangler deploy --config wrangler.worker.jsonc`. Pada deploy Workers Builds dari branch `main`, script juga menerapkan migration D1 remote yang belum diterapkan sebelum deploy Worker. Ini penting karena konfigurasi root `wrangler.jsonc` sengaja disediakan untuk **Cloudflare Pages** dan tidak memiliki entrypoint Worker. Jangan gunakan `npx wrangler deploy` tanpa `--config` pada project Worker ini.

Untuk project **Cloudflare Pages**, jangan sambungkan Pages sebagai Workers Builds Worker. Gunakan pengaturan Cloudflare Pages → Builds & deployments dengan build command `npm run build` dan output directory `dist`. Jika Pages memang dideploy melalui Wrangler/Direct Upload, perintahnya adalah `npm run deploy:cloudflare:pages` (setara dengan `wrangler pages deploy dist`).

Ringkasnya:

- **Workers Builds → Worker:** `npm run build` lalu `npm run deploy`.
- **Pages → Pages:** build `npm run build`, output `dist`; bila memakai Direct Upload, gunakan `npm run deploy:cloudflare:pages`.

Jika log masih menunjukkan `npx wrangler deploy`, ubah field **Deploy command** di Cloudflare Dashboard menjadi `npm run deploy`, simpan, lalu retry build. Perubahan command Dashboard ini tidak dapat dilakukan melalui commit GitHub.

Workflow `Kantor AI 3D Cloudflare Runtime Checks` juga memvalidasi bahwa skrip Worker menunjuk ke `wrangler.worker.jsonc` dan skrip Pages memakai `wrangler pages deploy`, sehingga kedua target tidak tertukar lagi.

## 9. Cloudflare Storage Foundation (D1 & Queues; tanpa R2)

Cloudflare Worker memakai binding yang sudah disiapkan untuk resource akun:

| Binding | Resource |
|---|---|
| `DB` | D1 `kantor-ai-3d-prod` |
| `JOBS_QUEUE` | Queue `kantor-ai-3d-jobs` |
| Dead Letter Queue | `kantor-ai-3d-jobs-dlq` |

Skema D1 berada di `migrations/0001_cloud_storage.sql`. Jalankan migrasi lokal untuk uji, atau migrasi remote satu kali setelah memastikan nama/ID resource sesuai akun:

```bash
npm ci
npm run db:migrate:local
npm run verify:cloudflare:storage
```

Untuk menerapkan skema ke D1 produksi (hanya setelah meninjau migration SQL):

```bash
npm run db:migrate:remote
```

Perintah remote mengubah skema D1 yang ditunjuk oleh ID database di `wrangler.worker.jsonc`. Pada deploy produksi melalui Workers Builds, script `npm run deploy` menerapkan migration yang belum diterapkan secara otomatis sebelum Worker diunggah.

### API Storage yang disiapkan

Semua rute selain health check memerlukan Firebase ID Token yang valid dan sesi Google Sign-In. UID token dipakai sebagai partition key sehingga satu akun tidak dapat membaca atau mengubah data akun lain.

- `GET /api/cloud-storage/v1/documents/{collection}`
- `GET|PUT|DELETE /api/cloud-storage/v1/documents/{collection}/{documentId}`
- `POST /api/cloud-storage/v1/migrations`
- `POST /api/cloud-storage/v1/migrations/{runId}/batch`
- `GET /api/cloud-storage/v1/migrations/{runId}`
- `POST /api/cloud-storage/v1/migrations/{runId}/complete`
- `POST /api/cloud-storage/v1/assets`, `GET|DELETE /api/cloud-storage/v1/assets/{assetId}` (saat ini mengembalikan HTTP 503 karena R2 tidak dikonfigurasi)
- `POST /api/cloud-storage/v1/jobs`
- `POST /api/cloud-storage/v1/pc/jobs/next`
- `POST /api/cloud-storage/v1/pc/jobs/{jobId}/complete` atau `/fail`
- `POST|GET /api/cloud-storage/v1/pc/status`

R2 tidak diikat dalam `wrangler.worker.jsonc` karena akun ini belum dapat membuat bucket. Pastikan juga binding R2 lama bernama `R2_BUCKET` di Worker Cloudflare → Settings → Bindings sudah dihapus; binding lama yang tersimpan di Dashboard masih dapat muncul sebagai `(inherited)` ketika deploy. Karena itu endpoint aset sengaja mengembalikan HTTP 503 dengan pesan yang jelas; route ini tidak akan membuat deploy Worker gagal. Tabel metadata `cloud_assets` tetap disiapkan untuk tahap berikutnya, tetapi file media tidak diunggah ke D1. Jangan menganggap migrasi dokumen sebagai migrasi file.

### Data yang sengaja belum dipindahkan

Ini adalah tahap fondasi, bukan pemutusan Firestore. Client React dan dashboard AI Content Factory masih memakai Firestore untuk sebagian jalur baca/tulis. Collection rahasia `providerSecrets` dan kredensial OAuth YouTube juga dikecualikan dari API migrasi umum sampai enkripsi sisi aplikasi dan migrasi rahasia khusus selesai. Jangan hapus, kosongkan, atau menonaktifkan Firestore Rules/data lama.

Setelah binding dan D1 schema siap, tahap berikutnya adalah memvalidasi migrasi dokumen non-rahasia dan mengalihkan jalur baca/tulis satu per satu. Migrasi file menunggu pilihan layanan object storage yang dapat digunakan pada akun ini. Login Google Firebase dan SQLite Windows Worker tetap digunakan. Endpoint pengambilan pekerjaan PC sudah disediakan, tetapi Windows Worker belum otomatis mem-poll endpoint cloud pada tahap ini. Integrasi poller dan sinkronisasi dua arah harus diselesaikan dan diuji terpisah; pekerjaan lokal yang sedang berjalan tetap tersimpan di SQLite untuk mode offline.

### Catatan kuota dan billing

Worker ini tidak lagi mengikat R2, jadi tidak memerlukan bucket atau aktivasi billing R2 untuk deploy. Penyimpanan file Cloudflare dinonaktifkan sementara; data dokumen D1 dan antrean Queue tetap berjalan. D1 dan Queue tetap tunduk pada kuota paket akun.

### Panel migrasi dari aplikasi

Setelah Worker Cloudflare aktif dan D1 migration diterapkan, buka **Pengaturan → Cloudflare Storage** saat login dengan Google. Panel memeriksa endpoint storage, lalu menyediakan aksi **Mulai Salin Data Non-Rahasia**. Aksi ini menyalin dokumen Firestore per UID ke D1; tidak melakukan cutover, tidak menghapus Firestore, dan tidak menyalin API Key Vault atau kredensial OAuth YouTube. Jika migrasi terputus, sesi D1 ditandai failed agar dapat dibedakan dari migrasi selesai.

**Jangan menjalankan aksi migrasi sebelum endpoint `/api/cloud-storage/v1/health` menampilkan database `ready`.** Salinan harus dibandingkan dengan jumlah dokumen sumber sebelum jalur baca/tulis aplikasi dialihkan.

### D1 migration otomatis saat deploy Worker

Perintah `npm run deploy` memakai `scripts/deploy-cloudflare-worker.mjs`. Pada Workers Builds, migrasi remote D1 dijalankan hanya ketika `WORKERS_CI=1` dan `WORKERS_CI_BRANCH=main`; branch Preview melewati migrasi remote agar tidak mengubah schema database produksi. Jika nama branch tidak tersedia di lingkungan Workers Builds, deploy berhenti (fail closed). Di luar Workers Builds, migrasi remote hanya dijalankan ketika `APPLY_REMOTE_D1_MIGRATIONS=true` ditetapkan secara eksplisit. Setelah itu script menjalankan `wrangler deploy`. Perintah migration memakai binding `DB`, bukan nama database literal, dan Wrangler hanya menerapkan migration yang belum tercatat. Referensi: <https://developers.cloudflare.com/workers/ci-cd/builds/> dan <https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/>.

Di Cloudflare Workers Builds, pertahankan:

- Build command: `npm run build`
- Deploy command: `npm run deploy`

Jadi schema D1 tahap ini diterapkan otomatis pada deploy Worker produksi dari branch `main`. Preview tidak menerapkan perubahan ke D1 produksi. Perintah `npm run db:migrate:local` hanya untuk uji lokal.
