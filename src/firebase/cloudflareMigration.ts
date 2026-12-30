import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { auth, db } from './client';

const API_ROOT = '/api/cloud-storage/v1';
const COLLECTIONS = [
  'workspace',
  'shortsQueue',
  'agentTasks',
  'workHistory',
  'masterBible',
  'masterBibleChunks',
  'jobs',
  'settings',
  'channels',
  'contents',
  'productionTasks',
  'agentRuns',
  'activityLogs',
  'uploads',
  'reports',
  'analyticsSnapshots',
  'contentAssets',
  'schedules',
  'workerStatus',
  'bibleSeries',
  'bibleEpisodes',
  'youtubeUploads'
] as const;

export interface CloudflareMigrationProgress {
  phase: 'starting' | 'collection' | 'batch' | 'completed';
  collection?: string;
  processedDocuments: number;
  totalCollections: number;
  message: string;
}

export interface CloudflareMigrationResult {
  runId: string;
  counts: Record<string, number>;
  processedDocuments: number;
}

interface MigrationApiResponse {
  ok?: boolean;
  runId?: string;
  counts?: Record<string, number>;
  imported?: number;
  error?: string;
}

function normalizeFirestoreValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(normalizeFirestoreValue);
  if (typeof value !== 'object') return value;

  const candidate = value as {
    toDate?: () => Date;
    seconds?: unknown;
    nanoseconds?: unknown;
    [key: string]: unknown;
  };

  // Convert Firestore Timestamp values to stable ISO-8601 strings.
  if (typeof candidate.toDate === 'function') {
    try {
      const date = candidate.toDate();
      if (date instanceof Date && Number.isFinite(date.getTime())) return date.toISOString();
    } catch {
      // Fall through to safe object normalization.
    }
  }

  const normalized: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(candidate)) {
    if (typeof item === 'function' || item === undefined) continue;
    normalized[key] = normalizeFirestoreValue(item);
  }
  return normalized;
}

async function callMigrationApi(
  token: string,
  path: string,
  body?: Record<string, unknown>
): Promise<MigrationApiResponse> {
  const response = await fetch(API_ROOT + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: 'no-store'
  });
  const result = await response.json().catch(() => ({})) as MigrationApiResponse;
  if (!response.ok || result.ok !== true) {
    throw new Error(
      result.error || 'Migrasi Cloudflare gagal (HTTP ' + response.status + ').'
    );
  }
  return result;
}

/**
 * Copies owner-scoped, non-secret Firestore collections into Cloudflare D1.
 *
 * This is intentionally an explicit copy operation: it never deletes or disables
 * Firestore data. API-key vaults and YouTube OAuth connections are excluded until
 * their encrypted D1-specific migration path is implemented and verified.
 */
export async function migrateFirestoreToCloudflare(
  onProgress?: (progress: CloudflareMigrationProgress) => void
): Promise<CloudflareMigrationResult> {
  const user = auth.currentUser;
  if (!user) throw new Error('Masuk dengan akun Google Firebase terlebih dahulu.');

  const token = await user.getIdToken(true);
  onProgress?.({
    phase: 'starting',
    processedDocuments: 0,
    totalCollections: COLLECTIONS.length + 1,
    message: 'Membuat sesi migrasi Firestore ke Cloudflare D1.'
  });

  const run = await callMigrationApi(token, '/migrations', {
    source: 'firebase-firestore',
    collections: ['profiles', ...COLLECTIONS]
  });
  if (!run.runId) throw new Error('Cloudflare tidak mengembalikan ID sesi migrasi.');
  const runId = run.runId;

  const counts: Record<string, number> = {};
  let processedDocuments = 0;

  try {
    const profileSnapshot = await getDoc(doc(db, 'users', user.uid));
  if (profileSnapshot.exists()) {
    const profileData = normalizeFirestoreValue(profileSnapshot.data()) as Record<string, unknown>;
    const profileBatch = await callMigrationApi(token, '/migrations/' + runId + '/batch', {
      collection: 'profiles',
      documents: [{
        id: 'profile',
        data: profileData,
        updatedAt: typeof profileData.updatedAt === 'string' ? profileData.updatedAt : new Date().toISOString()
      }]
    });
    counts.profiles = profileBatch.imported ?? 1;
    processedDocuments += counts.profiles;
  } else {
    counts.profiles = 0;
  }

  for (const collectionName of COLLECTIONS) {
    onProgress?.({
      phase: 'collection',
      collection: collectionName,
      processedDocuments,
      totalCollections: COLLECTIONS.length + 1,
      message: 'Membaca koleksi ' + collectionName + ' dari Firestore.'
    });

    const snapshot = await getDocs(collection(db, 'users', user.uid, collectionName));
    const documents = snapshot.docs.map((item) => {
      const data = normalizeFirestoreValue(item.data()) as Record<string, unknown>;
      const updatedAt =
        typeof data.updatedAt === 'string'
          ? data.updatedAt
          : typeof data.createdAt === 'string'
            ? data.createdAt
            : null;
      return { id: item.id, data, updatedAt };
    });

    counts[collectionName] = 0;
    for (let offset = 0; offset < documents.length; offset += 20) {
      const batch = documents.slice(offset, offset + 20);
      const response = await callMigrationApi(token, '/migrations/' + runId + '/batch', {
        collection: collectionName,
        documents: batch
      });
      const imported = response.imported ?? batch.length;
      counts[collectionName] += imported;
      processedDocuments += imported;
      onProgress?.({
        phase: 'batch',
        collection: collectionName,
        processedDocuments,
        totalCollections: COLLECTIONS.length + 1,
        message:
          'Menyalin ' + collectionName + ': ' + counts[collectionName] +
          ' dari ' + documents.length + ' dokumen.'
      });
    }
  }

    const completed = await callMigrationApi(token, '/migrations/' + runId + '/complete', {});
    onProgress?.({
      phase: 'completed',
      processedDocuments,
      totalCollections: COLLECTIONS.length + 1,
      message: 'Migrasi salinan selesai. Firestore lama tetap utuh.'
    });

    return {
      runId,
      counts: completed.counts ?? counts,
      processedDocuments
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Migrasi gagal.';
    try {
      await callMigrationApi(token, '/migrations/' + runId + '/fail', { error: message });
    } catch {
      // Preserve the original migration error if closing the run also fails.
    }
    throw error;
  }
}
