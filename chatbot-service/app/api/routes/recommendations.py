from fastapi import APIRouter, Depends, Header, HTTPException, Query, status

from app.db.supabase import get_supabase_client
from app.schemas.recommendation import NextSubjectRequest, NextSubjectResponse
from app.services.checkpoint_service import checkpoint_service
from app.services.next_subject_service import next_subject_service

router = APIRouter(
    prefix="/recommendations",
    tags=["Recommendations"],
)


def get_current_user_optional(authorization: str | None = Header(None)):
    """
    Extracts and validates Supabase JWT token if provided (runs cleanly in threadpool).
    Permits guest/demo mode while securing personalized state when authenticated.
    """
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


@router.get("/next-subject", response_model=NextSubjectResponse)
def get_next_subject_recommendation(
    top_k: int = Query(default=3, ge=1, le=10),
    current_user=Depends(get_current_user_optional),
):
    """
    Predicts the best next CS/AKTU subjects using the 2-Stage Hybrid Engine
    (XGBoost affinity + live exam urgency, forgetting decay, weakness deficit & DAG unlocks).
    """
    user_id = current_user.id if current_user else None
    journey = checkpoint_service.get_learning_journey(user_id=user_id)
    ranked = journey.get("checkpoints_personalized") or []

    eligible = [c for c in ranked if c["recommendation"]["eligibility"] != "blocked" and c["readiness"]["status"] != "Ready"] or ranked
    completed = [c["name"] for c in ranked if c["readiness"]["status"] == "Ready"]
    in_progress = [c["name"] for c in ranked if 0 < c["effective_mastery_pct"] < 70]

    raw_scores = [max(0.01, float(c["recommendation"]["priority_score"])) for c in eligible[:top_k]]
    score_sum = sum(raw_scores) or 1.0

    recommendations = []
    for c in eligible[:top_k]:
        rec = c["recommendation"]
        prereqs = c.get("prerequisites_status") or {}
        top_topic = (rec.get("next_recommended_topics") or [None])[0]
        recommendations.append({
            "subject_id": c.get("ml_graph_id") or c["course_code"].lower(),
            "subject_name": c.get("curated_subject_name") or c["name"],
            "course_code": c["course_code"],
            "year": c["year"],
            "semester_recommended": c["semester"],
            "confidence": round(100.0 * max(0.01, float(rec["priority_score"])) / score_sum, 1),
            "current_mastery": c["effective_mastery_pct"],
            "prerequisites_met": bool(prereqs.get("all_met", True)),
            "satisfied_prerequisites": [p["name"] for p in prereqs.get("satisfied", [])],
            "missing_prerequisites": [p["name"] for p in prereqs.get("missing", [])],
            "is_flow_continuation": c["effective_mastery_pct"] > 0,
            "reasons": rec.get("why_prioritized") or [],
            "factor_breakdown": rec.get("factor_breakdown") or {},
            "recommended_topic": top_topic,
            "days_to_exam": rec.get("days_to_exam"),
        })

    return NextSubjectResponse(
        recommended_subject=recommendations[0] if recommendations else None,
        recommendations=recommendations,
        completed_subjects=completed,
        in_progress_subjects=in_progress,
        last_studied_subject=None,
        model_name="2-Stage Hybrid Recommender (AKTU DAG + XGBoost + SM-2 Decay)",
        data_source="supabase_live" if user_id else "guest_default",
    )


@router.post("/next-subject", response_model=NextSubjectResponse)
def predict_next_subject_with_context(
    payload: NextSubjectRequest,
    current_user=Depends(get_current_user_optional),
):
    """
    Supports explicit studied-subjects / mastery overrides for interactive 'What-If' simulation
    using the XGBoost Prerequisite-Aware Classifier.
    """
    user_id = current_user.id if current_user else None
    overrides = payload.model_dump(exclude={"top_k"}, exclude_none=True)
    result = next_subject_service.predict_next_subjects(
        user_id=user_id,
        overrides=overrides,
        top_k=payload.top_k,
    )
    return NextSubjectResponse(**result)
