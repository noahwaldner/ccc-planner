-- Talks a member has starred among their picks: the "must-see" ones, to fall back on when picks
-- overlap and one has to go. JSON array of halfnarp event_ids, always a subset of talk_ids
-- (savePicks drops stars whose talk is no longer picked).
ALTER TABLE users ADD COLUMN favourites TEXT NOT NULL DEFAULT '[]';
