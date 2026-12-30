/**
 * Account-scoped provider API keys.
 *
 * New values are stored in the signed-in Google user's private Firestore document.
 * Firestore encrypts stored data at rest and Security Rules restrict this document
 * to its owner. The application never returns key values to the browser after save.
 */

export const PROVIDER_SECRET_KEYS = [
  'GEMINI_API_KEY',
  'GEMINI_API_KEY_DAILY_FAITH',
  'GEMINI_API_KEY_STORIES_3D',
  'GEMINI_API_KEY_FACTS_MYSTERIES',
  'ELEVENLABS_API_KEY',
  'ELEVENLABS_API_KEY_DAILY_FAITH',
  'ELEVENLABS_API_KEY_STORIES_3D',
  'ELEVENLABS_API_KEY_FACTS_MYSTERIES',
  'OPENAI_API_KEY',
  'OPENAI_API_KEY_DAILY_FAITH',
  'OPENAI_API_KEY_STORIES_3D',
  'OPENAI_API_KEY_FACTS_MYSTERIES',
  'OPENROUTER_API_KEY',
  'GROQ_API_KEY',
] as const;

export type ProviderSecretKey = (typeof PROVIDER_SECRET_KEYS)[number];
export type ProviderSecretMap = Partial<Record<ProviderSecretKey, string>>;
export type ProviderSecretStatus = Record<
  ProviderSecretKey,
  { configured: boolean; source: 'app' | 'environment' | 'missing' }
>;

interface FirestoreValue {
  stringValue?: string;
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

interface FirestoreDocument {
  fields?: Record<string, FirestoreValue>;
}

const cache = new Map<string, { expiresAt: number; secrets: ProviderSecretMap }>();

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
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Data API key harus berupa objek.');
  }
  const result: ProviderSecretMap = {};
  for (const [key, raw] of Object.entries(input as Record<string, unknown>)) {
    if (!(PROVIDER_SECRET_KEYS as readonly string[]).includes(key)) {
      throw new Error('Nama slot API key tidak dikenal: ' + key);
    }
    if (typeof raw !== 'string') throw new Error('API key harus berupa teks.');
    const value = raw.trim();
    if (value.length > 4096) throw new Error('API key terlalu panjang.');
    if (value && value.length < 8) {
      throw new Error('Nilai rahasia terlalu pendek untuk slot ' + key + '.');
    }
    if (value) result[key as ProviderSecretKey] = value;
  }
  return result;
}

/** Firestore REST mapValue encoder. Exported for deterministic unit tests. */
export function encodeProviderSecretMap(secrets: ProviderSecretMap): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const key of PROVIDER_SECRET_KEYS) {
    const value = secrets[key];
    if (typeof value === 'string' && value.trim()) {
      fields[key] = { stringValue: value.trim() };
    }
  }
  return fields;
}

/** Firestore REST mapValue decoder. Exported for deterministic unit tests. */
export function decodeProviderSecretMap(fields: Record<string, FirestoreValue> | undefined): ProviderSecretMap {
  if (!fields) return {};
  const raw: Record<string, unknown> = {};
  for (const key of PROVIDER_SECRET_KEYS) {
    const value = fields[key]?.stringValue;
    if (typeof value === 'string') raw[key] = value;
  }
  return cleanSecretMap(raw);
}

function documentUrl(uid: string): string {
  const projectId = (process.env.FIREBASE_PROJECT_ID ?? 'kantor-ai-3d-8ba51').trim();
  return (
    'https://firestore.googleapis.com/v1/projects/' +
    encodeURIComponent(projectId) +
    '/databases/(default)/documents/users/' +
    encodeURIComponent(uid) +
    '/providerSecrets/apiKeys'
  );
}

async function firestoreRequest(uid: string, token: string, init: RequestInit): Promise<Response> {
  return fetch(documentUrl(uid), {
    ...init,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/json',
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(12_000),
  });
}

