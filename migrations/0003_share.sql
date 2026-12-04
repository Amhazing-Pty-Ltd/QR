-- Public share links, one per shared code. The slug is the credential: 144
-- random bits, so it can't be guessed, and anyone who has it can view the
-- code. Revoking deletes the row, so there is no "revoked" flag to forget.
-- Deleting the code or the account deletes the share with it.
CREATE TABLE code_share (
  slug TEXT NOT NULL PRIMARY KEY,
  code_id TEXT NOT NULL UNIQUE REFERENCES saved_code ("id") ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  -- 1 = show the owner's display name on the shared page. Off by default.
  show_name INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX code_share_user_idx ON code_share (user_id);
