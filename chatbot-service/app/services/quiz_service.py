import json
import re
from datetime import datetime, timezone
from groq.types.chat import ChatCompletionMessageParam
from app.services.llm_service import llm_service
from app.services.mastery_service import mastery_service
from app.db.supabase import get_supabase_admin_client

DIFFICULTY_MAP = {
    "beginner": "easy",
    "easy": "easy",
    "intermediate": "medium",
    "medium": "medium",
    "advanced": "hard",
    "hard": "hard",
    "mixed": "mixed",
}

VALID_QUESTION_TYPES = {"mcq", "msq", "true_false", "fill_blank", "code_output"}


def _normalize_difficulty(difficulty: str | None) -> str:
    if not difficulty:
        return "medium"
    return DIFFICULTY_MAP.get(difficulty.strip().lower(), "medium")


def _normalize_text_answer(value: str | None) -> str:
    if not value:
        return ""
    # Trim, lowercase, and collapse internal whitespace for fair short-answer matching
    return re.sub(r"\s+", " ", value.strip().lower())


def _normalize_question(raw: dict, idx: int, default_diff: str) -> dict:
    q_type = str(raw.get("question_type") or "mcq").strip().lower()
    if q_type not in VALID_QUESTION_TYPES:
        q_type = "mcq"

    q_diff = str(raw.get("difficulty") or default_diff).strip().lower()
    if q_diff not in {"easy", "medium", "hard"}:
        q_diff = "medium" if default_diff == "mixed" else default_diff

    options = raw.get("options") if isinstance(raw.get("options"), list) else []
    options = [str(o) for o in options]

    if q_type == "true_false" and len(options) != 2:
        options = ["True", "False"]

    correct_idx = raw.get("correct_option_index")
    correct_indices = raw.get("correct_option_indices")
    if not isinstance(correct_indices, list):
        correct_indices = []
    correct_indices = [int(i) for i in correct_indices if isinstance(i, (int, float)) or str(i).isdigit()]

    correct_answer = str(raw.get("correct_answer") or "").strip()
    acceptable = raw.get("acceptable_answers") if isinstance(raw.get("acceptable_answers"), list) else []
    acceptable = [str(a).strip() for a in acceptable if str(a).strip()]
    if correct_answer and correct_answer not in acceptable:
        acceptable.insert(0, correct_answer)

    # Guard against malformed choice questions
    if q_type in {"mcq", "true_false"}:
        if not options:
            options = ["Option A", "Option B", "Option C", "Option D"]
        if correct_idx is None or not (0 <= int(correct_idx) < len(options)):
            correct_idx = 0
        else:
            correct_idx = int(correct_idx)
    elif q_type == "msq":
        if not options:
            options = ["Option A", "Option B", "Option C", "Option D"]
        correct_indices = [i for i in correct_indices if 0 <= i < len(options)]
        if not correct_indices:
            correct_indices = [0]
        correct_idx = None
    elif q_type == "code_output":
        if options:
            if correct_idx is None or not (0 <= int(correct_idx) < len(options)):
                correct_idx = 0
            else:
                correct_idx = int(correct_idx)
        else:
            if not correct_answer:
                correct_answer = "0"
            if not acceptable:
                acceptable = [correct_answer]
    elif q_type == "fill_blank":
        options = []
        correct_idx = None
        if not correct_answer:
            correct_answer = acceptable[0] if acceptable else "O(n)"
        if not acceptable:
            acceptable = [correct_answer]

    return {
        "id": idx,
        "question_type": q_type,
        "difficulty": q_diff,
        "question": str(raw.get("question") or f"Question {idx}").strip(),
        "code_snippet": str(raw.get("code_snippet") or "").rstrip(),
        "options": options,
        "correct_option_index": correct_idx,
        "correct_option_indices": correct_indices,
        "correct_answer": correct_answer,
        "acceptable_answers": acceptable,
        "hint": str(raw.get("hint") or "").strip(),
        "explanation": str(raw.get("explanation") or "Review the core concept from first principles.").strip(),
        "key_formula": str(raw.get("key_formula") or "").strip(),
    }


