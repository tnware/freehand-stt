-- +goose Up
ALTER TABLE managed_runtime_instances ADD COLUMN diarization_model TEXT NOT NULL DEFAULT ''
    CHECK(length(diarization_model) <= 128 AND (diarization_model = '' OR provider = 'nemo-speech-cpp'));

-- +goose Down
ALTER TABLE managed_runtime_instances DROP COLUMN diarization_model;
