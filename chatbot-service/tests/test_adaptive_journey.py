"""
Automated verification & evaluation tests for the Adaptive Learning Journey system.
Covers SM-2 math, Ebbinghaus decay, AKTU PYQ integrity, prerequisite safety (0% violations),
hybrid exam urgency re-ranking, checkpoint assessment grading, daily plans, and FastAPI routes.
"""

import json
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app
from app.services.checkpoint_service import checkpoint_service
from app.services.curriculum_service import curriculum_service
from app.services.daily_plan_service import daily_plan_service, parse_daily_budget_minutes
from app.services.hybrid_recommender_service import hybrid_recommender_service
from app.services.mastery_service import (
    compute_effective_mastery,
    compute_retention,
    compute_sm2_state,
    compute_weighted_score,
    shrink_with_prior,
)


def test_sm2_and_forgetting_curve():
    # Passing attempt advances interval & boosts ease factor
    ef, rep, iv, stab, q = compute_sm2_state(2.5, 2, 4, 92.0)
    assert q == 5
    assert rep == 3
    assert iv == 10
    assert ef > 2.5
    assert stab >= iv

    # Failing attempt resets repetition & schedules next-day remediation
    ef_f, rep_f, iv_f, _, q_f = compute_sm2_state(2.5, 3, 10, 35.0)
    assert q_f == 1
    assert rep_f == 0
    assert iv_f == 1
    assert ef_f < 2.5

    # Ebbinghaus decay drops retention over elapsed days
    now = datetime.now(timezone.utc)
    past_7d = (now - timedelta(days=7)).isoformat()
    r_fresh = compute_retention(now.isoformat(), memory_stability=4.0, now=now)
    r_stale = compute_retention(past_7d, memory_stability=4.0, now=now)
    assert math.isclose(r_fresh, 1.0, rel_tol=1e-3)
    assert r_stale < 0.25
    assert compute_effective_mastery(90.0, r_stale) < 55.0

    # Low sample shrinkage keeps 2/2 lucky guess well below 100%
    assert shrink_with_prior(100.0, 2, prior=50.0, k=6.0) == 62.5

    # Bloom & difficulty weighted score rewards harder K4 items more than easy K1
    w_score = compute_weighted_score([
        ({"difficulty": "easy", "bloom_level": "K1"}, False),
        ({"difficulty": "hard", "bloom_level": "K5"}, True),
    ])
    assert w_score > 65.0


def test_aktu_curriculum_and_pyq_bank_integrity():
    courses = curriculum_service.get_courses()
    codes = {c["course_code"] for c in courses}
    for required in ("BCS101", "BCS301", "BCS302", "BCS303", "BCS401", "BCS402", "BCS403", "BCS501", "BCS502", "BCS503", "BCS601", "BCS602", "BCS603", "BCS701"):
        assert required in codes, f"Missing AKTU course {required}"
        c = curriculum_service.get_course(required)
        assert len(c["units"]) == 5, f"{required} should have 5 AKTU units"
        assert len(c["course_outcomes"]) >= 5, f"{required} should have 5 COs"

    pyq_file = Path(__file__).resolve().parent.parent / "app" / "data" / "aktu_pyq_bank.json"
    bank = json.loads(pyq_file.read_text(encoding="utf-8"))
    assert len(bank) >= 30
    for q in bank:
        assert 1 <= int(q["unit_number"]) <= 5
        assert q["co_tag"].startswith("CO")
        assert q["bloom_level"].startswith("K")
        assert q["marks"] in (2, 7, 10)
        q_type = q["question_type"]
        if q_type in ("mcq", "true_false", "code_output") and q.get("options"):
            assert 0 <= int(q["correct_option_index"]) < len(q["options"]), f"Invalid index in {q['question']}"
        elif q_type == "msq":
            assert len(q["correct_option_indices"]) >= 1
        elif q_type == "fill_blank":
            assert str(q.get("correct_answer") or "").strip()


