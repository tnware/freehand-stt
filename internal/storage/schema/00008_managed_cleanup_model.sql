-- +goose Up
ALTER TABLE managed_runtime_instances ADD COLUMN cleanup_model TEXT NOT NULL DEFAULT '' CHECK(length(cleanup_model) <= 128 AND (cleanup_model = '' OR provider = 'llama-cpp'));

-- +goose Down
ALTER TABLE managed_runtime_instances DROP COLUMN cleanup_model;
