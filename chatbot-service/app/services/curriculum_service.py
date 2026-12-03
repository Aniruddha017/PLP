"""
AKTU NEP-2020 B.Tech CSE Curriculum Knowledge Graph Service.

Loads `aktu_curriculum_graph.json`, normalizes raw subject/course names to official
AKTU course codes (BCS101-BCS851), maps topics to 5-unit/CO/Bloom levels, and
merges custom uploaded syllabi from Supabase into a unified curriculum view.
"""

from __future__ import annotations

import json
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from app.db.supabase import get_supabase_admin_client

ML_MODELS_DIR = Path(__file__).resolve().parent.parent / "ml_models"


def normalize_text(value: str | None) -> str:
    cleaned = re.sub(r"\(.*?\)", "", value or "").lower()
    cleaned = re.sub(r"[^a-z0-9]+", " ", cleaned).strip()
    return cleaned


class CurriculumService:
    def __init__(self, graph_path: Path | None = None):
        self.graph_path = graph_path or (ML_MODELS_DIR / "aktu_curriculum_graph.json")
        self._graph: dict[str, Any] | None = None
        self._by_code: dict[str, dict[str, Any]] | None = None
        self._alias_map: dict[str, str] | None = None

    def _ensure_loaded(self) -> None:
        if self._graph is not None:
            return
        with open(self.graph_path, "r", encoding="utf-8") as f:
            self._graph = json.load(f)

        self._by_code = {}
        self._alias_map = {}
        for course in self._graph.get("courses", []):
            code = course["course_code"].upper()
            self._by_code[code] = course
            self._alias_map[code.lower()] = code
            for alt in course.get("alt_codes", []):
                self._by_code[alt.upper()] = course
                self._alias_map[alt.lower()] = code
            self._alias_map[normalize_text(course["name"])] = code
            if course.get("curated_subject_name"):
                self._alias_map[normalize_text(course["curated_subject_name"])] = code
            for alias in course.get("aliases", []):
                self._alias_map[normalize_text(alias)] = code
                self._alias_map[alias.lower()] = code

    def get_graph(self) -> dict[str, Any]:
        self._ensure_loaded()
        assert self._graph is not None
        return self._graph

    def get_courses(self) -> list[dict[str, Any]]:
        return list(self.get_graph().get("courses", []))

    def get_course(self, course_code: str) -> dict[str, Any] | None:
        self._ensure_loaded()
        assert self._by_code is not None
        return self._by_code.get((course_code or "").strip().upper())

    def resolve_course_code(self, raw_subject: str | None) -> str | None:
        if not raw_subject:
            return None
        self._ensure_loaded()
        assert self._alias_map is not None
        direct = raw_subject.strip().lower()
        if direct in self._alias_map:
            return self._alias_map[direct]
        # Extract explicit BCSxxx / BOE patterns first
        code_match = re.search(r"\b(b[a-z]{2}\s*-?\s*\d{3})\b", raw_subject, re.I)
        if code_match:
            candidate = re.sub(r"[\s-]+", "", code_match.group(1)).upper()
            if self.get_course(candidate):
                return candidate
        norm = normalize_text(raw_subject)
        if norm in self._alias_map:
            return self._alias_map[norm]
        for alias_key, code in self._alias_map.items():
            if len(alias_key) >= 4 and (alias_key in norm or norm in alias_key):
                return code
        return None

    def infer_topic_unit_and_bloom(
        self,
        course_code: str | None,
        topic_name: str,
    ) -> tuple[int | None, str, list[str]]:
        """
        Matches a topic name to its AKTU Unit (1-5), primary CO tag, and Bloom KL list.
        """
        course = self.get_course(course_code or "")
        if not course:
            return None, "CO1", ["K2"]

        target_norm = normalize_text(topic_name)
        target_tokens = set(target_norm.split())
        best_unit: dict[str, Any] | None = None
        best_score = 0.0

        for unit in course.get("units", []):
            for t in unit.get("topics", []):
                t_norm = normalize_text(t)
                if t_norm == target_norm:
                    co = (unit.get("co_tags") or ["CO1"])[0]
                    return int(unit["unit_number"]), co, unit.get("bloom_levels", ["K2"])
                t_tokens = set(t_norm.split())
                if not target_tokens or not t_tokens:
                    continue
                overlap = len(target_tokens & t_tokens) / max(1, len(target_tokens | t_tokens))
                if target_norm in t_norm or t_norm in target_norm:
                    overlap += 0.5
                if overlap > best_score:
                    best_score = overlap
                    best_unit = unit

        if best_unit and best_score >= 0.22:
            co = (best_unit.get("co_tags") or ["CO1"])[0]
            return int(best_unit["unit_number"]), co, best_unit.get("bloom_levels", ["K2"])

        return 1, "CO1", ["K2"]

    def get_merged_courses_for_user(self, user_id: str | None) -> list[dict[str, Any]]:
        """
        Combines official AKTU core/elective catalog with student's custom uploaded
        syllabi (`custom_syllabi`, `syllabus_units`, `syllabus_topics`), preserving
        prerequisite edges and adding user-uploaded unit/topic structures.
        """
        base_courses = [dict(c) for c in self.get_courses()]
        by_code = {c["course_code"]: c for c in base_courses}

        if not user_id:
            return base_courses

        try:
            db = get_supabase_admin_client()
            syl_res = (
                db.table("custom_syllabi")
                .select("*")
                .eq("user_id", user_id)
                .order("created_at", desc=True)
                .execute()
            )
            syllabi = syl_res.data or []
            if not syllabi:
                return base_courses

            syllabus_ids = [s["id"] for s in syllabi]

            def fetch_all_units():
                return (
                    get_supabase_admin_client()
                    .table("syllabus_units")
                    .select("id, syllabus_id, unit_number, title")
                    .in_("syllabus_id", syllabus_ids)
                    .order("unit_number")
                    .execute()
                ).data or []

            def fetch_all_topics():
                return (
                    get_supabase_admin_client()
                    .table("syllabus_topics")
                    .select("id, unit_id, topic_name, order_index")
                    .in_("syllabus_id", syllabus_ids)
                    .order("order_index")
                    .execute()
                ).data or []

            with ThreadPoolExecutor(max_workers=2) as pool:
                f_units = pool.submit(fetch_all_units)
                f_topics = pool.submit(fetch_all_topics)
                all_units_rows = f_units.result()
                all_topics_rows = f_topics.result()

            units_by_syl: dict[str, list[dict[str, Any]]] = {}
            for u in all_units_rows:
                units_by_syl.setdefault(u["syllabus_id"], []).append(u)

            topics_by_unit: dict[str, list[dict[str, Any]]] = {}
            for t in all_topics_rows:
                topics_by_unit.setdefault(t["unit_id"], []).append(t)

            for syl in syllabi:
                syl_id = syl["id"]
                units_rows = units_by_syl.get(syl_id, [])

                matched_code = self.resolve_course_code(
                    f"{syl.get('course_code') or ''} {syl.get('subject_name') or ''}"
                )
                custom_units = []
                for u in units_rows:
                    u_topics = [t["topic_name"] for t in topics_by_unit.get(u["id"], [])]
                    custom_units.append(
                        {
                            "unit_number": int(u.get("unit_number") or (len(custom_units) + 1)),
                            "title": u.get("title") or f"Unit {len(custom_units) + 1}",
                            "hours": 8,
                            "co_tags": [f"CO{min(5, int(u.get('unit_number') or 1))}"],
                            "bloom_levels": ["K2", "K3"],
                            "topics": u_topics or [u.get("title") or "Unit Topics"],
                            "syllabus_unit_id": u["id"],
                        }
                    )

                if matched_code and matched_code in by_code:
                    target = dict(by_code[matched_code])
                    if custom_units:
                        target["units"] = custom_units
                    target["is_custom_syllabus"] = True
                    target["syllabus_id"] = syl_id
                    target["custom_subject_name"] = syl.get("subject_name")
                    by_code[matched_code] = target
                else:
                    raw_code = (syl.get("course_code") or "").strip().upper()
                    synth_code = raw_code if raw_code else f"CUSTOM-{str(syl_id)[:6].upper()}"
                    sem = int(syl.get("semester") or 5)
                    year = max(1, min(4, (sem + 1) // 2))
                    custom_course = {
                        "course_code": synth_code,
                        "alt_codes": [],
                        "name": syl.get("subject_name") or "Custom Course",
                        "curated_subject_name": syl.get("subject_name") or "Custom Course",
                        "ml_graph_id": None,
                        "year": year,
                        "semester": sem,
                        "credits": 3,
                        "difficulty": 3,
                        "category": "Custom Syllabus",
                        "eval_scheme": {"ct": 20, "ta": 10, "te": 70, "total": 100},
                        "hard_prereqs": [],
                        "soft_prereqs": [],
                        "next_flows": [],
                        "unit_bridges": [],
                        "aliases": [normalize_text(syl.get("subject_name"))],
                        "course_outcomes": [
                            {"co": f"CO{i}", "kl": ["K2", "K3"], "description": f"Master Unit {i} concepts."}
                            for i in range(1, max(2, len(custom_units) + 1))
                        ],
                        "units": custom_units,
                        "is_custom_syllabus": True,
                        "syllabus_id": syl_id,
                    }
                    by_code[synth_code] = custom_course
        except Exception as e:
            print(f"[CurriculumService] Custom syllabus merge warning: {e}")

        # Deduplicate while preserving AKTU order + appended customs
        seen: set[str] = set()
        merged: list[dict[str, Any]] = []
        for c in base_courses:
            code = c["course_code"]
            if code not in seen:
                seen.add(code)
                merged.append(by_code[code])
        for code, course in by_code.items():
            if code not in seen:
                seen.add(code)
                merged.append(course)
        return merged


curriculum_service = CurriculumService()
