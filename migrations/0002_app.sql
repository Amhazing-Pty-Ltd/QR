-- App tables. Both hang off "user" with ON DELETE CASCADE, so deleting an
-- account (DELETE /api/me) removes everything the user ever stored in one
-- statement. D1 enforces foreign keys.
CREATE TABLE saved_code (
  id TEXT NOT NULL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX saved_code_user_idx ON saved_code (user_id, updated_at);

CREATE TABLE profile (
  user_id TEXT NOT NULL PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  display_name TEXT,
  -- Must be one of this user's own codes (checked in worker/routes/me.ts).
  default_code_id TEXT REFERENCES saved_code ("id") ON DELETE SET NULL,
  style TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);
