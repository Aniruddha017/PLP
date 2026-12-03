"""
2-Stage Explainable Hybrid Subject & Topic Recommendation Engine.

Stage 1: Hard/soft prerequisite DAG eligibility filter across AKTU NEP-2020 courses.
Stage 2A: Blends calibrated XGBoost transition probabilities (`NumpyXGBClassifier`)
          with live contextual signals (Exam Urgency, Weak-Area Deficit,
          Forgetting-Curve Decay Urgency, DAG Downstream Unlock Impact, Semester Fit).
Stage 2B: Ranks specific units/topics inside each recommended subject and produces
          transparent factor-breakdown percentages + natural-language explanations.
"""

from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any

from app.ml_models.feature_utils import extract_feature_vector
from app.services.curriculum_service import normalize_text
from app.services.next_subject_service import next_subject_service


class HybridRecommenderService:
    def _compute_xgb_affinity_map(
        self,
        checkpoints: list[dict[str, Any]],
        profile: dict[str, Any],
    ) -> dict[str, float]:
        """
        Maps live checkpoint effective mastery onto the trained 15-subject XGBoost graph
        to recover learned non-linear student progression affinity P_xgb(s).
        """
        try:
            next_subject_service._ensure_loaded()
            graph = next_subject_service._graph
            model = next_subject_service._model
            classes = next_subject_service._classes
            if not graph or not model or not classes:
                return {}

            mastery_by_ml_id: dict[str, float] = {s["id"]: 0.0 for s in graph["subjects"]}
            studied_order: list[tuple[float, str]] = []

            for cp in checkpoints:
                ml_id = cp.get("ml_graph_id")
                if not ml_id or ml_id not in mastery_by_ml_id:
                    continue
                eff = float(cp.get("effective_mastery_pct") or 0.0)
                syl = float(cp.get("syllabus_completion_pct") or 0.0)
                proxy = max(eff, 0.5 * syl)
                mastery_by_ml_id[ml_id] = max(mastery_by_ml_id[ml_id], proxy)
                if proxy > 0:
                    studied_order.append((proxy, ml_id))

            studied_order.sort(key=lambda x: -x[0])
            primary_goals = profile.get("primary_goals") or []
            primary_goal = (
                primary_goals[0]
                if isinstance(primary_goals, list) and primary_goals
                else "University Examinations"
            )
            year = int(profile.get("year_of_study") or 2)
            sem = int(profile.get("semester") or max(1, year * 2 - 1))

            state = {
                "mastery_by_subject": mastery_by_ml_id,
                "last_subject": studied_order[0][1] if len(studied_order) >= 1 else "none",
                "second_last_subject": studied_order[1][1] if len(studied_order) >= 2 else "none",
                "year_of_study": year,
                "semester": sem,
                "programming_proficiency": profile.get("programming_proficiency") or "Beginner",
                "daily_learning_hours": next_subject_service._parse_daily_hours(
                    profile.get("daily_learning_time")
                ),
                "recent_quiz_avg": 68.0,
                "primary_goal": primary_goal,
                "learning_approach": profile.get("learning_approach") or "Step-by-step explanations",
            }
            x_vec = extract_feature_vector(state, graph).reshape(1, -1)
            probs = model.predict_proba(x_vec)[0]
            return {cls: float(probs[i]) for i, cls in enumerate(classes)}
        except Exception as e:
            print(f"[HybridRecommender] XGB affinity warning: {e}")
            return {}

    def recommend_next_topics(
        self,
        checkpoint: dict[str, Any],
        profile: dict[str, Any] | None = None,
        limit: int = 3,
    ) -> list[dict[str, Any]]:
        """
        Stage 2B Topic/Unit Priority Scorer inside a checkpoint:
        ranks topics combining Mastery Gap, Forgetting-Curve Decay, Unresolved Mistakes,
        and Exam Unit Relevance.
        """
        candidates: list[dict[str, Any]] = []
        for unit in checkpoint.get("units", []):
            u_num = int(unit["unit_number"])
            for t in unit.get("topics", []):
                eff = float(t.get("effective_mastery") or 0.0)
                ret = float(t.get("retention_pct") or 100.0) / 100.0
                mistakes = int(t.get("unresolved_mistakes") or 0)
                studied = bool(t.get("syllabus_completed"))

                mastery_gap = 1.0 - (eff / 100.0)
                decay_risk = max(0.0, 1.0 - ret) if t.get("verified_mastery", 0) > 0 else 0.0
                mistake_boost = min(1.0, mistakes * 0.4)
                # Slightly favor studied-but-unverified topics or next chronological unit
                verification_boost = 0.25 if (studied and t.get("verified_mastery", 0) == 0) else 0.0
                unit_progression = max(0.0, 1.0 - (u_num - 1) * 0.15)

                # Skip fully mastered topics (>88%) unless decayed
                if eff >= 88 and decay_risk < 0.20 and mistakes == 0:
                    continue

                score = (
                    0.35 * mastery_gap
                    + 0.25 * decay_risk
                    + 0.20 * mistake_boost
                    + 0.10 * verification_boost
                    + 0.10 * unit_progression
                )

                action_kind = (
                    "spaced_revision"
                    if decay_risk >= 0.25
                    else "weak_area_drill"
                    if (mistakes > 0 or (0 < eff < 60))
                    else "verify_quiz"
                    if (studied and t.get("verified_mastery", 0) == 0)
                    else "learn_new"
                )
                reason = (
                    f"Retention dropped to {ret*100:.0f}% — quick spaced revision needed"
                    if action_kind == "spaced_revision"
                    else f"{mistakes} unresolved mistake(s) & {eff:.0f}% mastery — target weak area"
                    if action_kind == "weak_area_drill"
                    else "Notes studied — take a verification quiz to confirm mastery"
                    if action_kind == "verify_quiz"
                    else f"Next unmastered milestone in Unit {u_num} ({unit['title']})"
                )

                candidates.append({
                    "topic_name": t["topic_name"],
                    "unit_number": u_num,
                    "unit_title": unit["title"],
                    "co_tag": t.get("co_tag") or "CO1",
                    "effective_mastery": eff,
                    "retention_pct": round(ret * 100, 1),
                    "priority_score": round(score * 100, 1),
                    "recommended_action": action_kind,
                    "reason": reason,
                })

        candidates.sort(key=lambda x: -x["priority_score"])
        return candidates[:limit]

    def rank_checkpoints(
        self,
        checkpoints: list[dict[str, Any]],
        profile: dict[str, Any] | None = None,
        now: datetime | None = None,
    ) -> list[dict[str, Any]]:
        """
        Scores and orders all curriculum checkpoints cleanly with prerequisite safety
        and multi-factor explainability.
        """
        ref_now = now or datetime.now(timezone.utc)
        prof = profile or {}
        user_year = int(prof.get("year_of_study") or 2)
        user_sem = int(prof.get("semester") or max(1, user_year * 2 - 1))

        weak_norm = {normalize_text(w) for w in (prof.get("weak_subjects") or []) if w}
        interest_norm = {normalize_text(i) for i in (prof.get("subjects_of_interest") or []) if i}
        exam_dates = prof.get("exam_dates") if isinstance(prof.get("exam_dates"), dict) else {}

        xgb_map = self._compute_xgb_affinity_map(checkpoints, prof)
        by_code = {c["course_code"]: c for c in checkpoints}

        # Downstream DAG degree count among unmastered courses
        unlock_counts: dict[str, int] = {}
        for cp in checkpoints:
            cnt = 0
            for tgt_code in cp.get("next_flows", []):
                tgt = by_code.get(tgt_code)
                if tgt and tgt.get("effective_mastery_pct", 0) < 70:
                    cnt += 1
            unlock_counts[cp["course_code"]] = cnt
        max_unlock = max([1, *unlock_counts.values()])

        scored_list: list[dict[str, Any]] = []
        for cp in checkpoints:
            code = cp["course_code"]
            eff_m = float(cp.get("effective_mastery_pct") or 0.0)
            readiness_status = cp["readiness"]["status"]
            prereq_info = cp.get("prerequisites_status") or {"all_met": True, "missing": [], "satisfied": []}
            missing = prereq_info.get("missing") or []

            # Stage 1: Prerequisite satisfaction gate
            if not missing:
                prereq_mode = "unlocked"
                prereq_mult = 1.0
            else:
                avg_missing_m = sum(m["mastery"] for m in missing) / len(missing)
                if avg_missing_m >= 40:
                    prereq_mode = "bridge"
                    prereq_mult = 0.72
                else:
                    prereq_mode = "blocked"
                    prereq_mult = 0.35

            # Signal 1: Exam Urgency
            raw_exam = exam_dates.get(code) or exam_dates.get(cp["name"]) or exam_dates.get(cp.get("curated_subject_name"))
            days_to_exam = None
            exam_urgency = 0.0
            if raw_exam:
                try:
                    edt = datetime.fromisoformat(str(raw_exam).replace("Z", "+00:00"))
                    if edt.tzinfo is None:
                        edt = edt.replace(tzinfo=timezone.utc)
                    days_to_exam = (edt - ref_now).days
                    if days_to_exam >= 0:
                        exam_urgency = math.exp(-days_to_exam / 21.0)
                except Exception:
                    pass

            # Signal 2: Weak Area / Deficit Score (prefers active weak/incomplete current-sem subjects)
            c_norm = normalize_text(cp["name"])
            is_user_weak = c_norm in weak_norm or normalize_text(cp.get("curated_subject_name")) in weak_norm
            is_user_interest = c_norm in interest_norm or normalize_text(cp.get("curated_subject_name")) in interest_norm
            deficit = 1.0 - (eff_m / 100.0)
            if is_user_weak or cp.get("unresolved_mistakes_count", 0) > 0:
                deficit = min(1.0, deficit * 1.25)
            # Down-rank already Ready/Mastered subjects unless revision is due
            if readiness_status == "Ready":
                deficit *= 0.25

            # Signal 3: Forgetting-Curve Decay Urgency
            rev_topics = cp.get("topics_requiring_revision") or []
            decay_urgency = (
                max((1.0 - t["retention_pct"] / 100.0) for t in rev_topics)
                if rev_topics
                else 0.0
            )
            if rev_topics:
                decay_urgency = max(decay_urgency, min(1.0, 0.35 + 0.15 * len(rev_topics)))

            # Signal 4: DAG Downstream Unlock Impact
            downstream_impact = unlock_counts.get(code, 0) / max_unlock

            # Signal 5: Semester & Custom Syllabus Fit
            sem_diff = abs(int(cp.get("semester") or user_sem) - user_sem)
            if cp.get("is_custom_syllabus"):
                semester_fit = 0.95
            elif int(cp.get("semester") or 1) == user_sem:
                semester_fit = 0.90
            elif int(cp.get("semester") or 1) < user_sem:
                # Earlier core courses needed as foundation get moderate boost if unmastered
                semester_fit = 0.65 if eff_m < 65 else 0.20
            else:
                semester_fit = max(0.10, 0.55 - 0.18 * sem_diff)
            if is_user_interest:
                semester_fit = min(1.0, semester_fit + 0.10)

            # Contextual utility U_ctx in [0, 1]
            # Urgent upcoming exams (<= 14 days) receive a strong sprint multiplier if not yet Ready
            sprint_boost = (
                0.35 * exam_urgency
                if (days_to_exam is not None and days_to_exam <= 14 and readiness_status != "Ready")
                else 0.0
            )
            u_ctx = min(
                1.0,
                0.25 * exam_urgency
                + sprint_boost
                + 0.25 * deficit
                + 0.20 * decay_urgency
                + 0.15 * downstream_impact
                + 0.15 * semester_fit,
            )

            # Uniform blend with XGBoost classifier affinity when course maps to trained graph
            ml_id = cp.get("ml_graph_id")
            p_xgb = xgb_map.get(ml_id, 0.0) if ml_id else 0.0
            lam = 0.25 if (ml_id and p_xgb > 0) else 0.0

            raw_score = min(1.0, (lam * min(1.0, p_xgb * 2.5)) + ((1.0 - lam) * u_ctx) + (0.20 * exam_urgency if sprint_boost > 0 else 0.0))
            final_score = round(100.0 * raw_score * prereq_mult, 1)

            # Factor decomposition percentages (sum ~ 100% of explainable signal)
            raw_components = {
                "Exam Urgency": round(0.25 * exam_urgency + sprint_boost, 3),
                "Mastery & Weak Gap": round(0.25 * deficit, 3),
                "Retention Decay": round(0.20 * decay_urgency, 3),
                "Prereq Unlock Value": round(0.15 * downstream_impact, 3),
                "Semester & Syllabus Fit": round(0.15 * semester_fit, 3),
                "ML Sequence Affinity": round(lam * min(1.0, p_xgb * 2.5), 3),
            }
            comp_total = sum(raw_components.values()) or 1.0
            factor_breakdown = {
                k: round(100.0 * v / comp_total, 1)
                for k, v in raw_components.items()
                if v > 0.01
            }

            # Natural-Language "Why Prioritized" Explanations
            reasons: list[str] = []
            if prereq_mode == "blocked" and missing:
                missing_names = ", ".join(m["course_code"] for m in missing[:2])
                reasons.append(f"Prerequisite warning: build foundation in {missing_names} (<40% mastery) first")
            elif prereq_mode == "bridge" and missing:
                reasons.append(f"Bridge path: strengthen {missing[0]['course_code']} alongside this course")
            if days_to_exam is not None and days_to_exam <= 21:
                reasons.append(f"Exam approaching in {days_to_exam} day(s) — high urgency boost")
            if decay_urgency >= 0.35 and rev_topics:
                reasons.append(f"{len(rev_topics)} topic(s) decaying below 72% retention need timely review")
            if is_user_weak:
                reasons.append("Flagged as priority weak subject in your learning profile")
            if cp.get("unresolved_mistakes_count", 0) > 0:
                reasons.append(f"{cp['unresolved_mistakes_count']} unresolved mistake(s) waiting in your Error Bank")
            if unlock_counts.get(code, 0) > 0 and eff_m < 70:
                targets = ", ".join(cp.get("next_flows", [])[:2])
                reasons.append(f"High DAG centrality — mastering this unlocks {targets}")
            if int(cp.get("semester") or 1) == user_sem and eff_m < 85:
                reasons.append(f"Core Semester {user_sem} curriculum checkpoint ({cp.get('credits', 4)} credits)")
            if not reasons:
                reasons.append("Balanced fit for your semester progression and learning pace")

            top_topics = self.recommend_next_topics(cp, prof, limit=3)

            cp_enriched = dict(cp)
            cp_enriched["recommendation"] = {
                "priority_score": final_score,
                "eligibility": prereq_mode,
                "days_to_exam": days_to_exam,
                "why_prioritized": reasons[:3],
                "factor_breakdown": factor_breakdown,
                "next_recommended_topics": top_topics,
            }
            scored_list.append(cp_enriched)

        scored_list.sort(
            key=lambda c: (
                0 if c["recommendation"]["eligibility"] != "blocked" else 1,
                -c["recommendation"]["priority_score"],
            )
        )
        for idx, cp in enumerate(scored_list, start=1):
            cp["recommendation"]["rank"] = idx

        return scored_list


hybrid_recommender_service = HybridRecommenderService()
