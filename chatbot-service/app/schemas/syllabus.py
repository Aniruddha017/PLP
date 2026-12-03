from typing import Any
from pydantic import BaseModel, Field


class SyllabusTopicSchema(BaseModel):
    id: str | None = None
    topic_name: str
    order_index: int = 1
    subtopics: list[str] = Field(default_factory=list)
    importance_level: str = "medium"
    mastery_percentage: int = 0
    cached_content: dict[str, Any] | None = None


class SyllabusUnitSchema(BaseModel):
    id: str | None = None
    unit_number: int
    title: str
    weightage_percent: int = 20
    hours_allocated: int = 10
    topics: list[SyllabusTopicSchema] = Field(default_factory=list)


class SyllabusResponse(BaseModel):
    id: str
    subject_name: str
    course_code: str = ""
    academic_year: int | None = None
    semester: int | None = None
    university_name: str = ""
    recommended_textbooks: list[str] = Field(default_factory=list)
    lab_experiments: list[str] = Field(default_factory=list)
    is_active: bool = True
    units: list[SyllabusUnitSchema] = Field(default_factory=list)
    created_at: str | None = None
