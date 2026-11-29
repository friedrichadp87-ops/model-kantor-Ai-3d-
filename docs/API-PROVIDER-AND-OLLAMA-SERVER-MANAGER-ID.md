# API Provider Manager & AI Server Manager

Dokumen ini menjelaskan dua menu baru di Pengaturan Kantor AI 3D:
- API Key Manager untuk Gemini dan ElevenLabs.
- AI Server Manager untuk memantau serta mengendalikan Ollama pada beberapa PC, mini PC, laptop, atau server lokal.

## 1. Menyiapkan penyimpanan API key terenkripsi

API key tidak disimpan di localStorage, tidak dimasukkan ke kode browser, dan tidak ditampilkan kembali setelah disimpan. Server mengenkripsi nilainya dengan AES-256-GCM sebelum menyimpan ciphertext pada field encryptedPayload dalam dokumen Firestore khusus: users/{uid}/providerSecrets/apiKeys. Dokumen rahasia ini terpisah dari pengaturan workspace biasa.

Dokumen pengaturan workspace dan template channel tidak disentuh saat API key disimpan. Firestore Rules menyediakan izin khusus hanya untuk pemilik akun pada dokumen vault ini.

### Langkah satu kali di Netlify

1. Buat kunci enkripsi acak 32 byte di komputer Windows. Buka Command Prompt dan jalankan:

   py -c "import secrets,base64; print(base64.b64encode(secrets.token_bytes(32)).decode())"

2. Salin hasilnya. Ini bukan API key Gemini atau ElevenLabs, melainkan kunci rahasia server untuk mengenkripsi API key.
3. Buka Netlify → Site configuration → Environment variables.
4. Tambahkan variabel PROVIDER_SECRETS_ENCRYPTION_KEY dan isi dengan hasil Base64 tadi.
5. Pastikan variabel Firebase yang sudah digunakan aplikasi tetap tersedia, terutama FIREBASE_PROJECT_ID dan FIREBASE_ALLOWED_UIDS.
6. Buka Firebase Console → Firestore Database → Rules, terapkan isi file firestore.rules dari cabang ini, lalu klik Publish. Aturan baru mengizinkan field Edge-TTS, daftar perangkat Ollama, dan vault API key khusus pemilik.
7. Trigger deploy Netlify agar fungsi server membaca variabel baru.

Jangan mengunggah nilai PROVIDER_SECRETS_ENCRYPTION_KEY ke GitHub, chat, atau kode browser. Simpan salinannya di tempat aman. Jika kunci ini hilang atau diganti setelah API key disimpan, server tidak dapat mendekripsi API key lama. Rotasi kunci memerlukan migrasi rahasia terlebih dahulu.

### Memasukkan API key

1. Login dengan akun Firebase pemilik yang diizinkan.
2. Buka Pengaturan → API Key Manager.
3. Tempel Gemini API key pada slot global atau slot khusus lantai.
4. Tempel ElevenLabs API key pada slot global atau slot khusus lantai bila akan digunakan.
5. Tekan Simpan API Key.

Urutan pemakaian: kunci khusus lantai diprioritaskan untuk channel tersebut; jika tidak tersedia, server memakai kunci global. Environment Variables lama tetap menjadi fallback. API key yang disimpan melalui menu diprioritaskan dibanding Environment Variables untuk slot yang sama.

API key tidak dikirim kembali ke browser. API Key Manager pada implementasi ini mendukung Gemini dan ElevenLabs yang sudah terintegrasi dalam backend. Edge-TTS tidak membutuhkan API key. Claude, Groq, dan OpenRouter belum diintegrasikan sebagai provider backend aktif pada cabang ini.

## 2. Menyiapkan PC / mini PC / laptop Ollama

Setiap perangkat yang ingin dipantau atau dikendalikan perlu menjalankan Kantor AI Device Agent. Agent memakai file Worker yang sama dengan integrasi Edge-TTS agar tidak perlu menjalankan dua service pada port yang sama.

