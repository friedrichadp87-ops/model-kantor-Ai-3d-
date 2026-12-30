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

Repository menyertakan `wrangler.jsonc` dengan `pages_build_output_dir: ./dist` dan Service Binding bernama `KANTOR_API` yang terhubung ke Worker `kantor-ai-3d-worker`. Pages Function di `functions/api/[[path]].ts` meneruskan semua permintaan `/api/*` ke Worker tersebut.

**Urutan deployment wajib:** deploy Cloudflare Worker terlebih dahulu, kemudian deploy Cloudflare Pages. Service Binding produksi diatur melalui `wrangler.jsonc` atau Cloudflare Dashboard → Pages project → Settings → Bindings → Add → Service binding; Variable name `KANTOR_API`, Service `kantor-ai-3d-worker`. Setelah menambahkan/mengubah binding di Dashboard, deploy ulang Pages.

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
