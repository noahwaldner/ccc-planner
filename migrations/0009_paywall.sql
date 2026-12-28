-- Admin-only flag: when set, the member sees a blocking "paywall" popup on every page until the admin
-- clears it. 0 = off, 1 = on. No member-facing endpoint writes this column.
ALTER TABLE users ADD COLUMN paywall INTEGER NOT NULL DEFAULT 0;
