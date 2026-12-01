from fastapi import APIRouter, Depends, Header, HTTPException, Query, status

from app.db.supabase import get_supabase_client
from app.schemas.recommendation import NextSubjectRequest, NextSubjectResponse
from app.services.next_subject_service import next_subject_service

router = APIRouter(
    prefix="/recommendations",
    tags=["Recommendations"],
)


async def get_current_user_optional(authorization: str | None = Header(None)):
    """
    Extracts and validates Supabase JWT token if provided.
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
async def get_next_subject_recommendation(
    top_k: int = Query(default=3, ge=1, le=10),
    current_user=Depends(get_current_user_optional),
):
    """
    Predicts the best next CS subjects for the authenticated student based on
    live Supabase mastery, prerequisites, learning flow, and onboarding profile.
    """
    user_id = current_user.id if current_user else None
    result = next_subject_service.predict_next_subjects(
        user_id=user_id,
        top_k=top_k,
    )
    return NextSubjectResponse(**result)


@router.post("/next-subject", response_model=NextSubjectResponse)
async def predict_next_subject_with_context(
    payload: NextSubjectRequest,
    current_user=Depends(get_current_user_optional),
):
    """
    Predicts the next CS subjects using either live Supabase student history
    or explicit studied-subjects / mastery overrides for interactive simulation.
    """
    user_id = current_user.id if current_user else None
    overrides = payload.model_dump(exclude={"top_k"}, exclude_none=True)
    result = next_subject_service.predict_next_subjects(
        user_id=user_id,
        overrides=overrides,
        top_k=payload.top_k,
    )
    return NextSubjectResponse(**result)
