# Kantor AI 3D — Mode Produksi 100% Cloud

## Arsitektur

Browser Kantor AI 3D mengirim permintaan Firebase terautentikasi ke endpoint /api/cloud-llm dan /api/cloud-tts. Jalur /api/* yang sudah ada di netlify/functions/api.ts meneruskan request ke server.ts; tidak diperlukan fungsi kedua dengan route yang tumpang tindih.

- Penulisan, rencana, SEO ID/EN/ES, dan tugas agen: Gemini sebagai provider utama; OpenAI sebagai fallback server-side.
- Narasi: ElevenLabs sebagai provider utama. Jika key/Voice ID tidak tersedia, terkena rate-limit, atau service gagal, API mencoba OpenAI Speech.
- Voice profile mengikuti channel: Antoni untuk Daily Faith (pria), Bella untuk Bible Stories (wanita), Adam untuk Bible Facts (pria). Voice ID custom di Pengaturan dapat mengganti preset.
- Daily Faith: Browser Video Renderer membuat video potret 720×1280 melalui Canvas + MediaRecorder dengan satu gambar latar, audio narasi, judul, dan teks ayat. MIME dipilih berdasarkan dukungan browser. WebM adalah fallback; MP4 hanya tersedia bila didukung browser.
- Final QC: paket ZIP dibuat di browser. Isi yang tersedia mencakup video, MP3, SRT ID/EN/ES, dan file SEO TXT untuk bahasa yang tersedia. Tidak ada video/audio binary yang diunggah ke Netlify Functions atau disimpan sebagai string besar di Firestore.
- Firebase: konfigurasi workspace dan riwayat produksi tetap disinkronkan. API Key hanya dibaca server-side melalui private Firestore atau Netlify Environment Variables.

## Mengatur API Key

### Pilihan A — menu aplikasi

Buka **Pengaturan → API Key Manager** dan masukkan GEMINI_API_KEY (serta slot khusus lantai), ELEVENLABS_API_KEY (serta slot khusus lantai), dan OPENAI_API_KEY (serta slot khusus lantai) bila fallback diinginkan.

Key tidak disimpan di source code, localStorage, atau dokumen konfigurasi workspace. Firestore Rules membatasi vault API Key ke pemilik akun.

### Pilihan B — Netlify Environment Variables

Tambahkan variabel berikut melalui Netlify Site Configuration → Environment Variables. Isi nilainya langsung di dashboard Netlify; jangan commit nilai ke GitHub.

| Variable | Tujuan |
|---|---|
| GEMINI_API_KEY | Gemini global |
| GEMINI_API_KEY_DAILY_FAITH | Gemini Lantai 1 (opsional) |
| GEMINI_API_KEY_STORIES_3D | Gemini Lantai 2 (opsional) |
| GEMINI_API_KEY_FACTS_MYSTERIES | Gemini Lantai 3 (opsional) |
| ELEVENLABS_API_KEY | ElevenLabs global |
| ELEVENLABS_API_KEY_DAILY_FAITH | ElevenLabs Lantai 1 (opsional) |
| ELEVENLABS_API_KEY_STORIES_3D | ElevenLabs Lantai 2 (opsional) |
| ELEVENLABS_API_KEY_FACTS_MYSTERIES | ElevenLabs Lantai 3 (opsional) |
| OPENAI_API_KEY | OpenAI global fallback |
| OPENAI_API_KEY_DAILY_FAITH | OpenAI Lantai 1 (opsional) |
| OPENAI_API_KEY_STORIES_3D | OpenAI Lantai 2 (opsional) |
| OPENAI_API_KEY_FACTS_MYSTERIES | OpenAI Lantai 3 (opsional) |
| OPENAI_LLM_MODEL | Model fallback teks, default gpt-4.1-mini |
| OPENAI_TTS_MODEL | Model fallback suara, default gpt-4o-mini-tts |
| ELEVENLABS_VOICE_ID | Voice ID fallback global (opsional) |

## Migrasi dan pengujian

1. Merge dan deploy branch/PR Cloud Only setelah CI lulus.
2. Deploy firestore.rules dari repo. Rules menambahkan izin owner-only untuk workHistory, masterBible/meta, masterBibleChunks, dan slot key OpenAI.
3. Isi API Key dan periksa status provider.
4. Jalankan Tes Suara Narator; hasil audio harus dapat diputar langsung di browser.
5. Buat satu produksi Daily Faith singkat; pastikan audio memakai Cloud TTS dan video memakai Browser Video Renderer.
6. Di Final QC, unduh paket ZIP dan periksa SRT ID/EN/ES serta SEO TXT masing-masing.
7. Periksa riwayat Firestore dan pastikan tidak ada log permission-denied.

## Batasan saat ini

- Fallback OpenAI untuk riset Daily Faith tidak memiliki Google Search grounding; hasil diberi tanda bahwa referensi sumber perlu diverifikasi.
- Durasi Browser Video Renderer dibatasi empat menit agar penggunaan memori/perangkat tetap ringan.
- MP4 tidak dijamin tersedia di semua browser; hasil WebM adalah fallback normal.
- Cloud TTS mengirim teks per potongan dan menggabungkan MP3 di browser, bukan melalui payload besar serverless.

## Menerapkan Firestore Rules

File aturan yang harus diterapkan adalah **`firestore.rules`** di direktori utama repository. File tersebut berisi keseluruhan aturan lama dan penambahan untuk `workHistory`, `masterBible/meta`, `masterBibleChunks`, serta slot API Key OpenAI.

### Cara paling mudah — Firebase Console

1. Buka [Firebase Console](https://console.firebase.google.com/) dan pilih project **kantor-ai-agent-creator**.
2. Buka **Firestore Database → Rules**.
3. Buka file [firestore.rules di GitHub](https://github.com/friedrichadp87-ops/model-kantor-Ai-3d-/blob/main/firestore.rules).
4. Salin seluruh isi file itu, lalu ganti seluruh isi editor Rules Firebase.
5. Klik **Publish**.

Jangan hanya menambahkan potongan aturan baru di bagian bawah. File repository sudah memuat aturan lengkap; ganti isi editor dengan versi lengkap dari file tersebut.

### Cara alternatif — Firebase CLI

Repository menyediakan `firebase.json` dan `.firebaserc` yang sudah menunjuk ke project `kantor-ai-agent-creator` dan file aturan di `firestore.rules`. Dari direktori repository, setelah Firebase CLI terpasang dan Anda login ke akun Google yang mempunyai akses project, jalankan:

```bash
firebase deploy --only firestore:rules
```

Perintah itu hanya menerbitkan Firestore Rules; tidak mengubah data Firestore dan tidak melakukan deploy aplikasi Netlify.
