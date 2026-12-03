"""
Multi-Dimensional Mastery Estimation & SM-2 Spaced Repetition Service.

Distinguishes Syllabus Completion from Verified Mastery, tracks Conceptual (K1-K2),
Problem-Solving/Applied (K3-K6), and AKTU PYQ sub-scores, shrinks low-sample attempts
toward a calibrated prior, and tracks Ebbinghaus forgetting-curve retention.
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Any

from app.db.supabase import get_supabase_admin_client
from app.services.curriculum_service import curriculum_service

DIFFICULTY_WEIGHTS = {
    "easy": 0.80,
    "medium": 1.00,
    "hard": 1.30,
}

BLOOM_WEIGHTS = {
    "K1": 0.85,
    "K2": 0.90,
    "K3": 1.00,
    "K4": 1.15,
    "K5": 1.25,
    "K6": 1.25,
}

CONCEPTUAL_BLOOMS = {"K1", "K2"}


def compute_question_weight(question: dict[str, Any]) -> float:
    diff = str(question.get("difficulty") or "medium").lower()
    bloom = str(question.get("bloom_level") or "K2").upper().strip()
    return DIFFICULTY_WEIGHTS.get(diff, 1.0) * BLOOM_WEIGHTS.get(bloom, 1.0)


def compute_weighted_score(
    question_results: list[tuple[dict[str, Any], bool]],
) -> float:
    """Computes difficulty- and Bloom-weighted percentage [0, 100]."""
    if not question_results:
        return 0.0
    total_w = 0.0
    earned_w = 0.0
    for q, is_correct in question_results:
        w = compute_question_weight(q)
        total_w += w
        if is_correct:
            earned_w += w
    if total_w <= 0:
        return 0.0
    return max(0.0, min(100.0, 100.0 * earned_w / total_w))


def shrink_with_prior(
    raw_score: float,
    questions_answered: int,
    prior: float = 50.0,
    k: float = 6.0,
) -> float:
    """Shrinks small-sample raw mastery toward prior baseline to prevent 2/2 => 100% inflation."""
    n = max(0, int(questions_answered))
    alpha = n / (n + max(1.0, k))
    return alpha * float(raw_score) + (1.0 - alpha) * prior


def compute_sm2_state(
    current_ef: float,
    repetition_count: int,
    interval_days: int,
    score_pct: float,
) -> tuple[float, int, int, float, int]:
    """
    Runs SM-2 update from quiz percentage [0..100].
    Returns: (next_ef, next_rep, next_interval_days, memory_stability_days, quality_q)
    """
    if score_pct >= 90:
        q = 5
    elif score_pct >= 75:
        q = 4
    elif score_pct >= 60:
        q = 3
    elif score_pct >= 40:
        q = 2
    else:
        q = 1

    ef = float(current_ef or 2.5)
    rep = int(repetition_count or 0)
    prev_int = max(1, int(interval_days or 1))

    if q < 3:
        next_rep = 0
        next_interval = 1
    else:
        next_rep = rep + 1
        if next_rep == 1:
            next_interval = 1
        elif next_rep == 2:
            next_interval = 4
        else:
            next_interval = max(4, int(round(prev_int * ef)))

    delta_ef = 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)
    next_ef = max(1.3, min(2.8, round(ef + delta_ef, 3)))
    # Stability scales smoothly with SM-2 interval (minimum 2 days so brand-new topics don't collapse overnight)
    memory_stability = max(2.0, float(next_interval) * (1.25 if q >= 4 else 1.0))
    return next_ef, next_rep, next_interval, round(memory_stability, 2), q


def compute_retention(
    last_practiced_iso: str | None,
    memory_stability: float | None = 2.0,
    now: datetime | None = None,
) -> float:
    """Ebbinghaus forgetting curve: R(t) = exp(-delta_days / S_mem)."""
    if not last_practiced_iso:
        return 1.0
    try:
        parsed = datetime.fromisoformat(str(last_practiced_iso).replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        ref = now or datetime.now(timezone.utc)
        delta_days = max(0.0, (ref - parsed).total_seconds() / 86400.0)
        stability = max(1.5, float(memory_stability or 2.0))
        return max(0.15, min(1.0, math.exp(-delta_days / stability)))
    except Exception:
        return 1.0


def compute_effective_mastery(verified_mastery: float, retention: float) -> float:
    """Blends verified mastery with current retention stability: M_eff = M * (0.35 + 0.65 * R)."""
    return max(0.0, min(100.0, float(verified_mastery) * (0.35 + 0.65 * float(retention))))


class MasteryService:
    def _safe_upsert_mastery(self, db: Any, payload: dict[str, Any]) -> None:
        """Upserts mastery row with graceful fallback if new schema columns aren't migrated yet."""
        try:
            db.table("student_topic_mastery").upsert(
                payload,
                on_conflict="user_id,subject,topic_name",
            ).execute()
        except Exception as e:
            err_str = str(e)
            if any(k in err_str for k in ("PGRST204", "column", "does not exist")):
                base_payload = {
                    "user_id": payload["user_id"],
                    "subject": payload["subject"],
                    "topic_name": payload["topic_name"],
                    "mastery_percentage": payload["mastery_percentage"],
                    "status": payload["status"],
                    "next_review_at": payload["next_review_at"],
                    "updated_at": payload["updated_at"],
                }
                try:
                    db.table("student_topic_mastery").upsert(
                        base_payload,
                        on_conflict="user_id,subject,topic_name",
                    ).execute()
                except Exception as inner_e:
                    print(f"[MasteryService] Base fallback upsert failed: {inner_e}")
            else:
                print(f"[MasteryService] Upsert error: {e}")

    def update_mastery_from_quiz(
        self,
        user_id: str,
        subject: str,
        topic: str,
        quiz_percentage: int,
    ) -> int:
        """Backwards-compatible wrapper updating SM-2 + mastery from simple percentage."""
        res = self.update_mastery_detailed(
            user_id=user_id,
            subject=subject,
            topic=topic,
            evaluated_pairs=[],
            fallback_percentage=quiz_percentage,
            source_type="concept_quiz",
        )
        return int(res["new_mastery_percentage"])

    def update_mastery_detailed(
        self,
        user_id: str | None,
        subject: str,
        topic: str,
        evaluated_pairs: list[tuple[dict[str, Any], dict[str, Any]]],
        fallback_percentage: int = 0,
        source_type: str = "concept_quiz",
        course_code: str | None = None,
    ) -> dict[str, Any]:
        """
        Full adaptive mastery update:
        - Computes Bloom/difficulty weighted score + Conceptual (K1-K2), Applied (K3-K6), PYQ split
        - Shrinks small sample counts toward baseline prior
        - Advances SM-2 interval, ease_factor, and Ebbinghaus memory stability
        """
        resolved_code = course_code or curriculum_service.resolve_course_code(subject)
        unit_num, _, default_blooms = curriculum_service.infer_topic_unit_and_bloom(resolved_code, topic)

        # Partition questions into conceptual vs applied/problem-solving
        all_results: list[tuple[dict[str, Any], bool]] = []
        conc_results: list[tuple[dict[str, Any], bool]] = []
        app_results: list[tuple[dict[str, Any], bool]] = []

        for q, detail in evaluated_pairs:
            ok = bool(detail.get("is_correct"))
            q_copy = dict(q)
            if not q_copy.get("bloom_level"):
                q_copy["bloom_level"] = default_blooms[0] if default_blooms else (
                    "K2" if q_copy.get("question_type") in ("mcq", "true_false") else "K3"
                )
            all_results.append((q_copy, ok))
            bloom = str(q_copy["bloom_level"]).upper()
            q_type = str(q_copy.get("question_type") or "mcq").lower()
            if bloom in CONCEPTUAL_BLOOMS and q_type not in ("code_output",):
                conc_results.append((q_copy, ok))
            else:
                app_results.append((q_copy, ok))

        attempt_score = (
            compute_weighted_score(all_results) if all_results else float(fallback_percentage)
        )
        attempt_conc = (
            compute_weighted_score(conc_results)
            if conc_results
            else attempt_score
        )
        attempt_app = (
            compute_weighted_score(app_results)
            if app_results
            else attempt_score
        )

        if not user_id:
            return {
                "new_mastery_percentage": int(round(attempt_score)),
                "conceptual_score": round(attempt_conc, 1),
                "application_score": round(attempt_app, 1),
                "pyq_score": round(attempt_score if source_type == "pyq" else 0.0, 1),
                "interval_days": 3 if attempt_score >= 60 else 1,
                "ease_factor": 2.5,
                "memory_stability": 3.0,
            }

        db = get_supabase_admin_client()
        existing: dict[str, Any] = {}
        try:
            res = (
                db.table("student_topic_mastery")
                .select("*")
                .eq("user_id", user_id)
                .eq("subject", subject)
                .eq("topic_name", topic)
                .execute()
            )
            if res.data:
                existing = res.data[0]
        except Exception as e:
            print(f"[MasteryService] Existing record fetch warning: {e}")

        prev_conc = float(existing.get("conceptual_score") or existing.get("mastery_percentage") or 50.0)
        prev_app = float(existing.get("application_score") or existing.get("mastery_percentage") or 50.0)
        prev_pyq = float(existing.get("pyq_score") or 0.0)
        prev_n = int(existing.get("questions_answered") or 0)
        added_n = len(all_results) if all_results else 5
        total_n = prev_n + added_n

        # Exponential blend per channel when channel was actually tested
        new_conc = (0.55 * prev_conc + 0.45 * attempt_conc) if (conc_results or not all_results) else prev_conc
        new_app = (0.55 * prev_app + 0.45 * attempt_app) if (app_results or not all_results) else prev_app

        if source_type == "pyq":
            new_pyq = (0.50 * prev_pyq + 0.50 * attempt_score) if prev_pyq > 0 else attempt_score
        else:
            new_pyq = prev_pyq

        # Combine Verified Mastery across channels, respecting PYQ verification ceiling
        if new_pyq > 0:
            raw_combined = 0.30 * new_conc + 0.40 * new_app + 0.30 * new_pyq
        else:
            raw_combined = min(84.0, 0.40 * new_conc + 0.60 * new_app)

        calibrated = shrink_with_prior(raw_combined, total_n, prior=50.0, k=5.0)
        new_mastery = max(0, min(100, int(round(calibrated))))

        # SM-2 update
        next_ef, next_rep, next_int, mem_stability, _ = compute_sm2_state(
            current_ef=float(existing.get("ease_factor") or 2.5),
            repetition_count=int(existing.get("repetition_count") or 0),
            interval_days=int(existing.get("interval_days") or 1),
            score_pct=attempt_score,
        )

        # Keep status strictly within SQL CHECK ('Up Next', 'In Review', 'Mastered')
        if new_mastery >= 82 and next_rep >= 2:
            status = "Mastered"
        elif new_mastery >= 55:
            status = "In Review"
        else:
            status = "Up Next"

        now = datetime.now(timezone.utc)
        next_review = now + timedelta(days=next_int)

        payload = {
            "user_id": user_id,
            "subject": subject,
            "topic_name": topic,
            "course_code": resolved_code,
            "unit_number": unit_num,
            "mastery_percentage": new_mastery,
            "status": status,
            "conceptual_score": round(new_conc, 1),
            "application_score": round(new_app, 1),
            "pyq_score": round(new_pyq, 1),
            "ease_factor": next_ef,
            "interval_days": next_int,
            "repetition_count": next_rep,
            "memory_stability": mem_stability,
            "questions_answered": total_n,
            "last_practiced_at": now.isoformat(),
            "next_review_at": next_review.isoformat(),
            "updated_at": now.isoformat(),
        }
        self._safe_upsert_mastery(db, payload)
        if user_id:
            from app.services.checkpoint_service import checkpoint_service
            checkpoint_service.invalidate_cache(user_id)

        return {
            "new_mastery_percentage": new_mastery,
            "conceptual_score": round(new_conc, 1),
            "application_score": round(new_app, 1),
            "pyq_score": round(new_pyq, 1),
            "interval_days": next_int,
            "ease_factor": next_ef,
            "memory_stability": mem_stability,
            "status": status,
            "next_review_at": next_review.isoformat(),
        }

    def mark_syllabus_completed(
        self,
        user_id: str,
        subject: str,
        topic: str,
        completed: bool = True,
        course_code: str | None = None,
    ) -> dict[str, Any]:
        """
        Decouples syllabus reading completion from verified quiz mastery:
        sets `syllabus_completed = completed` without inflating `mastery_percentage`.
        """
        if not user_id:
            return {"syllabus_completed": completed, "mastery_percentage": 0}

        db = get_supabase_admin_client()
        resolved_code = course_code or curriculum_service.resolve_course_code(subject)
        unit_num, _, _ = curriculum_service.infer_topic_unit_and_bloom(resolved_code, topic)
        existing: dict[str, Any] = {}
        try:
            res = (
                db.table("student_topic_mastery")
                .select("*")
                .eq("user_id", user_id)
                .eq("subject", subject)
                .eq("topic_name", topic)
                .execute()
            )
            if res.data:
                existing = res.data[0]
        except Exception:
            pass

        now = datetime.now(timezone.utc)
        existing_mastery = int(existing.get("mastery_percentage") or 0)
        existing_status = existing.get("status") or ("In Review" if existing_mastery >= 55 else "Up Next")
        next_review = existing.get("next_review_at") or (now + timedelta(days=1)).isoformat()

        payload = {
            "user_id": user_id,
            "subject": subject,
            "topic_name": topic,
            "course_code": resolved_code,
            "unit_number": unit_num,
            "syllabus_completed": bool(completed),
            "syllabus_completed_at": now.isoformat() if completed else None,
            # Strictly preserve verified mastery — never auto-assign 100 from reading click!
            "mastery_percentage": existing_mastery,
            "status": existing_status,
            "next_review_at": next_review,
            "updated_at": now.isoformat(),
        }
        self._safe_upsert_mastery(db, payload)
        if user_id:
            from app.services.checkpoint_service import checkpoint_service
            checkpoint_service.invalidate_cache(user_id)
        return {
            "subject": subject,
            "topic_name": topic,
            "course_code": resolved_code,
            "syllabus_completed": bool(completed),
            "mastery_percentage": existing_mastery,
            "status": existing_status,
        }


mastery_service = MasteryService()