class QuizService:
    def generate_quiz(
        self,
        subject: str,
        topic: str,
        difficulty: str = "medium",
        question_count: int = 8,
        user_id: str | None = None,
    ) -> list[dict]:
        """
        Generates a varied, difficulty-calibrated assessment (MCQ, MSQ, True/False,
        Fill-in-the-Blank, and Code Output) on the given topic.
        """
        norm_diff = _normalize_difficulty(difficulty)
        count = max(4, min(int(question_count or 8), 15))

        student_level = "Undergraduate Computer Science"
        if user_id:
            try:
                db = get_supabase_admin_client()
                profile_res = (
                    db.table("profiles")
                    .select("year_of_study")
                    .eq("id", user_id)
                    .execute()
                )
                if profile_res.data and len(profile_res.data) > 0:
                    y = profile_res.data[0].get("year_of_study")
                    if y:
                        student_level = f"Year {y} Computer Science Student"
            except Exception as e:
                print(f"[QuizService] Profile lookup error: {e}")

        difficulty_guidance = {
            "easy": "Focus on foundational definitions, basic intuition, direct formulas, and straightforward examples.",
            "medium": "Focus on university/AKTU exam-level applications, algorithm tracing, complexity comparisons, and common trade-offs.",
            "hard": "Focus on GATE-level depth, subtle edge cases, multi-condition traps, formal bounds, and tricky code traces.",
            "mixed": "Ramp up progressively: ~25% easy, ~50% medium, and ~25% hard questions.",
        }[norm_diff]

        system_content = (
            f"You are a Senior Computer Science Professor generating an engaging, varied assessment for a {student_level}.\n"
            f"Target Difficulty: {norm_diff.upper()}. {difficulty_guidance}\n"
            f"Create EXACTLY {count} questions using a diverse mix of these 5 `question_type` formats:\n"
            "1. `mcq`: Single-choice with 4 `options` and `correct_option_index` (0-3).\n"
            "2. `msq`: Multi-select ('Select all that apply') with 4 `options` and `correct_option_indices` (list of 2 or 3 valid indices, e.g. [0, 2]).\n"
            "3. `true_false`: Conceptual statement with `options`: [\"True\", \"False\"] and `correct_option_index` (0 or 1).\n"
            "4. `fill_blank`: Short conceptual/numerical answer (1-3 words or a concise expression like `O(n log n)` or `42`). Leave `options` empty `[]`, set `correct_answer` and `acceptable_answers` (list of valid equivalent strings).\n"
            "5. `code_output`: Include a short, clear `code_snippet` (Python/C++/Pseudocode) and ask what it outputs or its complexity, with 4 `options` and `correct_option_index`.\n\n"
            "Ensure at least 4 different `question_type` values appear across the set.\n"
            "CRITICAL: Respond STRICTLY in valid JSON matching this schema:\n"
            "{\n"
            '  "questions": [\n'
            "    {\n"
            '      "id": 1,\n'
            '      "question_type": "mcq | msq | true_false | fill_blank | code_output",\n'
            '      "difficulty": "easy | medium | hard",\n'
            '      "bloom_level": "K1 | K2 | K3 | K4 | K5",\n'
            '      "question": "Clear, precise problem statement.",\n'
            '      "code_snippet": "Optional code block for code_output questions, else empty string",\n'
            '      "options": ["Option A", "Option B", "Option C", "Option D"],\n'
            '      "correct_option_index": 0,\n'
            '      "correct_option_indices": [],\n'
            '      "correct_answer": "",\n'
            '      "acceptable_answers": [],\n'
            '      "hint": "A brief 1-sentence nudge without revealing the answer.",\n'
            '      "explanation": "Why the answer is correct from first principles.",\n'
            '      "key_formula": "Optional LaTeX formula e.g. $O(n \\\\log n)$"\n'
            "    }\n"
            "  ]\n"
            "}"
        )

        user_content = (
            f"Generate {count} varied questions strictly in valid JSON format for "
            f"Subject: '{subject}' — Topic: '{topic}' at '{norm_diff}' difficulty."
        )

        messages: list[ChatCompletionMessageParam] = [
            {"role": "system", "content": system_content},
            {"role": "user", "content": user_content},
        ]

        raw_output = llm_service.generate_response(messages, json_mode=True)

        try:
            cleaned = raw_output.strip()
            if cleaned.startswith("```json"):
                cleaned = cleaned[7:]
            if cleaned.startswith("```"):
                cleaned = cleaned[3:]
            if cleaned.endswith("```"):
                cleaned = cleaned[:-3]
            parsed = json.loads(cleaned.strip())
            raw_questions = parsed.get("questions") or []
            if not raw_questions:
                raise ValueError("Empty questions list returned")
            return [
                _normalize_question(q, i + 1, norm_diff)
                for i, q in enumerate(raw_questions[:count])
            ]
        except Exception as e:
            print(f"[QuizService] JSON parsing error: {e}")
            return self._fallback_questions(topic, norm_diff, count)

    def _fallback_questions(self, topic: str, norm_diff: str, count: int) -> list[dict]:
        base = [
            {
                "question_type": "mcq",
                "difficulty": "easy" if norm_diff == "mixed" else norm_diff,
                "question": f"What is the primary conceptual goal when applying {topic}?",
                "options": [
                    "Maximizing brute-force memory allocation",
                    "Structuring state and operations for predictable asymptotic bounds",
                    "Eliminating all conditional branching at compile time",
                    "Replacing iterative loops with unbounded recursion",
                ],
                "correct_option_index": 1,
                "hint": "Think about why algorithms and data structures organize state.",
                "explanation": f"{topic} structures operations to guarantee predictable time and space complexity.",
                "key_formula": "$T(n) = O(n \\log n)$",
            },
            {
                "question_type": "true_false",
                "difficulty": "easy" if norm_diff == "mixed" else norm_diff,
                "question": f"True or False: Worst-case asymptotic analysis of {topic} always ignores constant factors and lower-order terms for sufficiently large $n$.",
                "options": ["True", "False"],
                "correct_option_index": 0,
                "hint": "Recall the formal definition of Big-O notation.",
                "explanation": "Big-O captures growth rate as $n \\to \\infty$, dropping constant multipliers and lower-order terms.",
                "key_formula": "$f(n) = O(g(n)) \\iff \\exists c, n_0 > 0 : f(n) \\le c \\cdot g(n)$",
            },
            {
                "question_type": "msq",
                "difficulty": "medium" if norm_diff == "mixed" else norm_diff,
                "question": f"Which of the following factors directly affect the practical performance of {topic}? (Select all that apply)",
                "options": [
                    "Input size and initial ordering",
                    "Memory locality and cache behavior",
                    "Auxiliary space overhead",
                    "Monitor refresh rate",
                ],
                "correct_option_indices": [0, 1, 2],
                "hint": "Three of these are core systems/algorithmic factors.",
                "explanation": "Input characteristics, cache locality, and auxiliary memory all govern real-world runtime.",
                "key_formula": "",
            },
            {
                "question_type": "fill_blank",
                "difficulty": "medium" if norm_diff == "mixed" else norm_diff,
                "question": "In Big-O notation, what is the tightest time complexity of binary search on a sorted array of $n$ elements? (e.g. O(n))",
                "options": [],
                "correct_answer": "O(log n)",
                "acceptable_answers": ["O(log n)", "O(logn)", "log n", "log(n)"],
                "hint": "The search space halves on every comparison.",
                "explanation": "Halving the search interval each step yields $\\lceil \\log_2 n \\rceil$ comparisons.",
                "key_formula": "$T(n) = T(n/2) + O(1) = O(\\log n)$",
            },
            {
                "question_type": "code_output",
                "difficulty": "hard" if norm_diff == "mixed" else norm_diff,
                "question": "What is the time complexity of the following nested loop?",
                "code_snippet": "i = 1\nwhile i < n:\n    j = 0\n    while j < i:\n        j += 1\n    i *= 2",
                "options": ["$O(\\log n)$", "$O(n)$", "$O(n \\log n)$", "$O(n^2)$"],
                "correct_option_index": 1,
                "hint": "Sum the geometric series $1 + 2 + 4 + \\dots + n/2$.",
                "explanation": "The inner loop runs $1 + 2 + 4 + \\dots + n/2 < n$ times in total, which is $O(n)$.",
                "key_formula": "$\\sum_{k=0}^{\\log_2 n - 1} 2^k = n - 1 = O(n)$",
            },
        ]
        result = []
        for i in range(count):
            template = dict(base[i % len(base)])
            result.append(_normalize_question(template, i + 1, norm_diff))
        return result

    def evaluate_quiz(
        self,
        subject: str,
        topic: str,
        questions: list[dict],
        student_answers: list[dict],
        user_id: str | None = None,
        conversation_id: str | None = None,
        source_type: str = "concept_quiz",
    ) -> dict:
        """
        Scores student answers across all question types, persists the attempt in
        public.quiz_attempts, logs unresolved mistakes, and updates multi-dimensional
        SM-2 mastery calibration.
        """
        from app.services.mistake_service import mistake_service

        answer_map = {a.get("question_id"): a for a in student_answers}

        correct_count = 0
        details = []
        evaluated_pairs = []

        for q in questions:
            q_id = q.get("id")
            q_type = q.get("question_type") or "mcq"
            q_diff = q.get("difficulty") or "medium"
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
                acceptable = q.get("acceptable_answers") or []
                if q.get("correct_answer"):
                    acceptable = [q["correct_answer"], *acceptable]
                norm_acceptable = {_normalize_text_answer(a) for a in acceptable if _normalize_text_answer(a)}
                is_correct = bool(norm_user) and norm_user in norm_acceptable
                user_display = raw_text.strip() or "No answer"
                correct_display = q.get("correct_answer") or (acceptable[0] if acceptable else "")
            else:
                selected_idx = ans.get("selected_option_index")
                correct_idx = q.get("correct_option_index", 0)
                is_correct = selected_idx is not None and int(selected_idx) == int(correct_idx)
                user_display = (
                    options[int(selected_idx)]
                    if selected_idx is not None and 0 <= int(selected_idx) < len(options)
                    else "No answer"
                )
                correct_display = (
                    options[int(correct_idx)]
                    if correct_idx is not None and 0 <= int(correct_idx) < len(options)
                    else ""
                )

            if is_correct:
                correct_count += 1

            detail = {
                "question_id": q_id,
                "question_type": q_type,
                "difficulty": q_diff,
                "bloom_level": q.get("bloom_level") or "",
                "co_tag": q.get("co_tag") or "",
                "unit_number": q.get("unit_number"),
                "question": q.get("question"),
                "selected_option": ans.get("selected_option_index"),
                "user_answer_display": user_display,
                "correct_option": q.get("correct_option_index"),
                "correct_answer_display": correct_display,
                "is_correct": is_correct,
                "explanation": q.get("explanation"),
                "formula": q.get("key_formula", ""),
            }
            details.append(detail)
            evaluated_pairs.append((q, detail))

        total = len(questions) or 1
        percentage = int(round((correct_count / total) * 100))

        # Update SM-2 + multi-dimensional mastery
        mastery_res = mastery_service.update_mastery_detailed(
            user_id=user_id,
            subject=subject,
            topic=topic,
            evaluated_pairs=evaluated_pairs,
            fallback_percentage=percentage,
            source_type=source_type,
        )
        new_mastery = int(mastery_res["new_mastery_percentage"])

        # Log unresolved errors into automatic Mistake Bank
        logged_mistakes = mistake_service.log_mistakes_from_attempt(
            user_id=user_id,
            subject=subject,
            topic=topic,
            evaluated_pairs=evaluated_pairs,
        )

        # Record quiz attempt in Supabase
        if user_id:
            try:
                db = get_supabase_admin_client()
                db.table("quiz_attempts").insert({
                    "user_id": user_id,
                    "conversation_id": conversation_id,
                    "subject": subject,
                    "topic_name": topic,
                    "questions": details,
                    "score": correct_count,
                    "total": total,
                    "completed_at": datetime.now(timezone.utc).isoformat(),
                }).execute()
            except Exception as e:
                print(f"[QuizService] Failed to record quiz attempt: {e}")

        conc = float(mastery_res.get("conceptual_score") or percentage)
        app = float(mastery_res.get("application_score") or percentage)
        if conc >= 70 and app < 55:
            summary = (
                f"Conceptual understanding is solid ({conc:.0f}%), but problem-solving ({app:.0f}%) needs work. "
                f"Revisit worked examples and step-by-step traces on {topic}."
            )
        elif percentage >= 90:
            summary = (
                f"Strong verified mastery ({correct_count}/{total}, {percentage}%)! "
                f"Spaced repetition extended next review by {mastery_res.get('interval_days', 4)} days."
            )
        elif percentage >= 60:
            summary = (
                f"Good progress ({correct_count}/{total}, {percentage}%). "
                f"Review missed explanations below to lock {topic} into long-term retention."
            )
        else:
            summary = (
                f"Foundation gap detected ({correct_count}/{total}, {percentage}%). "
                f"Revise core invariants in {topic} and clear your Mistake Bank drills before advancing."
            )

        return {
            "subject": subject,
            "topic": topic,
            "score": correct_count,
            "total": total,
            "percentage": percentage,
            "new_mastery_percentage": new_mastery,
            "feedback_summary": summary,
            "details": details,
            "conceptual_score": mastery_res.get("conceptual_score"),
            "application_score": mastery_res.get("application_score"),
            "pyq_score": mastery_res.get("pyq_score"),
            "interval_days": mastery_res.get("interval_days"),
            "mistakes_logged": len(logged_mistakes),
        }


quiz_service = QuizService()
