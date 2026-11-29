# API Provider Manager & AI Server Manager

Panduan ini memakai satu tempat sederhana untuk mengelola API Key yang benar-benar sudah terhubung ke backend Kantor AI 3D.

## 1. Masukkan API Key langsung dari aplikasi

API Key Gemini dan ElevenLabs tidak perlu lagi dimasukkan ke Netlify Environment Variables, AI Studio Secrets, atau file kode.

Langkahnya:
1. Masuk ke Kantor AI 3D menggunakan akun Google yang sama dengan akun Firebase aplikasi.
2. Buka **Pengaturan → API Key Manager**.
3. Tempel Gemini API Key utama pada bagian **Gemini API**.
4. Bila ingin memisahkan kuota per lantai, isi juga kolom khusus Lantai 1, 2, atau 3. Kolom khusus lantai boleh dikosongkan.
5. Tempel ElevenLabs API Key pada bagian **ElevenLabs API** bila ingin memakai ElevenLabs untuk suara.
6. Tekan **Simpan Semua API Key**. Status setiap kolom berubah menjadi **Tersimpan di akun**.

Tidak perlu membuat `PROVIDER_SECRETS_ENCRYPTION_KEY` atau `FIREBASE_ALLOWED_UIDS` di Netlify untuk API Kantor AI 3D.

### Cara aplikasi memilih key

Untuk masing-masing lantai:
1. Aplikasi memakai API Key khusus lantai jika tersedia.
2. Bila slot khusus kosong, aplikasi memakai API Key utama/global.
3. Jika kedua slot kosong, tugas akan berhenti dengan pesan bahwa API Key perlu dimasukkan melalui API Key Manager.

Key disimpan pada dokumen akun:
`users/{uid}/providerSecrets/apiKeys`

Atribut `apiKeys` berisi slot Gemini dan ElevenLabs; `updatedAt` menyimpan waktu perubahan. Firebase Authentication ID Token digunakan server untuk mengakses dokumen UID yang sedang login. Firestore Rules membatasi dokumen tersebut hanya untuk pemilik akun Google yang sama. Nilai key tidak dikirim kembali oleh endpoint status maupun ditampilkan ulang setelah penyimpanan.

**Catatan keamanan:** nilai API Key tersimpan sebagai field privat Firestore yang dibatasi oleh Firestore Security Rules dan dilindungi enkripsi at-rest bawaan layanan Firestore. Ini bukan enkripsi AES-256-GCM khusus aplikasi seperti sistem lama. Orang yang memiliki akses administrator ke project Firebase tetap dapat mengelola data project tersebut; lindungi akun Google/Firebase Console Anda.

### Satu kali pembaruan Firestore Rules

Agar Firestore menerima format API Key Manager yang baru, publikasikan aturan terbaru dari file `firestore.rules` di repository:
1. Buka Firebase Console → proyek `kantor-ai-agent-creator`.
2. Buka **Firestore Database → Rules**.
3. Buka file `firestore.rules` dari branch utama repository GitHub.
4. Salin seluruh isinya ke editor Rules Firebase, lalu klik **Publish**.

