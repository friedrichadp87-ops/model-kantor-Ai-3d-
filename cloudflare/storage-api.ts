import { verifyFirebaseIdToken } from '../src/server/firebaseIdToken';

export interface CloudStorageEnv {
  DB: D1Database;
  R2_BUCKET?: R2Bucket;
  JOBS_QUEUE: QueueBinding;
  FIREBASE_PROJECT_ID?: string;
}

interface D1Result<T = unknown> {
  success?: boolean;
  results?: T[];
  meta?: { changes?: number };
}
interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}
interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}
interface R2Object {
  body: ReadableStream;
  httpEtag?: string;
  size?: number;
  httpMetadata?: { contentType?: string; contentDisposition?: string };
}
interface R2Bucket {
  put(
    key: string,
    value: ReadableStream | ArrayBuffer | ArrayBufferView | string,
    options?: { httpMetadata?: { contentType?: string; contentDisposition?: string }; customMetadata?: Record<string, string> }
  ): Promise<{ httpEtag?: string; size?: number }>;
  get(key: string): Promise<R2Object | null>;
  delete(key: string): Promise<void>;
}
interface QueueBinding {
  send(message: unknown): Promise<void>;
}

interface OwnerClaims {
  uid: string;
  email: string;
}

interface QueueMessage<T> {
  body: T;
  ack(): void;
  retry(options?: { delaySeconds?: number }): void;
}
interface QueueBatch<T> {
  messages: QueueMessage<T>[];
}
interface CloudJobQueueMessage {
  jobId: string;
  ownerUid: string;
}

const API_PREFIX = '/api/cloud-storage/v1';
const MAX_DOCUMENT_BYTES = 512 * 1024;
const MAX_MIGRATION_BATCH = 100;
const MAX_ASSET_BYTES = 90 * 1024 * 1024;
const ALLOWED_COLLECTIONS = new Set([
  'profiles',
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
]);

function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  const outputHeaders = new Headers(headers);
  outputHeaders.set('Content-Type', 'application/json; charset=utf-8');
  outputHeaders.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(data), { status, headers: outputHeaders });
}

function errorResponse(message: string, status: number): Response {
  return json({ ok: false, error: message }, status);
}

function getBearerToken(request: Request): string | null {
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '');
  return match?.[1]?.trim() || null;
}

async function authenticateOwner(request: Request): Promise<OwnerClaims | Response> {
  const token = getBearerToken(request);
  if (!token) return errorResponse('Firebase ID Token diperlukan.', 401);
  try {
    const claims = await verifyFirebaseIdToken(token);
    if (claims.firebase?.sign_in_provider !== 'google.com') {
      return errorResponse('Akses penyimpanan hanya tersedia untuk sesi Google Firebase.', 403);
    }
    if (typeof claims.sub !== 'string' || claims.sub.length < 1 || claims.sub.length > 128) {
      return errorResponse('UID Firebase tidak valid.', 401);
    }
    return {
      uid: claims.sub,
      email: typeof claims.email === 'string' ? claims.email.slice(0, 254) : ''
    };
  } catch {
    return errorResponse('Firebase ID Token tidak valid atau kedaluwarsa.', 401);
  }
}

function isResponse(value: OwnerClaims | Response): value is Response {
  return value instanceof Response;
}

async function readJson(request: Request, maxBytes = MAX_DOCUMENT_BYTES): Promise<Record<string, unknown> | null> {
  const length = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(length) && length > maxBytes) return null;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > maxBytes) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function isSafeId(value: string): boolean {
  return value.length > 0 && value.length <= 160 && /^[A-Za-z0-9._-]+$/.test(value);
}

function isAllowedCollection(value: string): boolean {
  return ALLOWED_COLLECTIONS.has(value);
}

function sanitizeFileName(value: string): string {
  const cleaned = value.normalize('NFKC').replace(/[^\p{L}\p{N}._ -]+/gu, '_').trim();
  return (cleaned || 'asset.bin').slice(0, 180);
}

