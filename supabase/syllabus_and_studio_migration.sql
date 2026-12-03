-- ==============================================================================
-- SYLLABUS OPTIMIZATION, DUAL CHAT STUDIO & COURSE PDF EXPORT MIGRATION
-- Adds custom_syllabi, syllabus_units, syllabus_topics, and conversation chat_type
-- ==============================================================================

-- 1. Custom University Syllabi
CREATE TABLE IF NOT EXISTS public.custom_syllabi (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    subject_name TEXT NOT NULL,
    course_code TEXT DEFAULT '',
    academic_year SMALLINT CHECK (academic_year BETWEEN 1 AND 4),
    semester SMALLINT CHECK (semester BETWEEN 1 AND 8),
    university_name TEXT DEFAULT '',
    recommended_textbooks JSONB DEFAULT '[]'::jsonb,
    lab_experiments JSONB DEFAULT '[]'::jsonb,
    raw_document_id UUID REFERENCES public.student_documents(id) ON DELETE SET NULL,
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_custom_syllabi_user_active
    ON public.custom_syllabi(user_id, is_active, created_at DESC);

-- 2. Syllabus Units
CREATE TABLE IF NOT EXISTS public.syllabus_units (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    syllabus_id UUID NOT NULL REFERENCES public.custom_syllabi(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    unit_number INT NOT NULL,
    title TEXT NOT NULL,
    weightage_percent INT DEFAULT 20,
    hours_allocated INT DEFAULT 10,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_syllabus_units_syllabus
    ON public.syllabus_units(syllabus_id, unit_number ASC);

-- 3. Syllabus Topics
CREATE TABLE IF NOT EXISTS public.syllabus_topics (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    unit_id UUID NOT NULL REFERENCES public.syllabus_units(id) ON DELETE CASCADE,
    syllabus_id UUID NOT NULL REFERENCES public.custom_syllabi(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    topic_name TEXT NOT NULL,
    order_index INT NOT NULL DEFAULT 1,
    subtopics JSONB DEFAULT '[]'::jsonb,
    importance_level TEXT CHECK (importance_level IN ('high', 'medium', 'low')) DEFAULT 'medium',
    mastery_percentage INT DEFAULT 0 CHECK (mastery_percentage BETWEEN 0 AND 100),
    cached_content JSONB DEFAULT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_syllabus_topics_unit
    ON public.syllabus_topics(unit_id, order_index ASC);

CREATE INDEX IF NOT EXISTS idx_syllabus_topics_syllabus
    ON public.syllabus_topics(syllabus_id, order_index ASC);

-- 4. Differentiated Chat Architecture on public.conversations
ALTER TABLE public.conversations
    ADD COLUMN IF NOT EXISTS chat_type TEXT DEFAULT 'general'
    CHECK (chat_type IN ('general', 'subject_topic'));

ALTER TABLE public.conversations
    ADD COLUMN IF NOT EXISTS syllabus_topic_id UUID
    REFERENCES public.syllabus_topics(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_type_user
    ON public.conversations(user_id, chat_type, updated_at DESC);

-- 5. Row Level Security (RLS)
ALTER TABLE public.custom_syllabi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.syllabus_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.syllabus_topics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage own syllabi" ON public.custom_syllabi;
CREATE POLICY "Users can manage own syllabi" ON public.custom_syllabi
    FOR ALL
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can manage own syllabus units" ON public.syllabus_units;
CREATE POLICY "Users can manage own syllabus units" ON public.syllabus_units
    FOR ALL
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can manage own syllabus topics" ON public.syllabus_topics;
CREATE POLICY "Users can manage own syllabus topics" ON public.syllabus_topics
    FOR ALL
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.custom_syllabi TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.syllabus_units TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.syllabus_topics TO authenticated;

GRANT ALL ON public.custom_syllabi TO service_role;
GRANT ALL ON public.syllabus_units TO service_role;
GRANT ALL ON public.syllabus_topics TO service_role;

NOTIFY pgrst, 'reload schema';
