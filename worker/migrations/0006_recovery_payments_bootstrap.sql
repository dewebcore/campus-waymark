-- Additive only. Apply before deploying the Worker that uses it.
ALTER TABLE users ADD COLUMN email_verified_at TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS recovery_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK(purpose IN ('reset','verify_email')),
  channel TEXT NOT NULL CHECK(channel IN ('offline','email')),
  token_hash TEXT NOT NULL UNIQUE,
  issued_by TEXT REFERENCES users(id),
  claim_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT NOT NULL,
  used_at TEXT NOT NULL DEFAULT '',
  revoked_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS recovery_tokens_user ON recovery_tokens(user_id,purpose,used_at,revoked_at);

-- Singleton: the first platform owner can be claimed exactly once.
CREATE TABLE IF NOT EXISTS owner_claim (
  id INTEGER PRIMARY KEY CHECK(id=1),
  user_id TEXT NOT NULL REFERENCES users(id),
  claim_id TEXT NOT NULL,
  claimed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS payment_records_user ON payment_records(user_id,created_at);
CREATE INDEX IF NOT EXISTS payment_records_tenant ON payment_records(university_id,status,created_at);
