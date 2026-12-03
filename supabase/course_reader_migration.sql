-- ==============================================================================
-- COURSE READER & CONTENT CACHING MIGRATION
-- 1. Adds cached_content JSONB column to public.syllabus_topics
-- 2. Adds public.student_topic_notes for personal student markdown notes
-- ==============================================================================

-- 1. Cache generated chapter content on uploaded syllabus topics
ALTER TABLE public.syllabus_topics
    ADD COLUMN IF NOT EXISTS cached_content JSONB DEFAULT NULL;

-- 2. Personal student notes per subject & topic (non-AI)
CREATE TABLE IF NOT EXISTS public.student_topic_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    subject TEXT NOT NULL,
    topic_name TEXT NOT NULL,
    notes_markdown TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    CONSTRAINT uq_user_subject_topic_note UNIQUE (user_id, subject, topic_name)
);

CREATE INDEX IF NOT EXISTS idx_student_topic_notes_user
    ON public.student_topic_notes(user_id, subject);

DROP TRIGGER IF EXISTS trg_student_topic_notes_updated_at ON public.student_topic_notes;
CREATE TRIGGER trg_student_topic_notes_updated_at
    BEFORE UPDATE ON public.student_topic_notes
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at_timestamp();

-- 3. Row Level Security (RLS)
ALTER TABLE public.student_topic_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notes_own" ON public.student_topic_notes;
CREATE POLICY "notes_own" ON public.student_topic_notes
    FOR ALL
    TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

-- 4. Grants
GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_topic_notes TO authenticated;
GRANT ALL ON public.student_topic_notes TO service_role;

NOTIFY pgrst, 'reload schema';
