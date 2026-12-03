from fastapi import APIRouter, Depends, Header, HTTPException, Query, status

from app.db.supabase import get_supabase_admin_client, get_supabase_client
from app.schemas.journey import (
    CheckpointAssessEvaluateRequest,
    CheckpointAssessGenerateRequest,
    DailyPlanTaskStatusRequest,
    ExamDatesUpdateRequest,
    SyllabusCompleteRequest,
)
from app.services.checkpoint_service import checkpoint_service
from app.services.daily_plan_service import daily_plan_service
from app.services.mastery_service import mastery_service
from app.services.mistake_service import mistake_service

router = APIRouter(tags=["Adaptive Journey"])


def get_current_user_sync_optional(authorization: str | None = Header(None)):
    """Synchronous optional JWT check (runs cleanly inside FastAPI threadpool)."""
    if not authorization:
        return None
    token = authorization.replace("Bearer ", "").strip()
    if not token:
        return None
    try:
        client = get_supabase_client()
        user_response = client.auth.get_user(token)
        if user_response and user_response.user:
            return user_response.user
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid or expired authentication token: {str(e)}",
        )
    return None


@router.get("/journey/roadmap")
def get_learning_journey_roadmap(
    current_user=Depends(get_current_user_sync_optional),
):
    user_id = current_user.id if current_user else None
    return checkpoint_service.get_learning_journey(user_id=user_id)


@router.get("/journey/checkpoints/{course_code}")
def get_checkpoint_detail(
    course_code: str,
    current_user=Depends(get_current_user_sync_optional),
):
    user_id = current_user.id if current_user else None
    detail = checkpoint_service.get_checkpoint_detail(user_id=user_id, course_code=course_code)
    if not detail:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Checkpoint '{course_code}' not found.",
        )
    return detail


@router.post("/checkpoints/{course_code}/assess/generate")
def generate_checkpoint_assessment(
    course_code: str,
    payload: CheckpointAssessGenerateRequest,
    current_user=Depends(get_current_user_sync_optional),
):
    user_id = current_user.id if current_user else None
    return checkpoint_service.generate_checkpoint_assessment(
        user_id=user_id,
        course_code=course_code,
        mode=payload.mode,
        unit_number=payload.unit_number,
        topic_name=payload.topic_name,
        question_count=payload.question_count,
    )


@router.post("/checkpoints/{course_code}/assess/evaluate")
def evaluate_checkpoint_assessment(
    course_code: str,
    payload: CheckpointAssessEvaluateRequest,
    current_user=Depends(get_current_user_sync_optional),
):
    user_id = current_user.id if current_user else None
    return checkpoint_service.evaluate_checkpoint_assessment(
        user_id=user_id,
        course_code=course_code,
        mode=payload.mode,
        questions=[q.model_dump() for q in payload.questions],
        student_answers=[a.model_dump() for a in payload.student_answers],
        topic_name=payload.topic_name,
    )


@router.get("/daily-plan/today")
def get_today_daily_plan(
    regenerate: bool = Query(default=False),
    current_user=Depends(get_current_user_sync_optional),
):
    user_id = current_user.id if current_user else None
    return daily_plan_service.get_or_generate_today_plan(
        user_id=user_id,
        force_regenerate=regenerate,
    )


@router.post("/daily-plan/tasks/{task_id}/status")
def update_daily_plan_task_status(
    task_id: str,
    payload: DailyPlanTaskStatusRequest,
    current_user=Depends(get_current_user_sync_optional),
):
    if not current_user:
        return {"ok": False, "detail": "Guest mode task updates stay local."}
    return daily_plan_service.update_task_status(
        user_id=current_user.id,
        task_id=task_id,
        completed=payload.completed,
    )


@router.post("/daily-plan/bonus")
def add_daily_plan_bonus_task(
    current_user=Depends(get_current_user_sync_optional),
):
    user_id = current_user.id if current_user else None
    if not user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
    return daily_plan_service.add_bonus_momentum_task(user_id=user_id)


@router.post("/analytics/syllabus-complete")
def mark_syllabus_topic_complete(
    payload: SyllabusCompleteRequest,
    current_user=Depends(get_current_user_sync_optional),
):
    if not current_user:
        return {"syllabus_completed": payload.completed, "mastery_percentage": 0}
    return mastery_service.mark_syllabus_completed(
        user_id=current_user.id,
        subject=payload.subject,
        topic=payload.topic,
        completed=payload.completed,
        course_code=payload.course_code,
    )


@router.put("/analytics/exam-dates")
def update_exam_dates(
    payload: ExamDatesUpdateRequest,
    current_user=Depends(get_current_user_sync_optional),
):
    if not current_user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
    db = get_supabase_admin_client()
    try:
        db.table("profiles").update({"exam_dates": payload.exam_dates}).eq("id", current_user.id).execute()
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Could not save exam dates (ensure adaptive_journey_migration.sql has run): {str(e)}",
        )
    return {"exam_dates": payload.exam_dates}


@router.get("/mistakes/")
def list_unresolved_mistakes(
    course_code: str | None = Query(default=None),
    current_user=Depends(get_current_user_sync_optional),
):
    user_id = current_user.id if current_user else None
    return {
        "mistakes": mistake_service.get_unresolved_mistakes(
            user_id=user_id,
            course_code=course_code,
            limit=30,
        )
    }
