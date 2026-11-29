import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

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
  { configured: boolean; source: 'app' | 'environment' | 'missing' }
>;

interface EncryptedSecretEnvelope {
  version: 1;
  algorithm: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
}

const cache = new Map<string, { expiresAt: number; secrets: ProviderSecretMap }>();

function encryptionKey(): Buffer {
  const raw = (process.env.PROVIDER_SECRETS_ENCRYPTION_KEY ?? '').trim();
  if (!raw) {
    throw new Error(
      'PROVIDER_SECRETS_ENCRYPTION_KEY belum dipasang pada pengaturan Environment Variables server.'
    );
  }
  const decoded = Buffer.from(raw, 'base64');
  if (decoded.length !== 32) {
    throw new Error(
      'PROVIDER_SECRETS_ENCRYPTION_KEY harus berupa Base64 dari tepat 32 byte acak.'
    );
  }
  return decoded;
}

export function encryptProviderSecrets(secrets: ProviderSecretMap): EncryptedSecretEnvelope {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const plaintext = Buffer.from(JSON.stringify(secrets), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    version: 1,
    algorithm: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

export function decryptProviderSecrets(raw: unknown): ProviderSecretMap {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Format penyimpanan API key terenkripsi tidak valid.');
  }
  const envelope = raw as Partial<EncryptedSecretEnvelope>;
  if (
    envelope.version !== 1 ||
    envelope.algorithm !== 'aes-256-gcm' ||
    typeof envelope.iv !== 'string' ||
    typeof envelope.tag !== 'string' ||
    typeof envelope.ciphertext !== 'string'
  ) {
    throw new Error('Format penyimpanan API key terenkripsi tidak dikenali.');
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    encryptionKey(),
    Buffer.from(envelope.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
  const parsed = JSON.parse(plaintext) as Record<string, unknown>;
  const clean: ProviderSecretMap = {};
  for (const key of PROVIDER_SECRET_KEYS) {
    const value = parsed[key];
    if (typeof value === 'string' && value.trim()) clean[key] = value.trim();
  }
  return clean;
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

async function firestoreRequest(
  uid: string,
  token: string,
  init: RequestInit
): Promise<Response> {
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
    const detail = await response.text();
    throw new Error(
      'Firestore tidak dapat membaca penyimpanan API key (HTTP ' +
        response.status +
        '): ' +
        detail.slice(0, 180)
    );
  }
  const raw = (await response.json()) as {
    fields?: { encryptedPayload?: { stringValue?: string } };
  };
  const payload = raw.fields?.encryptedPayload?.stringValue;
  if (!payload) return {};
  return decryptProviderSecrets(JSON.parse(payload));
}

async function writeStoredSecrets(
  uid: string,
  token: string,
  secrets: ProviderSecretMap
): Promise<void> {
  const encryptedPayload = JSON.stringify(encryptProviderSecrets(secrets));
  const url =
    documentUrl(uid) +
    '?updateMask.fieldPaths=encryptedPayload&updateMask.fieldPaths=updatedAt';
  const response = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fields: {
        encryptedPayload: { stringValue: encryptedPayload },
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
        detail.slice(0, 180)
    );
  }
}

function cleanInputSecrets(input: unknown): ProviderSecretMap {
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
    if (value) {
      if (value.length < 8) throw new Error('API key terlalu pendek untuk slot ' + key + '.');
      result[key as ProviderSecretKey] = value;
    }
  }
  return result;
}

export function invalidateProviderSecretCache(uid: string): void {
  cache.delete(uid);
}

export async function loadProviderSecrets(
  uid: string,
  token: string,
  forceRefresh = false
): Promise<ProviderSecretMap> {
  if (!process.env.PROVIDER_SECRETS_ENCRYPTION_KEY?.trim()) return {};
  const cached = cache.get(uid);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) return { ...cached.secrets };
  const secrets = await readStoredSecrets(uid, token);
  cache.set(uid, { secrets: { ...secrets }, expiresAt: Date.now() + 30_000 });
  return secrets;
}

export async function saveProviderSecrets(
  uid: string,
  token: string,
  input: unknown
): Promise<ProviderSecretMap> {
  const incoming = cleanInputSecrets(input);
  const existing = await loadProviderSecrets(uid, token, true);
  const merged: ProviderSecretMap = { ...existing, ...incoming };
  if (Object.keys(merged).length === 0) {
    await deleteStoredSecrets(uid, token);
  } else {
    await writeStoredSecrets(uid, token, merged);
  }
  cache.set(uid, { secrets: { ...merged }, expiresAt: Date.now() + 30_000 });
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
  cache.set(uid, { secrets: { ...existing }, expiresAt: Date.now() + 30_000 });
  return existing;
}

async function deleteStoredSecrets(uid: string, token: string): Promise<void> {
  const response = await firestoreRequest(uid, token, { method: 'DELETE' });
  if (!response.ok && response.status !== 404) {
    const detail = await response.text();
    throw new Error(
      'Firestore gagal menghapus penyimpanan API key (HTTP ' +
        response.status +
        '): ' +
        detail.slice(0, 180)
    );
  }
}

export function getProviderSecretStatus(secrets: ProviderSecretMap): ProviderSecretStatus {
  const result = {} as ProviderSecretStatus;
  for (const key of PROVIDER_SECRET_KEYS) {
    const appSecret = secrets[key];
    const envSecret = process.env[key];
    result[key] = {
      configured: Boolean(appSecret || envSecret),
      source: appSecret ? 'app' : envSecret?.trim() ? 'environment' : 'missing',
    };
  }
  return result;
}

export function hasProviderSecretsEncryptionKey(): boolean {
  try {
    encryptionKey();
    return true;
  } catch {
    return false;
  }
}
