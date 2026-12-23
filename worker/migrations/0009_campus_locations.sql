-- Additive. Campus locations are tenant scoped and start empty: no coordinates are shipped or assumed.
CREATE TABLE IF NOT EXISTS campus_locations (
  id TEXT PRIMARY KEY,
  university_id TEXT NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('faculty','department','lecture_theatre','office','library','hostel','health','food','worship','sports','bank_atm','transport','gate','landmark','other')),
  description TEXT NOT NULL DEFAULT '',
  aliases TEXT NOT NULL DEFAULT '',
  lat REAL NOT NULL CHECK(lat BETWEEN -90 AND 90),
  lng REAL NOT NULL CHECK(lng BETWEEN -180 AND 180),
  source TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK(verification_status IN ('unverified','verified')),
  verified_by TEXT REFERENCES users(id),
  verified_at TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','removed')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS campus_locations_tenant ON campus_locations(university_id,status,name);
