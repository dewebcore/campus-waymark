-- Additive only. Study materials hold extracted text; original files are not stored (no object storage is configured).
CREATE TABLE IF NOT EXISTS study_materials (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  university_id TEXT NOT NULL REFERENCES universities(id),
  title TEXT NOT NULL,
  course TEXT NOT NULL DEFAULT '',
  topic TEXT NOT NULL DEFAULT '',
  semester TEXT NOT NULL DEFAULT '',
  session TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL CHECK(source_type IN ('text','pdf','image')),
  file_name TEXT NOT NULL DEFAULT '',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS study_materials_owner ON study_materials(user_id,university_id,updated_at);

CREATE TABLE IF NOT EXISTS study_outputs (
  id TEXT PRIMARY KEY,
  material_id TEXT NOT NULL REFERENCES study_materials(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('summary','notes','concepts','flashcards','quiz','schedule')),
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS study_outputs_material ON study_outputs(material_id,created_at);

CREATE TABLE IF NOT EXISTS study_questions (
  id TEXT PRIMARY KEY,
  material_id TEXT NOT NULL REFERENCES study_materials(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  citations TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS study_questions_material ON study_questions(material_id,created_at);

CREATE TABLE IF NOT EXISTS study_progress (
  output_id TEXT NOT NULL REFERENCES study_outputs(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_index INTEGER NOT NULL CHECK(item_index>=0),
  state TEXT NOT NULL CHECK(state IN ('known','review','correct','wrong')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(output_id,user_id,item_index)
);
