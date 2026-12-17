-- One row per member. The admin creates members; each gets a login code that works on all
-- their devices. `login_key` is the secret part of that code (the rest is an HMAC checksum).
CREATE TABLE users (
  id                  TEXT PRIMARY KEY,                 -- public, stable (team view, exports)
  event_id            TEXT NOT NULL,                    -- e.g. "40C3", from config
  name                TEXT NOT NULL,                    -- set by the admin
  login_key           TEXT NOT NULL UNIQUE,
  talk_ids            TEXT NOT NULL DEFAULT '[]',       -- JSON array of halfnarp event_ids
  upstream_update_url TEXT,                             -- set when votes are forwarded upstream
  revoked_at          TEXT,                             -- blocked members can't log in
  last_login_at       TEXT,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Names are unique per event (case-insensitive) so people can tell each other apart.
CREATE UNIQUE INDEX users_event_name ON users(event_id, lower(trim(name)));
