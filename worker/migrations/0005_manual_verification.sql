ALTER TABLE users ADD COLUMN verification_status TEXT NOT NULL DEFAULT 'verified' CHECK(verification_status IN ('pending','verified','rejected'));
ALTER TABLE users ADD COLUMN security_question TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN security_answer_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN verified_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'));
ALTER TABLE users ADD COLUMN verification_note TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN verified_by TEXT NOT NULL DEFAULT 'existing-account';
ALTER TABLE users ADD COLUMN security_question_passed_at TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS manual_verification_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  university_id TEXT NOT NULL REFERENCES universities(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  reason TEXT NOT NULL DEFAULT 'New account verification',
  submitted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  reviewed_by TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT NOT NULL DEFAULT '',
  review_note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS manual_verification_queue ON manual_verification_requests(university_id,status,submitted_at);
