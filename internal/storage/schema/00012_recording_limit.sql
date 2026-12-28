-- +goose Up
-- The limit no longer depends on splitting: live recordings can use all of it,
-- and Freehand shortens it for a recording sent in one request.
ALTER TABLE preferences_settings ADD COLUMN recording_limit_seconds INTEGER NOT NULL DEFAULT 120 CHECK (recording_limit_seconds BETWEEN 1 AND 3600);
UPDATE preferences_settings SET recording_limit_seconds = max_duration_seconds;
ALTER TABLE preferences_settings DROP COLUMN max_duration_seconds;
ALTER TABLE preferences_settings RENAME COLUMN recording_limit_seconds TO max_duration_seconds;

-- +goose Down
ALTER TABLE preferences_settings ADD COLUMN recording_limit_seconds INTEGER NOT NULL DEFAULT 120 CHECK (recording_limit_seconds BETWEEN 1 AND CASE WHEN silence_splitting=1 THEN 3600 ELSE 262 END);
UPDATE preferences_settings SET recording_limit_seconds = CASE WHEN silence_splitting=1 THEN max_duration_seconds ELSE min(max_duration_seconds, 262) END;
ALTER TABLE preferences_settings DROP COLUMN max_duration_seconds;
ALTER TABLE preferences_settings RENAME COLUMN recording_limit_seconds TO max_duration_seconds;