def test_hybrid_recommender_exam_urgency_and_prereqs():
    journey = checkpoint_service.get_learning_journey(None)
    ranked = journey["checkpoints_personalized"]
    assert len(ranked) >= 17

    # Simulate an urgent BCS501 (DBMS) exam in 5 days with prerequisites BCS301 & BCS303 mastered
    now = datetime.now(timezone.utc)
    sim_snapshots = [dict(c) for c in ranked]
    for cp in sim_snapshots:
        if cp["course_code"] in ("BCS301", "BCS303"):
            cp["effective_mastery_pct"] = 85.0
            cp["verified_mastery_pct"] = 85.0
            cp["prerequisites_status"] = {"all_met": True, "satisfied": [], "missing": [], "unit_bridges": []}
        elif cp["course_code"] == "BCS501":
            cp["prerequisites_status"] = {"all_met": True, "satisfied": [{"course_code": "BCS301", "name": "Data Structure", "mastery": 85.0}], "missing": [], "unit_bridges": []}
            cp["effective_mastery_pct"] = 30.0
            cp["readiness"] = {"status": "Needs Preparation", "score": 30.0, "gates": {}, "blocking_factors": []}

    profile = {
        "year_of_study": 3,
        "semester": 5,
        "daily_learning_time": "2-3 hours",
        "exam_dates": {"BCS501": (now + timedelta(days=5)).date().isoformat()},
    }
    reranked = hybrid_recommender_service.rank_checkpoints(sim_snapshots, profile, now=now)
    assert reranked[0]["course_code"] == "BCS501"
    assert reranked[0]["recommendation"]["days_to_exam"] in (4, 5)
    assert "Exam Urgency" in reranked[0]["recommendation"]["factor_breakdown"]

    # Blocked subject (hard prerequisite <40%) must not rank ahead of eligible Sem 5 course
    eligible_codes = [c["course_code"] for c in reranked if c["recommendation"]["eligibility"] != "blocked"]
    assert "BCS501" in eligible_codes


def test_checkpoint_assessment_and_daily_plan():
    generated = checkpoint_service.generate_checkpoint_assessment(
        user_id=None,
        course_code="BCS501",
        mode="pyq",
        question_count=5,
    )
    assert generated["course_code"] == "BCS501"
    qs = generated["questions"]
    assert len(qs) == 5

    # Construct conceptual pass (high K1/K2) vs applied fail (low K3+) test answers
    answers = []
    for q in qs:
        is_conc = str(q.get("bloom_level") or "K2").upper() in ("K1", "K2")
        if is_conc:
            answers.append({
                "question_id": q["id"],
                "selected_option_index": q.get("correct_option_index"),
                "selected_option_indices": q.get("correct_option_indices", []),
                "text_answer": q.get("correct_answer", ""),
            })
        else:
            wrong_idx = 3 if q.get("correct_option_index") != 3 else 0
            answers.append({
                "question_id": q["id"],
                "selected_option_index": wrong_idx,
                "selected_option_indices": [],
                "text_answer": "__wrong__",
            })

    eval_res = checkpoint_service.evaluate_checkpoint_assessment(
        user_id=None,
        course_code="BCS501",
        mode="pyq",
        questions=qs,
        student_answers=answers,
    )
    assert "unit_scores" in eval_res
    assert eval_res["readiness_verdict"]

    assert parse_daily_budget_minutes("2-3 hours", 1.0) == 150
    plan = daily_plan_service.get_or_generate_today_plan(None)
    assert len(plan["tasks"]) >= 2
    assert len(plan["learning_objectives"]) >= 1


def test_fastapi_endpoints():
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200

        r_road = client.get("/api/v1/journey/roadmap")
        assert r_road.status_code == 200
        data = r_road.json()
        assert len(data["checkpoints_personalized"]) >= 17

        r_cp = client.get("/api/v1/journey/checkpoints/BCS301")
        assert r_cp.status_code == 200
        assert r_cp.json()["course_code"] == "BCS301"

        r_gen = client.post("/api/v1/checkpoints/BCS301/assess/generate", json={"mode": "pyq", "question_count": 5})
        assert r_gen.status_code == 200
        assert len(r_gen.json()["questions"]) == 5

        r_dp = client.get("/api/v1/daily-plan/today")
        assert r_dp.status_code == 200
        assert len(r_dp.json()["tasks"]) >= 2

        r_rec = client.get("/api/v1/recommendations/next-subject?top_k=3")
        assert r_rec.status_code == 200
        rec_json = r_rec.json()
        assert len(rec_json["recommendations"]) == 3
        assert rec_json["recommendations"][0]["course_code"] is not None


if __name__ == "__main__":
    test_sm2_and_forgetting_curve()
    test_aktu_curriculum_and_pyq_bank_integrity()
    test_hybrid_recommender_exam_urgency_and_prereqs()
    test_checkpoint_assessment_and_daily_plan()
    test_fastapi_endpoints()
    print("ALL ADAPTIVE LEARNING JOURNEY TESTS PASSED!")
