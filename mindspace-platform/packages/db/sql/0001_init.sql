-- MindSpace PostgreSQL + pgvector Initialization Script
-- Auto-executed on first Postgres container boot via /docker-entrypoint-initdb.d/

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'capture_type') THEN
    CREATE TYPE capture_type AS ENUM ('page', 'region_snip', 'manual');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'capture_status') THEN
    CREATE TYPE capture_status AS ENUM ('streaming', 'queued', 'indexed', 'failed', 'dlq');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'calendar_status') THEN
    CREATE TYPE calendar_status AS ENUM ('pending_approval', 'scheduled', 'completed', 'dismissed');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'task_priority') THEN
    CREATE TYPE task_priority AS ENUM ('low', 'medium', 'high');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ingestion_job_status') THEN
    CREATE TYPE ingestion_job_status AS ENUM ('queued', 'processing', 'completed', 'dlq');
  END IF;
END$$;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  avatar_initial TEXT NOT NULL DEFAULT 'M',
  daily_token_quota INTEGER NOT NULL DEFAULT 250000,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_idx ON users (email);

CREATE TABLE IF NOT EXISTS captures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  normalized_url_hash TEXT NOT NULL,
  url TEXT NOT NULL,
  domain TEXT NOT NULL,
  title TEXT NOT NULL,
  capture_type capture_type NOT NULL DEFAULT 'page',
  scrubbed_text TEXT NOT NULL,
  redaction_count INTEGER NOT NULL DEFAULT 0,
  screenshot_data_url TEXT,
  region_clip_meta JSONB,
  summary_markdown TEXT,
  topics TEXT[] NOT NULL DEFAULT '{}'::text[],
  status capture_status NOT NULL DEFAULT 'streaming',
  cache_hit BOOLEAN NOT NULL DEFAULT FALSE,
  model_used TEXT,
  latency_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS captures_user_idempotency_uidx
  ON captures (user_id, idempotency_key);
CREATE INDEX IF NOT EXISTS captures_normalized_hash_idx
  ON captures (normalized_url_hash);
CREATE INDEX IF NOT EXISTS captures_user_created_idx
  ON captures (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS captures_topics_gin_idx
  ON captures USING GIN (topics);

CREATE TABLE IF NOT EXISTS capture_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  capture_id UUID NOT NULL REFERENCES captures(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL,
  token_count INTEGER NOT NULL DEFAULT 0,
  embedding vector(1536),
  search_vector tsvector GENERATED ALWAYS AS (
    to_tsvector('english', coalesce(content, ''))
  ) STORED,
  source_region JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS capture_chunks_embedding_hnsw_idx
  ON capture_chunks USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
CREATE INDEX IF NOT EXISTS capture_chunks_search_gin_idx
  ON capture_chunks USING GIN (search_vector);
CREATE INDEX IF NOT EXISTS capture_chunks_capture_idx
  ON capture_chunks (capture_id, chunk_index);

CREATE TABLE IF NOT EXISTS capture_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_capture_id UUID NOT NULL REFERENCES captures(id) ON DELETE CASCADE,
  target_capture_id UUID NOT NULL REFERENCES captures(id) ON DELETE CASCADE,
  shared_topic TEXT NOT NULL,
  similarity_score REAL NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS capture_links_pair_uidx
  ON capture_links (source_capture_id, target_capture_id, shared_topic);

CREATE TABLE IF NOT EXISTS calendar_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  capture_id UUID REFERENCES captures(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  location TEXT,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  status calendar_status NOT NULL DEFAULT 'pending_approval',
  priority task_priority NOT NULL DEFAULT 'medium',
  reminder_minutes_before INTEGER NOT NULL DEFAULT 15,
  notified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS calendar_events_user_window_idx
  ON calendar_events (user_id, start_at, end_at);
CREATE INDEX IF NOT EXISTS calendar_events_status_idx
  ON calendar_events (status, start_at);

CREATE TABLE IF NOT EXISTS ingestion_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  capture_id UUID NOT NULL REFERENCES captures(id) ON DELETE CASCADE,
  queue_name TEXT NOT NULL DEFAULT 'capture-slow-path',
  bull_job_id TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  status ingestion_job_status NOT NULL DEFAULT 'queued',
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ingestion_jobs_capture_idx ON ingestion_jobs (capture_id);
CREATE INDEX IF NOT EXISTS ingestion_jobs_status_idx ON ingestion_jobs (status);

-- Seed default local workspace user for zero-friction onboarding
INSERT INTO users (id, email, name, avatar_initial)
VALUES ('00000000-0000-4000-8000-000000000001', 'workspace@mindspace.local', 'MindSpace User', 'M')
ON CONFLICT (email) DO NOTHING;
