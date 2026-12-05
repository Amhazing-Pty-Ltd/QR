-- Bookmarks: addresses read from QR codes with the scanner, kept so they
-- show up on every device the owner signs in on (scan on the phone, open on
-- the laptop). http(s) addresses only, validated like a saved code's. One row
-- per address per user: scanning the same code again moves it to the top.
-- Hangs off "user" with ON DELETE CASCADE like everything else, so deleting
-- the account deletes every bookmark in the same statement.
CREATE TABLE bookmark (
  id TEXT NOT NULL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX bookmark_user_url ON bookmark (user_id, url);
CREATE INDEX bookmark_user_idx ON bookmark (user_id, created_at);