async function readStoredSecrets(uid: string, token: string): Promise<ProviderSecretMap> {
  const response = await firestoreRequest(uid, token, { method: 'GET' });
  if (response.status === 404) return {};
  if (!response.ok) {
    if (response.status === 403) {
      throw new Error(
        'Firestore menolak akses API Key. Pastikan Anda masuk memakai akun Google yang sama dengan akun Kantor AI 3D.'
      );
    }
    const detail = await response.text();
    throw new Error(
      'Firestore tidak dapat membaca API key akun ini (HTTP ' +
        response.status +
        '): ' +
        detail.slice(0, 180)
    );
  }
  const raw = (await response.json()) as FirestoreDocument;
  const fields = raw.fields ?? {};
  const apiKeys = fields.apiKeys?.mapValue?.fields;
  const decoded = decodeProviderSecretMap(apiKeys);

  // One-time migration: remove credentials saved by the earlier Telegram Settings
  // panel. Telegram credentials are now read exclusively from Netlify Environment
  // Variables, so they must not remain in the private provider vault.
  if (apiKeys && ('TELEGRAM_BOT_TOKEN' in apiKeys || 'TELEGRAM_CHAT_ID' in apiKeys)) {
    try {
      await writeStoredSecrets(uid, token, decoded);
    } catch (error) {
      // Do not prevent existing Gemini/ElevenLabs/OpenAI keys from loading if a
      // legacy Firestore document cannot be migrated on the first request.
      // The removed Telegram fields are never returned or used by this app.
      console.warn('Legacy Telegram provider fields could not be cleaned automatically:', error instanceof Error ? error.message.slice(0, 180) : 'Unknown error');
    }
  }
  return decoded;
}

async function writeStoredSecrets(uid: string, token: string, secrets: ProviderSecretMap): Promise<void> {
  const url =
    documentUrl(uid) +
    '?updateMask.fieldPaths=apiKeys&updateMask.fieldPaths=updatedAt&updateMask.fieldPaths=encryptedPayload';
  const response = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fields: {
        apiKeys: { mapValue: { fields: encodeProviderSecretMap(secrets) } },
        updatedAt: { timestampValue: new Date().toISOString() },
      },
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    if (response.status === 403) {
      throw new Error(
        'Firestore menolak format penyimpanan API Key yang baru. Perbarui Firestore Rules satu kali dari file firestore.rules di GitHub melalui Firebase Console → Firestore Database → Rules, lalu klik Publish.'
      );
    }
    const detail = await response.text();
    throw new Error(
      'Firestore gagal menyimpan API key (HTTP ' +
        response.status +
        '): ' +
        detail.slice(0, 220)
    );
  }
}

export function invalidateProviderSecretCache(uid: string): void {
  cache.delete(uid);
}

export async function loadProviderSecrets(
  uid: string,
  token: string,
  forceRefresh = false
): Promise<ProviderSecretMap> {
  const cached = cache.get(uid);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) return { ...cached.secrets };
  const secrets = await readStoredSecrets(uid, token);
  cache.set(uid, { secrets: { ...secrets }, expiresAt: Date.now() + 15_000 });
  return secrets;
}

export async function saveProviderSecrets(
  uid: string,
  token: string,
  input: unknown
): Promise<ProviderSecretMap> {
  const incoming = validateProviderSecretInput(input);
  const existing = await loadProviderSecrets(uid, token, true);
  const merged: ProviderSecretMap = { ...existing, ...incoming };
  if (Object.keys(merged).length === 0) {
    await deleteStoredSecrets(uid, token);
  } else {
    await writeStoredSecrets(uid, token, merged);
  }
  cache.set(uid, { secrets: { ...merged }, expiresAt: Date.now() + 15_000 });
  return merged;
}

export async function deleteProviderSecret(
  uid: string,
  token: string,
  input: unknown
): Promise<ProviderSecretMap> {
  if (typeof input !== 'string' || !(PROVIDER_SECRET_KEYS as readonly string[]).includes(input)) {
    throw new Error('Slot API key yang akan dihapus tidak valid.');
  }
  const existing = await loadProviderSecrets(uid, token, true);
  delete existing[input as ProviderSecretKey];
  if (Object.keys(existing).length === 0) {
    await deleteStoredSecrets(uid, token);
  } else {
    await writeStoredSecrets(uid, token, existing);
  }
  cache.set(uid, { secrets: { ...existing }, expiresAt: Date.now() + 15_000 });
  return existing;
}

async function deleteStoredSecrets(uid: string, token: string): Promise<void> {
  const response = await firestoreRequest(uid, token, { method: 'DELETE' });
  if (!response.ok && response.status !== 404) {
    const detail = await response.text();
    throw new Error(
      'Firestore gagal menghapus API key (HTTP ' +
        response.status +
        '): ' +
        detail.slice(0, 180)
    );
  }
}

export function getProviderSecretStatus(
  secrets: ProviderSecretMap,
  environment: Record<string, string | undefined> = process.env
): ProviderSecretStatus {
  const result = {} as ProviderSecretStatus;
  for (const key of PROVIDER_SECRET_KEYS) {
    const appConfigured = Boolean(secrets[key]?.trim());
    const environmentConfigured = Boolean(environment[key]?.trim());
    result[key] = {
      configured: appConfigured || environmentConfigured,
      source: appConfigured ? 'app' : environmentConfigured ? 'environment' : 'missing',
    };
  }
  return result;
}
