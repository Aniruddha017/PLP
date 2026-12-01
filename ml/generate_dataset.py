"""
Synthetic B.Tech CS Student Learning Trajectory Dataset Generator.

Generates realistic sequential learning trajectories anchored on:
1. The strict prerequisite DAG in ml/data/cs_prerequisite_graph.json
2. Canonical pedagogical subject flows (next_flows & semester progression)
3. Diverse student personas (goals, proficiency, tracks, and partial progress)
4. Realistic stochastic variation so ML models learn probabilistic patterns
   rather than trivial deterministic rules.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import networkx as nx
import numpy as np
import pandas as pd

from feature_utils import (
    LEARNING_APPROACHES,
    PRIMARY_GOALS,
    load_curriculum_graph,
)

OUTPUT_CSV = Path(__file__).resolve().parent / "data" / "student_learning_sequences.csv"

TRACKS = ["systems", "ai_data", "fullstack_cloud", "security", "core"]

GOAL_TO_TRACK_WEIGHTS = {
    "University Examinations": {"core": 0.45, "systems": 0.20, "fullstack_cloud": 0.15, "ai_data": 0.12, "security": 0.08},
    "Campus Placements & Interviews": {"fullstack_cloud": 0.35, "core": 0.35, "systems": 0.15, "ai_data": 0.10, "security": 0.05},
    "GATE CS / IT": {"core": 0.45, "systems": 0.30, "ai_data": 0.15, "security": 0.05, "fullstack_cloud": 0.05},
    "Competitive Programming": {"core": 0.50, "ai_data": 0.25, "systems": 0.15, "fullstack_cloud": 0.05, "security": 0.05},
    "Full Stack / Software Projects": {"fullstack_cloud": 0.55, "core": 0.20, "systems": 0.10, "security": 0.10, "ai_data": 0.05},
    "Research & Higher Studies": {"ai_data": 0.45, "systems": 0.25, "core": 0.20, "security": 0.05, "fullstack_cloud": 0.05},
}

DAILY_HOUR_CHOICES = [0.75, 1.5, 2.5, 4.0]
PROFICIENCY_CHOICES = ["Beginner", "Intermediate", "Advanced"]


def validate_prerequisite_dag(graph: dict[str, Any]) -> nx.DiGraph:
    G = nx.DiGraph()
    for subj in graph["subjects"]:
        G.add_node(subj["id"], **subj)
    for subj in graph["subjects"]:
        for pre in subj.get("hard_prereqs", []):
            G.add_edge(pre, subj["id"], kind="hard")
        for pre in subj.get("soft_prereqs", []):
            G.add_edge(pre, subj["id"], kind="soft")
    if not nx.is_directed_acyclic_graph(G):
        raise ValueError("Prerequisite graph contains a cycle!")
    return G


def score_candidate_subject(
    candidate: dict[str, Any],
    mastery_by_subj: dict[str, float],
    last_subject: str | None,
    second_last_subject: str | None,
    student_profile: dict[str, Any],
    subj_map: dict[str, dict[str, Any]],
    threshold: float,
    rng: np.random.Generator,
) -> float:
    """
    Computes latent pedagogical utility for studying `candidate` next.
    Higher utility means better fit given prerequisites, learning flow,
    in-progress continuity, and student profile/track.
    """
    cid = candidate["id"]
    hard_prereqs = candidate.get("hard_prereqs", [])
    soft_prereqs = candidate.get("soft_prereqs", [])

    # 1. Prerequisite readiness
    hard_met = all(mastery_by_subj.get(p, 0.0) >= threshold for p in hard_prereqs)
    if not hard_met:
        return -1e6

    score = 0.0

    # Stronger prereq mastery gives higher confidence to tackle dependent subject
    if hard_prereqs:
        avg_hard = np.mean([mastery_by_subj.get(p, 0.0) for p in hard_prereqs]) / 100.0
        score += 2.2 * avg_hard
    else:
        score += 1.5  # Foundational entry subjects

    if soft_prereqs:
        soft_met_ratio = np.mean(
            [1.0 if mastery_by_subj.get(p, 0.0) >= threshold else 0.35 * (mastery_by_subj.get(p, 0.0) / 100.0) for p in soft_prereqs]
        )
        score += 1.1 * soft_met_ratio

    # 2. General learning pattern / flow continuity from recently studied subjects
    if last_subject and last_subject in subj_map:
        last_flows = subj_map[last_subject].get("next_flows", [])
        if cid in last_flows:
            # Earlier entries in next_flows carry slightly stronger canonical weight
            rank_idx = last_flows.index(cid)
            score += 2.6 - 0.35 * rank_idx
    if second_last_subject and second_last_subject in subj_map:
        prev2_flows = subj_map[second_last_subject].get("next_flows", [])
        if cid in prev2_flows:
            score += 0.9

    # 3. Finish already-started (in-progress) subjects before jumping ahead
    cur_m = mastery_by_subj.get(cid, 0.0)
    if 15.0 <= cur_m < threshold:
        score += 2.4 + (cur_m / 100.0)

    # 4. Track & Goal alignment
    track = student_profile["track"]
    if track in candidate.get("tracks", []):
        score += 1.65

    goal = student_profile["primary_goal"]
    if goal in ("Campus Placements & Interviews", "Competitive Programming") and cid in {
        "cs-prog-fund", "cs-dsa", "cs-algorithms", "cs-dbms", "cs-os", "cs-oop"
    }:
        score += 1.25
    elif goal == "GATE CS / IT" and cid in {
        "cs-discrete-math", "cs-digital-logic", "cs-dsa", "cs-algorithms", "cs-arch", "cs-os", "cs-dbms", "cs-networks", "cs-compiler-design"
    }:
        score += 1.25
    elif goal == "Full Stack / Software Projects" and cid in {
        "cs-oop", "cs-dbms", "cs-software-eng", "cs-networks", "cs-distributed-systems"
    }:
        score += 1.35
    elif goal == "Research & Higher Studies" and cid in {
        "cs-discrete-math", "cs-algorithms", "cs-ai-ml", "cs-distributed-systems", "cs-compiler-design"
    }:
        score += 1.35

    # 5. Curriculum semester pacing & proficiency fit
    sem = student_profile["semester"]
    sem_diff = abs(candidate["semester_recommended"] - sem)
    score -= 0.45 * sem_diff
    # Slightly favor completing earlier-year foundational courses before Year 4 electives
    score -= 0.35 * candidate["year"]

    prof_num = {"Beginner": 1, "Intermediate": 2, "Advanced": 3}[student_profile["programming_proficiency"]]
    diff_gap = candidate["difficulty"] - (prof_num + 1)
    if diff_gap > 1:
        score -= 0.65 * diff_gap

    # 6. Core foundational leverage (subjects that unlock many downstream courses)
    downstream_uncompleted = sum(
        1
        for other in subj_map.values()
        if cid in other.get("hard_prereqs", []) and mastery_by_subj.get(other["id"], 0.0) < threshold
    )
    score += 0.45 * downstream_uncompleted

    # Small stochastic student preference perturbation
    score += float(rng.normal(0.0, 0.35))
    return score


def generate_dataset(
    n_students: int = 1600,
    seed: int = 42,
    output_path: Path = OUTPUT_CSV,
) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    graph = load_curriculum_graph()
    validate_prerequisite_dag(graph)

    subjects = graph["subjects"]
    subject_ids = [s["id"] for s in subjects]
    subj_map = {s["id"]: s for s in subjects}
    threshold = float(graph.get("mastery_unlock_threshold", 65))

    rows: list[dict[str, Any]] = []

    for idx in range(1, n_students + 1):
        student_id = f"STU_{idx:04d}"

        # Sample student persona
        start_year = int(rng.choice([1, 2, 3, 4], p=[0.42, 0.28, 0.20, 0.10]))
        primary_goal = str(rng.choice(PRIMARY_GOALS))
        track_weights = GOAL_TO_TRACK_WEIGHTS[primary_goal]
        track_names = list(track_weights.keys())
        track_probs = np.array([track_weights[t] for t in track_names])
        track_probs /= track_probs.sum()
        track = str(rng.choice(track_names, p=track_probs))

        if start_year == 1:
            proficiency = str(rng.choice(PROFICIENCY_CHOICES, p=[0.60, 0.30, 0.10]))
        elif start_year == 2:
            proficiency = str(rng.choice(PROFICIENCY_CHOICES, p=[0.25, 0.55, 0.20]))
        else:
            proficiency = str(rng.choice(PROFICIENCY_CHOICES, p=[0.10, 0.50, 0.40]))

        learning_approach = str(rng.choice(LEARNING_APPROACHES))
        daily_hours = float(rng.choice(DAILY_HOUR_CHOICES, p=[0.20, 0.42, 0.26, 0.12]))

        # Base aptitude influences mastery scores & quiz averages
        base_aptitude = {"Beginner": 68.0, "Intermediate": 77.0, "Advanced": 85.0}[proficiency]
        student_skill = float(np.clip(rng.normal(base_aptitude, 7.5), 55.0, 96.0))

        # Initialize mastery vector
        mastery_by_subj: dict[str, float] = {sid: 0.0 for sid in subject_ids}
        history: list[str] = []

        # If student onboarded in Year 2/3/4, pre-populate realistic prior coursework
        if start_year > 1:
            prior_pool = [s for s in subjects if s["year"] < start_year]
            # Topological sort order of prior subjects
            for s in prior_pool:
                hard_ok = all(mastery_by_subj[p] >= threshold for p in s["hard_prereqs"])
                if hard_ok and rng.random() < 0.86:
                    mastery_by_subj[s["id"]] = float(np.clip(rng.normal(student_skill, 8.0), 66.0, 99.0))
                    history.append(s["id"])
                elif hard_ok and rng.random() < 0.40:
                    # Started but didn't finish yet
                    mastery_by_subj[s["id"]] = float(rng.uniform(25.0, 62.0))
                    history.append(s["id"])

        # Occasionally inject 1-2 partially started subjects (current semester work)
        eligible_init = [
            s["id"]
            for s in subjects
            if mastery_by_subj[s["id"]] < threshold
            and all(mastery_by_subj[p] >= threshold for p in s["hard_prereqs"])
        ]
        if eligible_init and rng.random() < 0.45:
            partial_sid = str(rng.choice(eligible_init))
            mastery_by_subj[partial_sid] = float(rng.uniform(20.0, 60.0))

        # Roll forward student's learning trajectory
        max_steps = int(rng.integers(6, 15))
        current_year = start_year
        current_sem = int(np.clip(current_year * 2 - rng.choice([0, 1]), 1, 8))

        for step_idx in range(max_steps):
            uncompleted = [s for s in subjects if mastery_by_subj[s["id"]] < threshold]
            if not uncompleted:
                break

            eligible = [
                s for s in uncompleted
                if all(mastery_by_subj[p] >= threshold for p in s["hard_prereqs"])
            ]
            if not eligible:
                break

            last_subject = history[-1] if len(history) >= 1 else None
            second_last_subject = history[-2] if len(history) >= 2 else None

            profile_ctx = {
                "year_of_study": current_year,
                "semester": current_sem,
                "programming_proficiency": proficiency,
                "daily_learning_hours": daily_hours,
                "primary_goal": primary_goal,
                "learning_approach": learning_approach,
                "track": track,
            }

            utilities = np.array(
                [
                    score_candidate_subject(
                        s,
                        mastery_by_subj,
                        last_subject,
                        second_last_subject,
                        profile_ctx,
                        subj_map,
                        threshold,
                        rng,
                    )
                    for s in eligible
                ],
                dtype=np.float64,
            )

            # Softmax temperature sampling: sharp enough for coherent flow, noisy enough for real-world diversity
            temperature = 0.72
            scaled = (utilities - np.max(utilities)) / temperature
            probs = np.exp(scaled)
            probs /= probs.sum()

            # 4% rare exploratory / elective pick among eligible
            if rng.random() < 0.04 and len(eligible) > 1:
                chosen_idx = int(rng.integers(0, len(eligible)))
            else:
                chosen_idx = int(rng.choice(len(eligible), p=probs))

            next_subj = eligible[chosen_idx]["id"]

            studied_scores = [v for v in mastery_by_subj.values() if v > 0.0]
            recent_quiz_avg = (
                float(np.clip(np.mean(studied_scores) + rng.normal(0.0, 5.0), 35.0, 99.0))
                if studied_scores
                else float(np.clip(rng.normal(student_skill - 5.0, 8.0), 40.0, 95.0))
            )

            row: dict[str, Any] = {
                "student_id": student_id,
                "step_index": step_idx,
                "year_of_study": current_year,
                "semester": current_sem,
                "programming_proficiency": proficiency,
                "daily_learning_hours": daily_hours,
                "primary_goal": primary_goal,
                "learning_approach": learning_approach,
                "student_track": track,
                "last_subject": last_subject or "none",
                "second_last_subject": second_last_subject or "none",
                "recent_quiz_avg": round(recent_quiz_avg, 2),
                "num_completed": sum(1 for v in mastery_by_subj.values() if v >= threshold),
                "num_in_progress": sum(1 for v in mastery_by_subj.values() if 0.0 < v < threshold),
                "next_subject": next_subj,
            }
            for sid in subject_ids:
                row[f"mastery_{sid}"] = round(mastery_by_subj[sid], 2)

            rows.append(row)

            # Advance student state: study & master `next_subj`
            prereqs = subj_map[next_subj]["hard_prereqs"] + subj_map[next_subj]["soft_prereqs"]
            prereq_factor = (
                (np.mean([mastery_by_subj[p] for p in prereqs]) - 70.0) * 0.22
                if prereqs
                else 0.0
            )
            diff_penalty = (subj_map[next_subj]["difficulty"] - 2.5) * 1.8
            gained_mastery = float(
                np.clip(rng.normal(student_skill + prereq_factor - diff_penalty, 7.0), 66.0, 99.0)
            )
            mastery_by_subj[next_subj] = max(mastery_by_subj[next_subj], gained_mastery)
            history.append(next_subj)

            # Occasionally start another unlocked subject partially alongside
            still_eligible = [
                s["id"]
                for s in subjects
                if mastery_by_subj[s["id"]] == 0.0
                and all(mastery_by_subj[p] >= threshold for p in s["hard_prereqs"])
            ]
            if still_eligible and rng.random() < 0.18:
                side_sid = str(rng.choice(still_eligible))
                mastery_by_subj[side_sid] = float(rng.uniform(22.0, 58.0))

            # Advance semester gradually as subjects are completed
            completed_cnt = sum(1 for v in mastery_by_subj.values() if v >= threshold)
            inferred_sem = int(np.clip(1 + completed_cnt // 2, current_sem, 8))
            current_sem = inferred_sem
            current_year = int(np.clip((current_sem + 1) // 2, 1, 4))

            # Slight skill progression as student completes more subjects
            student_skill = float(np.clip(student_skill + rng.uniform(0.0, 0.8), 55.0, 98.0))

    df = pd.DataFrame(rows)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(output_path, index=False)
    return df


if __name__ == "__main__":
    df = generate_dataset()
    print(f"Saved dataset to {OUTPUT_CSV}")
    print(f"Shape: {df.shape} | Unique students: {df['student_id'].nunique()}")
    print("\nTarget distribution (next_subject):")
    print(df["next_subject"].value_counts())
