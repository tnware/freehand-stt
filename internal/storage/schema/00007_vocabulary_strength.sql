-- +goose Up
-- 3 was the default while managed Nemotron ignored vocabulary. Now that it is
-- applied, 3 adds phrases nobody said. Other values were chosen on purpose.
UPDATE vocabulary_settings SET boost = 2 WHERE boost = 3;

-- +goose Down
SELECT 1;
