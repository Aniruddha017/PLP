"""
Checkpoint Assessment Hub & Adaptive Learning Journey Aggregator.

Builds the student's live AKTU NEP-2020 Learning Journey roadmap (separating
Syllabus Completion % from Verified Mastery % and Forgetting-Curve Retention),
evaluates 4-gate Readiness-to-Advance, generates multi-mode Checkpoint Assessments
(Topic, Weak-Area Recovery, AKTU PYQ, Spaced Revision, Comprehensive Gate), and
produces deterministic actionable diagnostic feedback.
"""

from __future__ import annotations

import copy
import json
import random
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.db.supabase import get_supabase_admin_client
from app.services.curriculum_service import curriculum_service, normalize_text
from app.services.mastery_service import (
    compute_effective_mastery,
    compute_retention,
    compute_weighted_score,
    mastery_service,
)
from app.services.mistake_service import mistake_service
from app.services.quiz_service import _normalize_question, _normalize_text_answer, quiz_service

DATA_DIR = Path(__file__).resolve().parent.parent / "data"


class CheckpointService:
    def __init__(self, pyq_path: Path | None = None):
        self.pyq_path = pyq_path or (DATA_DIR / "aktu_pyq_bank.json")
        self._pyq_bank: list[dict[str, Any]] | None = None
        self._db_pyq_table_available: bool = True
        self._checkpoint_table_available: bool = True
        self._journey_cache_lock = threading.Lock()
        self._journey_cache: dict[str, tuple[float, dict[str, Any]]] = {}
        self._journey_inflight: dict[str, threading.Event] = {}
        self._journey_cache_ttl = 20.0

    def invalidate_cache(self, user_id: str | None = None) -> None:
        with self._journey_cache_lock:
            if user_id:
                self._journey_cache.pop(user_id, None)
            else:
                self._journey_cache.clear()

    def _load_pyq_bank(self) -> list[dict[str, Any]]:
        if self._pyq_bank is None:
            try:
                with open(self.pyq_path, "r", encoding="utf-8") as f:
                    self._pyq_bank = json.load(f)
            except Exception as e:
                print(f"[CheckpointService] Failed to load PYQ bank: {e}")
                self._pyq_bank = []
        return self._pyq_bank

    def _fetch_all_db_pyqs(self) -> dict[str, list[dict[str, Any]]]:
        """Single-query batch fetch of Supabase `pyq_questions` grouped by course_code."""
        if not self._db_pyq_table_available:
            return {}
        grouped: dict[str, list[dict[str, Any]]] = {}
        try:
            db = get_supabase_admin_client()
            res = db.table("pyq_questions").select("*").limit(500).execute()
            for row in res.data or []:
                c_code = (row.get("course_code") or "").strip().upper()
                qt = (row.get("question_text") or "").strip()
                if c_code and qt:
                    grouped.setdefault(c_code, []).append({**row, "question": qt})
        except Exception as e:
            err_str = str(e)
            if "PGRST205" in err_str or "does not exist" in err_str or "404" in err_str:
                self._db_pyq_table_available = False
        return grouped

    def get_pyqs_for_course(
        self,
        course_code: str,
        unit_number: int | None = None,
        prefetched_db_pyqs: dict[str, list[dict[str, Any]]] | None = None,
    ) -> list[dict[str, Any]]:
        code = (course_code or "").upper()
        course = curriculum_service.get_course(code)
        canonical_code = course["course_code"] if course else code

        items = [
            dict(item)
            for item in self._load_pyq_bank()
            if (item.get("course_code") or "").upper() in {code, canonical_code}
        ]

        db_map = prefetched_db_pyqs if prefetched_db_pyqs is not None else self._fetch_all_db_pyqs()
        seen_q = {(i.get("question") or i.get("question_text") or "").strip().lower() for i in items}
        for row in db_map.get(canonical_code, []):
            qt = (row.get("question") or row.get("question_text") or "").strip()
            if qt and qt.lower() not in seen_q:
                seen_q.add(qt.lower())
                items.append(row)

        if unit_number is not None:
            items = [i for i in items if int(i.get("unit_number") or 1) == int(unit_number)]
        return items

    def _fetch_student_telemetry(self, user_id: str | None) -> dict[str, Any]:
        if not user_id:
            return {
                "profile": {},
                "mastery_rows": [],
                "quiz_attempts": [],
                "checkpoint_attempts": [],
                "mistakes": [],
                "db_pyqs": {},
            }

        def fetch_profile():
            try:
                res = get_supabase_admin_client().table("profiles").select("*").eq("id", user_id).execute()
                return res.data[0] if res.data else {}
            except Exception:
                return {}

        def fetch_mastery():
            try:
                res = get_supabase_admin_client().table("student_topic_mastery").select("*").eq("user_id", user_id).execute()
                return res.data or []
            except Exception:
                return []

        def fetch_quizzes():
            try:
                res = (
                    get_supabase_admin_client()
                    .table("quiz_attempts")
                    .select("*")
                    .eq("user_id", user_id)
                    .order("completed_at", desc=True)
                    .limit(120)
                    .execute()
                )
                return res.data or []
            except Exception:
                return []

        def fetch_checkpoints():
            if not self._checkpoint_table_available:
                return []
            try:
                res = (
                    get_supabase_admin_client()
                    .table("checkpoint_attempts")
                    .select("*")
                    .eq("user_id", user_id)
                    .order("created_at", desc=True)
                    .limit(60)
                    .execute()
                )
                return res.data or []
            except Exception as e:
                err_s = str(e)
                if "PGRST205" in err_s or "does not exist" in err_s or "404" in err_s:
                    self._checkpoint_table_available = False
                return []

        with ThreadPoolExecutor(max_workers=6) as pool:
            f_prof = pool.submit(fetch_profile)
            f_mast = pool.submit(fetch_mastery)
            f_quiz = pool.submit(fetch_quizzes)
            f_cp = pool.submit(fetch_checkpoints)
            f_mist = pool.submit(mistake_service.get_unresolved_mistakes, user_id, None, None, 80)
            f_pyq = pool.submit(self._fetch_all_db_pyqs)

            profile = f_prof.result()
            mastery_rows = f_mast.result()
            quiz_attempts = f_quiz.result()
            checkpoint_attempts = f_cp.result()
            mistakes = f_mist.result()
            db_pyqs = f_pyq.result()

        return {
            "profile": profile,
            "mastery_rows": mastery_rows,
            "quiz_attempts": quiz_attempts,
            "checkpoint_attempts": checkpoint_attempts,
            "mistakes": mistakes,
            "db_pyqs": db_pyqs,
        }

    def _build_course_snapshot(
        self,
        course: dict[str, Any],
        telemetry: dict[str, Any],
        now: datetime,
    ) -> dict[str, Any]:
        code = course["course_code"]
        aliases_norm = {
            normalize_text(course["name"]),
            normalize_text(course.get("curated_subject_name")),
            *(normalize_text(a) for a in course.get("aliases", [])),
        }
        aliases_norm.discard("")

        def matches_course(subject_str: str | None, rec_code: str | None = None) -> bool:
            if rec_code and rec_code.upper() == code.upper():
                return True
            s_norm = normalize_text(subject_str)
            if not s_norm:
                return False
            if s_norm in aliases_norm:
                return True
            resolved = curriculum_service.resolve_course_code(subject_str)
            return resolved == code

        # 1. Partition student mastery rows belonging to this course
        course_mastery_rows = [
            r for r in telemetry["mastery_rows"]
            if matches_course(r.get("subject"), r.get("course_code"))
        ]
        mastery_by_topic: dict[str, dict[str, Any]] = {}
        for r in course_mastery_rows:
            t_key = normalize_text(r.get("topic_name"))
            if t_key:
                mastery_by_topic[t_key] = r

        course_quizzes = [
            q for q in telemetry["quiz_attempts"]
            if matches_course(q.get("subject"))
        ]
        course_checkpoints = [
            c for c in telemetry["checkpoint_attempts"]
            if (c.get("course_code") or "").upper() == code.upper() or matches_course(c.get("subject_name"))
        ]
        course_mistakes = [
            m for m in telemetry["mistakes"]
            if matches_course(m.get("subject"), m.get("course_code"))
        ]

        available_pyqs = self.get_pyqs_for_course(
            code,
            prefetched_db_pyqs=telemetry.get("db_pyqs"),
        )
        pyq_checkpoints = [c for c in course_checkpoints if c.get("mode") == "pyq"]
        gate_checkpoints = [c for c in course_checkpoints if c.get("mode") == "gate"]

        # 2. Evaluate all 5 Units & Topics inside this course
        units_out: list[dict[str, Any]] = []
        all_topic_states: list[dict[str, Any]] = []
        studied_topics_count = 0
        total_topics_count = 0
        conc_vals: list[float] = []
        app_vals: list[float] = []
        pyq_vals: list[float] = []

        for unit in course.get("units", []):
            u_num = int(unit["unit_number"])
            u_topics_out: list[dict[str, Any]] = []
            u_eff_scores: list[float] = []
            u_studied = 0

            for t_name in unit.get("topics", []):
                total_topics_count += 1
                t_key = normalize_text(t_name)
                rec = mastery_by_topic.get(t_key)
                t_mistakes = [
                    m for m in course_mistakes
                    if normalize_text(m.get("topic_name")) == t_key or int(m.get("unit_number") or 0) == u_num
                ]

                if rec:
                    q_answered = int(rec.get("questions_answered") or 0)
                    raw_mastery = float(rec.get("mastery_percentage") or 0)
                    # Determine whether syllabus reading is marked complete
                    is_studied = bool(
                        rec.get("syllabus_completed")
                        or raw_mastery > 0
                        or rec.get("status") == "Mastered"
                    )
                    # If extended column syllabus_completed=True and questions_answered=0 -> reading-only, verified=0
                    if rec.get("syllabus_completed") and q_answered == 0 and raw_mastery == 0:
                        verified_m = 0.0
                    else:
                        verified_m = raw_mastery

                    last_iso = rec.get("last_practiced_at") or rec.get("updated_at")
                    mem_stab = float(rec.get("memory_stability") or (7.0 if rec.get("status") == "Mastered" else 2.5))
                    retention = compute_retention(last_iso, mem_stab, now=now) if verified_m > 0 else 1.0
                    eff_m = compute_effective_mastery(verified_m, retention) if verified_m > 0 else 0.0

                    conc = float(rec.get("conceptual_score") or verified_m)
                    app = float(rec.get("application_score") or verified_m)
                    pyq_s = float(rec.get("pyq_score") or 0.0)
                    if verified_m > 0:
                        conc_vals.append(conc)
                        app_vals.append(app)
                    if pyq_s > 0:
                        pyq_vals.append(pyq_s)

                    next_rev_str = rec.get("next_review_at")
                    is_due_date = False
                    if next_rev_str:
                        try:
                            nr = datetime.fromisoformat(str(next_rev_str).replace("Z", "+00:00"))
                            if nr.tzinfo is None:
                                nr = nr.replace(tzinfo=timezone.utc)
                            is_due_date = nr <= now
                        except Exception:
                            pass

                    needs_revision = bool(
                        verified_m > 0 and (retention < 0.72 or is_due_date or eff_m < 60)
                    )
                else:
                    is_studied = False
                    verified_m = 0.0
                    eff_m = 0.0
                    retention = 1.0
                    conc = 0.0
                    app = 0.0
                    pyq_s = 0.0
                    needs_revision = False

                if is_studied:
                    studied_topics_count += 1
                    u_studied += 1
                u_eff_scores.append(eff_m)

                t_state = {
                    "topic_name": t_name,
                    "unit_number": u_num,
                    "co_tag": (unit.get("co_tags") or ["CO1"])[0],
                    "bloom_levels": unit.get("bloom_levels", ["K2"]),
                    "syllabus_completed": is_studied,
                    "verified_mastery": round(verified_m, 1),
                    "effective_mastery": round(eff_m, 1),
                    "retention_pct": round(retention * 100, 1),
                    "conceptual_score": round(conc, 1),
                    "application_score": round(app, 1),
                    "pyq_score": round(pyq_s, 1),
                    "needs_revision": needs_revision,
                    "unresolved_mistakes": len(t_mistakes),
                    "status": (
                        "Needs Revision"
                        if needs_revision
                        else "Mastered"
                        if eff_m >= 80
                        else "Developing"
                        if verified_m > 0
                        else "Studied (Unverified)"
                        if is_studied
                        else "Not Started"
                    ),
                }
                u_topics_out.append(t_state)
                all_topic_states.append(t_state)

            u_cov = round(100.0 * u_studied / max(1, len(u_topics_out)), 1)
            u_mastery = round(sum(u_eff_scores) / max(1, len(u_eff_scores)), 1)
            u_pyq_count = sum(1 for p in available_pyqs if int(p.get("unit_number") or 1) == u_num)

            units_out.append({
                "unit_number": u_num,
                "title": unit["title"],
                "hours": unit.get("hours", 8),
                "co_tags": unit.get("co_tags", []),
                "bloom_levels": unit.get("bloom_levels", []),
                "completion_pct": u_cov,
                "effective_mastery_pct": u_mastery,
                "available_pyqs": u_pyq_count,
                "needs_attention": any(t["needs_revision"] or (0 < t["effective_mastery"] < 60) for t in u_topics_out),
                "topics": u_topics_out,
            })

        # Also incorporate any ad-hoc mastered/quizzed topics recorded under this subject not in static unit list
        known_topic_keys = {normalize_text(t["topic_name"]) for t in all_topic_states}
        for rec in course_mastery_rows:
            tk = normalize_text(rec.get("topic_name"))
            if tk and tk not in known_topic_keys:
                verified_m = float(rec.get("mastery_percentage") or 0)
                ret = compute_retention(rec.get("last_practiced_at") or rec.get("updated_at"), float(rec.get("memory_stability") or 2.5), now)
                eff_m = compute_effective_mastery(verified_m, ret) if verified_m > 0 else 0.0
                if verified_m > 0:
                    conc_vals.append(float(rec.get("conceptual_score") or verified_m))
                    app_vals.append(float(rec.get("application_score") or verified_m))
                all_topic_states.append({
                    "topic_name": rec.get("topic_name"),
                    "unit_number": int(rec.get("unit_number") or 1),
                    "co_tag": "CO1",
                    "bloom_levels": ["K2"],
                    "syllabus_completed": True,
                    "verified_mastery": round(verified_m, 1),
                    "effective_mastery": round(eff_m, 1),
                    "retention_pct": round(ret * 100, 1),
                    "conceptual_score": round(float(rec.get("conceptual_score") or verified_m), 1),
                    "application_score": round(float(rec.get("application_score") or verified_m), 1),
                    "pyq_score": round(float(rec.get("pyq_score") or 0), 1),
                    "needs_revision": verified_m > 0 and (ret < 0.72 or eff_m < 60),
                    "unresolved_mistakes": 0,
                    "status": "Mastered" if eff_m >= 80 else "Developing" if verified_m > 0 else "Studied (Unverified)",
                })

        # 3. Aggregate checkpoint summary percentages
        syllabus_completion_pct = round(100.0 * studied_topics_count / max(1, total_topics_count), 1)
        verified_topics = [t for t in all_topic_states if t["verified_mastery"] > 0]
        # Overall subject verified/effective mastery weights across ALL syllabus topics (untested topics count 0 so untouched units lower subject mastery accurately!)
        denom = max(1, len(all_topic_states))
        verified_mastery_pct = round(sum(t["verified_mastery"] for t in all_topic_states) / denom, 1)
        effective_mastery_pct = round(sum(t["effective_mastery"] for t in all_topic_states) / denom, 1)

        # Quiz performance from quiz_attempts
        quiz_pcts = [
            100.0 * float(q.get("score") or 0) / max(1, float(q.get("total") or 1))
            for q in course_quizzes
        ]
        quiz_avg_pct = round(sum(quiz_pcts) / len(quiz_pcts), 1) if quiz_pcts else 0.0
        quiz_trend = 0.0
        if len(quiz_pcts) >= 2:
            quiz_trend = round(quiz_pcts[0] - sum(quiz_pcts[1:4]) / len(quiz_pcts[1:4]), 1)

        # PYQ performance from pyq checkpoint attempts & topic pyq_scores
        pyq_cp_pcts = [float(c.get("pyq_pct") or c.get("overall_pct") or 0) for c in pyq_checkpoints]
        if pyq_cp_pcts:
            pyq_avg_pct = round(sum(pyq_cp_pcts) / len(pyq_cp_pcts), 1)
        elif pyq_vals:
            pyq_avg_pct = round(sum(pyq_vals) / len(pyq_vals), 1)
        else:
            pyq_avg_pct = 0.0

        conceptual_pct = round(sum(conc_vals) / len(conc_vals), 1) if conc_vals else quiz_avg_pct
        applied_pct = round(sum(app_vals) / len(app_vals), 1) if app_vals else quiz_avg_pct

        strong_topics = [
            t["topic_name"]
            for t in sorted(verified_topics, key=lambda x: -x["effective_mastery"])
            if t["effective_mastery"] >= 75
        ][:4]
        weak_topics = [
            t["topic_name"]
            for t in sorted(
                [x for x in all_topic_states if (0 < x["effective_mastery"] < 65) or x["unresolved_mistakes"] > 0],
                key=lambda x: x["effective_mastery"],
            )
        ][:4]
        revision_topics = [
            {
                "topic_name": t["topic_name"],
                "unit_number": t["unit_number"],
                "retention_pct": t["retention_pct"],
                "effective_mastery": t["effective_mastery"],
            }
            for t in sorted([x for x in all_topic_states if x["needs_revision"]], key=lambda x: x["retention_pct"])
        ][:5]

        # 4. Readiness Gate Evaluation (separating Syllabus Coverage from Verified Mastery)
        touched_units = sum(1 for u in units_out if any(t["verified_mastery"] > 0 for t in u["topics"]))
        unit_cov_pct = round(100.0 * touched_units / max(1, len(units_out)), 1)
        assessed_unit_avgs = [
            u["effective_mastery_pct"] for u in units_out if any(t["verified_mastery"] > 0 for t in u["topics"])
        ]
        min_unit_mastery = min(assessed_unit_avgs) if assessed_unit_avgs else 0.0
        gate_passed = any(float(g.get("overall_pct") or 0) >= 65 for g in gate_checkpoints)

        gates = {
            "unit_coverage_ok": unit_cov_pct >= 80,
            "effective_mastery_ok": effective_mastery_pct >= 70,
            "weak_unit_floor_ok": min_unit_mastery >= 50 if assessed_unit_avgs else False,
            "applied_and_pyq_ok": (applied_pct >= 60 and (pyq_avg_pct >= 60 or gate_passed)),
        }

        blocking_factors: list[str] = []
        if not gates["unit_coverage_ok"]:
            blocking_factors.append(f"Assessed unit coverage is {unit_cov_pct:.0f}% (need >= 80% across Units I-V)")
        if not gates["effective_mastery_ok"]:
            blocking_factors.append(f"Effective mastery is {effective_mastery_pct:.0f}% (target >= 70%)")
        if assessed_unit_avgs and not gates["weak_unit_floor_ok"]:
            weakest_u = min(units_out, key=lambda u: u["effective_mastery_pct"])
            blocking_factors.append(f"Unit {weakest_u['unit_number']} ({weakest_u['title']}) is below 50% floor")
        if not gates["applied_and_pyq_ok"]:
            blocking_factors.append("Pass AKTU PYQ or Comprehensive Gate assessment (>= 60%)")

        passed_gate_count = sum(1 for v in gates.values() if v)
        if passed_gate_count == 4:
            readiness_status = "Ready"
        elif effective_mastery_pct >= 55 or passed_gate_count >= 2:
            readiness_status = "Nearly Ready"
        elif len(verified_topics) == 0 and syllabus_completion_pct == 0:
            readiness_status = "Not Started"
        else:
            readiness_status = "Needs Preparation"

        readiness_score = round(
            0.35 * min(100.0, effective_mastery_pct / 0.70)
            + 0.25 * unit_cov_pct
            + 0.20 * min(100.0, applied_pct / 0.60 if applied_pct > 0 else 0.0)
            + 0.20 * min(100.0, pyq_avg_pct / 0.60 if pyq_avg_pct > 0 else 0.0),
            1,
        )

        # Mastery Band Label
        if len(verified_topics) == 0 and syllabus_completion_pct == 0:
            mastery_band = "Not Started"
        elif len(verified_topics) == 0 and syllabus_completion_pct > 0:
            mastery_band = "Studied (Unverified)"
        elif effective_mastery_pct >= 85:
            mastery_band = "Mastered"
        elif effective_mastery_pct >= 70:
            mastery_band = "Exam Ready"
        elif effective_mastery_pct >= 45:
            mastery_band = "Developing"
        else:
            mastery_band = "Novice"

        # 5. Deterministic Actionable Diagnostic Feedback
        actionable_feedback = self._build_diagnostic_feedback(
            course=course,
            units_out=units_out,
            syllabus_completion_pct=syllabus_completion_pct,
            effective_mastery_pct=effective_mastery_pct,
            conceptual_pct=conceptual_pct,
            applied_pct=applied_pct,
            pyq_avg_pct=pyq_avg_pct,
            revision_topics=revision_topics,
            readiness_status=readiness_status,
            mistake_count=len(course_mistakes),
        )

        # 6. AKTU End-Semester Exam Readiness Projection (CT+TA 30 + TE 70)
        te_projected = round(min(70.0, 0.70 * (0.55 * effective_mastery_pct + 0.45 * (pyq_avg_pct or applied_pct))), 1)
        ta_projected = round(min(30.0, 15.0 + 0.15 * syllabus_completion_pct), 1)

        return {
            "course_code": code,
            "name": course["name"],
            "curated_subject_name": course.get("curated_subject_name") or course["name"],
            "year": int(course.get("year") or 1),
            "semester": int(course.get("semester") or 1),
            "credits": int(course.get("credits") or 4),
            "category": course.get("category") or "Core",
            "difficulty": int(course.get("difficulty") or 3),
            "ml_graph_id": course.get("ml_graph_id"),
            "is_custom_syllabus": bool(course.get("is_custom_syllabus")),
            "syllabus_id": course.get("syllabus_id"),
            "hard_prereqs": course.get("hard_prereqs", []),
            "soft_prereqs": course.get("soft_prereqs", []),
            "next_flows": course.get("next_flows", []),
            "unit_bridges": course.get("unit_bridges", []),
            "course_outcomes": course.get("course_outcomes", []),
            # Required 7 checkpoint dimensions
            "syllabus_completion_pct": syllabus_completion_pct,
            "verified_mastery_pct": verified_mastery_pct,
            "effective_mastery_pct": effective_mastery_pct,
            "mastery_band": mastery_band,
            "conceptual_pct": conceptual_pct,
            "applied_pct": applied_pct,
            "strong_topics": strong_topics,
            "weak_topics": weak_topics,
            "quiz_performance": {
                "avg_pct": quiz_avg_pct,
                "attempts_count": len(course_quizzes),
                "trend": quiz_trend,
            },
            "pyq_performance": {
                "avg_pct": pyq_avg_pct,
                "attempts_count": len(pyq_checkpoints),
                "available_pyqs": len(available_pyqs),
            },
            "topics_requiring_revision": revision_topics,
            "revision_due_count": len(revision_topics),
            "unresolved_mistakes_count": len(course_mistakes),
            "readiness": {
                "status": readiness_status,
                "score": readiness_score,
                "gates": gates,
                "blocking_factors": blocking_factors,
            },
            "exam_projection": {
                "projected_te_70": te_projected,
                "projected_internal_30": ta_projected,
                "projected_total_100": round(te_projected + ta_projected, 1),
            },
            "actionable_feedback": actionable_feedback,
            "units": units_out,
        }

    def _build_diagnostic_feedback(
        self,
        course: dict[str, Any],
        units_out: list[dict[str, Any]],
        syllabus_completion_pct: float,
        effective_mastery_pct: float,
        conceptual_pct: float,
        applied_pct: float,
        pyq_avg_pct: float,
        revision_topics: list[dict[str, Any]],
        readiness_status: str,
        mistake_count: int,
    ) -> list[dict[str, str]]:
        code = course["course_code"]
        name = course["name"]
        messages: list[dict[str, str]] = []

        if readiness_status == "Ready":
            next_targets = ", ".join(course.get("next_flows", [])[:2])
            suffix = f" You are ready to proceed to {next_targets}." if next_targets else " Checkpoint complete!"
            messages.append({
                "severity": "success",
                "title": "Ready to Advance",
                "message": f"Strong conceptual & problem-solving balance ({effective_mastery_pct:.0f}% effective mastery).{suffix}",
                "action_mode": "gate",
            })
            return messages

        if syllabus_completion_pct >= 50 and effective_mastery_pct < 35:
            messages.append({
                "severity": "warning",
                "title": "Coverage Without Verification",
                "message": f"You covered {syllabus_completion_pct:.0f}% of {name} notes, but verified mastery is {effective_mastery_pct:.0f}%. Take a Checkpoint Quiz to validate your understanding.",
                "action_mode": "topic",
            })

        if conceptual_pct >= 68 and applied_pct > 0 and applied_pct < 55:
            weakest_u = min(units_out, key=lambda u: u["effective_mastery_pct"]) if units_out else None
            u_hint = f"Unit {weakest_u['unit_number']} ({weakest_u['title']})" if weakest_u else code
            messages.append({
                "severity": "warning",
                "title": "Conceptual Solid, Problem-Solving Needs Work",
                "message": f"Your conceptual accuracy is {conceptual_pct:.0f}%, but applied problem-solving (K3-K6) is {applied_pct:.0f}%. Solve worked problems & code traces in {u_hint}.",
                "action_mode": "weak_area",
            })

        if effective_mastery_pct >= 60 and pyq_avg_pct == 0:
            messages.append({
                "severity": "info",
                "title": "AKTU Exam Verification Pending",
                "message": f"Your topic quizzes are strong, but you haven't attempted {code} Past-Year Questions yet. Try AKTU PYQ Mode (2M & 7M) to benchmark TE readiness.",
                "action_mode": "pyq",
            })
        elif pyq_avg_pct > 0 and pyq_avg_pct < 55:
            messages.append({
                "severity": "warning",
                "title": "PYQ Exam Gap",
                "message": f"Your AKTU PYQ accuracy is {pyq_avg_pct:.0f}%. Practice Section B/C multi-step questions before the comprehensive gate exam.",
                "action_mode": "pyq",
            })

        # Specific weak-unit advice (e.g. "Revise Unit III Normalization...")
        weak_units = [u for u in units_out if u["needs_attention"] or (0 < u["effective_mastery_pct"] < 55)]
        if weak_units:
            w = sorted(weak_units, key=lambda x: x["effective_mastery_pct"])[0]
            topic_hint = w["topics"][0]["topic_name"] if w["topics"] else w["title"]
            messages.append({
                "severity": "warning",
                "title": f"Unit {w['unit_number']} Bottleneck",
                "message": f"Revise {topic_hint} (Unit {w['unit_number']}, {code}) before progressing further.",
                "action_mode": "weak_area",
            })

        if revision_topics:
            t0 = revision_topics[0]
            messages.append({
                "severity": "info",
                "title": "Spaced Revision Due",
                "message": f"Retention on '{t0['topic_name']}' has decayed to {t0['retention_pct']:.0f}%. Complete a 3-minute spaced review to restore memory stability.",
                "action_mode": "revision",
            })

        if mistake_count > 0:
            messages.append({
                "severity": "info",
                "title": f"{mistake_count} Unresolved Mistake(s)",
                "message": f"Clear your {mistake_count} recorded misconception(s) in {code} via Weak-Area Recovery Drill.",
                "action_mode": "weak_area",
            })

        if not messages:
            messages.append({
                "severity": "info",
                "title": "Begin Checkpoint Diagnostics",
                "message": f"Start with Unit 1 concepts or take a baseline assessment in {code} ({name}) to calibrate your mastery profile.",
                "action_mode": "topic",
            })

        return messages[:4]

    def _compute_knowledge_profile(self, checkpoints: list[dict[str, Any]]) -> dict[str, float]:
        """Builds 6-axis student knowledge profile across all studied courses."""
        active = [c for c in checkpoints if c["verified_mastery_pct"] > 0 or c["pyq_performance"]["avg_pct"] > 0]
        if not active:
            return {
                "conceptual_k1_k2": 0.0,
                "analytical_k3_k4": 0.0,
                "design_eval_k5_k6": 0.0,
                "code_trace_skill": 0.0,
                "retention_stability": 100.0,
                "pyq_readiness": 0.0,
            }

        conc = sum(c["conceptual_pct"] for c in active) / len(active)
        app = sum(c["applied_pct"] for c in active) / len(active)
        pyqs = [c["pyq_performance"]["avg_pct"] for c in active if c["pyq_performance"]["avg_pct"] > 0]
        pyq_avg = sum(pyqs) / len(pyqs) if pyqs else 0.0

        #Retention stability across all verified topics
        all_retentions = [
            t["retention_pct"]
            for c in active
            for u in c["units"]
            for t in u["topics"]
            if t["verified_mastery"] > 0
        ]
        ret_avg = sum(all_retentions) / len(all_retentions) if all_retentions else 100.0

        # Higher-Bloom mastery
        k5_scores = [
            t["effective_mastery"]
            for c in active
            for u in c["units"]
            if any(b in ("K5", "K6") for b in u.get("bloom_levels", []))
            for t in u["topics"]
            if t["verified_mastery"] > 0
        ]
        design_score = sum(k5_scores) / len(k5_scores) if k5_scores else app * 0.9

        return {
            "conceptual_k1_k2": round(conc, 1),
            "analytical_k3_k4": round(app, 1),
            "design_eval_k5_k6": round(design_score, 1),
            "code_trace_skill": round(0.5 * app + 0.5 * conc, 1),
            "retention_stability": round(ret_avg, 1),
            "pyq_readiness": round(pyq_avg, 1),
        }

    def get_learning_journey(self, user_id: str | None) -> dict[str, Any]:
        """Builds full interactive roadmap state + hybrid personalized sequence."""
        if not user_id:
            return self._compute_learning_journey(None)

        now_mono = time.monotonic()
        with self._journey_cache_lock:
            cached = self._journey_cache.get(user_id)
            if cached and cached[0] > now_mono:
                return copy.deepcopy(cached[1])
            inflight = self._journey_inflight.get(user_id)
            is_owner = inflight is None
            if is_owner:
                inflight = threading.Event()
                self._journey_inflight[user_id] = inflight

        if not is_owner:
            inflight.wait(timeout=25.0)
            with self._journey_cache_lock:
                cached = self._journey_cache.get(user_id)
                if cached and cached[0] > time.monotonic():
                    return copy.deepcopy(cached[1])

        try:
            result = self._compute_learning_journey(user_id)
            with self._journey_cache_lock:
                if len(self._journey_cache) > 128:
                    self._journey_cache.clear()
                self._journey_cache[user_id] = (time.monotonic() + self._journey_cache_ttl, copy.deepcopy(result))
            return result
        finally:
            if is_owner:
                with self._journey_cache_lock:
                    ev = self._journey_inflight.pop(user_id, None)
                    if ev:
                        ev.set()

    def _compute_learning_journey(self, user_id: str | None) -> dict[str, Any]:
        from app.services.hybrid_recommender_service import hybrid_recommender_service

        now = datetime.now(timezone.utc)
        telemetry = self._fetch_student_telemetry(user_id)
        courses = curriculum_service.get_merged_courses_for_user(user_id)

        snapshots = [self._build_course_snapshot(c, telemetry, now) for c in courses]
        by_code = {s["course_code"]: s for s in snapshots}

        # Evaluate prerequisite satisfaction & unit-level gaps for each checkpoint
        threshold = 65.0
        for s in snapshots:
            missing_prereqs = []
            satisfied_prereqs = []
            for p_code in s.get("hard_prereqs", []):
                p_snap = by_code.get(p_code)
                if not p_snap:
                    continue
                if p_snap["effective_mastery_pct"] >= threshold or p_snap["syllabus_completion_pct"] >= 80:
                    satisfied_prereqs.append({"course_code": p_code, "name": p_snap["name"], "mastery": p_snap["effective_mastery_pct"]})
                else:
                    missing_prereqs.append({"course_code": p_code, "name": p_snap["name"], "mastery": p_snap["effective_mastery_pct"]})

            bridge_warnings = []
            for br in s.get("unit_bridges", []):
                src = by_code.get(br["source_code"])
                if src:
                    src_unit = next((u for u in src["units"] if u["unit_number"] == br["source_unit"]), None)
                    if src_unit and 0 < src_unit["effective_mastery_pct"] < 55:
                        bridge_warnings.append({
                            "source_code": br["source_code"],
                            "source_unit": br["source_unit"],
                            "target_unit": br["target_unit"],
                            "note": br["note"],
                            "source_mastery": src_unit["effective_mastery_pct"],
                        })

            s["prerequisites_status"] = {
                "all_met": len(missing_prereqs) == 0,
                "satisfied": satisfied_prereqs,
                "missing": missing_prereqs,
                "unit_bridges": bridge_warnings,
            }

        # Run Hybrid Recommendation Scoring & Dynamic Personalized Ordering
        ranked = hybrid_recommender_service.rank_checkpoints(snapshots, telemetry["profile"], now=now)

        profile = telemetry["profile"]
        exam_dates = profile.get("exam_dates") if isinstance(profile.get("exam_dates"), dict) else {}
        nearest_exam_days = None
        for d_str in exam_dates.values():
            try:
                dt = datetime.fromisoformat(str(d_str).replace("Z", "+00:00"))
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                days = (dt - now).days
                if days >= 0 and (nearest_exam_days is None or days < nearest_exam_days):
                    nearest_exam_days = days
            except Exception:
                pass

        user_sem = int(profile.get("semester") or max(1, int(profile.get("year_of_study") or 2) * 2 - 1))
        active_sem_checkpoints = [c for c in ranked if c["semester"] == user_sem or c["verified_mastery_pct"] > 0 or c["is_custom_syllabus"]]
        overall_readiness = round(
            sum(c["readiness"]["score"] for c in active_sem_checkpoints) / max(1, len(active_sem_checkpoints)),
            1,
        ) if active_sem_checkpoints else 0.0

        total_revisions_due = sum(c["revision_due_count"] for c in ranked)
        total_mistakes = len(telemetry["mistakes"])

        return {
            "summary": {
                "student_year": int(profile.get("year_of_study") or 2),
                "student_semester": user_sem,
                "overall_readiness_pct": overall_readiness,
                "revisions_due_today": total_revisions_due,
                "unresolved_mistakes": total_mistakes,
                "nearest_exam_days": nearest_exam_days,
                "streak_days": int(profile.get("streak_days") or 0),
                "recommended_next_code": ranked[0]["course_code"] if ranked else None,
            },
            "knowledge_profile": self._compute_knowledge_profile(ranked),
            "exam_dates": exam_dates,
            "mistakes_list": telemetry["mistakes"],
            "checkpoints_personalized": ranked,
            "checkpoints_curriculum_order": sorted(ranked, key=lambda c: (c["semester"], c["course_code"])),
        }

    def get_checkpoint_detail(self, user_id: str | None, course_code: str) -> dict[str, Any] | None:
        journey = self.get_learning_journey(user_id)
        target = course_code.strip().upper()
        cp = next(
            (c for c in journey["checkpoints_personalized"] if c["course_code"].upper() == target),
            None,
        )
        if not cp:
            return None
        mistakes = mistake_service.get_unresolved_mistakes(user_id=user_id, course_code=target, limit=15)
        pyqs = self.get_pyqs_for_course(target)
        cp["unresolved_mistakes_list"] = mistakes
        cp["pyq_preview"] = [
            {
                "question": p.get("question") or p.get("question_text"),
                "unit_number": p.get("unit_number"),
                "marks": p.get("marks"),
                "co_tag": p.get("co_tag"),
                "bloom_level": p.get("bloom_level"),
                "exam_session": p.get("exam_session"),
            }
            for p in pyqs[:10]
        ]
        return cp

    def generate_checkpoint_assessment(
        self,
        user_id: str | None,
        course_code: str,
        mode: str = "topic",
        unit_number: int | None = None,
        topic_name: str | None = None,
        question_count: int = 8,
    ) -> dict[str, Any]:
        """
        Generates adaptive checkpoint assessments across 5 modes:
        - `topic`: Targeted unit/topic drill
        - `weak_area`: Mistake-bank + lowest-mastery topic drill
        - `pyq`: AKTU Section A (2M) & Section B/C (7M) past-paper assessment
        - `revision`: Spaced-repetition refresh on decaying topics
        - `gate`: Stratified 5-unit CO1-CO5 Comprehensive Subject Gate Exam
        """
        course = curriculum_service.get_course(course_code)
        if not course:
            # Resolve by alias or name if custom
            resolved = curriculum_service.resolve_course_code(course_code)
            course = curriculum_service.get_course(resolved or "")
        subject_name = course["name"] if course else course_code
        canonical_code = course["course_code"] if course else course_code.upper()
        norm_mode = mode.lower()
        target_count = max(4, min(15, 12 if norm_mode == "gate" else int(question_count or 8)))

        selected_items: list[dict[str, Any]] = []
        used_questions: set[str] = set()

        def add_item(raw_q: dict[str, Any]) -> None:
            q_txt = (raw_q.get("question") or raw_q.get("question_text") or "").strip()
            if not q_txt or q_txt.lower() in used_questions:
                return
            used_questions.add(q_txt.lower())
            q_copy = dict(raw_q)
            q_copy["question"] = q_txt
            norm = _normalize_question(q_copy, len(selected_items) + 1, q_copy.get("difficulty") or "medium")
            # Preserve AKTU metadata
            norm["unit_number"] = q_copy.get("unit_number") or unit_number or 1
            norm["topic_name"] = q_copy.get("topic_name") or topic_name or ""
            norm["co_tag"] = q_copy.get("co_tag") or f"CO{min(5, int(norm['unit_number']))}"
            norm["bloom_level"] = q_copy.get("bloom_level") or ("K2" if norm["question_type"] in ("mcq", "true_false") else "K3")
            norm["marks"] = q_copy.get("marks")
            norm["exam_session"] = q_copy.get("exam_session") or ""
            norm["marking_scheme"] = q_copy.get("marking_scheme") or []
            selected_items.append(norm)

        # Mode A: Weak Area -> inject Mistake Bank items first!
        if norm_mode == "weak_area" and user_id:
            mistakes = mistake_service.get_unresolved_mistakes(user_id=user_id, course_code=canonical_code, limit=6)
            for m in mistakes:
                snap = m.get("question_snapshot") or {}
                if snap.get("question"):
                    snap["topic_name"] = m.get("topic_name") or snap.get("topic_name") or ""
                    add_item(snap)

        # Mode B: PYQ / Gate / Revision -> pull curated AKTU PYQs first (0 LLM calls!)
        pyqs = self.get_pyqs_for_course(canonical_code, unit_number=unit_number)
        if norm_mode in ("pyq", "gate", "revision", "weak_area") and pyqs:
            shuffled = list(pyqs)
            random.shuffle(shuffled)
            # In gate mode, ensure unit diversity first
            if norm_mode == "gate":
                seen_units: set[int] = set()
                for item in shuffled:
                    u = int(item.get("unit_number") or 1)
                    if u not in seen_units and len(selected_items) < target_count:
                        seen_units.add(u)
                        add_item(item)
            limit_pyq = target_count if norm_mode == "pyq" else max(3, target_count // 2)
            for item in shuffled:
                if len(selected_items) >= limit_pyq:
                    break
                add_item(item)

        # Top up remaining questions with calibrated QuizService LLM / Fallback items
        if len(selected_items) < target_count:
            need = target_count - len(selected_items)
            focus_topic = topic_name
            if not focus_topic and course:
                if unit_number:
                    u_obj = next((u for u in course["units"] if u["unit_number"] == unit_number), None)
                    focus_topic = u_obj["title"] if u_obj else subject_name
                elif norm_mode == "gate":
                    focus_topic = f"All Units I-V Comprehensive ({', '.join(u['title'] for u in course.get('units', [])[:3])})"
                else:
                    focus_topic = f"{subject_name} Core Units & AKTU Problems"

            diff = "mixed" if norm_mode in ("gate", "pyq", "weak_area") else "medium"
            generated = quiz_service.generate_quiz(
                subject=subject_name,
                topic=focus_topic or subject_name,
                difficulty=diff,
                question_count=max(4, need),
                user_id=user_id,
            )
            for g in generated:
                if len(selected_items) >= target_count:
                    break
                if norm_mode == "pyq" and not g.get("exam_session"):
                    g["exam_session"] = "AKTU Pattern Practice"
                    g["marks"] = 7 if g.get("difficulty") in ("medium", "hard") else 2
                add_item(g)

        return {
            "course_code": canonical_code,
            "subject": subject_name,
            "mode": norm_mode,
            "unit_number": unit_number,
            "topic": topic_name or f"{canonical_code} {norm_mode.replace('_', ' ').title()}",
            "questions": selected_items[:target_count],
        }

    def evaluate_checkpoint_assessment(
        self,
        user_id: str | None,
        course_code: str,
        mode: str,
        questions: list[dict[str, Any]],
        student_answers: list[dict[str, Any]],
        topic_name: str | None = None,
    ) -> dict[str, Any]:
        course = curriculum_service.get_course(course_code)
        subject_name = course["name"] if course else course_code
        canonical_code = course["course_code"] if course else course_code.upper()
        norm_mode = mode.lower()

        answer_map = {a.get("question_id"): a for a in student_answers}
        details: list[dict[str, Any]] = []
        evaluated_pairs: list[tuple[dict[str, Any], dict[str, Any]]] = []
        correct_count = 0

        # Group by topic and unit for granular updates
        by_topic_pairs: dict[str, list[tuple[dict[str, Any], dict[str, Any]]]] = {}
        by_unit_stats: dict[int, list[tuple[dict[str, Any], bool]]] = {}

        for q in questions:
            q_id = q.get("id")
            q_type = q.get("question_type") or "mcq"
            options = q.get("options") or []
            ans = answer_map.get(q_id) or {}

            is_correct = False
            user_display = "No answer"
            correct_display = ""

            if q_type == "msq":
                selected_list = sorted(set(int(i) for i in (ans.get("selected_option_indices") or [])))
                correct_list = sorted(set(int(i) for i in (q.get("correct_option_indices") or [])))
                is_correct = len(correct_list) > 0 and selected_list == correct_list
                user_display = ", ".join(options[i] for i in selected_list if 0 <= i < len(options)) or "No answer"
                correct_display = ", ".join(options[i] for i in correct_list if 0 <= i < len(options))
            elif q_type == "fill_blank" or (q_type == "code_output" and not options):
                raw_text = str(ans.get("text_answer") or "")
                norm_user = _normalize_text_answer(raw_text)
                acceptable = list(q.get("acceptable_answers") or [])
                if q.get("correct_answer"):
                    acceptable = [q["correct_answer"], *acceptable]
                norm_acc = {_normalize_text_answer(a) for a in acceptable if _normalize_text_answer(a)}
                is_correct = bool(norm_user) and norm_user in norm_acc
                user_display = raw_text.strip() or "No answer"
                correct_display = q.get("correct_answer") or (acceptable[0] if acceptable else "")
            else:
                sel_idx = ans.get("selected_option_index")
                cor_idx = q.get("correct_option_index", 0)
                is_correct = sel_idx is not None and int(sel_idx) == int(cor_idx)
                user_display = options[int(sel_idx)] if sel_idx is not None and 0 <= int(sel_idx) < len(options) else "No answer"
                correct_display = options[int(cor_idx)] if cor_idx is not None and 0 <= int(cor_idx) < len(options) else ""

            if is_correct:
                correct_count += 1

            u_num = int(q.get("unit_number") or 1)
            q_topic = (q.get("topic_name") or "").strip()
            if not q_topic and course:
                u_obj = next((u for u in course["units"] if u["unit_number"] == u_num), None)
                q_topic = (u_obj["topics"][0] if u_obj and u_obj.get("topics") else topic_name) or subject_name
            elif not q_topic:
                q_topic = topic_name or subject_name

            detail = {
                "question_id": q_id,
                "question_type": q_type,
                "difficulty": q.get("difficulty") or "medium",
                "unit_number": u_num,
                "co_tag": q.get("co_tag") or "",
                "bloom_level": q.get("bloom_level") or "K2",
                "marks": q.get("marks"),
                "exam_session": q.get("exam_session") or "",
                "topic_name": q_topic,
                "question": q.get("question"),
                "user_answer_display": user_display,
                "correct_answer_display": correct_display,
                "is_correct": is_correct,
                "explanation": q.get("explanation"),
                "formula": q.get("key_formula", ""),
                "marking_scheme": q.get("marking_scheme") or [],
            }
            details.append(detail)
            evaluated_pairs.append((q, detail))
            by_topic_pairs.setdefault(q_topic, []).append((q, detail))
            by_unit_stats.setdefault(u_num, []).append((q, is_correct))

        total = len(questions) or 1
        overall_pct = round(100.0 * correct_count / total, 1)

        # Compute unit percentages + Conceptual vs Applied
        unit_scores = {
            f"Unit {u}": round(compute_weighted_score(pairs), 1)
            for u, pairs in by_unit_stats.items()
        }
        conc_pairs = [(q, d["is_correct"]) for q, d in evaluated_pairs if str(q.get("bloom_level") or "K2").upper() in ("K1", "K2")]
        app_pairs = [(q, d["is_correct"]) for q, d in evaluated_pairs if str(q.get("bloom_level") or "K2").upper() not in ("K1", "K2")]
        conc_pct = round(compute_weighted_score(conc_pairs), 1) if conc_pairs else overall_pct
        app_pct = round(compute_weighted_score(app_pairs), 1) if app_pairs else overall_pct
        is_pyq = norm_mode == "pyq" or any(bool(q.get("exam_session")) for q in questions)
        pyq_pct = overall_pct if is_pyq else 0.0

        # Update SM-2 + Mastery per tested topic & log mistakes
        latest_mastery_pct = int(round(overall_pct))
        mistakes_logged = 0
        for t_name, t_pairs in by_topic_pairs.items():
            t_pyq = all(bool(q.get("exam_session")) for q, _ in t_pairs)
            m_res = mastery_service.update_mastery_detailed(
                user_id=user_id,
                subject=subject_name,
                topic=t_name,
                evaluated_pairs=t_pairs,
                source_type="pyq" if (norm_mode == "pyq" or t_pyq) else "concept_quiz",
                course_code=canonical_code,
            )
            latest_mastery_pct = int(m_res["new_mastery_percentage"])
            logged = mistake_service.log_mistakes_from_attempt(
                user_id=user_id,
                subject=subject_name,
                topic=t_name,
                evaluated_pairs=t_pairs,
                course_code=canonical_code,
            )
            mistakes_logged += len(logged)

        # Determine readiness verdict & specific actionable diagnosis
        diagnostics: list[str] = []
        if norm_mode == "gate" and overall_pct >= 70 and app_pct >= 60:
            readiness_verdict = "Ready"
            diagnostics.append(f"Gate passed ({overall_pct:.0f}%)! You have sufficient conceptual & problem-solving mastery to advance.")
        elif conc_pct >= 70 and app_pct < 55:
            readiness_verdict = "Needs Problem-Solving Practice"
            diagnostics.append(f"Conceptual understanding is strong ({conc_pct:.0f}%), but problem-solving ({app_pct:.0f}%) needs improvement.")
        elif overall_pct >= 65:
            readiness_verdict = "Nearly Ready"
            diagnostics.append(f"Solid attempt ({overall_pct:.0f}%). Complete any remaining units and AKTU PYQs to unlock Ready status.")
        else:
            readiness_verdict = "Revision Required"
            weakest_u = min(unit_scores.items(), key=lambda x: x[1])[0] if unit_scores else "core units"
            diagnostics.append(f"Revise {weakest_u} in {canonical_code} and resolve {mistakes_logged} logged mistake(s) before progressing.")

        if is_pyq and pyq_pct < 60:
            diagnostics.append(f"AKTU PYQ accuracy is {pyq_pct:.0f}% — review 7-mark marking schemes below.")

        # Persist checkpoint_attempts & quiz_attempts safely
        if user_id:
            db = get_supabase_admin_client()
            try:
                db.table("checkpoint_attempts").insert({
                    "user_id": user_id,
                    "course_code": canonical_code,
                    "subject_name": subject_name,
                    "mode": norm_mode,
                    "unit_scores": unit_scores,
                    "conceptual_pct": conc_pct,
                    "applied_pct": app_pct,
                    "pyq_pct": pyq_pct,
                    "overall_pct": overall_pct,
                    "readiness_verdict": readiness_verdict,
                    "diagnostics": diagnostics,
                }).execute()
            except Exception:
                pass
            try:
                db.table("quiz_attempts").insert({
                    "user_id": user_id,
                    "subject": subject_name,
                    "topic_name": topic_name or f"{canonical_code} ({norm_mode.upper()})",
                    "questions": details,
                    "score": correct_count,
                    "total": total,
                    "completed_at": datetime.now(timezone.utc).isoformat(),
                }).execute()
            except Exception:
                pass
            self.invalidate_cache(user_id)

        return {
            "course_code": canonical_code,
            "subject": subject_name,
            "mode": norm_mode,
            "score": correct_count,
            "total": total,
            "percentage": int(round(overall_pct)),
            "new_mastery_percentage": latest_mastery_pct,
            "conceptual_pct": conc_pct,
            "applied_pct": app_pct,
            "pyq_pct": pyq_pct,
            "unit_scores": unit_scores,
            "readiness_verdict": readiness_verdict,
            "feedback_summary": " ".join(diagnostics),
            "diagnostics": diagnostics,
            "mistakes_logged": mistakes_logged,
            "details": details,
        }


checkpoint_service = CheckpointService()