function makeAssetDisposition(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  return 'attachment; filename="' + ascii + '"; filename*=UTF-8\'\'' + encodeURIComponent(fileName);
}

async function listDocuments(env: CloudStorageEnv, ownerUid: string, collectionName: string, limit: number): Promise<Response> {
  const statement = env.DB.prepare(
    'SELECT document_id, data_json, source_updated_at, created_at, updated_at FROM cloud_documents WHERE owner_uid = ? AND collection_name = ? ORDER BY updated_at DESC LIMIT ?'
  ).bind(ownerUid, collectionName, limit);
  const result = await statement.all<{
    document_id: string;
    data_json: string;
    source_updated_at: string | null;
    created_at: string;
    updated_at: string;
  }>();
  const documents = (result.results ?? []).map((row) => ({
    id: row.document_id,
    data: JSON.parse(row.data_json),
    sourceUpdatedAt: row.source_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }));
  return json({ ok: true, collection: collectionName, documents });
}

async function getDocument(env: CloudStorageEnv, ownerUid: string, collectionName: string, documentId: string): Promise<Response> {
  const row = await env.DB.prepare(
    'SELECT data_json, source_updated_at, created_at, updated_at FROM cloud_documents WHERE owner_uid = ? AND collection_name = ? AND document_id = ? LIMIT 1'
  ).bind(ownerUid, collectionName, documentId).first<{
    data_json: string;
    source_updated_at: string | null;
    created_at: string;
    updated_at: string;
  }>();
  if (!row) return errorResponse('Dokumen tidak ditemukan.', 404);
  return json({
    ok: true,
    document: {
      id: documentId,
      data: JSON.parse(row.data_json),
      sourceUpdatedAt: row.source_updated_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }
  });
}

async function putDocument(
  env: CloudStorageEnv,
  ownerUid: string,
  collectionName: string,
  documentId: string,
  data: Record<string, unknown>,
  sourceUpdatedAt: string | null = null
): Promise<void> {
  const encoded = JSON.stringify(data);
  if (new TextEncoder().encode(encoded).byteLength > MAX_DOCUMENT_BYTES) {
    throw new Error('Ukuran dokumen melewati batas 512 KiB.');
  }
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO cloud_documents (owner_uid, collection_name, document_id, data_json, source_updated_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_uid, collection_name, document_id) DO UPDATE SET data_json = excluded.data_json, source_updated_at = excluded.source_updated_at, updated_at = excluded.updated_at'
  ).bind(ownerUid, collectionName, documentId, encoded, sourceUpdatedAt, now, now).run();
}

