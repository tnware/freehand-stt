-- +goose Up
ALTER TABLE preferences_settings ADD COLUMN copy_shortcut TEXT NOT NULL DEFAULT '' CHECK (length(CAST(copy_shortcut AS BLOB)) <= 8192);

-- +goose Down
ALTER TABLE preferences_settings DROP COLUMN copy_shortcut;
