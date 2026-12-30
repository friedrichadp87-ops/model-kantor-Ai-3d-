/**
 * Worker-only provider API-key vault. Browser Firebase tokens never access these docs.
 * Secrets are stored separately in floorSecrets/global and floorSecrets/floor-{1,2,3}.
 * The legacy user vault is migrated once and retained as a rollback copy.
 */
import { getServerRuntimeEnv } from './runtimeConfig.ts';

export const PROVIDER_SECRET_KEYS = [
  'GEMINI_API_KEY', 'GEMINI_API_KEY_DAILY_FAITH', 'GEMINI_API_KEY_STORIES_3D',
  'GEMINI_API_KEY_FACTS_MYSTERIES', 'ELEVENLABS_API_KEY',
  'ELEVENLABS_API_KEY_DAILY_FAITH', 'ELEVENLABS_API_KEY_STORIES_3D',
  'ELEVENLABS_API_KEY_FACTS_MYSTERIES', 'OPENAI_API_KEY',
  'OPENAI_API_KEY_DAILY_FAITH', 'OPENAI_API_KEY_STORIES_3D',
  'OPENAI_API_KEY_FACTS_MYSTERIES',
] as const;

export type ProviderSecretKey = (typeof PROVIDER_SECRET_KEYS)[number];
export type ProviderSecretMap = Partial<Record<ProviderSecretKey, string>>;
export type ProviderSecretStatus = Record<
  ProviderSecretKey,
  { configured: boolean; source: 'app' | 'environment' | 'missing' }
>;

interface FirestoreValue {
  stringValue?: string;
  timestampValue?: string;
  mapValue?: { fields?: Record<string, FirestoreValue> };
}
interface FirestoreDocument {
  fields?: Record<string, FirestoreValue>;
}
interface ServiceAccount {
  project_id?: string;
  client_email?: string;
  private_key?: string;
}

const FLOOR_DOCUMENT_KEYS: Record<string, readonly ProviderSecretKey[]> = {
  global: ['GEMINI_API_KEY', 'ELEVENLABS_API_KEY', 'OPENAI_API_KEY'],
  'floor-1': ['GEMINI_API_KEY_DAILY_FAITH', 'ELEVENLABS_API_KEY_DAILY_FAITH', 'OPENAI_API_KEY_DAILY_FAITH'],
  'floor-2': ['GEMINI_API_KEY_STORIES_3D', 'ELEVENLABS_API_KEY_STORIES_3D', 'OPENAI_API_KEY_STORIES_3D'],
  'floor-3': ['GEMINI_API_KEY_FACTS_MYSTERIES', 'ELEVENLABS_API_KEY_FACTS_MYSTERIES', 'OPENAI_API_KEY_FACTS_MYSTERIES'],
};
const cache = new Map<string, { expiresAt: number; secrets: ProviderSecretMap }>();
let serviceAccountCache: ServiceAccount | null = null;
let accessTokenCache: { token: string; expiresAt: number; clientEmail: string } | null = null;
let accessTokenFlight: Promise<string> | null = null;

function cleanSecretMap(input: unknown): ProviderSecretMap {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const result: ProviderSecretMap = {};
  for (const key of PROVIDER_SECRET_KEYS) {
    const value = (input as Record<string, unknown>)[key];
    if (typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (trimmed.length >= 8 && trimmed.length <= 4096) result[key] = trimmed;
  }
  return result;
}

export function validateProviderSecretInput(input: unknown): ProviderSecretMap {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Data API key harus berupa objek.');
  const result: ProviderSecretMap = {};
  for (const [key, raw] of Object.entries(input as Record<string, unknown>)) {
    if (!(PROVIDER_SECRET_KEYS as readonly string[]).includes(key)) throw new Error('Nama slot API key tidak dikenal: ' + key);
    if (typeof raw !== 'string') throw new Error('API key harus berupa teks.');
    const value = raw.trim();
    if (value.length > 4096) throw new Error('API key terlalu panjang.');
    if (value && value.length < 8) throw new Error('Nilai rahasia terlalu pendek untuk slot ' + key + '.');
    if (value) result[key as ProviderSecretKey] = value;
  }
  return result;
}

export function encodeProviderSecretMap(secrets: ProviderSecretMap): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const key of PROVIDER_SECRET_KEYS) {
    const value = secrets[key];
    if (typeof value === 'string' && value.trim()) fields[key] = { stringValue: value.trim() };
  }
  return fields;
}

