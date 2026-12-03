"""
Automatic Mistake Bank & Misconception Classification Service.

Captures incorrect answers from quizzes and checkpoint assessments, tags each
mistake by misconception category (conceptual, code_trace, formula, edge_case)
and Bloom level, and manages recovery graduation when corrected twice.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from app.db.supabase import get_supabase_admin_client
from app.services.curriculum_service import curriculum_service


def classify_error_category(question: dict[str, Any]) -> str:
    q_type = (question.get("question_type") or "mcq").lower()
    diff = (question.get("difficulty") or "medium").lower()
    has_code = bool((question.get("code_snippet") or "").strip())
    has_formula = bool((question.get("key_formula") or "").strip())

    if q_type == "code_output" or has_code:
        return "code_trace"
    if q_type == "fill_blank" and (has_formula or any(ch.isdigit() for ch in str(question.get("correct_answer") or ""))):
        return "formula"
    if has_formula and diff != "easy":
        return "formula"
    if q_type == "msq" or diff == "hard":
        return "edge_case"
    return "conceptual"


class MistakeService:
    def __init__(self):
        self._table_available: bool = True

    def log_mistakes_from_attempt(
        self,
        user_id: str | None,
        subject: str,
        topic: str,
        evaluated_pairs: list[tuple[dict[str, Any], dict[str, Any]]],
        course_code: str | None = None,
    ) -> list[dict[str, Any]]:
        """
        Processes `(question_dict, detail_dict)` pairs:
        - Wrong answers are logged as unresolved mistakes in `student_mistakes`.
        - Correct answers matching existing unresolved mistakes advance recovery count.
        """
        if not user_id or not self._table_available:
            return []

        resolved_code = course_code or curriculum_service.resolve_course_code(subject)
        db = get_supabase_admin_client()
        now_iso = datetime.now(timezone.utc).isoformat()
        logged: list[dict[str, Any]] = []

        # Fetch active unresolved mistakes for this subject once to handle graduation cleanly
        existing_by_q: dict[str, dict[str, Any]] = {}
        try:
            res = (
                db.table("student_mistakes")
                .select("id, question_text, retry_success_count")
                .eq("user_id", user_id)
                .eq("subject", subject)
                .eq("resolved", False)
                .execute()
            )
            for row in res.data or []:
                q_key = (row.get("question_text") or "").strip().lower()
                if q_key:
                    existing_by_q[q_key] = row
        except Exception as e:
            err_s = str(e)
            if "PGRST205" in err_s or "does not exist" in err_s or "404" in err_s:
                self._table_available = False
            else:
                print(f"[MistakeService] Fetch existing mistakes warning: {e}")
            return []

        for q, detail in evaluated_pairs:
            q_text = (q.get("question") or q.get("question_text") or "").strip()
            if not q_text:
                continue
            q_key = q_text.lower()
            is_correct = bool(detail.get("is_correct"))
            unit_num = q.get("unit_number")
            if unit_num is None:
                unit_num, _, blooms = curriculum_service.infer_topic_unit_and_bloom(resolved_code, topic)
                bloom = q.get("bloom_level") or (blooms[0] if blooms else "K2")
            else:
                bloom = q.get("bloom_level") or "K2"

            if not is_correct:
                category = classify_error_category(q)
                snapshot = {
                    "question": q_text,
                    "question_type": q.get("question_type", "mcq"),
                    "difficulty": q.get("difficulty", "medium"),
                    "code_snippet": q.get("code_snippet", ""),
                    "options": q.get("options", []),
                    "correct_option_index": q.get("correct_option_index"),
                    "correct_option_indices": q.get("correct_option_indices", []),
                    "correct_answer": q.get("correct_answer", ""),
                    "acceptable_answers": q.get("acceptable_answers", []),
                    "hint": q.get("hint", ""),
                    "explanation": q.get("explanation", ""),
                    "key_formula": q.get("key_formula", ""),
                    "co_tag": q.get("co_tag", ""),
                    "bloom_level": bloom,
                    "unit_number": unit_num,
                    "user_answer_display": detail.get("user_answer_display", ""),
                    "correct_answer_display": detail.get("correct_answer_display", ""),
                }
                if q_key in existing_by_q:
                    try:
                        db.table("student_mistakes").update({
                            "retry_success_count": 0,
                            "question_snapshot": snapshot,
                            "updated_at": now_iso,
                        }).eq("id", existing_by_q[q_key]["id"]).execute()
                    except Exception:
                        pass
                else:
                    try:
                        ins = db.table("student_mistakes").insert({
                            "user_id": user_id,
                            "course_code": resolved_code,
                            "subject": subject,
                            "topic_name": q.get("topic_name") or topic,
                            "unit_number": unit_num,
                            "bloom_level": bloom,
                            "error_category": category,
                            "question_text": q_text,
                            "question_snapshot": snapshot,
                            "resolved": False,
                            "retry_success_count": 0,
                        }).execute()
                        if ins.data:
                            logged.append(ins.data[0])
                    except Exception:
                        pass
            elif q_key in existing_by_q:
                # Graduate after 2 consecutive correct retries
                row = existing_by_q[q_key]
                next_cnt = int(row.get("retry_success_count") or 0) + 1
                try:
                    db.table("student_mistakes").update({
                        "retry_success_count": next_cnt,
                        "resolved": next_cnt >= 2,
                        "updated_at": now_iso,
                    }).eq("id", row["id"]).execute()
                except Exception:
                    pass

        return logged

    def get_unresolved_mistakes(
        self,
        user_id: str | None,
        course_code: str | None = None,
        subject: str | None = None,
        limit: int = 20,
    ) -> list[dict[str, Any]]:
        if not user_id or not self._table_available:
            return []
        try:
            db = get_supabase_admin_client()
            query = (
                db.table("student_mistakes")
                .select("*")
                .eq("user_id", user_id)
                .eq("resolved", False)
                .order("created_at", desc=True)
                .limit(limit)
            )
            if course_code:
                query = query.eq("course_code", course_code.upper())
            elif subject:
                query = query.eq("subject", subject)
            res = query.execute()
            return res.data or []
        except Exception as e:
            err_s = str(e)
            if "PGRST205" in err_s or "does not exist" in err_s or "404" in err_s:
                self._table_available = False
            return []


mistake_service = MistakeService()
