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

## 9. Firebase sebagai backend aplikasi

Aplikasi Kantor AI 3D sekarang menggunakan **Firebase Authentication (Google) dan Cloud Firestore** pada project baru berikut. Cloudflare Workers/Pages hanya dipakai untuk hosting frontend dan menjalankan adapter API; Cloudflare D1, R2, dan Queues tidak lagi menjadi tempat penyimpanan aplikasi.

| Pengaturan Firebase | Nilai |
|---|---|
| Project ID | `kantor-ai-3d-8ba51` |
| Auth domain | `kantor-ai-3d-8ba51.firebaseapp.com` |
| Storage bucket terdaftar di SDK | `kantor-ai-3d-8ba51.firebasestorage.app` |
| Messaging sender ID | `236544438399` |

Konfigurasi SDK browser berada di `src/firebase/client.ts`. `.firebaserc` juga menunjuk ke project baru agar perintah Firebase CLI menargetkan project yang benar. `FIREBASE_PROJECT_ID` di Wrangler Workers disetel ke project yang sama agar validasi Firebase ID Token, Provider API Key Manager, dan penyimpanan kredensial YouTube melalui Firestore REST tidak menunjuk ke project lama.

### Aktifkan layanan satu kali di Firebase Console

1. Pilih project `kantor-ai-3d-8ba51`.
2. Buka **Authentication → Sign-in method**, aktifkan provider **Google**.
3. Buka **Authentication → Settings → Authorized domains**, tambahkan domain aplikasi yang digunakan (misalnya domain `workers.dev` atau custom domain).
4. Buat **Cloud Firestore Database** dalam mode Native. Pilih lokasi database dengan cermat karena lokasi database tidak dapat diubah setelah dibuat.
5. Buka **Firestore Database → Rules**, publikasikan isi `firestore.rules` dari repository.

Alternatif publikasi rules melalui Firebase CLI dari root repository (setelah Firebase CLI terpasang dan login ke akun pemilik project):

```bash
firebase deploy --only firestore:rules
```

Periksa bahwa Firebase CLI memilih project `kantor-ai-3d-8ba51` dengan `firebase use` sebelum deploy. Jangan menghapus project Firebase lama atau datanya; project lama tetap menjadi sumber pemulihan sampai data yang diperlukan berhasil dipindahkan secara terpisah.

### Environment variable server

Untuk Netlify atau runtime server lain, pastikan `FIREBASE_PROJECT_ID=kantor-ai-3d-8ba51`. Cloudflare Worker sudah mendapat nilai ini dari `wrangler.worker.jsonc`; jangan menaruh service-account JSON atau private key ke variabel frontend/Wrangler `vars`.

Jika Windows Worker Edge-TTS memakai Firebase Admin, buat service-account JSON baru dari project ini, simpan hanya di PC, lalu perbarui `GOOGLE_APPLICATION_CREDENTIALS` dan `FIREBASE_ALLOWED_UIDS` dengan UID akun Google yang terdaftar pada project baru. Jangan menggunakan service-account lama dari project sebelumnya.

### Perilaku data dan file

Seluruh operasi dokumen aplikasi tetap memakai koleksi Firestore di bawah `users/{uid}`. Firebase Authentication memakai identitas pengguna di project baru; saat pertama kali login, Firebase dapat memberikan UID yang berbeda dari project lama. Oleh karena itu data lama tidak otomatis muncul pada project baru. Project lama tidak dihapus atau dikosongkan.

Catatan: saat ini kode aplikasi tidak memakai Firebase Storage SDK untuk mengunggah binary media. Bucket sudah dicantumkan dalam konfigurasi SDK, tetapi media yang dikelola secara lokal tetap mengikuti penyimpanan browser/PC Worker yang sudah ada. Jangan menganggap file media lama otomatis tersalin ke bucket Firebase.

### Cloudflare hanya untuk hosting

`wrangler.worker.jsonc` hanya mengikat Static Assets dan variabel project Firebase. D1, R2, serta Queue tidak lagi dikonfigurasi atau dipanggil oleh Worker aplikasi. Pada Cloudflare Dashboard → Worker `kantor-ai-3d` → Settings → Bindings, hapus binding lama `DB`, `JOBS_QUEUE`, dan `R2_BUCKET` bila masih tercantum sebagai binding yang diwarisi dari deployment terdahulu. Jangan menghapus resource Firebase.

Cloudflare Workers Builds tetap menggunakan:

- Build command: `npm run build`
- Deploy command: `npm run deploy`

Pages tetap dapat menjadi frontend/gateway melalui Service Binding `KANTOR_API` ke Worker `kantor-ai-3d`.
