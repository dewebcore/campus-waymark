-- Additive only.
-- Owner provisioning: remember which bootstrap secret was consumed (hash only) so rotating it re-enables recovery.
ALTER TABLE owner_claim ADD COLUMN secret_hash TEXT NOT NULL DEFAULT '';

-- Which approved item a payment was for, so verified payments can grant entitlements.
ALTER TABLE payment_records ADD COLUMN item_id TEXT NOT NULL DEFAULT '';

-- Plans hold limits only. Prices live in PAYMENT_ITEMS (server configuration), never here.
CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  ai_requests_per_month INTEGER NOT NULL CHECK(ai_requests_per_month>=0),
  premium INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO plans(id,name,ai_requests_per_month,premium) VALUES ('free','Free',20,0),('premium','Premium',300,1);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES plans(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','cancelled')),
  starts_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  payment_id TEXT UNIQUE REFERENCES payment_records(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS subscriptions_user ON subscriptions(user_id,status,expires_at);

CREATE TABLE IF NOT EXISTS usage_counters (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period TEXT NOT NULL,
  feature TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(user_id,period,feature)
);

-- Cost monitoring. Prompts and answers are never stored here.
CREATE TABLE IF NOT EXISTS ai_usage_log (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  university_id TEXT NOT NULL,
  feature TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  outcome TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ai_usage_log_time ON ai_usage_log(created_at);
