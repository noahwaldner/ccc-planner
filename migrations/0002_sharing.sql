-- Public share links, derived like halfnarp's hashed_uid: sha256(secret key) as hex.
-- A new login code also gives a new share link (same as halfnarp: new uid -> new hash).
ALTER TABLE users ADD COLUMN share_hash TEXT;
CREATE UNIQUE INDEX users_share_hash ON users(share_hash);

-- hashed_uid of this member's selection on the official halfnarp, once they've created that link.
ALTER TABLE users ADD COLUMN upstream_hash TEXT;
