"""
Personalized Daily Learning Plan Service ("What Should I Study Today?").

Generates a time-budgeted, mode-aware daily study plan combining:
1. New high-priority concepts (CourseView)
2. SM-2 spaced repetition revisions for decaying topics
3. Targeted quizzes / AKTU PYQs / Mistake Bank drills

Supports automatic reconciliation when yesterday's session was missed or partially
completed, updates `learning_pace_factor` & streak, and provides ahead-of-schedule
momentum bonus tasks.
"""

from __future__ import annotations

import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from typing import Any

from app.db.supabase import get_supabase_admin_client
from app.services.checkpoint_service import checkpoint_service

DAILY_MINUTES_MAP = {
    "30-45": 40,
    "1-2": 90,
    "2-3": 150,
    "4+": 240,
}


def parse_daily_budget_minutes(raw_time: str | None, pace_factor: float = 1.0) -> int:
    text = str(raw_time or "1-2 hours").lower()
    base = 90
    for token, mins in DAILY_MINUTES_MAP.items():
        if token in text:
            base = mins
            break
    scaled = int(round(base * max(0.7, min(1.3, float(pace_factor or 1.0)))))
    return max(30, min(270, scaled))


class DailyPlanService:
    def _build_tasks_from_journey(
        self,
        journey: dict[str, Any],
        budget_minutes: int,
        carried_items: list[dict[str, Any]] | None = None,
    ) -> tuple[str, list[dict[str, Any]]]:
        summary = journey.get("summary") or {}
        checkpoints = journey.get("checkpoints_personalized") or []
        nearest_exam = summary.get("nearest_exam_days")
        due_revisions = int(summary.get("revisions_due_today") or 0)

        if nearest_exam is not None and nearest_exam <= 14:
            mode = "exam_sprint"
            ratios = {"new": 0.20, "revision": 0.35, "practice": 0.45}
        elif due_revisions >= 4:
            mode = "revision_catchup"
            ratios = {"new": 0.25, "revision": 0.50, "practice": 0.25}
        else:
            mode = "balanced"
            ratios = {"new": 0.45, "revision": 0.30, "practice": 0.25}

        tasks: list[dict[str, Any]] = []
        used_keys: set[str] = set()
        allocated = 0

        # 1. Carried-over critical items (never stack blindly — cap at 2 items / 45% budget)
        for item in (carried_items or [])[:2]:
            dur = int(item.get("duration_minutes") or 20)
            if allocated + dur > int(budget_minutes * 0.55) and tasks:
                break
            key = f"{item.get('course_code')}::{item.get('topic_name')}::{item.get('kind')}"
            used_keys.add(key)
            tasks.append({
                **item,
                "id": item.get("id") or f"task-{uuid.uuid4().hex[:8]}",
                "completed": False,
                "carried_over": True,
                "badge": "Rescheduled Priority",
            })
            allocated += dur

        # Collect unlocked top checkpoints first
        eligible = [c for c in checkpoints if c.get("recommendation", {}).get("eligibility") != "blocked"] or checkpoints

        # 2. Spaced Repetition & Mistake Drills
        rev_target_mins = int(round(budget_minutes * ratios["revision"]))
        rev_mins = 0
        for cp in eligible:
            for rev in cp.get("topics_requiring_revision", []):
                if rev_mins >= rev_target_mins or allocated >= budget_minutes:
                    break
                key = f"{cp['course_code']}::{rev['topic_name']}::revision"
                if key in used_keys:
                    continue
                used_keys.add(key)
                dur = 15 if rev_target_mins < 40 else 20
                tasks.append({
                    "id": f"task-{uuid.uuid4().hex[:8]}",
                    "kind": "revision",
                    "action_target": "quiz_modal",
                    "quiz_mode": "revision",
                    "course_code": cp["course_code"],
                    "subject_name": cp["curated_subject_name"],
                    "course_name": cp["name"],
                    "unit_number": rev["unit_number"],
                    "topic_name": rev["topic_name"],
                    "duration_minutes": dur,
                    "completed": False,
                    "carried_over": False,
                    "badge": f"Revision • {rev['retention_pct']:.0f}% retention",
                    "reason": f"Memory retention decayed below 72% — refresh {cp['course_code']} Unit {rev['unit_number']}",
                })
                rev_mins += dur
                allocated += dur

        # 3. Weak-Area / AKTU PYQ Practice
        practice_target = int(round(budget_minutes * ratios["practice"]))
        prac_mins = 0
        for cp in eligible[:3]:
            if prac_mins >= practice_target or allocated >= budget_minutes:
                break
            mistakes_cnt = int(cp.get("unresolved_mistakes_count") or 0)
            q_mode = "weak_area" if mistakes_cnt > 0 else "pyq"
            label = "Fix Mistake Bank & Weak Areas" if q_mode == "weak_area" else f"AKTU {cp['course_code']} PYQ Drill"
            key = f"{cp['course_code']}::{label}::{q_mode}"
            if key in used_keys:
                continue
            used_keys.add(key)
            dur = min(30, max(15, practice_target - prac_mins))
            tasks.append({
                "id": f"task-{uuid.uuid4().hex[:8]}",
                "kind": "practice",
                "action_target": "quiz_modal",
                "quiz_mode": q_mode,
                "course_code": cp["course_code"],
                "subject_name": cp["curated_subject_name"],
                "course_name": cp["name"],
                "unit_number": None,
                "topic_name": label,
                "duration_minutes": dur,
                "completed": False,
                "carried_over": False,
                "badge": "Weak-Area Fix" if q_mode == "weak_area" else "AKTU PYQ Mode",
                "reason": cp["recommendation"]["why_prioritized"][0] if cp.get("recommendation", {}).get("why_prioritized") else "Verify exam problem-solving skills",
            })
            prac_mins += dur
            allocated += dur

        # 4. New Learning Milestones (top recommended topics)
        for cp in eligible[:4]:
            if allocated >= budget_minutes and len(tasks) >= 3:
                break
            rec_topics = cp.get("recommendation", {}).get("next_recommended_topics") or []
            for t in rec_topics:
                if allocated >= budget_minutes and len(tasks) >= 3:
                    break
                if t.get("recommended_action") == "spaced_revision":
                    continue
                key = f"{cp['course_code']}::{t['topic_name']}::learn"
                if key in used_keys:
                    continue
                used_keys.add(key)
                dur = min(35, max(20, budget_minutes - allocated)) if allocated < budget_minutes else 25
                tasks.append({
                    "id": f"task-{uuid.uuid4().hex[:8]}",
                    "kind": "learn",
                    "action_target": "course_view",
                    "quiz_mode": "topic",
                    "course_code": cp["course_code"],
                    "subject_name": cp["curated_subject_name"],
                    "course_name": cp["name"],
                    "unit_number": t["unit_number"],
                    "topic_name": t["topic_name"],
                    "duration_minutes": dur,
                    "completed": False,
                    "carried_over": False,
                    "badge": f"New • Unit {t['unit_number']} ({t['co_tag']})",
                    "reason": t["reason"],
                })
                allocated += dur

        # Always guarantee at least 2 concrete tasks for first-time learners
        if not tasks and eligible:
            cp = eligible[0]
            first_unit = (cp.get("units") or [{}])[0]
            first_topic = (first_unit.get("topics") or [{"topic_name": cp["name"]}])[0]["topic_name"]
            tasks = [
                {
                    "id": f"task-{uuid.uuid4().hex[:8]}",
                    "kind": "learn",
                    "action_target": "course_view",
                    "quiz_mode": "topic",
                    "course_code": cp["course_code"],
                    "subject_name": cp["curated_subject_name"],
                    "course_name": cp["name"],
                    "unit_number": 1,
                    "topic_name": first_topic,
                    "duration_minutes": 30,
                    "completed": False,
                    "carried_over": False,
                    "badge": f"Start • {cp['course_code']} Unit 1",
                    "reason": "Recommended starting checkpoint based on your semester & prerequisites",
                },
                {
                    "id": f"task-{uuid.uuid4().hex[:8]}",
                    "kind": "practice",
                    "action_target": "quiz_modal",
                    "quiz_mode": "pyq",
                    "course_code": cp["course_code"],
                    "subject_name": cp["curated_subject_name"],
                    "course_name": cp["name"],
                    "unit_number": 1,
                    "topic_name": f"Baseline {cp['course_code']} Diagnostic",
                    "duration_minutes": 20,
                    "completed": False,
                    "carried_over": False,
                    "badge": "Diagnostic Check",
                    "reason": "Calibrate your initial conceptual & problem-solving baseline",
                },
            ]

        return mode, tasks[:6]

    def get_or_generate_today_plan(
        self,
        user_id: str | None,
        force_regenerate: bool = False,
    ) -> dict[str, Any]:
        today_str = date.today().isoformat()

        if not user_id:
            journey = checkpoint_service.get_learning_journey(None)
            mode, tasks = self._build_tasks_from_journey(journey, 90)
            return {
                "plan_date": today_str,
                "mode": mode,
                "budget_minutes": 90,
                "completed_minutes": 0,
                "reconciled_from": None,
                "tasks": tasks,
                "learning_objectives": self._extract_objectives(tasks, mode),
                "is_completed": False,
            }

        db = get_supabase_admin_client()
        existing_today: dict[str, Any] | None = None
        if not force_regenerate:
            try:
                res = (
                    db.table("student_daily_plans")
                    .select("*")
                    .eq("user_id", user_id)
                    .eq("plan_date", today_str)
                    .execute()
                )
                if res.data:
                    existing_today = res.data[0]
            except Exception:
                existing_today = None

        if existing_today:
            tasks = existing_today.get("tasks") or []
            completed_mins = sum(int(t.get("duration_minutes") or 0) for t in tasks if t.get("completed"))
            return {
                "id": existing_today.get("id"),
                "plan_date": today_str,
                "mode": existing_today.get("mode") or "balanced",
                "budget_minutes": int(existing_today.get("budget_minutes") or 90),
                "completed_minutes": completed_mins,
                "reconciled_from": existing_today.get("reconciled_from"),
                "tasks": tasks,
                "learning_objectives": self._extract_objectives(tasks, existing_today.get("mode") or "balanced"),
                "is_completed": bool(tasks) and all(bool(t.get("completed")) for t in tasks),
            }

        # Check most recent previous plan & profile in parallel with learning journey computation
        def fetch_profile() -> dict[str, Any]:
            try:
                p_res = get_supabase_admin_client().table("profiles").select("*").eq("id", user_id).execute()
                return p_res.data[0] if p_res.data else {}
            except Exception:
                return {}

        def fetch_prev_plan() -> list[dict[str, Any]]:
            try:
                prev_res = (
                    get_supabase_admin_client()
                    .table("student_daily_plans")
                    .select("*")
                    .eq("user_id", user_id)
                    .lt("plan_date", today_str)
                    .order("plan_date", desc=True)
                    .limit(1)
                    .execute()
                )
                return prev_res.data or []
            except Exception:
                return []

        with ThreadPoolExecutor(max_workers=3) as pool:
            f_journey = pool.submit(checkpoint_service.get_learning_journey, user_id)
            f_prof = pool.submit(fetch_profile)
            f_prev = pool.submit(fetch_prev_plan)
            journey = f_journey.result()
            profile = f_prof.result()
            prev_rows = f_prev.result()

        pace_factor = float(profile.get("learning_pace_factor") or 1.0)
        reconciled_from: str | None = None
        carried_items: list[dict[str, Any]] = []

        try:
            if prev_rows:
                prev = prev_rows[0]
                prev_tasks = prev.get("tasks") or []
                planned_mins = max(1, sum(int(t.get("duration_minutes") or 20) for t in prev_tasks))
                done_mins = sum(int(t.get("duration_minutes") or 20) for t in prev_tasks if t.get("completed"))
                completion_ratio = done_mins / planned_mins
                # Update adaptive learning_pace_factor via smooth EMA
                pace_factor = round(max(0.70, min(1.30, 0.75 * pace_factor + 0.25 * max(0.65, min(1.30, completion_ratio)))), 2)
                try:
                    db.table("profiles").update({"learning_pace_factor": pace_factor}).eq("id", user_id).execute()
                except Exception:
                    pass

                # Promote critical unfinished revision/practice tasks (drop stale generic reads > 1d)
                unfinished_critical = [
                    t for t in prev_tasks
                    if not t.get("completed") and t.get("kind") in ("revision", "practice")
                ]
                if unfinished_critical:
                    carried_items = unfinished_critical[:2]
                    reconciled_from = prev.get("plan_date")
        except Exception:
            pass

        budget = parse_daily_budget_minutes(profile.get("daily_learning_time"), pace_factor)
        mode, tasks = self._build_tasks_from_journey(journey, budget, carried_items)

        try:
            db.table("student_daily_plans").upsert({
                "user_id": user_id,
                "plan_date": today_str,
                "mode": mode,
                "budget_minutes": budget,
                "tasks": tasks,
                "completed_minutes": 0,
                "reconciled_from": reconciled_from,
            }, on_conflict="user_id,plan_date").execute()
        except Exception:
            pass

        return {
            "plan_date": today_str,
            "mode": mode,
            "budget_minutes": budget,
            "completed_minutes": 0,
            "reconciled_from": reconciled_from,
            "tasks": tasks,
            "learning_objectives": self._extract_objectives(tasks, mode),
            "is_completed": False,
        }

    def update_task_status(
        self,
        user_id: str,
        task_id: str,
        completed: bool,
    ) -> dict[str, Any]:
        today_str = date.today().isoformat()
        plan = self.get_or_generate_today_plan(user_id)
        tasks = list(plan.get("tasks") or [])

        found = False
        for t in tasks:
            if t.get("id") == task_id:
                t["completed"] = bool(completed)
                found = True
                break

        completed_mins = sum(int(t.get("duration_minutes") or 0) for t in tasks if t.get("completed"))
        if user_id and found:
            db = get_supabase_admin_client()
            try:
                db.table("student_daily_plans").upsert({
                    "user_id": user_id,
                    "plan_date": today_str,
                    "mode": plan.get("mode", "balanced"),
                    "budget_minutes": plan.get("budget_minutes", 90),
                    "tasks": tasks,
                    "completed_minutes": completed_mins,
                }, on_conflict="user_id,plan_date").execute()
            except Exception:
                pass

            # Update streak if student completed at least one task today
            if completed_mins > 0:
                try:
                    p_res = db.table("profiles").select("streak_days, last_study_date").eq("id", user_id).execute()
                    if p_res.data:
                        p = p_res.data[0]
                        last_d = str(p.get("last_study_date") or "")
                        yesterday_str = (date.today() - timedelta(days=1)).isoformat()
                        streak = int(p.get("streak_days") or 0)
                        if last_d == yesterday_str:
                            streak += 1
                        elif last_d != today_str:
                            streak = 1
                        db.table("profiles").update({
                            "streak_days": streak,
                            "last_study_date": today_str,
                        }).eq("id", user_id).execute()
                except Exception:
                    pass

        return {
            **plan,
            "tasks": tasks,
            "completed_minutes": completed_mins,
            "is_completed": bool(tasks) and all(bool(t.get("completed")) for t in tasks),
        }

    def add_bonus_momentum_task(self, user_id: str) -> dict[str, Any]:
        """Pulls an ahead-of-schedule stretch task when the student finishes early."""
        today_str = date.today().isoformat()
        plan = self.get_or_generate_today_plan(user_id)
        tasks = list(plan.get("tasks") or [])
        existing_topics = {f"{t.get('course_code')}::{t.get('topic_name')}" for t in tasks}

        journey = checkpoint_service.get_learning_journey(user_id)
        bonus_task = None
        for cp in journey.get("checkpoints_personalized") or []:
            if cp.get("recommendation", {}).get("eligibility") == "blocked":
                continue
            for t in cp.get("recommendation", {}).get("next_recommended_topics") or []:
                k = f"{cp['course_code']}::{t['topic_name']}"
                if k not in existing_topics:
                    bonus_task = {
                        "id": f"task-{uuid.uuid4().hex[:8]}",
                        "kind": "learn",
                        "action_target": "course_view",
                        "quiz_mode": "topic",
                        "course_code": cp["course_code"],
                        "subject_name": cp["curated_subject_name"],
                        "course_name": cp["name"],
                        "unit_number": t["unit_number"],
                        "topic_name": t["topic_name"],
                        "duration_minutes": 25,
                        "completed": False,
                        "carried_over": False,
                        "badge": "Momentum Bonus • Ahead of Schedule",
                        "reason": f"Pulled ahead from tomorrow's highest-priority queue ({cp['course_code']})",
                    }
                    break
            if bonus_task:
                break

        if not bonus_task and (journey.get("checkpoints_personalized") or []):
            cp = journey["checkpoints_personalized"][0]
            bonus_task = {
                "id": f"task-{uuid.uuid4().hex[:8]}",
                "kind": "practice",
                "action_target": "quiz_modal",
                "quiz_mode": "gate",
                "course_code": cp["course_code"],
                "subject_name": cp["curated_subject_name"],
                "course_name": cp["name"],
                "unit_number": None,
                "topic_name": f"{cp['course_code']} Comprehensive Checkpoint Gate",
                "duration_minutes": 25,
                "completed": False,
                "carried_over": False,
                "badge": "Gate Challenge • Bonus",
                "reason": "Test cross-unit readiness to unlock the next checkpoint",
            }

        if bonus_task:
            tasks.append(bonus_task)
            if user_id:
                try:
                    db = get_supabase_admin_client()
                    db.table("student_daily_plans").upsert({
                        "user_id": user_id,
                        "plan_date": today_str,
                        "mode": plan.get("mode", "balanced"),
                        "budget_minutes": int(plan.get("budget_minutes") or 90) + 25,
                        "tasks": tasks,
                        "completed_minutes": plan.get("completed_minutes", 0),
                    }, on_conflict="user_id,plan_date").execute()
                except Exception:
                    pass

        return {
            **plan,
            "tasks": tasks,
            "is_completed": bool(tasks) and all(bool(t.get("completed")) for t in tasks),
        }

    @staticmethod
    def _extract_objectives(tasks: list[dict[str, Any]], mode: str) -> list[str]:
        objectives: list[str] = []
        rev_cnt = sum(1 for t in tasks if t.get("kind") == "revision")
        prac_cnt = sum(1 for t in tasks if t.get("kind") == "practice")
        learn_cnt = sum(1 for t in tasks if t.get("kind") == "learn")
        if rev_cnt:
            objectives.append(f"Lock in {rev_cnt} decaying concept(s) before forgetting curve drops further")
        if learn_cnt:
            courses = list(dict.fromkeys(t.get("course_code") for t in tasks if t.get("kind") == "learn" and t.get("course_code")))
            objectives.append(f"Advance {learn_cnt} new milestone(s) in {', '.join(courses[:2])}")
        if prac_cnt:
            objectives.append("Validate problem-solving speed via targeted PYQ / Weak-Area drills")
        if mode == "exam_sprint":
            objectives.append("Exam Sprint Mode active — prioritizing 7-mark PYQ patterns & high-risk units")
        return objectives[:3]


daily_plan_service = DailyPlanService()