export function decodeProviderSecretMap(fields: Record<string, FirestoreValue> | undefined): ProviderSecretMap {
  if (!fields) return {};
  const raw: Record<string, unknown> = {};
  for (const key of PROVIDER_SECRET_KEYS) {
    const value = fields[key]?.stringValue;
    if (typeof value === 'string') raw[key] = value;
  }
  return cleanSecretMap(raw);
}

function assertConfiguredOwner(uid: string): void {
  const ownerUid = getServerRuntimeEnv('KANTOR_OWNER_UID').trim();
  if (!ownerUid) throw new Error('Secret KANTOR_OWNER_UID belum diatur pada Cloudflare Worker.');
  if (!uid || uid !== ownerUid) throw new Error('Akses penyimpanan API key hanya tersedia untuk Owner.');
}

function getServiceAccount(): ServiceAccount {
  if (serviceAccountCache) return serviceAccountCache;
  const raw = getServerRuntimeEnv('FIREBASE_SERVICE_ACCOUNT_JSON').trim();
  if (!raw) throw new Error('Secret FIREBASE_SERVICE_ACCOUNT_JSON belum diatur pada Cloudflare Worker.');
  let parsed: ServiceAccount;
  try {
    parsed = JSON.parse(raw) as ServiceAccount;
  } catch {
    throw new Error('Secret FIREBASE_SERVICE_ACCOUNT_JSON bukan JSON Service Account yang valid.');
  }
  if (!parsed || typeof parsed.client_email !== 'string' || typeof parsed.private_key !== 'string' ||
      !parsed.private_key.includes('BEGIN PRIVATE KEY') || typeof parsed.project_id !== 'string') {
    throw new Error('Service Account harus memiliki project_id, client_email, dan private_key.');
  }
  const configuredProject = getServerRuntimeEnv('FIREBASE_PROJECT_ID').trim();
  if (configuredProject && configuredProject !== parsed.project_id) {
    throw new Error('Project ID Service Account tidak cocok dengan FIREBASE_PROJECT_ID Worker.');
  }
  serviceAccountCache = parsed;
  return parsed;
}

