-- Security hardening (audit, Nov 2026).

-- 1. History as one row per member per day (upserted), instead of one row per added/removed talk.
--    Bounds writes to 1 row per save, so a member can't burn the D1 write quota by swapping lots of picks.
CREATE TABLE pick_daily (
  user_id TEXT NOT NULL,
  day     TEXT NOT NULL,     -- YYYY-MM-DD in the conference timezone
  picks   INTEGER NOT NULL,  -- number of picks at the end of that day
  PRIMARY KEY (user_id, day)
);
INSERT INTO pick_daily (user_id, day, picks)
  SELECT user_id, substr(at, 1, 10), SUM(delta) OVER (PARTITION BY user_id ORDER BY at ROWS UNBOUNDED PRECEDING)
    FROM pick_events WHERE 1
  ON CONFLICT (user_id, day) DO UPDATE SET picks = excluded.picks;
DROP TABLE pick_events;
DROP TABLE login_events;

-- 2. Server-side session revocation: bumping this logs a member out on all devices.
ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0;

-- 3. Share hashes are now keyed with the server secret (not reversible offline); recomputed on next load.
UPDATE users SET share_hash = NULL;
