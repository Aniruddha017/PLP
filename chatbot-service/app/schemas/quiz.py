from pydantic import BaseModel, Field


class QuizQuestion(BaseModel):
    id: int
    question_type: str = "mcq"  # mcq, msq, true_false, fill_blank, code_output
    difficulty: str = "medium"  # easy, medium, hard
    question: str
    code_snippet: str = ""
    options: list[str] = Field(default_factory=list)
    correct_option_index: int | None = None
    correct_option_indices: list[int] = Field(default_factory=list)
    correct_answer: str = ""
    acceptable_answers: list[str] = Field(default_factory=list)
    hint: str = ""
    explanation: str
    key_formula: str = ""
    # Adaptive AKTU metadata (optional for backwards compatibility)
    unit_number: int | None = None
    topic_name: str = ""
    co_tag: str = ""
    bloom_level: str = ""
    marks: int | None = None
    exam_session: str = ""
    marking_scheme: list[str] = Field(default_factory=list)


class QuizGenerateRequest(BaseModel):
    subject: str
    topic: str
    difficulty: str = "medium"  # easy, medium, hard, mixed
    question_count: int = 8
    conversation_id: str | None = None
    mode: str = "topic"  # topic | pyq | weak_area | revision


class QuizGenerateResponse(BaseModel):
    subject: str
    topic: str
    difficulty: str
    questions: list[QuizQuestion]


class StudentAnswer(BaseModel):
    question_id: int
    selected_option_index: int | None = None
    selected_option_indices: list[int] = Field(default_factory=list)
    text_answer: str | None = None


class QuizEvaluateRequest(BaseModel):
    subject: str
    topic: str
    conversation_id: str | None = None
    source_type: str = "concept_quiz"  # concept_quiz | pyq
    questions: list[QuizQuestion]
    student_answers: list[StudentAnswer]


class QuizEvaluateResponse(BaseModel):
    subject: str
    topic: str
    score: int
    total: int
    percentage: int
    new_mastery_percentage: int
    feedback_summary: str
    details: list[dict] = Field(default_factory=list)
    conceptual_score: float | None = None
    application_score: float | None = None
    pyq_score: float | None = None
    interval_days: int | None = None
    mistakes_logged: int = 0
