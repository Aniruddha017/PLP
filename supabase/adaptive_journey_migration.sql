-- 
-- ADAPTIVE PERSONALIZED LEARNING JOURNEY MIGRATION (AKTU NEP-2020)
-- Safe and idempotent: preserves all existing data and adds journey tables/cols.
-- Run in Supabase Dashboard -> SQL Editor -> Run
-- ==============================================================================

-- 0. Ensure updated_at trigger helper exists (idempotent)
CREATE OR REPLACE FUNCTION public.set_updated_at_timestamp()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. Ensure student_topic_notes exists (in case course_reader_migration was pending)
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

ALTER TABLE public.student_topic_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notes_own" ON public.student_topic_notes;
CREATE POLICY "notes_own" ON public.student_topic_notes
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_topic_notes TO authenticated;
GRANT ALL ON public.student_topic_notes TO service_role;

-- 2. Extend profiles for exam deadlines, learning pace & streak telemetry
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS exam_dates JSONB DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS learning_pace_factor FLOAT DEFAULT 1.0,
    ADD COLUMN IF NOT EXISTS streak_days INT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_study_date DATE;

-- 3. Extend student_topic_mastery for multi-dimensional mastery & SM-2 decay
ALTER TABLE public.student_topic_mastery
    ADD COLUMN IF NOT EXISTS course_code TEXT,
    ADD COLUMN IF NOT EXISTS unit_number SMALLINT,
    ADD COLUMN IF NOT EXISTS syllabus_completed BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS syllabus_completed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS conceptual_score FLOAT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS application_score FLOAT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS pyq_score FLOAT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS ease_factor FLOAT DEFAULT 2.5,
    ADD COLUMN IF NOT EXISTS interval_days INT DEFAULT 1,
    ADD COLUMN IF NOT EXISTS repetition_count INT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS memory_stability FLOAT DEFAULT 2.0,
    ADD COLUMN IF NOT EXISTS questions_answered INT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_practiced_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_topic_mastery_course_code
    ON public.student_topic_mastery(user_id, course_code);

-- 4. Curriculum Courses Catalog (AKTU NEP-2020 CSE Years 1-4)
CREATE TABLE IF NOT EXISTS public.curriculum_courses (
    course_code TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    year SMALLINT NOT NULL CHECK (year BETWEEN 1 AND 4),
    semester SMALLINT NOT NULL CHECK (semester BETWEEN 1 AND 8),
    credits SMALLINT DEFAULT 4,
    category TEXT DEFAULT 'Core',
    ml_graph_id TEXT,
    units JSONB NOT NULL DEFAULT '[]'::jsonb,
    course_outcomes JSONB NOT NULL DEFAULT '[]'::jsonb,
    aliases JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

ALTER TABLE public.curriculum_courses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "curriculum_courses_read" ON public.curriculum_courses;
CREATE POLICY "curriculum_courses_read" ON public.curriculum_courses
    FOR SELECT TO authenticated, anon
    USING (true);

GRANT SELECT ON public.curriculum_courses TO authenticated, anon;
GRANT ALL ON public.curriculum_courses TO service_role;

-- 5. Curriculum Prerequisite DAG Edges
CREATE TABLE IF NOT EXISTS public.curriculum_prerequisites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_code TEXT NOT NULL,
    target_code TEXT NOT NULL,
    relation_type TEXT NOT NULL DEFAULT 'hard' CHECK (relation_type IN ('hard', 'soft', 'unit_bridge')),
    min_mastery_threshold INT DEFAULT 65,
    unit_note TEXT,
    CONSTRAINT uq_prereq_edge UNIQUE (source_code, target_code, relation_type)
);

ALTER TABLE public.curriculum_prerequisites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "curriculum_prereqs_read" ON public.curriculum_prerequisites;
CREATE POLICY "curriculum_prereqs_read" ON public.curriculum_prerequisites
    FOR SELECT TO authenticated, anon
    USING (true);

GRANT SELECT ON public.curriculum_prerequisites TO authenticated, anon;
GRANT ALL ON public.curriculum_prerequisites TO service_role;

