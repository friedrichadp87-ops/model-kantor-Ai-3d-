import 'dotenv/config';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const projectId = (process.env.FIREBASE_PROJECT_ID || 'kantor-ai-3d-8ba51').trim();
const ownerUid = (process.env.KANTOR_OWNER_UID || '').trim();
const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '';

if (!ownerUid) {
  console.error('KANTOR_OWNER_UID wajib diisi dengan Firebase Authentication UID akun Owner.');
  process.exit(1);
}
if (!serviceAccountJson) {
  console.error('FIREBASE_SERVICE_ACCOUNT_JSON wajib berisi JSON Service Account tepercaya.');
  process.exit(1);
}

let serviceAccount;
try {
  serviceAccount = JSON.parse(serviceAccountJson);
} catch {
  console.error('FIREBASE_SERVICE_ACCOUNT_JSON bukan JSON valid.');
  process.exit(1);
}
if (serviceAccount.project_id !== projectId ||
    typeof serviceAccount.client_email !== 'string' ||
    typeof serviceAccount.private_key !== 'string') {
  console.error('Service Account tidak valid atau project_id tidak cocok dengan FIREBASE_PROJECT_ID.');
  process.exit(1);
}

const app = getApps()[0] || initializeApp({
  credential: cert(serviceAccount),
  projectId,
});
const auth = getAuth(app);
const user = await auth.getUser(ownerUid);
if (!user.providerData.some((provider) => provider.providerId === 'google.com')) {
  console.error('UID yang diberikan bukan akun yang memiliki provider Google.');
  process.exit(1);
}

await auth.setCustomUserClaims(ownerUid, {
  ...(user.customClaims || {}),
  kantorOwner: true,
});

console.log('Custom claim kantorOwner=true berhasil diberikan.');
console.log('Owner UID:', ownerUid);
console.log('Project:', projectId);
console.log('Keluar dari aplikasi lalu masuk kembali agar Firebase ID Token memuat claim baru.');
