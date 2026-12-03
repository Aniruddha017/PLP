from pydantic import BaseModel, Field


class NextSubjectRequest(BaseModel):
    """
    Optional overrides for predicting the next CS subject to study.
    When omitted for an authenticated user, state is automatically hydrated
    from Supabase profiles, student_topic_mastery, quiz_attempts, and conversations.
    """

    mastery_by_subject: dict[str, float] | None = Field(
        default=None,
        description="Optional mapping of subject ID or subject name -> mastery percentage (0-100)",
    )
    studied_subjects: list[str] | None = Field(
        default=None,
        description="Optional list of completed subject IDs or names (treated as >=75% mastery if not in mastery_by_subject)",
    )
    last_subject: str | None = Field(default=None, description="Most recently studied subject ID or name")
    second_last_subject: str | None = Field(default=None, description="Previously studied subject ID or name")
    year_of_study: int | None = Field(default=None, ge=1, le=4)
    semester: int | None = Field(default=None, ge=1, le=8)
    programming_proficiency: str | None = Field(default=None)
    daily_learning_hours: float | None = Field(default=None, ge=0.25, le=12.0)
    recent_quiz_avg: float | None = Field(default=None, ge=0.0, le=100.0)
    primary_goal: str | None = Field(default=None)
    learning_approach: str | None = Field(default=None)
    top_k: int = Field(default=3, ge=1, le=10)


class SubjectRecommendationItem(BaseModel):
    subject_id: str
    subject_name: str
    course_code: str | None = None
    year: int
    semester_recommended: int
    confidence: float = Field(..., description="Model confidence percentage (0-100)")
    current_mastery: float = Field(default=0.0, description="Student's current mastery in this subject (0-100)")
    prerequisites_met: bool = True
    satisfied_prerequisites: list[str] = Field(default_factory=list)
    missing_prerequisites: list[str] = Field(default_factory=list)
    is_flow_continuation: bool = False
    reasons: list[str] = Field(default_factory=list)
    factor_breakdown: dict[str, float] = Field(default_factory=dict)
    recommended_topic: dict | None = None
    days_to_exam: int | None = None


class NextSubjectResponse(BaseModel):
    recommended_subject: SubjectRecommendationItem | None = None
    recommendations: list[SubjectRecommendationItem] = Field(default_factory=list)
    completed_subjects: list[str] = Field(default_factory=list)
    in_progress_subjects: list[str] = Field(default_factory=list)
    last_studied_subject: str | None = None
    model_name: str = "XGBoost Prerequisite-Aware Classifier"
    data_source: str = "supabase_live"
