"""Tests for the Next Subject Predictor FastAPI service, schemas, and route handlers."""

import asyncio
import sys
from pathlib import Path

SERVICE_ROOT = Path(__file__).resolve().parent.parent
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app.api.routes.recommendations import (  # noqa: E402
    get_next_subject_recommendation,
    predict_next_subject_with_context,
    router as recommendations_router,
)
from app.schemas.recommendation import NextSubjectRequest, NextSubjectResponse  # noqa: E402
from app.services.next_subject_service import next_subject_service  # noqa: E402


async def run_all_tests() -> None:
    route_paths = {r.path for r in recommendations_router.routes}
    assert "/recommendations/next-subject" in route_paths, route_paths

    # 1. Guest GET handler
    res1 = await get_next_subject_recommendation(top_k=3, current_user=None)
    assert isinstance(res1, NextSubjectResponse)
    assert res1.data_source == "guest_default"
    assert res1.recommended_subject is not None
    assert len(res1.recommendations) == 3
    print("[PASS] Guest GET /recommendations/next-subject ->", res1.recommended_subject.subject_name)

    # 2. Year 1 Freshman who just finished Programming Fundamentals
    req2 = NextSubjectRequest(
        studied_subjects=["Programming Fundamentals (C/C++)"],
        last_subject="Programming Fundamentals (C/C++)",
        year_of_study=1,
        semester=2,
        programming_proficiency="Beginner",
        primary_goal="Campus Placements & Interviews",
        top_k=3,
    )
    res2 = await predict_next_subject_with_context(req2, current_user=None)
    assert res2.recommended_subject is not None
    assert res2.recommended_subject.subject_id in {"cs-dsa", "cs-oop", "cs-discrete-math", "cs-digital-logic"}
    assert res2.recommended_subject.prerequisites_met is True
    print(
        "[PASS] Year 1 after Prog Fund ->",
        res2.recommended_subject.subject_name,
        f"({res2.recommended_subject.confidence}%)",
    )

    # 3. Year 3 student with DSA, Discrete Math, Algorithms mastered
    req3 = NextSubjectRequest(
        mastery_by_subject={
            "cs-prog-fund": 90,
            "cs-discrete-math": 88,
            "cs-digital-logic": 75,
            "cs-dsa": 91,
            "cs-algorithms": 87,
            "cs-dbms": 80,
        },
        last_subject="Design & Analysis of Algorithms",
        year_of_study=3,
        semester=6,
        programming_proficiency="Advanced",
        primary_goal="Research & Higher Studies",
    )
    res3 = await predict_next_subject_with_context(req3, current_user=None)
    assert res3.recommended_subject is not None
    assert res3.recommended_subject.prerequisites_met is True
    print(
        "[PASS] Year 3 Research after Algorithms ->",
        res3.recommended_subject.subject_name,
        f"({res3.recommended_subject.confidence}%)",
    )

    # 4. In-progress subject prioritized cleanly when prerequisites met
    req4 = NextSubjectRequest(
        mastery_by_subject={
            "cs-prog-fund": 85,
            "cs-discrete-math": 80,
            "cs-dsa": 45,
        },
        last_subject="Programming Fundamentals (C/C++)",
        year_of_study=2,
        semester=3,
    )
    res4 = await predict_next_subject_with_context(req4, current_user=None)
    assert res4.recommended_subject is not None
    assert res4.recommended_subject.subject_id == "cs-dsa"
    print("[PASS] In-progress remediation prioritized ->", res4.recommended_subject.subject_name)

    # 5. All 15 subjects completed -> clean empty recommendation
    next_subject_service._ensure_loaded()
    all_ids = [s["id"] for s in next_subject_service._graph["subjects"]]
    req5 = NextSubjectRequest(studied_subjects=all_ids)
    res5 = await predict_next_subject_with_context(req5, current_user=None)
    assert res5.recommended_subject is None
    assert len(res5.completed_subjects) == 15
    print("[PASS] All 15 subjects completed edge case handled cleanly.")


if __name__ == "__main__":
    # Drive coroutine step-by-step without ProactorEventLoop socketpair (safe in sandbox)
    coro = run_all_tests()
    try:
        coro.send(None)
    except StopIteration:
        pass
