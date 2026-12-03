from typing import Any
from pydantic import BaseModel, Field
from app.schemas.quiz import QuizQuestion, StudentAnswer


class CheckpointAssessGenerateRequest(BaseModel):
    mode: str = Field(default="topic", description="topic | weak_area | pyq | revision | gate")
    unit_number: int | None = None
    topic_name: str | None = None
    question_count: int = Field(default=8, ge=4, le=15)


class CheckpointAssessEvaluateRequest(BaseModel):
    mode: str = "topic"
    topic_name: str | None = None
    questions: list[QuizQuestion]
    student_answers: list[StudentAnswer]


class DailyPlanTaskStatusRequest(BaseModel):
    completed: bool


class SyllabusCompleteRequest(BaseModel):
    subject: str
    topic: str
    completed: bool = True
    course_code: str | None = None


class ExamDatesUpdateRequest(BaseModel):
    exam_dates: dict[str, str] = Field(default_factory=dict)


class GenericJsonResponse(BaseModel):
    data: Any = None
