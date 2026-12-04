-- Memorable share addresses: qr.amhazing.com/@handle/name.
--
-- A handle is public by design: it is the address of the codes you choose to
-- share. Sharing is off for every code until its owner turns it on (one
-- code_share row per shared code), and /@handle lists only those codes.
-- Additive only: code_share rows from 0003 have no name and are never shown.
ALTER TABLE profile ADD COLUMN handle TEXT;
CREATE UNIQUE INDEX profile_handle_idx ON profile (handle);
-- 1 = share each newly saved code straight away. Off by default.
ALTER TABLE profile ADD COLUMN share_by_default INTEGER NOT NULL DEFAULT 0;

ALTER TABLE code_share ADD COLUMN name TEXT;
CREATE UNIQUE INDEX code_share_user_name_idx ON code_share (user_id, name);