async function createMigrationRun(env: CloudStorageEnv, ownerUid: string, body: Record<string, unknown>): Promise<Response> {
  const source = typeof body.source === 'string' ? body.source.slice(0, 40) : 'firestore';
  const rawCollections = Array.isArray(body.collections) ? body.collections : [];
  const collections = [...new Set(rawCollections.filter((item): item is string => typeof item === 'string' && isAllowedCollection(item)))];
  if (collections.length === 0 || collections.length > ALLOWED_COLLECTIONS.size) {
    return errorResponse('Daftar koleksi migrasi kosong atau tidak valid.', 400);
  }
  const runId = crypto.randomUUID();
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO cloud_migration_runs (run_id, owner_uid, source, status, collections_json, counts_json, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind(runId, ownerUid, source, 'running', JSON.stringify(collections), '{}', now).run();
  return json({ ok: true, runId, status: 'running', collections, startedAt: now }, 201);
}

async function writeMigrationBatch(env: CloudStorageEnv, ownerUid: string, runId: string, body: Record<string, unknown>): Promise<Response> {
  const run = await env.DB.prepare(
    'SELECT status, collections_json, counts_json FROM cloud_migration_runs WHERE run_id = ? AND owner_uid = ? LIMIT 1'
  ).bind(runId, ownerUid).first<{ status: string; collections_json: string; counts_json: string }>();
  if (!run) return errorResponse('Sesi migrasi tidak ditemukan.', 404);
  if (run.status !== 'running') return errorResponse('Sesi migrasi tidak lagi aktif.', 409);

  const collectionName = typeof body.collection === 'string' ? body.collection : '';
  const allowedForRun = JSON.parse(run.collections_json) as string[];
  if (!isAllowedCollection(collectionName) || !allowedForRun.includes(collectionName)) {
    return errorResponse('Koleksi tidak diizinkan pada sesi migrasi ini.', 403);
  }
  if (!Array.isArray(body.documents) || body.documents.length < 1 || body.documents.length > MAX_MIGRATION_BATCH) {
    return errorResponse('Batch harus berisi 1–100 dokumen.', 400);
  }

  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  for (const raw of body.documents) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return errorResponse('Format dokumen migrasi tidak valid.', 400);
    }
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id : '';
    if (!isSafeId(id) || !item.data || typeof item.data !== 'object' || Array.isArray(item.data)) {
      return errorResponse('ID atau isi dokumen migrasi tidak valid.', 400);
    }
    const dataJson = JSON.stringify(item.data);
    if (new TextEncoder().encode(dataJson).byteLength > MAX_DOCUMENT_BYTES) {
      return errorResponse('Satu dokumen melebihi batas 512 KiB.', 413);
    }
    const sourceUpdatedAt = typeof item.updatedAt === 'string' ? item.updatedAt.slice(0, 64) : null;
    statements.push(env.DB.prepare(
      'INSERT INTO cloud_documents (owner_uid, collection_name, document_id, data_json, source_updated_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_uid, collection_name, document_id) DO UPDATE SET data_json = excluded.data_json, source_updated_at = excluded.source_updated_at, updated_at = excluded.updated_at'
    ).bind(ownerUid, collectionName, id, dataJson, sourceUpdatedAt, now, now));
  }
  await env.DB.batch(statements);

  const counts = JSON.parse(run.counts_json) as Record<string, number>;
  counts[collectionName] = (counts[collectionName] ?? 0) + statements.length;
  await env.DB.prepare(
    'UPDATE cloud_migration_runs SET counts_json = ? WHERE run_id = ? AND owner_uid = ? AND status = ?'
  ).bind(JSON.stringify(counts), runId, ownerUid, 'running').run();

  return json({ ok: true, runId, collection: collectionName, imported: statements.length, counts });
}

