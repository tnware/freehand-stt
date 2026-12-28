-- +goose Up
-- 2 was the default. Measured with Nemotron, 1 recognises the listed names
-- about as often and no longer changes words that were said correctly. Other
-- values were chosen on purpose.
UPDATE vocabulary_settings SET boost = 1 WHERE boost = 2;

-- +goose Down
SELECT 1;
