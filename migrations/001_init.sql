-- Instagram-to-Notion sync: initial schema
-- Safe to run multiple times against a fresh database; not idempotent against
-- partial application. Wrap in a migration tool (or a transaction) in production.

CREATE TABLE IF NOT EXISTS instagram_accounts (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instagram_user_id      TEXT NOT NULL UNIQUE,
  username               TEXT NOT NULL,
  encrypted_access_token TEXT NOT NULL,
  token_expires_at       TIMESTAMPTZ,
  connection_status      TEXT NOT NULL DEFAULT 'connected'
                           CHECK (connection_status IN ('connected','expired','revoked','error')),
  last_media_sync_at     TIMESTAMPTZ,
  last_metrics_sync_at   TIMESTAMPTZ,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS instagram_media (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instagram_media_id   TEXT NOT NULL UNIQUE,
  instagram_user_id    TEXT NOT NULL REFERENCES instagram_accounts(instagram_user_id) ON DELETE CASCADE,
  notion_page_id       TEXT,
  media_type           TEXT,
  media_product_type   TEXT,
  caption              TEXT,
  media_url            TEXT,
  thumbnail_url        TEXT,
  permalink            TEXT,
  published_at         TIMESTAMPTZ,
  latest_likes         INTEGER DEFAULT 0,
  latest_comments      INTEGER DEFAULT 0,
  latest_views         INTEGER DEFAULT 0,
  latest_reach         INTEGER DEFAULT 0,
  latest_shares        INTEGER DEFAULT 0,
  latest_saves         INTEGER DEFAULT 0,
  last_synced_at       TIMESTAMPTZ,
  sync_status          TEXT NOT NULL DEFAULT 'pending'
                          CHECK (sync_status IN ('pending','imported','error','stale')),
  last_error           TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_instagram_media_user ON instagram_media (instagram_user_id);
CREATE INDEX IF NOT EXISTS idx_instagram_media_published_at ON instagram_media (published_at);
CREATE INDEX IF NOT EXISTS idx_instagram_media_sync_status ON instagram_media (sync_status);

CREATE TABLE IF NOT EXISTS instagram_metric_snapshots (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instagram_media_id  TEXT NOT NULL REFERENCES instagram_media(instagram_media_id) ON DELETE CASCADE,
  captured_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  likes               INTEGER,
  comments            INTEGER,
  views               INTEGER,
  reach               INTEGER,
  shares              INTEGER,
  saves               INTEGER,
  raw_response_json   JSONB
);

CREATE INDEX IF NOT EXISTS idx_metric_snapshots_media_time
  ON instagram_metric_snapshots (instagram_media_id, captured_at DESC);

CREATE TABLE IF NOT EXISTS instagram_comments (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instagram_comment_id  TEXT NOT NULL UNIQUE,
  instagram_media_id    TEXT NOT NULL REFERENCES instagram_media(instagram_media_id) ON DELETE CASCADE,
  username              TEXT,
  text                  TEXT,
  published_at          TIMESTAMPTZ,
  like_count            INTEGER DEFAULT 0,
  hidden                BOOLEAN DEFAULT FALSE,
  notion_page_id        TEXT,
  last_synced_at        TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_comments_media ON instagram_comments (instagram_media_id);

CREATE TABLE IF NOT EXISTS sync_jobs (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id     UUID REFERENCES instagram_accounts(id) ON DELETE CASCADE,
  media_id       TEXT,
  job_type       TEXT NOT NULL CHECK (job_type IN ('media_discovery','metrics_refresh','comments_sync','manual_sync')),
  status         TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','succeeded','failed')),
  attempts       INTEGER NOT NULL DEFAULT 0,
  error_message  TEXT,
  started_at     TIMESTAMPTZ,
  completed_at   TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sync_jobs_status ON sync_jobs (status, job_type);

-- Requires pgcrypto for gen_random_uuid(); Supabase/Neon have it available by default.
-- If gen_random_uuid() is unavailable, run: CREATE EXTENSION IF NOT EXISTS pgcrypto;