function base64Url(value: string | Uint8Array): string {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodePem(privateKey: string): Uint8Array {
  const base64 = privateKey.replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function createServiceAccountAssertion(account: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64Url(JSON.stringify({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = header + '.' + payload;
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8', decodePem(account.private_key as string) as BufferSource,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']
  );
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5', cryptoKey, new TextEncoder().encode(unsigned)
  );
  return unsigned + '.' + base64Url(new Uint8Array(signature));
}

async function getFirestoreAccessToken(): Promise<string> {
  const account = getServiceAccount();
  if (accessTokenCache && accessTokenCache.clientEmail === account.client_email &&
      accessTokenCache.expiresAt > Date.now() + 60_000) return accessTokenCache.token;
  if (accessTokenFlight) return accessTokenFlight;
  accessTokenFlight = (async () => {
    const assertion = await createServiceAccountAssertion(account);
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new Error('Google menolak autentikasi Service Account untuk Firestore (HTTP ' + response.status + ').');
    const result = await response.json() as { access_token?: string; expires_in?: number };
    if (typeof result.access_token !== 'string' || !result.access_token) throw new Error('Google tidak mengembalikan access token Service Account.');
    const expiresIn = Math.max(60, Math.min(Number(result.expires_in) || 3600, 3600));
    accessTokenCache = {
      token: result.access_token, clientEmail: account.client_email as string,
      expiresAt: Date.now() + expiresIn * 1000,
    };
    return result.access_token;
  })();
  try {
    return await accessTokenFlight;
  } finally {
    accessTokenFlight = null;
  }
}

function firestoreDocumentUrl(path: string): string {
  const account = getServiceAccount();
  const projectId = (getServerRuntimeEnv('FIREBASE_PROJECT_ID') || account.project_id || '').trim();
  if (!projectId) throw new Error('FIREBASE_PROJECT_ID belum dikonfigurasi.');
  return 'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(projectId) +
    '/databases/(default)/documents/' + path;
}

async function firestoreRequest(path: string, init: RequestInit): Promise<Response> {
  const accessToken = await getFirestoreAccessToken();
  return fetch(firestoreDocumentUrl(path), {
    ...init,
    headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json', ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(12_000),
  });
}

async function readDocument(path: string): Promise<FirestoreDocument | null> {
  const response = await firestoreRequest(path, { method: 'GET' });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Worker tidak dapat membaca vault Firestore (HTTP ' + response.status + '). Periksa IAM Service Account.');
  return await response.json() as FirestoreDocument;
}

async function patchDocument(path: string, fields: Record<string, FirestoreValue>): Promise<void> {
  const response = await firestoreRequest(path, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  if (!response.ok) throw new Error('Worker gagal memperbarui vault Firestore (HTTP ' + response.status + '). Periksa IAM Service Account.');
}

function secretsFromDocument(document: FirestoreDocument | null): ProviderSecretMap {
  return decodeProviderSecretMap(document?.fields?.apiKeys?.mapValue?.fields);
}

async function writeStoredSecrets(secrets: ProviderSecretMap): Promise<void> {
  const updatedAt = { timestampValue: new Date().toISOString() };
  await Promise.all(Object.entries(FLOOR_DOCUMENT_KEYS).map(([documentId, keys]) => {
    const selected: ProviderSecretMap = {};
    for (const key of keys) {
      const value = secrets[key];
      if (typeof value === 'string' && value.trim()) selected[key] = value.trim();
    }
    return patchDocument('floorSecrets/' + documentId, {
      apiKeys: { mapValue: { fields: encodeProviderSecretMap(selected) } },
      updatedAt,
    });
  }));
}

async function ensureLegacyMigration(ownerUid: string): Promise<void> {
  const marker = await readDocument('floorSecrets/_migration');
  if (marker?.fields?.version?.stringValue === '1') return;
  const legacyPath = 'users/' + encodeURIComponent(ownerUid) + '/providerSecrets/apiKeys';
  const legacySecrets = secretsFromDocument(await readDocument(legacyPath));
  if (Object.keys(legacySecrets).length > 0) await writeStoredSecrets(legacySecrets);
  await patchDocument('floorSecrets/_migration', {
    version: { stringValue: '1' },
    migratedAt: { timestampValue: new Date().toISOString() },
    migratedKeyCount: { stringValue: String(Object.keys(legacySecrets).length) },
  });
}

async function readStoredSecrets(ownerUid: string): Promise<ProviderSecretMap> {
  await ensureLegacyMigration(ownerUid);
  const documents = await Promise.all(Object.keys(FLOOR_DOCUMENT_KEYS)
    .map((documentId) => readDocument('floorSecrets/' + documentId)));
  const combined: ProviderSecretMap = {};
  for (const document of documents) Object.assign(combined, secretsFromDocument(document));
  return combined;
}

export function invalidateProviderSecretCache(uid: string): void {
  cache.delete(uid);
}

export async function loadProviderSecrets(uid: string, _firebaseIdToken: string, forceRefresh = false): Promise<ProviderSecretMap> {
  assertConfiguredOwner(uid);
  const cached = cache.get(uid);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) return { ...cached.secrets };
  const secrets = await readStoredSecrets(uid);
  cache.set(uid, { secrets: { ...secrets }, expiresAt: Date.now() + 15_000 });
  return secrets;
}

export async function saveProviderSecrets(uid: string, _firebaseIdToken: string, input: unknown): Promise<ProviderSecretMap> {
  assertConfiguredOwner(uid);
  const incoming = validateProviderSecretInput(input);
  const existing = await loadProviderSecrets(uid, '', true);
  const merged: ProviderSecretMap = { ...existing, ...incoming };
  await writeStoredSecrets(merged);
  cache.set(uid, { secrets: { ...merged }, expiresAt: Date.now() + 15_000 });
  return merged;
}

export async function deleteProviderSecret(uid: string, _firebaseIdToken: string, input: unknown): Promise<ProviderSecretMap> {
  assertConfiguredOwner(uid);
  if (typeof input !== 'string' || !(PROVIDER_SECRET_KEYS as readonly string[]).includes(input)) {
    throw new Error('Slot API key yang akan dihapus tidak valid.');
  }
  const existing = await loadProviderSecrets(uid, '', true);
  delete existing[input as ProviderSecretKey];
  await writeStoredSecrets(existing);
  cache.set(uid, { secrets: { ...existing }, expiresAt: Date.now() + 15_000 });
  return existing;
}

export function getProviderSecretStatus(
  secrets: ProviderSecretMap,
  environment: Record<string, string | undefined> = process.env
): ProviderSecretStatus {
  const result = {} as ProviderSecretStatus;
  for (const key of PROVIDER_SECRET_KEYS) {
    const appConfigured = Boolean(secrets[key]?.trim());
    const environmentConfigured = Boolean(environment[key]?.trim());
    result[key] = { configured: appConfigured || environmentConfigured, source: appConfigured ? 'app' : environmentConfigured ? 'environment' : 'missing' };
  }
  return result;
}