async function handleMigrationRoute(
  request: Request,
  env: CloudStorageEnv,
  ownerUid: string,
  segments: string[]
): Promise<Response> {
  if (segments.length === 0 && request.method === 'POST') {
    const body = await readJson(request, 32 * 1024);
    if (!body) return errorResponse('Payload migrasi tidak valid.', 400);
    return createMigrationRun(env, ownerUid, body);
  }
  const runId = segments[0] ?? '';
  if (!isSafeId(runId)) return errorResponse('ID migrasi tidak valid.', 400);
  if (segments.length === 1 && request.method === 'GET') {
    const run = await env.DB.prepare(
      'SELECT run_id, source, status, collections_json, counts_json, error_message, started_at, completed_at FROM cloud_migration_runs WHERE run_id = ? AND owner_uid = ? LIMIT 1'
    ).bind(runId, ownerUid).first<Record<string, unknown>>();
    if (!run) return errorResponse('Sesi migrasi tidak ditemukan.', 404);
    return json({
      ok: true,
      runId: run.run_id,
      source: run.source,
      status: run.status,
      collections: JSON.parse(String(run.collections_json)),
      counts: JSON.parse(String(run.counts_json)),
      error: run.error_message,
      startedAt: run.started_at,
      completedAt: run.completed_at
    });
  }
  if (segments.length === 2 && segments[1] === 'batch' && request.method === 'POST') {
    const body = await readJson(request, 48 * 1024 * 1024);
    if (!body) return errorResponse('Payload batch migrasi tidak valid atau terlalu besar.', 413);
    return writeMigrationBatch(env, ownerUid, runId, body);
  }
  if (segments.length === 2 && segments[1] === 'complete' && request.method === 'POST') {
    const run = await env.DB.prepare(
      'SELECT status, counts_json FROM cloud_migration_runs WHERE run_id = ? AND owner_uid = ? LIMIT 1'
    ).bind(runId, ownerUid).first<{ status: string; counts_json: string }>();
    if (!run) return errorResponse('Sesi migrasi tidak ditemukan.', 404);
    if (run.status !== 'running') return errorResponse('Sesi migrasi sudah selesai.', 409);
    const now = new Date().toISOString();
    await env.DB.prepare(
      'UPDATE cloud_migration_runs SET status = ?, completed_at = ? WHERE run_id = ? AND owner_uid = ?'
    ).bind('completed', now, runId, ownerUid).run();
    return json({ ok: true, runId, status: 'completed', counts: JSON.parse(run.counts_json), completedAt: now });
  }
  if (segments.length === 2 && segments[1] === 'fail' && request.method === 'POST') {
    const run = await env.DB.prepare(
      'SELECT status FROM cloud_migration_runs WHERE run_id = ? AND owner_uid = ? LIMIT 1'
    ).bind(runId, ownerUid).first<{ status: string }>();
    if (!run) return errorResponse('Sesi migrasi tidak ditemukan.', 404);
    if (run.status !== 'running') return errorResponse('Sesi migrasi sudah selesai.', 409);
    const body = await readJson(request, 8 * 1024);
    const errorMessage = typeof body?.error === 'string' ? body.error.slice(0, 2000) : 'Migrasi dihentikan sebelum selesai.';
    const now = new Date().toISOString();
    await env.DB.prepare(
      'UPDATE cloud_migration_runs SET status = ?, error_message = ?, completed_at = ? WHERE run_id = ? AND owner_uid = ? AND status = ?'
    ).bind('failed', errorMessage, now, runId, ownerUid, 'running').run();
    return json({ ok: true, runId, status: 'failed', error: errorMessage, completedAt: now });
  }
  return errorResponse('Rute migrasi tidak ditemukan.', 404);
}

async function handleDocumentsRoute(
  request: Request,
  env: CloudStorageEnv,
  ownerUid: string,
  segments: string[]
): Promise<Response> {
  const collectionName = segments[0] ?? '';
  if (!isAllowedCollection(collectionName)) return errorResponse('Koleksi belum diizinkan untuk penyimpanan Cloudflare.', 400);
  if (segments.length === 1 && request.method === 'GET') {
    const limitValue = Number(new URL(request.url).searchParams.get('limit') ?? 500);
    const limit = Number.isFinite(limitValue) ? Math.max(1, Math.min(500, Math.floor(limitValue))) : 500;
    return listDocuments(env, ownerUid, collectionName, limit);
  }
  const documentId = segments[1] ?? '';
  if (!isSafeId(documentId)) return errorResponse('ID dokumen tidak valid.', 400);
  if (segments.length === 2 && request.method === 'GET') {
    return getDocument(env, ownerUid, collectionName, documentId);
  }
  if (segments.length === 2 && (request.method === 'PUT' || request.method === 'POST')) {
    const body = await readJson(request);
    if (!body || !body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
      return errorResponse('Payload dokumen harus berisi objek data.', 400);
    }
    const sourceUpdatedAt = typeof body.sourceUpdatedAt === 'string' ? body.sourceUpdatedAt.slice(0, 64) : null;
    try {
      await putDocument(env, ownerUid, collectionName, documentId, body.data as Record<string, unknown>, sourceUpdatedAt);
      return json({ ok: true, collection: collectionName, id: documentId });
    } catch (error) {
      return errorResponse(error instanceof Error ? error.message : 'Gagal menyimpan dokumen.', 413);
    }
  }
  if (segments.length === 2 && request.method === 'DELETE') {
    await env.DB.prepare(
      'DELETE FROM cloud_documents WHERE owner_uid = ? AND collection_name = ? AND document_id = ?'
    ).bind(ownerUid, collectionName, documentId).run();
    return json({ ok: true, deleted: true });
  }
  return errorResponse('Metode atau rute dokumen tidak ditemukan.', 404);
}

