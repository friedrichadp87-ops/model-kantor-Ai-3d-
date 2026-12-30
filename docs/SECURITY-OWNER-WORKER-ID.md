# Keamanan Owner Tunggal dan Vault API Key Worker

## Model akses

- Hanya satu Firebase Authentication UID yang ditetapkan sebagai Owner melalui secret Worker KANTOR_OWNER_UID.
- Semua endpoint API terautentikasi menolak akun selain UID Owner dan mewajibkan provider Google.
- Firestore Rules mewajibkan custom claim Firebase kantorOwner: true untuk akses data aplikasi.
- API Key disimpan dalam dokumen floorSecrets/global, floorSecrets/floor-1, floorSecrets/floor-2, dan floorSecrets/floor-3.
- Browser Firebase SDK tidak memiliki izin baca/tulis ke floorSecrets/** maupun dokumen legacy users/{uid}/providerSecrets/apiKeys.
- Cloudflare Worker mengakses Firestore REST menggunakan Service Account OAuth access token. Nilai key tidak dikirim kembali ke browser.

## Konfigurasi wajib sebelum Worker baru diaktifkan

Di Cloudflare Dashboard, buka Workers & Pages → kantor-ai-3d → Settings → Variables and Secrets. Tambahkan dua nilai berikut sebagai Secret, bukan plaintext variable:

1. KANTOR_OWNER_UID: UID akun Google pemilik dari Firebase Console → Authentication → Users.
2. FIREBASE_SERVICE_ACCOUNT_JSON: seluruh isi JSON Service Account dari project kantor-ai-3d-8ba51.

Pastikan Service Account berasal dari project yang sama dan memiliki IAM role Cloud Datastore User (roles/datastore.user) agar dapat membaca dan menulis dokumen Firestore. Jangan commit JSON Service Account atau API key apa pun ke GitHub. Untuk skrip bootstrap custom claim, akun Service Account juga harus memiliki izin Firebase Authentication Admin (misalnya role Firebase Authentication Admin / roles/firebaseauth.admin).

## Aktivasi custom claim Owner

Custom claim hanya dapat diberikan dari lingkungan tepercaya menggunakan Firebase Admin SDK. Jalankan skrip berikut dari lingkungan Node.js tepercaya setelah mengisi tiga environment variable berikut:

- FIREBASE_PROJECT_ID=kantor-ai-3d-8ba51
- KANTOR_OWNER_UID=<UID akun Owner>
- FIREBASE_SERVICE_ACCOUNT_JSON=<isi JSON Service Account>

Lalu jalankan npm run security:bootstrap-owner.

Skrip memverifikasi bahwa UID memiliki provider google.com sebelum memberi custom claim kantorOwner: true. Jangan pernah menerima UID atau klaim Owner dari input browser. Setelah berhasil, keluar dari aplikasi lalu masuk kembali agar token baru memuat custom claim.

## Firestore Rules dan deployment

File firestore.rules di repository adalah sumber aturan, tetapi commit GitHub tidak otomatis mem-publish Firestore Rules kecuali pipeline deploy Firebase sudah dikonfigurasi. Setelah Owner claim disiapkan, publikasikan isi firestore.rules melalui Firebase Console → Firestore Database → Rules → Publish.

Worker juga harus menerima kedua secret Cloudflare di atas sebelum versi kode ini digunakan di produksi. Setelah secret disimpan, deploy/redeploy Worker. Deploy Worker dan publish Firestore Rules merupakan dua operasi terpisah.

## Migrasi API Key

Pada pemakaian pertama setelah Service Account aktif, Worker:

1. Membaca dokumen lama users/{OWNER_UID}/providerSecrets/apiKeys melalui Service Account.
2. Memindahkan slot global ke floorSecrets/global dan slot khusus lantai ke dokumen floorSecrets/floor-1, floorSecrets/floor-2, atau floorSecrets/floor-3.
3. Menulis marker migrasi floorSecrets/_migration setelah seluruh penulisan berhasil.
4. Mempertahankan dokumen lama sebagai salinan rollback. Dokumen lama tidak dihapus otomatis.

Jika migrasi terhenti sebelum marker dibuat, proses dapat diulang dan menulis ulang data yang sama. Jangan hapus dokumen lama sebelum status API Key Manager sudah diverifikasi.

## Pemeriksaan keamanan

- Anonim: Firestore dan endpoint API privat harus ditolak.
- Google UID biasa: Firestore Rules dan endpoint API harus ditolak.
- Owner Google dengan claim kantorOwner: dapat mengakses data aplikasi sesuai Rules.
- Endpoint Provider Secrets: hanya Owner melalui Cloudflare Worker.
- Browser SDK: getDoc/setDoc ke floorSecrets/* dan legacy providerSecrets/apiKeys harus menghasilkan permission-denied.
- Nilai API Key tidak boleh muncul dalam response status, log, URL, atau bundle frontend.
