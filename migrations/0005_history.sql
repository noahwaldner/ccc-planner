-- History for Admin -> Stats. Picks are stored as add/remove events (delta +1 / -1), written when a member saves.
CREATE TABLE pick_events (
  user_id TEXT NOT NULL,
  talk_id TEXT NOT NULL,
  delta   INTEGER NOT NULL,           -- +1 picked, -1 unpicked
  at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX pick_events_user ON pick_events(user_id);
CREATE INDEX pick_events_at ON pick_events(at);

CREATE TABLE login_events (
  user_id TEXT NOT NULL,
  at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX login_events_at ON login_events(at);

-- Backfill: today's picks as of their last change, and each member's last login.
INSERT INTO pick_events (user_id, talk_id, delta, at)
  SELECT u.id, CAST(j.value AS TEXT), 1, u.updated_at FROM users u, json_each(u.talk_ids) j;
INSERT INTO login_events (user_id, at)
  SELECT id, last_login_at FROM users WHERE last_login_at IS NOT NULL;
