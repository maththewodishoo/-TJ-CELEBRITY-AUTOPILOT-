-- TJ CELEBRITY CONTENT AUTOPILOT: discovery, AI content, Buffer publishing and agent state.
-- Every table is workspace-scoped like the rest of Postflare.

CREATE TABLE celebrity_sources (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  name TEXT NOT NULL,
  photo_url TEXT,
  x_handle TEXT,
  instagram TEXT,
  tiktok TEXT,
  facebook TEXT,
  youtube TEXT,
  rss_url TEXT,
  other_sources TEXT NOT NULL DEFAULT '[]', -- JSON array of {label, url}
  verification TEXT NOT NULL DEFAULT 'unverified', -- unverified | verified
  notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX celebrity_sources_ws ON celebrity_sources (workspace_id, created_at);

CREATE TABLE discovered_posts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  source_id TEXT NOT NULL REFERENCES celebrity_sources(id) ON DELETE CASCADE,
  platform TEXT NOT NULL, -- rss | x | instagram | tiktok | facebook | youtube | other
  url TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  published_at INTEGER,
  media_url TEXT,
  media_kind TEXT, -- image | video | unknown
  engagement TEXT NOT NULL DEFAULT '{}',
  permission TEXT NOT NULL DEFAULT 'unverified', -- unverified | owned | permitted | denied
  imported_media_id TEXT,
  dedupe_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (workspace_id, dedupe_key)
);
CREATE INDEX discovered_posts_ws ON discovered_posts (workspace_id, created_at);
CREATE INDEX discovered_posts_source ON discovered_posts (source_id);

CREATE TABLE ai_captions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  media_id TEXT,
  discovered_id TEXT,
  style TEXT NOT NULL,
  caption TEXT NOT NULL,
  alternative TEXT,
  description TEXT,
  hashtags TEXT NOT NULL DEFAULT '[]',
  hook TEXT,
  per_platform TEXT NOT NULL DEFAULT '{}',
  cta TEXT,
  attribution TEXT,
  provider TEXT,
  model TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX ai_captions_ws ON ai_captions (workspace_id, created_at);

CREATE TABLE autopilot_posts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  media_id TEXT,
  discovered_id TEXT,
  caption TEXT NOT NULL,
  hashtags TEXT NOT NULL DEFAULT '[]',
  channel_ids TEXT NOT NULL DEFAULT '[]', -- Buffer channel ids
  status TEXT NOT NULL DEFAULT 'draft', -- draft | pending_approval | approved | submitting | submitted | scheduled | publishing | published | failed
  scheduled_at INTEGER,
  buffer_post_id TEXT,
  buffer_status TEXT,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX autopilot_posts_ws ON autopilot_posts (workspace_id, created_at);
CREATE INDEX autopilot_posts_status ON autopilot_posts (workspace_id, status, scheduled_at);

CREATE TABLE buffer_channels (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  name TEXT NOT NULL,
  service TEXT NOT NULL,
  avatar TEXT,
  is_queue_paused INTEGER NOT NULL DEFAULT 0,
  synced_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, id)
);

CREATE TABLE automation_settings (
  workspace_id TEXT PRIMARY KEY,
  mode TEXT NOT NULL DEFAULT 'approval', -- approval | automatic
  auto_publish INTEGER NOT NULL DEFAULT 0,
  max_per_day INTEGER NOT NULL DEFAULT 3,
  channel_ids TEXT NOT NULL DEFAULT '[]',
  source_ids TEXT NOT NULL DEFAULT '[]',
  caption_style TEXT NOT NULL DEFAULT 'celebrity_fan',
  hours_start INTEGER NOT NULL DEFAULT 9,
  hours_end INTEGER NOT NULL DEFAULT 21,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  updated_at INTEGER NOT NULL
);

CREATE TABLE agent_tasks (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  instruction TEXT NOT NULL,
  intent TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running', -- running | done | failed
  steps TEXT NOT NULL DEFAULT '[]', -- JSON array of {at, label, status, detail}
  result TEXT,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX agent_tasks_ws ON agent_tasks (workspace_id, created_at);