-- 6. AKTU PYQ Bank
CREATE TABLE IF NOT EXISTS public.pyq_questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_code TEXT NOT NULL,
    unit_number SMALLINT NOT NULL CHECK (unit_number BETWEEN 1 AND 5),
    topic_name TEXT,
    co_tag TEXT DEFAULT 'CO1',
    bloom_level TEXT DEFAULT 'K2',
    exam_session TEXT DEFAULT 'AKTU 2023-24',
    marks SMALLINT DEFAULT 2 CHECK (marks IN (2, 7, 10)),
    section TEXT DEFAULT 'A',
    question_type TEXT DEFAULT 'mcq',
    difficulty TEXT DEFAULT 'medium',
    question_text TEXT NOT NULL,
    code_snippet TEXT DEFAULT '',
    options JSONB DEFAULT '[]'::jsonb,
    correct_option_index INT,
    correct_option_indices JSONB DEFAULT '[]'::jsonb,
    correct_answer TEXT DEFAULT '',
    acceptable_answers JSONB DEFAULT '[]'::jsonb,
    hint TEXT DEFAULT '',
    explanation TEXT NOT NULL DEFAULT '',
    key_formula TEXT DEFAULT '',
    marking_scheme JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pyq_course_unit
    ON public.pyq_questions(course_code, unit_number);

ALTER TABLE public.pyq_questions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pyq_questions_read" ON public.pyq_questions;
CREATE POLICY "pyq_questions_read" ON public.pyq_questions
    FOR SELECT TO authenticated, anon
    USING (true);

GRANT SELECT ON public.pyq_questions TO authenticated, anon;
GRANT ALL ON public.pyq_questions TO service_role;

-- 7. Checkpoint Assessments (Topic, Weak-Area, PYQ, Revision, Comprehensive Gate)
CREATE TABLE IF NOT EXISTS public.checkpoint_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    course_code TEXT NOT NULL,
    subject_name TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('topic', 'weak_area', 'pyq', 'revision', 'gate')),
    unit_scores JSONB DEFAULT '{}'::jsonb,
    conceptual_pct FLOAT DEFAULT 0,
    applied_pct FLOAT DEFAULT 0,
    pyq_pct FLOAT DEFAULT 0,
    overall_pct FLOAT DEFAULT 0,
    readiness_verdict TEXT DEFAULT 'Developing',
    diagnostics JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_checkpoint_attempts_user_course
    ON public.checkpoint_attempts(user_id, course_code, created_at DESC);

ALTER TABLE public.checkpoint_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "checkpoint_attempts_own" ON public.checkpoint_attempts;
CREATE POLICY "checkpoint_attempts_own" ON public.checkpoint_attempts
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.checkpoint_attempts TO authenticated;
GRANT ALL ON public.checkpoint_attempts TO service_role;

-- 8. Automatic Mistake Bank
CREATE TABLE IF NOT EXISTS public.student_mistakes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    course_code TEXT,
    subject TEXT NOT NULL,
    topic_name TEXT NOT NULL,
    unit_number SMALLINT,
    bloom_level TEXT DEFAULT 'K2',
    error_category TEXT DEFAULT 'conceptual' CHECK (error_category IN ('conceptual', 'code_trace', 'formula', 'edge_case')),
    question_text TEXT NOT NULL,
    question_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    resolved BOOLEAN DEFAULT FALSE NOT NULL,
    retry_success_count INT DEFAULT 0 NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_student_mistakes_user_active
    ON public.student_mistakes(user_id, resolved, subject);

DROP TRIGGER IF EXISTS trg_student_mistakes_updated_at ON public.student_mistakes;
CREATE TRIGGER trg_student_mistakes_updated_at
    BEFORE UPDATE ON public.student_mistakes
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at_timestamp();

ALTER TABLE public.student_mistakes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "student_mistakes_own" ON public.student_mistakes;
CREATE POLICY "student_mistakes_own" ON public.student_mistakes
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_mistakes TO authenticated;
GRANT ALL ON public.student_mistakes TO service_role;

-- 9. Personalized Daily Learning Plans ("What Should I Study Today?")
CREATE TABLE IF NOT EXISTS public.student_daily_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    plan_date DATE NOT NULL,
    mode TEXT DEFAULT 'balanced' CHECK (mode IN ('balanced', 'revision_catchup', 'exam_sprint')),
    budget_minutes INT DEFAULT 90,
    tasks JSONB NOT NULL DEFAULT '[]'::jsonb,
    completed_minutes INT DEFAULT 0,
    reconciled_from DATE,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    CONSTRAINT uq_user_daily_plan UNIQUE (user_id, plan_date)
);

CREATE INDEX IF NOT EXISTS idx_student_daily_plans_user_date
    ON public.student_daily_plans(user_id, plan_date DESC);

DROP TRIGGER IF EXISTS trg_student_daily_plans_updated_at ON public.student_daily_plans;
CREATE TRIGGER trg_student_daily_plans_updated_at
    BEFORE UPDATE ON public.student_daily_plans
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at_timestamp();

ALTER TABLE public.student_daily_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "student_daily_plans_own" ON public.student_daily_plans;
CREATE POLICY "student_daily_plans_own" ON public.student_daily_plans
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_daily_plans TO authenticated;
GRANT ALL ON public.student_daily_plans TO service_role;

NOTIFY pgrst, 'reload schema';