Pada setiap perangkat Windows:
1. Instal Ollama dan unduh model yang ingin digunakan.
2. Instal Python 3.10 atau lebih baru.
3. Salin worker_edge_tts.py ke folder Worker pada perangkat tersebut.
4. Instal dependensi melalui Command Prompt:

   py -m pip install --upgrade pip
   py -m pip install edge-tts fastapi uvicorn firebase-admin

5. Siapkan Firebase service-account JSON untuk project kantor-ai-agent-creator. Simpan file ini hanya di komputer tersebut, jangan di GitHub.
6. Atur variabel lingkungan Windows berikut untuk Worker:
   - FIREBASE_PROJECT_ID=kantor-ai-agent-creator
   - FIREBASE_ALLOWED_UIDS=UID_FIREBASE_AKUN_PEMILIK
   - GOOGLE_APPLICATION_CREDENTIALS=C:\\path\\aman\\firebase-service-account.json
7. Jalankan Worker dengan perintah py worker_edge_tts.py.

Worker secara default berjalan di 127.0.0.1:8765. Jika Edge-TTS Worker sudah berjalan di PC produksi, perbarui file Worker lama dengan versi cabang ini lalu restart Worker tersebut. Jangan jalankan dua Worker pada port yang sama.

### Menghubungkan perangkat dari dashboard

- Untuk komputer yang sama dengan browser, gunakan http://127.0.0.1:8765.
- Untuk perangkat berbeda yang dikendalikan dari internet, gunakan URL HTTPS Tailscale Funnel yang mengarah ke port Worker perangkat, misalnya https://nama-perangkat.nama-tailnet.ts.net.
- Jangan membuka port Ollama 11434 langsung ke internet.

Di dashboard:
1. Pastikan Firestore Rules dari cabang ini sudah dipublikasikan.
2. Buka Pengaturan → AI Server Manager.
3. Masukkan nama perangkat dan URL Worker.
4. Tekan Tambah perangkat.
5. Tunggu status Worker dan Ollama diperiksa.
6. Pilih perangkat pada bagian Perangkat Ollama untuk pekerjaan agen.
7. Tekan Simpan Pengaturan Provider.
8. Gunakan tombol Aktifkan, Matikan, atau Restart pada kartu perangkat.

Dashboard memeriksa perangkat setiap 20 detik. Maksimal 12 perangkat dapat didaftarkan pada workspace.

### Fungsi yang tersedia

- Status Worker: perangkat dapat dijangkau atau tidak.
- Status Ollama: API lokal di perangkat merespons atau tidak.
- Daftar model yang sudah terpasang.
- Aktifkan, matikan, atau restart proses Ollama.
- Pilih perangkat aktif untuk tugas agen AI.
- Chat agen diteruskan oleh Worker yang dipilih ke Ollama localhost pada perangkat tersebut.

Perintah Matikan hanya menghentikan proses Ollama, bukan mematikan atau me-restart komputer. Jika komputer mati atau tidur, Worker tidak dapat dihubungi. Wake-on-LAN belum termasuk dalam perubahan ini.

## 3. Keamanan

- Semua endpoint Device Agent memverifikasi Firebase ID Token dan membatasi UID menggunakan FIREBASE_ALLOWED_UIDS.
- CORS Worker hanya menerima origin yang diizinkan. Tambahkan origin dashboard lain melalui KANTOR_AI_ALLOWED_ORIGINS bila diperlukan.
- Worker remote harus memakai HTTPS. URL HTTP hanya diterima untuk localhost.
- Worker hanya meneruskan chat ke Ollama localhost pada perangkat, bukan ke alamat jaringan yang dikirim browser.
- Simpan Firebase service-account JSON dan encryption key di luar repository.
- Jangan mengirim kredensial Firebase atau API key melalui issue atau pull request.

## 4. Catatan pengujian

GitHub CI perlu menjalankan pemeriksaan TypeScript, unit test, dan production build. Uji aktual Ollama memerlukan Worker aktif pada perangkat, service-account Firebase yang benar, dan model lokal yang sudah diunduh. Worker belum dapat dinyatakan live-tested sampai langkah tersebut dilakukan pada komputer Anda.