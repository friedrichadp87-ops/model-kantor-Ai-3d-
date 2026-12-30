-- Cloudflare storage foundation for Kantor AI 3D.
-- Firestore remains untouched during the dual-run/migration phase.
CREATE TABLE IF NOT EXISTS cloud_documents (
  owner_uid TEXT NOT NULL,
  collection_name TEXT NOT NULL,
  document_id TEXT NOT NULL,
  data_json TEXT NOT NULL,
  source_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_uid, collection_name, document_id)
);

CREATE INDEX IF NOT EXISTS idx_cloud_documents_owner_collection_updated
  ON cloud_documents(owner_uid, collection_name, updated_at DESC);

CREATE TABLE IF NOT EXISTS cloud_assets (
  asset_id TEXT PRIMARY KEY,
  owner_uid TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  etag TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cloud_assets_owner_created
  ON cloud_assets(owner_uid, created_at DESC);

CREATE TABLE IF NOT EXISTS cloud_jobs (
  job_id TEXT PRIMARY KEY,
  owner_uid TEXT NOT NULL,
  job_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'leased', 'completed', 'failed', 'cancelled')),
  priority INTEGER NOT NULL DEFAULT 3 CHECK (priority BETWEEN 1 AND 5),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  scheduled_at TEXT NOT NULL,
  lease_token TEXT,
  lease_expires_at TEXT,
  result_json TEXT,
  error_message TEXT,
  last_queue_delivery_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cloud_jobs_owner_status_schedule
  ON cloud_jobs(owner_uid, status, scheduled_at, priority DESC, created_at ASC);

CREATE TABLE IF NOT EXISTS cloud_job_events (
  event_id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  owner_uid TEXT NOT NULL,
  phase TEXT NOT NULL,
  event_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cloud_job_events_owner_created
  ON cloud_job_events(owner_uid, created_at DESC);

CREATE TABLE IF NOT EXISTS cloud_migration_runs (
  run_id TEXT PRIMARY KEY,
  owner_uid TEXT NOT NULL,
  source TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
  collections_json TEXT NOT NULL DEFAULT '[]',
  counts_json TEXT NOT NULL DEFAULT '{}',
  error_message TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_cloud_migration_owner_started
  ON cloud_migration_runs(owner_uid, started_at DESC);

CREATE TABLE IF NOT EXISTS cloud_worker_status (
  owner_uid TEXT NOT NULL,
  device_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('online', 'offline', 'busy', 'idle')),
  platform TEXT NOT NULL DEFAULT '',
  capabilities_json TEXT NOT NULL DEFAULT '[]',
  last_seen_at TEXT NOT NULL,
  PRIMARY KEY (owner_uid, device_id)
);
