-- Members choose whether their picks show up in the Team view (default: yes).
ALTER TABLE users ADD COLUMN share_with_team INTEGER NOT NULL DEFAULT 1;
