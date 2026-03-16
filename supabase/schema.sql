-- ============================================
-- NovaTutor Complete Schema (all iterations)
-- Run this ONCE in the Supabase SQL Editor
-- ============================================

-- Lessons table (core entity for all iterations)
CREATE TABLE IF NOT EXISTS lessons (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    filename        TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'queued'
                    CHECK (status IN (
                        'queued','uploading','uploaded','extracting','extracted',
                        'scripting','scripted','voicing','voiced',
                        'rendering','rendered','quizzing','completed',
                        'failed'
                    )),
    storage_path    TEXT,
    file_size       BIGINT,
    page_count      INTEGER,
    extracted_text  TEXT,
    script_data     JSONB,
    multimodal_index JSONB,
    real_world_context JSONB,
    live_session_state JSONB,
    audio_paths     JSONB,
    video_path      TEXT,
    video_duration  FLOAT,
    quiz_data       JSONB,
    processing_time FLOAT,
    error_message   TEXT,
    error_stage     TEXT,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ DEFAULT NOW()
);

-- Chat history for AI tutor
CREATE TABLE IF NOT EXISTS chat_history (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lesson_id   UUID REFERENCES lessons(id) ON DELETE CASCADE,
    role        TEXT NOT NULL CHECK (role IN ('user','assistant')),
    content     TEXT NOT NULL,
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Quiz results
CREATE TABLE IF NOT EXISTS quiz_results (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lesson_id   UUID REFERENCES lessons(id) ON DELETE CASCADE,
    answers     JSONB NOT NULL,
    score       INTEGER,
    total       INTEGER,
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_lessons_status ON lessons(status);
CREATE INDEX IF NOT EXISTS idx_lessons_created_at ON lessons(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_lesson ON chat_history(lesson_id, created_at);
CREATE INDEX IF NOT EXISTS idx_quiz_lesson ON quiz_results(lesson_id);

CREATE TABLE IF NOT EXISTS lesson_assets (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lesson_id   UUID REFERENCES lessons(id) ON DELETE CASCADE,
    asset_type  TEXT NOT NULL CHECK (asset_type IN ('scene_loop','page_image','embedding_stub')),
    scene_num   INTEGER,
    page_num    INTEGER,
    storage_path TEXT,
    metadata    JSONB,
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lesson_assets_lesson ON lesson_assets(lesson_id, asset_type);

CREATE TABLE IF NOT EXISTS lesson_embeddings (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lesson_id     UUID REFERENCES lessons(id) ON DELETE CASCADE,
    page_num      INTEGER NOT NULL,
    content_type  TEXT NOT NULL CHECK (content_type IN ('text','image','query')),
    embedding     JSONB NOT NULL,
    content_text  TEXT,
    image_path    TEXT,
    metadata      JSONB,
    created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lesson_embeddings_lesson ON lesson_embeddings(lesson_id, page_num, content_type);

-- Auto-update trigger for updated_at
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_lessons_updated_at ON lessons;
CREATE TRIGGER update_lessons_updated_at
    BEFORE UPDATE ON lessons
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- Storage buckets
INSERT INTO storage.buckets (id, name, public)
VALUES ('pdfs', 'pdfs', false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('audio', 'audio', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('video', 'video', true)
ON CONFLICT (id) DO NOTHING;

-- Row Level Security (open for now, auth in future)
ALTER TABLE lessons ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
    CREATE POLICY "Allow all on lessons" ON lessons FOR ALL USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE chat_history ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
    CREATE POLICY "Allow all on chat_history" ON chat_history FOR ALL USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE quiz_results ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
    CREATE POLICY "Allow all on quiz_results" ON quiz_results FOR ALL USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE lesson_assets ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
    CREATE POLICY "Allow all on lesson_assets" ON lesson_assets FOR ALL USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE lesson_embeddings ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
    CREATE POLICY "Allow all on lesson_embeddings" ON lesson_embeddings FOR ALL USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Storage policies
DO $$ BEGIN
    CREATE POLICY "Allow all uploads" ON storage.objects
        FOR INSERT WITH CHECK (bucket_id IN ('pdfs','audio','video'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE POLICY "Allow all updates" ON storage.objects
        FOR UPDATE USING (bucket_id IN ('pdfs','audio','video'))
        WITH CHECK (bucket_id IN ('pdfs','audio','video'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE POLICY "Allow all deletes" ON storage.objects
        FOR DELETE USING (bucket_id IN ('pdfs','audio','video'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE POLICY "Allow all reads" ON storage.objects
        FOR SELECT USING (bucket_id IN ('pdfs','audio','video'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