async function handleAssetRoute(
  request: Request,
  env: CloudStorageEnv,
  ownerUid: string,
  segments: string[]
): Promise<Response> {
  if (!env.R2_BUCKET) {
    return errorResponse('Penyimpanan file Cloudflare belum aktif. Bucket R2 tidak dikonfigurasi pada akun ini; fitur unggah/unduh aset Cloudflare dinonaktifkan. D1 dan Queue tetap tersedia.', 503);
  }
  if (segments.length === 0 && request.method === 'POST') {
    const contentLength = Number(request.headers.get('content-length') ?? 0);
    if (!Number.isFinite(contentLength) || contentLength < 1 || contentLength > MAX_ASSET_BYTES || !request.body) {
      return errorResponse('File kosong atau ukuran file melebihi batas 90 MiB.', 413);
    }
    const rawName = request.headers.get('x-file-name') ?? 'asset.bin';
    let decodedName = rawName;
    try { decodedName = decodeURIComponent(rawName); } catch { /* use raw header */ }
    const fileName = sanitizeFileName(decodedName);
    const contentType = (request.headers.get('content-type') ?? 'application/octet-stream').slice(0, 160);
    const assetId = crypto.randomUUID();
    const objectKey = ownerUid + '/' + assetId + '/' + fileName;
    const now = new Date().toISOString();
    const stored = await env.R2_BUCKET.put(objectKey, request.body, {
      httpMetadata: {
        contentType,
        contentDisposition: makeAssetDisposition(fileName)
      },
      customMetadata: { ownerUid, assetId, fileName }
    });
    try {
      await env.DB.prepare(
        'INSERT INTO cloud_assets (asset_id, owner_uid, object_key, file_name, content_type, size_bytes, etag, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(assetId, ownerUid, objectKey, fileName, contentType, contentLength, stored.httpEtag ?? null, now, now).run();
    } catch (error) {
      await env.R2_BUCKET.delete(objectKey).catch(() => undefined);
      throw error;
    }
    return json({ ok: true, asset: { id: assetId, fileName, contentType, sizeBytes: contentLength, etag: stored.httpEtag ?? null } }, 201);
  }

  const assetId = segments[1] ?? '';
  if (!isSafeId(assetId)) return errorResponse('ID aset tidak valid.', 400);
  const asset = await env.DB.prepare(
    'SELECT object_key, file_name, content_type, size_bytes, etag FROM cloud_assets WHERE asset_id = ? AND owner_uid = ? LIMIT 1'
  ).bind(assetId, ownerUid).first<{
    object_key: string;
    file_name: string;
    content_type: string;
    size_bytes: number;
    etag: string | null;
  }>();
  if (!asset) return errorResponse('Aset tidak ditemukan.', 404);

  if (request.method === 'GET') {
    const object = await env.R2_BUCKET.get(asset.object_key);
    if (!object) return errorResponse('Objek R2 tidak ditemukan.', 404);
    return new Response(object.body, {
      headers: {
        'Content-Type': asset.content_type,
        'Content-Length': String(asset.size_bytes),
        'Content-Disposition': makeAssetDisposition(asset.file_name),
        'Cache-Control': 'private, no-store',
        ...(asset.etag ? { ETag: asset.etag } : {})
      }
    });
  }
  if (request.method === 'DELETE') {
    await env.R2_BUCKET.delete(asset.object_key);
    await env.DB.prepare('DELETE FROM cloud_assets WHERE asset_id = ? AND owner_uid = ?')
      .bind(assetId, ownerUid).run();
    return json({ ok: true, deleted: true });
  }
  return errorResponse('Metode atau rute aset tidak ditemukan.', 404);
}

async function createJob(request: Request, env: CloudStorageEnv, ownerUid: string): Promise<Response> {
  const body = await readJson(request);
  if (!body || typeof body.jobType !== 'string' || !/^[a-z][a-z0-9_-]{1,79}$/.test(body.jobType)) {
    return errorResponse('Jenis pekerjaan tidak valid.', 400);
  }
  const payload = body.payload;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return errorResponse('Payload pekerjaan harus berupa objek.', 400);
  }
  const payloadJson = JSON.stringify(payload);
  if (new TextEncoder().encode(payloadJson).byteLength > MAX_DOCUMENT_BYTES) {
    return errorResponse('Payload pekerjaan melebihi batas 512 KiB.', 413);
  }
  const priorityInput = Number(body.priority ?? 3);
  const priority = Number.isFinite(priorityInput) ? Math.min(5, Math.max(1, Math.floor(priorityInput))) : 3;
  const requestedTime = typeof body.scheduledAt === 'string' ? Date.parse(body.scheduledAt) : Date.now();
  const scheduledAt = Number.isFinite(requestedTime) ? new Date(requestedTime).toISOString() : new Date().toISOString();
  const jobId = crypto.randomUUID();
  const now = new Date().toISOString();

  await env.DB.prepare(
    'INSERT INTO cloud_jobs (job_id, owner_uid, job_type, payload_json, status, priority, attempts, scheduled_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)'
  ).bind(jobId, ownerUid, body.jobType, payloadJson, 'queued', priority, scheduledAt, now, now).run();

  let queueNotified = false;
  try {
    await env.JOBS_QUEUE.send({ jobId, ownerUid });
    queueNotified = true;
  } catch (error) {
    // D1 remains the durable outbox; the local PC Worker can still poll queued jobs.
    console.warn('Cloud queue notification deferred:', error instanceof Error ? error.message : 'unknown error');
  }

  await env.DB.prepare(
    'INSERT INTO cloud_job_events (event_id, job_id, owner_uid, phase, event_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(crypto.randomUUID(), jobId, ownerUid, 'queued', JSON.stringify({ jobType: body.jobType, queueNotified }), now).run();

  return json({ ok: true, jobId, status: 'queued', queueNotified, scheduledAt }, 201);
}

async function leaseNextJob(request: Request, env: CloudStorageEnv, ownerUid: string): Promise<Response> {
  const body = await readJson(request, 8 * 1024);
  const requestedLease = Number(body?.leaseSeconds ?? 120);
  const leaseSeconds = Number.isFinite(requestedLease) ? Math.max(30, Math.min(900, Math.floor(requestedLease))) : 120;
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + leaseSeconds * 1000).toISOString();
  const leaseToken = crypto.randomUUID();

  const job = await env.DB.prepare(
    "UPDATE cloud_jobs SET status = 'leased', lease_token = ?, lease_expires_at = ?, attempts = attempts + 1, updated_at = ? WHERE job_id = (SELECT job_id FROM cloud_jobs WHERE owner_uid = ? AND scheduled_at <= ? AND (status = 'queued' OR (status = 'leased' AND lease_expires_at < ?)) ORDER BY priority DESC, scheduled_at ASC, created_at ASC LIMIT 1) AND owner_uid = ? RETURNING job_id, job_type, payload_json, priority, attempts, scheduled_at, lease_expires_at"
  ).bind(leaseToken, expiresAt, now, ownerUid, now, now, ownerUid).first<{
    job_id: string;
    job_type: string;
    payload_json: string;
    priority: number;
    attempts: number;
    scheduled_at: string;
    lease_expires_at: string;
  }>();

  if (!job) return json({ ok: true, job: null });
  await env.DB.prepare(
    'INSERT INTO cloud_job_events (event_id, job_id, owner_uid, phase, event_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(crypto.randomUUID(), job.job_id, ownerUid, 'leased', JSON.stringify({ attempts: job.attempts, leaseExpiresAt: job.lease_expires_at }), now).run();

  return json({
    ok: true,
    job: {
      id: job.job_id,
      type: job.job_type,
      payload: JSON.parse(job.payload_json),
      priority: job.priority,
      attempts: job.attempts,
      scheduledAt: job.scheduled_at,
      leaseToken,
      leaseExpiresAt: job.lease_expires_at
    }
  });
}

async function finishJob(
  request: Request,
  env: CloudStorageEnv,
  ownerUid: string,
  jobId: string,
  phase: 'completed' | 'failed'
): Promise<Response> {
  if (!isSafeId(jobId)) return errorResponse('ID pekerjaan tidak valid.', 400);
  const body = await readJson(request, 48 * 1024);
  if (!body || typeof body.leaseToken !== 'string' || body.leaseToken.length > 160) {
    return errorResponse('Token lease pekerjaan diperlukan.', 400);
  }
  const now = new Date().toISOString();
  const resultJson = body.result && typeof body.result === 'object' ? JSON.stringify(body.result) : null;
  const errorMessage = typeof body.error === 'string' ? body.error.slice(0, 4000) : null;
  const status = phase;
  const update = await env.DB.prepare(
    'UPDATE cloud_jobs SET status = ?, result_json = ?, error_message = ?, lease_token = NULL, lease_expires_at = NULL, updated_at = ? WHERE job_id = ? AND owner_uid = ? AND lease_token = ? AND status = ?'
  ).bind(status, resultJson, errorMessage, now, jobId, ownerUid, body.leaseToken, 'leased').run();
  if ((update.meta?.changes ?? 0) !== 1) return errorResponse('Lease pekerjaan sudah tidak berlaku.', 409);
  await env.DB.prepare(
    'INSERT INTO cloud_job_events (event_id, job_id, owner_uid, phase, event_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(crypto.randomUUID(), jobId, ownerUid, phase, JSON.stringify({ result: body.result ?? null, error: errorMessage }), now).run();
  return json({ ok: true, jobId, status: phase });
}

async function updateWorkerStatus(request: Request, env: CloudStorageEnv, ownerUid: string): Promise<Response> {
  const body = await readJson(request, 16 * 1024);
  if (!body || typeof body.deviceId !== 'string' || !/^[A-Za-z0-9._-]{1,100}$/.test(body.deviceId)) {
    return errorResponse('Device ID Worker tidak valid.', 400);
  }
  const status = ['online', 'offline', 'busy', 'idle'].includes(String(body.status)) ? String(body.status) : 'online';
  const platform = typeof body.platform === 'string' ? body.platform.slice(0, 180) : '';
  const capabilities = Array.isArray(body.capabilities) ? body.capabilities.filter((value) => typeof value === 'string').slice(0, 80) : [];
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO cloud_worker_status (owner_uid, device_id, status, platform, capabilities_json, last_seen_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(owner_uid, device_id) DO UPDATE SET status = excluded.status, platform = excluded.platform, capabilities_json = excluded.capabilities_json, last_seen_at = excluded.last_seen_at'
  ).bind(ownerUid, body.deviceId, status, platform, JSON.stringify(capabilities), now).run();
  return json({ ok: true, deviceId: body.deviceId, status, lastSeenAt: now });
}

async function listWorkerStatus(env: CloudStorageEnv, ownerUid: string): Promise<Response> {
  const result = await env.DB.prepare(
    'SELECT device_id, status, platform, capabilities_json, last_seen_at FROM cloud_worker_status WHERE owner_uid = ? ORDER BY last_seen_at DESC LIMIT 20'
  ).bind(ownerUid).all<{
    device_id: string;
    status: string;
    platform: string;
    capabilities_json: string;
    last_seen_at: string;
  }>();
  const now = Date.now();
  return json({
    ok: true,
    workers: (result.results ?? []).map((row) => ({
      deviceId: row.device_id,
      status: Date.now() - Date.parse(row.last_seen_at) > 60_000 ? 'offline' : row.status,
      platform: row.platform,
      capabilities: JSON.parse(row.capabilities_json),
      lastSeenAt: row.last_seen_at
    }))
  });
}

export async function handleCloudStorageRequest(request: Request, env: CloudStorageEnv): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === API_PREFIX + '/health' && request.method === 'GET') {
    try {
      const result = await env.DB.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('cloud_documents', 'cloud_assets', 'cloud_jobs', 'cloud_job_events', 'cloud_migration_runs', 'cloud_worker_status')"
      ).all<{ name: string }>();
      const readyTables = new Set((result.results ?? []).map((row) => row.name));
      const requiredTables = [
        'cloud_documents',
        'cloud_assets',
        'cloud_jobs',
        'cloud_job_events',
        'cloud_migration_runs',
        'cloud_worker_status'
      ];
      const missingTables = requiredTables.filter((table) => !readyTables.has(table));
      if (missingTables.length > 0) {
        return json({
          ok: false,
          service: 'kantor-ai-cloud-storage',
          database: 'schema_pending',
          missingTables
        }, 503);
      }
      return json({
        ok: true,
        service: 'kantor-ai-cloud-storage',
        database: 'ready',
        schemaVersion: 1,
        storageMode: 'd1-queue-no-r2',
        objectStorage: env.R2_BUCKET ? 'r2_enabled' : 'not_configured'
      });
    } catch {
      return errorResponse('Cloud storage database is not initialized. Apply D1 migrations first.', 503);
    }
  }

  if (!url.pathname.startsWith(API_PREFIX + '/')) return errorResponse('Rute Cloud Storage tidak ditemukan.', 404);
  const auth = await authenticateOwner(request);
  if (isResponse(auth)) return auth;

  const segments = url.pathname.slice((API_PREFIX + '/').length).split('/').map((item) => {
    try { return decodeURIComponent(item); } catch { return ''; }
  });

  if (segments[0] === 'documents') {
    return handleDocumentsRoute(request, env, auth.uid, segments.slice(1));
  }
  if (segments[0] === 'migrations') {
    return handleMigrationRoute(request, env, auth.uid, segments.slice(1));
  }
  if (segments[0] === 'assets') {
    return handleAssetRoute(request, env, auth.uid, segments.slice(1));
  }
  if (segments[0] === 'jobs' && segments.length === 1 && request.method === 'POST') {
    return createJob(request, env, auth.uid);
  }
  if (segments[0] === 'pc' && segments[1] === 'jobs' && segments[2] === 'next' && request.method === 'POST') {
    return leaseNextJob(request, env, auth.uid);
  }
  if (segments[0] === 'pc' && segments[1] === 'jobs' && segments.length === 4 && request.method === 'POST') {
    const phase = segments[3];
    if (phase !== 'complete' && phase !== 'fail') return errorResponse('Status pekerjaan tidak dikenal.', 404);
    return finishJob(request, env, auth.uid, segments[2], phase === 'complete' ? 'completed' : 'failed');
  }
  if (segments[0] === 'pc' && segments[1] === 'status') {
    if (request.method === 'POST') return updateWorkerStatus(request, env, auth.uid);
    if (request.method === 'GET') return listWorkerStatus(env, auth.uid);
  }
  return errorResponse('Rute atau metode Cloud Storage tidak ditemukan.', 404);
}

export async function consumeCloudJobs(batch: QueueBatch<CloudJobQueueMessage>, env: CloudStorageEnv): Promise<void> {
  for (const message of batch.messages) {
    const body = message.body;
    if (!body || !isSafeId(body.jobId) || typeof body.ownerUid !== 'string' || body.ownerUid.length > 128) {
      message.ack();
      continue;
    }
    try {
      const now = new Date().toISOString();
      await env.DB.prepare(
        'UPDATE cloud_jobs SET last_queue_delivery_at = ?, updated_at = ? WHERE job_id = ? AND owner_uid = ?'
      ).bind(now, now, body.jobId, body.ownerUid).run();
      message.ack();
    } catch {
      message.retry({ delaySeconds: 30 });
    }
  }
}
