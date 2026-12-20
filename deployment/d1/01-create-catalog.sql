-- Public editorial catalog. Apply only after inspecting the existing D1 schema.
CREATE TABLE IF NOT EXISTS catalog (
  id TEXT PRIMARY KEY,
  university TEXT NOT NULL,
  area TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Pending',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS catalog_university_area ON catalog(university, area, status);
