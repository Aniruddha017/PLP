"""
Next Subject Predictor Service.

Loads the trained XGBoost model exported from ml/next_subject_predictor.ipynb
using pure-NumPy inference (NumpyXGBClassifier), hydrates the student's live
learning state from Supabase (profiles, student_topic_mastery, quiz_attempts,
conversations), and predicts the next best CS subjects respecting prerequisites
and canonical learning flows.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import numpy as np

from app.db.supabase import get_supabase_admin_client
from app.ml_models.feature_utils import (
    extract_feature_vector,
    get_eligible_subjects,
    load_curriculum_graph,
)
from app.ml_models.xgb_numpy_infer import NumpyXGBClassifier

ML_MODELS_DIR = Path(__file__).resolve().parent.parent / "ml_models"

DAILY_TIME_TO_HOURS = {
    "30-45": 0.75,
    "1-2": 1.5,
    "2-3": 2.5,
    "4+": 4.0,
}


def _normalize_text(value: str) -> str:
    cleaned = re.sub(r"\(.*?\)", "", value or "").lower()
    cleaned = re.sub(r"[^a-z0-9]+", " ", cleaned).strip()
    return cleaned


class NextSubjectService:
    def __init__(self, models_dir: Path = ML_MODELS_DIR):
        self.models_dir = models_dir
        self._graph: dict[str, Any] | None = None
        self._model: NumpyXGBClassifier | None = None
        self._classes: list[str] | None = None
        self._alias_map: dict[str, str] | None = None

    def _ensure_loaded(self) -> None:
        if self._graph is None:
            self._graph = load_curriculum_graph(self.models_dir / "cs_prerequisite_graph.json")
            self._alias_map = self._build_alias_map(self._graph)
        if self._model is None:
            self._model = NumpyXGBClassifier.from_json_file(self.models_dir / "next_subject_xgb.json")
        if self._classes is None:
            with open(self.models_dir / "label_encoder.json", "r", encoding="utf-8") as f:
                self._classes = list(json.load(f)["classes"])

    @staticmethod
    def _build_alias_map(graph: dict[str, Any]) -> dict[str, str]:
        alias_map: dict[str, str] = {}
        for subj in graph["subjects"]:
            sid = subj["id"]
            alias_map[sid.lower()] = sid
            alias_map[_normalize_text(subj["name"])] = sid
            for alias in subj.get("aliases", []):
                alias_map[alias.lower()] = sid
                alias_map[_normalize_text(alias)] = sid
        # Additional common curriculum variations
        alias_map["data structures and algorithms"] = "cs-dsa"
        alias_map["computer organization and architecture"] = "cs-arch"
        alias_map["database management"] = "cs-dbms"
        alias_map["machine learning and ai"] = "cs-ai-ml"
        alias_map["artificial intelligence"] = "cs-ai-ml"
        return alias_map

    def resolve_subject_id(self, raw_name: str | None) -> str | None:
        if not raw_name:
            return None
        self._ensure_loaded()
        assert self._alias_map is not None
        direct = raw_name.strip().lower()
        if direct in self._alias_map:
            return self._alias_map[direct]
        norm = _normalize_text(raw_name)
        if norm in self._alias_map:
            return self._alias_map[norm]
        for alias_key, sid in self._alias_map.items():
            if alias_key and (alias_key in norm or norm in alias_key):
                return sid
        return None

    def _parse_daily_hours(self, raw_time: str | None) -> float:
        text = str(raw_time or "").lower()
        for token, hrs in DAILY_TIME_TO_HOURS.items():
            if token in text:
                return hrs
        return 1.5

    def _hydrate_state_from_supabase(self, user_id: str) -> dict[str, Any]:
        self._ensure_loaded()
        assert self._graph is not None

        db = get_supabase_admin_client()
        subject_ids = [s["id"] for s in self._graph["subjects"]]
        mastery_by_subj: dict[str, float] = {sid: 0.0 for sid in subject_ids}

        profile: dict[str, Any] = {}
        try:
            res = db.table("profiles").select("*").eq("id", user_id).maybe_single().execute()
            profile = res.data or {}
        except Exception as e:
            print(f"[NextSubjectService] Profile lookup error: {e}")

        # 1. Topic mastery grouped by canonical subject
        topic_records: list[dict[str, Any]] = []
        try:
            res = (
                db.table("student_topic_mastery")
                .select("subject, topic_name, mastery_percentage, status, updated_at")
                .eq("user_id", user_id)
                .order("updated_at", desc=True)
                .execute()
            )
            topic_records = res.data or []
        except Exception as e:
            print(f"[NextSubjectService] Mastery lookup error: {e}")

        grouped_scores: dict[str, list[float]] = {}
        ordered_studied: list[str] = []
        for rec in topic_records:
            sid = self.resolve_subject_id(rec.get("subject"))
            if not sid:
                continue
            grouped_scores.setdefault(sid, []).append(float(rec.get("mastery_percentage") or 0.0))
            if sid not in ordered_studied:
                ordered_studied.append(sid)

        # Estimate subject mastery from topic coverage (typical subject has ~5-6 core topics)
        for sid, scores in grouped_scores.items():
            coverage = min(1.0, len(scores) / 4.0)
            avg_score = sum(scores) / len(scores)
            mastery_by_subj[sid] = round(min(100.0, avg_score * (0.45 + 0.55 * coverage)), 2)

        # 2. Recent conversations provide recent subject flow & active interest signal
        try:
            conv_res = (
                db.table("conversations")
                .select("subject, updated_at")
                .eq("user_id", user_id)
                .order("updated_at", desc=True)
                .limit(12)
                .execute()
            )
            for c in conv_res.data or []:
                sid = self.resolve_subject_id(c.get("subject"))
                if not sid:
                    continue
                if sid not in ordered_studied:
                    ordered_studied.append(sid)
                if mastery_by_subj[sid] == 0.0:
                    mastery_by_subj[sid] = 25.0
        except Exception as e:
            print(f"[NextSubjectService] Conversation lookup error: {e}")

        # 3. Recent quiz average
        recent_quiz_avg = 65.0
        try:
            quiz_res = (
                db.table("quiz_attempts")
                .select("subject, score, total, completed_at")
                .eq("user_id", user_id)
                .order("completed_at", desc=True)
                .limit(8)
                .execute()
            )
            pcts = []
            for q in quiz_res.data or []:
                total = float(q.get("total") or 0)
                if total > 0:
                    pcts.append(100.0 * float(q.get("score") or 0) / total)
            if pcts:
                recent_quiz_avg = sum(pcts) / len(pcts)
        except Exception as e:
            print(f"[NextSubjectService] Quiz lookup error: {e}")

        primary_goals = profile.get("primary_goals") or []
        primary_goal = primary_goals[0] if isinstance(primary_goals, list) and primary_goals else "University Examinations"
        year = int(profile.get("year_of_study") or 1)
        semester = int(profile.get("semester") or max(1, year * 2 - 1))

        return {
            "mastery_by_subject": mastery_by_subj,
            "last_subject": ordered_studied[0] if len(ordered_studied) >= 1 else "none",
            "second_last_subject": ordered_studied[1] if len(ordered_studied) >= 2 else "none",
            "year_of_study": year,
            "semester": semester,
            "programming_proficiency": profile.get("programming_proficiency") or "Beginner",
            "daily_learning_hours": self._parse_daily_hours(profile.get("daily_learning_time")),
            "recent_quiz_avg": recent_quiz_avg,
            "primary_goal": primary_goal,
            "learning_approach": profile.get("learning_approach") or "Step-by-step explanations",
        }

    def predict_next_subjects(
        self,
        user_id: str | None = None,
        overrides: dict[str, Any] | None = None,
        top_k: int = 3,
    ) -> dict[str, Any]:
        self._ensure_loaded()
        assert self._graph is not None
        assert self._model is not None
        assert self._classes is not None

        subjects = self._graph["subjects"]
        subject_ids = [s["id"] for s in subjects]
        subj_map = {s["id"]: s for s in subjects}
        threshold = float(self._graph.get("mastery_unlock_threshold", 65))

        overrides = overrides or {}
        has_custom_override = any(
            overrides.get(k) is not None
            for k in ("mastery_by_subject", "studied_subjects", "last_subject")
        )

        if user_id and not has_custom_override:
            state = self._hydrate_state_from_supabase(user_id)
            data_source = "supabase_live"
        else:
            state = {
                "mastery_by_subject": {sid: 0.0 for sid in subject_ids},
                "last_subject": "none",
                "second_last_subject": "none",
                "year_of_study": 1,
                "semester": 1,
                "programming_proficiency": "Beginner",
                "daily_learning_hours": 1.5,
                "recent_quiz_avg": 68.0,
                "primary_goal": "University Examinations",
                "learning_approach": "Step-by-step explanations",
            }
            data_source = "custom_input" if has_custom_override else "guest_default"

        # Apply explicit overrides cleanly
        if overrides.get("studied_subjects"):
            for raw_s in overrides["studied_subjects"]:
                sid = self.resolve_subject_id(raw_s)
                if sid:
                    state["mastery_by_subject"][sid] = max(state["mastery_by_subject"].get(sid, 0.0), 80.0)

        if overrides.get("mastery_by_subject"):
            for raw_s, val in overrides["mastery_by_subject"].items():
                sid = self.resolve_subject_id(raw_s)
                if sid:
                    state["mastery_by_subject"][sid] = max(0.0, min(100.0, float(val)))

        for scalar_key in (
            "year_of_study",
            "semester",
            "programming_proficiency",
            "daily_learning_hours",
            "recent_quiz_avg",
            "primary_goal",
            "learning_approach",
        ):
            if overrides.get(scalar_key) is not None:
                state[scalar_key] = overrides[scalar_key]

        if overrides.get("last_subject") is not None:
            resolved_last = self.resolve_subject_id(overrides["last_subject"])
            state["last_subject"] = resolved_last or "none"
        if overrides.get("second_last_subject") is not None:
            resolved_prev2 = self.resolve_subject_id(overrides["second_last_subject"])
            state["second_last_subject"] = resolved_prev2 or "none"

        mastery_by_subj = state["mastery_by_subject"]
        completed_ids = [sid for sid in subject_ids if mastery_by_subj.get(sid, 0.0) >= threshold]
        in_progress_ids = [sid for sid in subject_ids if 0.0 < mastery_by_subj.get(sid, 0.0) < threshold]

        eligible = get_eligible_subjects(mastery_by_subj, self._graph)
        if not eligible:
            return {
                "recommended_subject": None,
                "recommendations": [],
                "completed_subjects": [subj_map[sid]["name"] for sid in completed_ids],
                "in_progress_subjects": [subj_map[sid]["name"] for sid in in_progress_ids],
                "last_studied_subject": subj_map[state["last_subject"]]["name"]
                if state["last_subject"] in subj_map
                else None,
                "model_name": "XGBoost Prerequisite-Aware Classifier",
                "data_source": data_source,
            }

        x_vec = extract_feature_vector(state, self._graph).reshape(1, -1)
        raw_probs = self._model.predict_proba(x_vec)[0]

        class_to_idx = {c: i for i, c in enumerate(self._classes)}
        eligible_set = set(eligible)
        masked_probs = np.zeros_like(raw_probs)
        for sid in eligible_set:
            if sid in class_to_idx:
                masked_probs[class_to_idx[sid]] = raw_probs[class_to_idx[sid]]

        if masked_probs.sum() <= 0.0:
            for sid in eligible_set:
                if sid in class_to_idx:
                    masked_probs[class_to_idx[sid]] = 1.0
        masked_probs /= np.maximum(masked_probs.sum(), 1e-12)

        ranked_indices = np.argsort(-masked_probs)
        last_sid = state["last_subject"]
        last_flows = set(subj_map[last_sid]["next_flows"]) if last_sid in subj_map else set()

        recommendations: list[dict[str, Any]] = []
        for idx in ranked_indices:
            sid = self._classes[int(idx)]
            if sid not in eligible_set:
                continue
            meta = subj_map[sid]
            cur_m = float(mastery_by_subj.get(sid, 0.0))
            hard_prereqs = meta.get("hard_prereqs", [])
            satisfied = [subj_map[p]["name"] for p in hard_prereqs if mastery_by_subj.get(p, 0.0) >= threshold]
            missing = [subj_map[p]["name"] for p in hard_prereqs if mastery_by_subj.get(p, 0.0) < threshold]
            is_flow = sid in last_flows

            reasons: list[str] = []
            if 0.0 < cur_m < threshold:
                reasons.append(f"Currently in progress ({cur_m:.0f}% mastery) — completing it unlocks advanced subjects")
            if not hard_prereqs:
                reasons.append("Foundational Year 1 subject with no prerequisites required")
            elif not missing:
                reasons.append(f"All prerequisites mastered: {', '.join(satisfied)}")
            else:
                reasons.append(f"Recommended bridge while completing: {', '.join(missing)}")
            if is_flow and last_sid in subj_map:
                reasons.append(f"Follows natural learning progression after {subj_map[last_sid]['name']}")
            if not reasons:
                reasons.append(f"Strong curriculum fit for Year {state['year_of_study']} ({state['primary_goal']})")

            recommendations.append(
                {
                    "subject_id": sid,
                    "subject_name": meta["name"],
                    "year": int(meta["year"]),
                    "semester_recommended": int(meta["semester_recommended"]),
                    "confidence": round(float(masked_probs[int(idx)]) * 100.0, 1),
                    "current_mastery": round(cur_m, 1),
                    "prerequisites_met": len(missing) == 0,
                    "satisfied_prerequisites": satisfied,
                    "missing_prerequisites": missing,
                    "is_flow_continuation": is_flow,
                    "reasons": reasons,
                }
            )
            if len(recommendations) >= top_k:
                break

        return {
            "recommended_subject": recommendations[0] if recommendations else None,
            "recommendations": recommendations,
            "completed_subjects": [subj_map[sid]["name"] for sid in completed_ids],
            "in_progress_subjects": [subj_map[sid]["name"] for sid in in_progress_ids],
            "last_studied_subject": subj_map[last_sid]["name"] if last_sid in subj_map else None,
            "model_name": "XGBoost Prerequisite-Aware Classifier",
            "data_source": data_source,
        }


next_subject_service = NextSubjectService()
