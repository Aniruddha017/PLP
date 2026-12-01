"""
Shared curriculum graph & feature engineering utilities for the
Next Subject Predictor ML model.

Used consistently by dataset generation, notebook training/evaluation,
and production inference in chatbot-service.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np

DEFAULT_GRAPH_PATH = Path(__file__).resolve().parent / "data" / "cs_prerequisite_graph.json"

PROFICIENCY_MAP = {
    "beginner": 0,
    "intermediate": 1,
    "advanced": 2,
}

PRIMARY_GOALS = [
    "University Examinations",
    "Campus Placements & Interviews",
    "GATE CS / IT",
    "Competitive Programming",
    "Full Stack / Software Projects",
    "Research & Higher Studies",
]

LEARNING_APPROACHES = [
    "Step-by-step explanations",
    "Examples",
    "Visual learning",
    "Theory",
    "Practical implementation",
]


def load_curriculum_graph(path: Path | str = DEFAULT_GRAPH_PATH) -> dict[str, Any]:
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def build_feature_names(subject_ids: list[str]) -> list[str]:
    names: list[str] = []
    for sid in subject_ids:
        names.append(f"mastery_{sid}")
    for sid in subject_ids:
        names.append(f"completed_{sid}")
    for sid in subject_ids:
        names.append(f"in_progress_{sid}")
    for sid in subject_ids:
        names.append(f"prereq_satisfied_{sid}")
    for sid in subject_ids:
        names.append(f"prereq_avg_mastery_{sid}")
    for sid in subject_ids:
        names.append(f"flow_boost_{sid}")

    for sid in subject_ids + ["none"]:
        names.append(f"last_subj_{sid}")
    for sid in subject_ids + ["none"]:
        names.append(f"prev2_subj_{sid}")

    names.extend(
        [
            "year_of_study",
            "semester",
            "proficiency_level",
            "daily_learning_hours",
            "num_completed",
            "num_in_progress",
            "avg_studied_mastery",
            "recent_quiz_avg",
        ]
    )
    for g in PRIMARY_GOALS:
        slug = g.lower().replace("/", "_").replace("&", "and").replace(" ", "_")
        names.append(f"goal_{slug}")
    for a in LEARNING_APPROACHES:
        slug = a.lower().replace("-", "_").replace(" ", "_")
        names.append(f"approach_{slug}")
    return names


def extract_feature_vector(
    state: dict[str, Any],
    graph: dict[str, Any],
) -> np.ndarray:
    """
    Converts a single student state dictionary into the ordered 1D float32 feature vector.

    Expected keys in `state`:
      - mastery_by_subject: dict[str, float] (0..100)
      - last_subject: str | None
      - second_last_subject: str | None
      - year_of_study: int (1..4)
      - semester: int (1..8)
      - programming_proficiency: str ('Beginner' | 'Intermediate' | 'Advanced')
      - daily_learning_hours: float
      - recent_quiz_avg: float (0..100)
      - primary_goal: str
      - learning_approach: str
    """
    subjects = graph["subjects"]
    subject_ids = [s["id"] for s in subjects]
    subj_map = {s["id"]: s for s in subjects}
    threshold = float(graph.get("mastery_unlock_threshold", 65))

    mastery_dict = state.get("mastery_by_subject") or {}
    masteries = [max(0.0, min(100.0, float(mastery_dict.get(sid, 0.0)))) for sid in subject_ids]
    completed = {sid: (1.0 if m >= threshold else 0.0) for sid, m in zip(subject_ids, masteries)}
    in_progress = {sid: (1.0 if 0.0 < m < threshold else 0.0) for sid, m in zip(subject_ids, masteries)}

    last_subj = state.get("last_subject") or "none"
    if last_subj not in subj_map:
        last_subj = "none"
    prev2_subj = state.get("second_last_subject") or "none"
    if prev2_subj not in subj_map:
        prev2_subj = "none"

    last_flows = set(subj_map[last_subj]["next_flows"]) if last_subj in subj_map else set()
    prev2_flows = set(subj_map[prev2_subj]["next_flows"]) if prev2_subj in subj_map else set()

    vec: list[float] = []

    # 1. Normalized masteries
    vec.extend(m / 100.0 for m in masteries)
    # 2. Completed flags
    vec.extend(completed[sid] for sid in subject_ids)
    # 3. In-progress flags
    vec.extend(in_progress[sid] for sid in subject_ids)

    # 4. Hard prerequisite satisfaction
    for s in subjects:
        hard = s.get("hard_prereqs", [])
        if not hard:
            vec.append(1.0)
        else:
            vec.append(1.0 if all(completed[p] == 1.0 for p in hard) else 0.0)

    # 5. Average mastery across hard + soft prerequisites
    for s in subjects:
        prereqs = s.get("hard_prereqs", []) + s.get("soft_prereqs", [])
        if not prereqs:
            vec.append(1.0)
        else:
            avg_p = sum(float(mastery_dict.get(p, 0.0)) for p in prereqs) / (100.0 * len(prereqs))
            vec.append(avg_p)

    # 6. Flow transition indicator from recent subjects
    for sid in subject_ids:
        if sid in last_flows:
            vec.append(1.0)
        elif sid in prev2_flows:
            vec.append(0.5)
        else:
            vec.append(0.0)

    # 7. Last subject one-hot
    for sid in subject_ids + ["none"]:
        vec.append(1.0 if last_subj == sid else 0.0)

    # 8. Second-last subject one-hot
    for sid in subject_ids + ["none"]:
        vec.append(1.0 if prev2_subj == sid else 0.0)

    # 9. Student aggregate & profile features
    studied_vals = [m for m in masteries if m > 0.0]
    avg_studied = (sum(studied_vals) / len(studied_vals) / 100.0) if studied_vals else 0.0
    num_comp = sum(completed.values())
    num_prog = sum(in_progress.values())

    year = float(state.get("year_of_study") or 1)
    sem = float(state.get("semester") or max(1, min(8, int(year) * 2 - 1)))
    prof_key = str(state.get("programming_proficiency") or "Intermediate").strip().lower()
    prof_val = float(PROFICIENCY_MAP.get(prof_key, 1))
    hours = float(state.get("daily_learning_hours") or 1.5)
    quiz_avg = max(0.0, min(100.0, float(state.get("recent_quiz_avg") or (avg_studied * 100.0 or 65.0)))) / 100.0

    vec.extend(
        [
            year / 4.0,
            sem / 8.0,
            prof_val / 2.0,
            hours / 4.5,
            num_comp / float(len(subject_ids)),
            num_prog / float(len(subject_ids)),
            avg_studied,
            quiz_avg,
        ]
    )

    goal = str(state.get("primary_goal") or PRIMARY_GOALS[0]).strip().lower()
    for g in PRIMARY_GOALS:
        vec.append(1.0 if g.lower() == goal else 0.0)

    approach = str(state.get("learning_approach") or LEARNING_APPROACHES[0]).strip().lower()
    for a in LEARNING_APPROACHES:
        vec.append(1.0 if a.lower() == approach else 0.0)

    return np.asarray(vec, dtype=np.float32)


def get_eligible_subjects(
    mastery_by_subject: dict[str, float],
    graph: dict[str, Any],
) -> list[str]:
    """
    Returns uncompleted subjects whose hard prerequisites are all satisfied (>= threshold).
    If every uncompleted subject is currently blocked (e.g., student skipped prereqs),
    falls back to uncompleted subjects with the fewest missing prerequisites.
    """
    threshold = float(graph.get("mastery_unlock_threshold", 65))
    subjects = graph["subjects"]
    completed = {
        s["id"]
        for s in subjects
        if float(mastery_by_subject.get(s["id"], 0.0)) >= threshold
    }
    uncompleted = [s for s in subjects if s["id"] not in completed]
    if not uncompleted:
        return []

    eligible = [
        s["id"]
        for s in uncompleted
        if all(p in completed for p in s.get("hard_prereqs", []))
    ]
    if eligible:
        return eligible

    # Fallback: minimal unmet hard prerequisites
    unmet_counts = {
        s["id"]: sum(1 for p in s.get("hard_prereqs", []) if p not in completed)
        for s in uncompleted
    }
    min_unmet = min(unmet_counts.values())
    return [sid for sid, cnt in unmet_counts.items() if cnt == min_unmet]
