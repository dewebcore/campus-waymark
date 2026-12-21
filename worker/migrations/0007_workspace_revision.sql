-- Additive. Lets workspace sync detect another device's newer save instead of overwriting it.
ALTER TABLE users ADD COLUMN workspace_rev INTEGER NOT NULL DEFAULT 0;