Langkah ini hanya untuk memperbarui aturan akses Firestore; bukan menambahkan Environment Variable dan bukan mengubah data workspace. Aturan tetap membatasi setiap akun ke dokumen `users/{uid} miliknya sendiri.

### Provider yang didukung saat ini

- **Gemini:** dipakai oleh agen, riset, perencanaan, dan pekerjaan konten.
- **ElevenLabs:** dipakai untuk suara/TTS jika dipilih.
- **Edge-TTS:** tidak membutuhkan API Key.
- **Ollama lokal:** tidak membutuhkan API Key Gemini/ElevenLabs; memerlukan Ollama berjalan di komputer.
- **YouTube OAuth:** koneksi akun YouTube merupakan proses OAuth terpisah, bukan API Key Gemini/ElevenLabs.

Groq, OpenRouter, Claude, dan provider lain belum menjadi backend aktif dalam versi ini. Menempel key mereka saja tidak akan membuat agen otomatis memakainya; integrasi providernya perlu dibuat terlebih dahulu.

### Kompatibilitas dokumen lama

Versi sebelumnya memakai field `encryptedPayload` dan membutuhkan `PROVIDER_SECRETS_ENCRYPTION_KEY`. Versi baru membaca format akun `apiKeys` secara langsung. Jika pernah menyimpan key memakai format lama tetapi kunci enkripsinya tidak tersedia, masukkan kembali key melalui API Key Manager baru lalu simpan; penyimpanan baru akan memakai format akun yang lebih sederhana.

## 2. Menyiapkan PC / mini PC / laptop Ollama

Setiap perangkat yang ingin dipantau atau dikendalikan perlu menjalankan Kantor AI Device Agent. Agent memakai file Worker yang sama dengan integrasi Edge-TTS agar tidak perlu menjalankan dua service pada port yang sama.

Pada setiap perangkat Windows:
1. Instal Ollama dan unduh model yang ingin digunakan.
2. Instal Python 3.10 atau lebih baru.
3. Salin `worker_edge_tts.py` ke folder Worker pada perangkat tersebut.
4. Instal dependensi melalui Command Prompt:

   ```cmd
   py -m pip install --upgrade pip
   py -m pip install edge-tts fastapi uvicorn firebase-admin
   ```

5. Siapkan Firebase service-account JSON untuk project `kantor-ai-agent-creator`. Simpan file ini hanya di komputer tersebut, jangan di GitHub.
6. Atur variabel lingkungan Windows berikut **untuk Worker lokal saja**:
   - `FIREBASE_PROJECT_ID=kantor-ai-agent-creator`
   - `FIREBASE_ALLOWED_UIDS=UID_FIREBASE_AKUN_PEMILIK`
   - `GOOGLE_APPLICATION_CREDENTIALS=C:\\path\\aman\\firebase-service-account.json`
7. Jalankan Worker dengan perintah `py worker_edge_tts.py`.

Variabel Worker di atas tidak perlu dimasukkan ke Netlify untuk API Provider Manager website. Worker lokal memakai Firebase Admin dan pengamanan terpisah.

Worker secara default berjalan di `127.0.0.1:8765`. Jika Edge-TTS Worker sudah berjalan di PC produksi, perbarui file Worker lama dengan versi terbaru lalu restart Worker tersebut. Jangan jalankan dua Worker pada port yang sama.

### Menghubungkan perangkat dari dashboard

- Untuk komputer yang sama dengan browser, gunakan `http://127.0.0.1:8765`.
- Untuk perangkat berbeda yang dikendalikan dari internet, gunakan URL HTTPS Tailscale Funnel yang mengarah ke port Worker perangkat.
- Jangan membuka port Ollama 11434 langsung ke internet.

Di dashboard:
1. Pastikan Worker aktif.
2. Buka **Pengaturan → AI Server Manager**.
3. Masukkan nama perangkat dan URL Worker.
4. Tekan **Tambah perangkat**.
5. Tunggu status Worker dan Ollama diperiksa.
6. Pilih perangkat aktif untuk pekerjaan agen.
7. Tekan **Simpan Pengaturan Provider**.

Dashboard memeriksa perangkat setiap 20 detik. Maksimal 12 perangkat dapat didaftarkan pada workspace.

## 3. Fungsi dan keamanan

- Semua endpoint `/api/*) selain probe kesehatan dan pemeriksaan versi PWA memerlukan Firebase ID Token yang tanda tangannya diverifikasi.
- Setiap permintaan provider membaca API Key dari dokumen Firestore UID yang sedang login; tidak ada fallback ke API Key global dari Environment Variables Netlify.
- Firestore Rules membatasi dokumen provider API Key ke akun Google pemilik.
- Pembatasan permintaan per UID tetap berlaku untuk mengurangi penyalahgunaan endpoint.
- Worker remote harus memakai HTTPS. URL HTTP hanya diterima untuk localhost.
- Worker hanya meneruskan chat ke Ollama localhost pada perangkat, bukan ke alamat jaringan yang dikirim browser.
- Simpan Firebase service-account JSON Worker di luar repository.

## 4. Catatan pengujian

GitHub Actions menjalankan unit test, pemeriksaan TypeScript, dan production build. Uji aktual Ollama memerlukan Worker aktif pada perangkat, service-account Firebase yang benar, dan model lokal yang sudah diunduh. Worker belum dapat dinyatakan live-tested sampai langkah tersebut dilakukan pada komputer Anda.
