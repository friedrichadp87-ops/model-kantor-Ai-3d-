/**
 * Account-scoped provider API keys.
 *
 * New values are stored in the signed-in Google user's private Firestore document.
 * Firestore encrypts stored data at rest and Security Rules restrict this document
 * to its owner. The application never returns key values to the browser after save.
 *
 * Legacy AES-GCM payloads are read only when the old optional server key is still
 * configured, so existing installations can migrate by saving the keys again.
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
] as const;

export type ProviderSecretKey = (typeof PROVIDER_SECRET_KEYS)[number];
export type ProviderSecretMap = Partial<Record<ProviderSecretKey, string>>;
export type ProviderSecretStatus = Record<
  ProviderSecretKey,
  { configured: boolean; source: 'app' | 'missing' }
>;

interface FirestoreValue {
  stringValue?: string;
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

interface FirestoreDocument {
  fields?: Record<string, FirestoreValue>;
}

interface LegacyEncryptedEnvelope {
  version: 1;
  algorithm: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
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
      throw new Error('API key terlalu pendek untuk slot ' + key + '.');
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
  const projectId = (process.env.FIREBASE_PROJECT_ID ?? 'kantor-ai-agent-creator').trim();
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

function decryptLegacyPayload(raw: unknown): ProviderSecretMap {
  const encodedKey = (process.env.PROVIDER_SECRETS_ENCRYPTION_KEY ?? '').trim();
  if (!encodedKey) return {};
  const key = Buffer.from(encodedKey, 'base64');
  if (key.length !== 32 || !raw || typeof raw !== 'object') return {};
  const envelope = raw as Partial<LegacyEncryptedEnvelope>;
  if (
    envelope.version !== 1 ||
    envelope.algorithm !== 'aes-256-gcm' ||
    typeof envelope.iv !== 'string' ||
    typeof envelope.tag !== 'string' ||
    typeof envelope.ciphertext !== 'string'
  ) return {};

  try {
    // Imported dynamically so the new storage path does not depend on a server secret.
    const { createDecipheriv } = awaitImportCryptoUnavailable();
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    return cleanSecretMap(JSON.parse(plaintext));
  } catch {
    return {};
  }
}

// Tiny static indirection keeps the legacy migration reader isolated from normal writes.
function awaitImportCryptoUnavailable(): { createDecipheriv: typeof import('node:crypto').createDecipheriv } {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('node:crypto') as { createDecipheriv: typeof import('node:crypto').createDecipheriv };
}

async function readStoredSecrets(uid: string, token: string): Promise<ProviderSecretMap> {
  const response = await firestoreRequest(uid, token, { method: 'GET' });
  if (response.status === 404) return {};
  if (!response.ok) {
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
  if (apiKeys) return decodeProviderSecretMap(apiKeys);

  // Backward compatibility for a previous AES-GCM document. Re-saving from the
  // new API Key Manager migrates it to the simpler owner-locked map format.
  const legacyPayload = fields.encryptedPayload?.stringValue;
  if (legacyPayload) {
    try {
      return decryptLegacyPayload(JSON.parse(legacyPayload));
    } catch {
      return {};
    }
  }
  return {};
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
    const detail = await response.text();
    throw new Error(
      'Firestore menolak penyimpanan API key (HTTP ' +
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

export function getProviderSecretStatus(secrets: ProviderSecretMap): ProviderSecretStatus {
  const result = {} as ProviderSecretStatus;
  for (const key of PROVIDER_SECRET_KEYS) {
    const configured = Boolean(secrets[key]?.trim());
    result[key] = { configured, source: configured ? 'app' : 'missing' };
  }
  return result;
}
