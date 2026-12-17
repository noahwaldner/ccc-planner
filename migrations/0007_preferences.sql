-- Per-member view settings (e.g. "Show unselected", "Show free time"), so they follow you across devices.
-- JSON object; unknown keys are ignored, missing keys fall back to the app's defaults.
ALTER TABLE users ADD COLUMN preferences TEXT NOT NULL DEFAULT '{}';
