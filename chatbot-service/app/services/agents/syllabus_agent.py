import json
import re
from typing import Any
from groq.types.chat import ChatCompletionMessageParam
from app.services.llm_service import llm_service


def _safe_int(value: Any, default: int) -> int:
    if value is None or isinstance(value, bool):
        return default
    if isinstance(value, (int, float)):
        return int(value)
    m = re.search(r"-?\d+", str(value))
    return int(m.group(0)) if m else default


def _extract_relevant_window(
    raw_text: str,
    subject_override: str | None,
    semester_override: int | None,
    max_chars: int = 16000,
) -> str:
    text = raw_text or ""
    if len(text) <= max_chars:
        return text

    # Prefer window around subject hint in multi-subject university syllabus PDFs
    if subject_override and subject_override.strip():
        needle = subject_override.strip().lower()
        idx = text.lower().find(needle)
        if idx != -1:
            start = max(0, idx - 600)
            return text[start : start + max_chars]

    # Otherwise jump to detailed syllabus pages if present (skipping front index tables)
    if semester_override:
        sem_roman = {1: "FIRST", 2: "SECOND", 3: "THIRD", 4: "FOURTH", 5: "FIFTH", 6: "SIXTH", 7: "SEVENTH", 8: "EIGHTH"}.get(int(semester_override), "")
        if sem_roman:
            m = re.search(rf"{sem_roman}\s+SEMESTER.*?DETAILED\s+SYLLABUS", text, re.I | re.S)
            if m:
                start = max(0, m.start() - 200)
                return text[start : start + max_chars]

    m_detail = re.search(r"DETAILED\s+SYLLABUS", text, re.I)
    if m_detail and m_detail.start() > 1500:
        start = max(0, m_detail.start() - 400)
        return text[:1500] + "\n...\n" + text[start : start + max_chars - 1500]

    return text[:max_chars]


class SyllabusExtractionAgent:
    """
    Extracts structured university curriculum (units, topics, subtopics,
    exam weightage, textbooks, and lab experiments) from raw syllabus text.
    """

    def _coerce_parsed_dict(
        self,
        parsed: Any,
        filename: str,
        subject_override: str | None,
        semester_override: int | None,
        university_override: str | None,
    ) -> dict[str, Any]:
        # Handle JSON arrays returned by LLMs on multi-subject syllabus PDFs
        if isinstance(parsed, list):
            dict_items = [x for x in parsed if isinstance(x, dict)]
            if not dict_items:
                return self._fallback_extract("", filename, subject_override)
            chosen = dict_items[0]
            if subject_override and subject_override.strip():
                needle = subject_override.strip().lower()
                for item in dict_items:
                    title = f"{item.get('course_code', '')} {item.get('subject_name', '')}".lower()
                    if needle in title:
                        chosen = item
                        break
            elif semester_override:
                for item in dict_items:
                    if _safe_int(item.get("semester"), -1) == int(semester_override) and item.get("units"):
                        chosen = item
                        break
            else:
                # Pick entry with the richest unit breakdown
                chosen = max(dict_items, key=lambda x: len(x.get("units") or []))
            parsed = dict(chosen)
        elif isinstance(parsed, dict):
            parsed = dict(parsed)
            # Unwrap container shapes like {"subjects": [...]} / {"courses": [...]} / {"syllabi": [...]}
            if not parsed.get("units"):
                for wrapper_key in ("subjects", "courses", "syllabi", "curriculum"):
                    inner = parsed.get(wrapper_key)
                    if isinstance(inner, list) and inner:
                        return self._coerce_parsed_dict(
                            inner, filename, subject_override, semester_override, university_override
                        )
        else:
            return self._fallback_extract("", filename, subject_override)

        # Normalize units & topics strictly so downstream DB inserts never fail on str/list mismatches
        raw_units = parsed.get("units")
        if not isinstance(raw_units, list):
            raw_units = []

        normalized_units: list[dict[str, Any]] = []
        for u_idx, u in enumerate(raw_units, start=1):
            if isinstance(u, str):
                u = {"unit_number": u_idx, "title": u, "topics": [{"topic_name": u, "subtopics": [], "importance_level": "medium"}]}
            elif not isinstance(u, dict):
                continue

            raw_topics = u.get("topics")
            if isinstance(raw_topics, str):
                raw_topics = [raw_topics]
            elif not isinstance(raw_topics, list):
                raw_topics = []

            norm_topics: list[dict[str, Any]] = []
            for t_idx, t in enumerate(raw_topics, start=1):
                if isinstance(t, str):
                    t_name = t.strip()
                    if t_name:
                        norm_topics.append({
                            "topic_name": t_name[:120],
                            "subtopics": [],
                            "importance_level": "medium",
                        })
                elif isinstance(t, dict):
                    t_name = str(t.get("topic_name") or t.get("name") or t.get("title") or f"Topic {t_idx}").strip()
                    subs = t.get("subtopics")
                    if isinstance(subs, str):
                        subs = [s.strip() for s in subs.split(",") if s.strip()]
                    elif not isinstance(subs, list):
                        subs = []
                    else:
                        subs = [str(s).strip() for s in subs if str(s).strip()]
                    imp = str(t.get("importance_level") or "medium").lower()
                    if imp not in {"high", "medium", "low"}:
                        imp = "medium"
                    norm_topics.append({
                        "topic_name": t_name[:120],
                        "subtopics": subs,
                        "importance_level": imp,
                    })

            if not norm_topics:
                u_title = str(u.get("title") or f"Unit {u_idx}").strip()
                norm_topics.append({"topic_name": u_title, "subtopics": [], "importance_level": "medium"})

            normalized_units.append({
                "unit_number": max(1, _safe_int(u.get("unit_number"), u_idx)),
                "title": str(u.get("title") or f"Unit {u_idx}").strip()[:150],
                "weightage_percent": max(5, min(100, _safe_int(u.get("weightage_percent"), 20))),
                "hours_allocated": max(1, min(60, _safe_int(u.get("hours_allocated"), 8))),
                "topics": norm_topics,
            })

        parsed["units"] = normalized_units
        parsed["subject_name"] = str(parsed.get("subject_name") or parsed.get("title") or subject_override or filename.rsplit(".", 1)[0]).strip()
        parsed["course_code"] = str(parsed.get("course_code") or "").strip()
        parsed["university_name"] = str(parsed.get("university_name") or university_override or "").strip()
        parsed["semester"] = max(1, min(8, _safe_int(parsed.get("semester"), semester_override or 3)))
        parsed["academic_year"] = max(1, min(4, _safe_int(parsed.get("academic_year"), (parsed["semester"] + 1) // 2)))

        for list_key in ("recommended_textbooks", "lab_experiments"):
            val = parsed.get(list_key)
            parsed[list_key] = [str(x).strip() for x in val if str(x).strip()] if isinstance(val, list) else []

        return parsed

    def extract_syllabus(
        self,
        raw_text: str,
        filename: str = "syllabus.pdf",
        subject_override: str | None = None,
        semester_override: int | None = None,
        year_override: int | None = None,
        university_override: str | None = None,
    ) -> dict:
        truncated_text = _extract_relevant_window(raw_text, subject_override, semester_override)

        system_prompt = (
            "You are an expert Academic Curriculum Parser for Indian & Global Universities (especially AKTU, VTU, Autonomous Engineering Colleges).\n"
            "Extract ONE primary course syllabus from the text into a SINGLE clean JSON OBJECT (not an array).\n"
            "If the PDF contains multiple subjects, extract the subject matching the Subject hint or the first detailed 5-unit theory course.\n"
            "CRITICAL: Respond STRICTLY as a valid JSON OBJECT matching this schema:\n"
            "{\n"
            '  "subject_name": "Full Subject Title (e.g. Data Structures)",\n'
            '  "course_code": "Course code if present (e.g. BCS301), else empty string",\n'
            '  "academic_year": 2,\n'
            '  "semester": 3,\n'
            '  "university_name": "University name if mentioned, else empty string",\n'
            '  "recommended_textbooks": ["Author - Title"],\n'
            '  "lab_experiments": ["Optional lab experiment title"],\n'
            '  "units": [\n'
            "    {\n"
            '      "unit_number": 1,\n'
            '      "title": "Unit Title",\n'
            '      "weightage_percent": 20,\n'
            '      "hours_allocated": 8,\n'
            '      "topics": [\n'
            "        {\n"
            '          "topic_name": "Concise Topic Name",\n'
            '          "subtopics": ["Subtopic 1", "Subtopic 2"],\n'
            '          "importance_level": "high | medium | low"\n'
            "        }\n"
            "      ]\n"
            "    }\n"
            "  ]\n"
            "}\n"
            "Ensure at least 2-5 units are extracted if present, and every unit has clear, granular study topics."
        )

        user_prompt = (
            f"Filename: {filename}\n"
            f"Subject hint: {subject_override or 'Auto-detect'}\n"
            f"Semester hint: {semester_override or 'Auto-detect'}\n"
            f"University hint: {university_override or 'Auto-detect'}\n\n"
            f"--- SYLLABUS TEXT ---\n{truncated_text}"
        )

        messages: list[ChatCompletionMessageParam] = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ]

        try:
            raw_output = llm_service.generate_response(messages, json_mode=True)
            cleaned = raw_output.strip()
            if cleaned.startswith("```json"):
                cleaned = cleaned[7:]
            if cleaned.startswith("```"):
                cleaned = cleaned[3:]
            if cleaned.endswith("```"):
                cleaned = cleaned[:-3]
            raw_parsed = json.loads(cleaned.strip())
            parsed = self._coerce_parsed_dict(
                raw_parsed,
                filename=filename,
                subject_override=subject_override,
                semester_override=semester_override,
                university_override=university_override,
            )
            if not parsed.get("units"):
                parsed = self._fallback_extract(truncated_text, filename, subject_override)
        except Exception as e:
            print(f"[SyllabusExtractionAgent] JSON extraction fallback: {e}")
            parsed = self._fallback_extract(truncated_text, filename, subject_override)

        if subject_override and subject_override.strip():
            parsed["subject_name"] = subject_override.strip()
        if semester_override:
            parsed["semester"] = max(1, min(8, int(semester_override)))
            if not year_override:
                parsed["academic_year"] = (parsed["semester"] + 1) // 2
        if year_override:
            parsed["academic_year"] = max(1, min(4, int(year_override)))
        if university_override and university_override.strip():
            parsed["university_name"] = university_override.strip()

        parsed.setdefault("subject_name", subject_override or filename.rsplit(".", 1)[0])
        parsed.setdefault("course_code", "")
        parsed.setdefault("university_name", university_override or "")
        parsed.setdefault("recommended_textbooks", [])
        parsed.setdefault("lab_experiments", [])
        parsed.setdefault("units", [])
        return parsed

    def _fallback_extract(self, text: str, filename: str, subject_override: str | None) -> dict:
        lines = [ln.strip() for ln in text.splitlines() if len(ln.strip()) > 3][:25]
        topics = [
            {
                "topic_name": ln[:80],
                "subtopics": [],
                "importance_level": "medium",
            }
            for ln in lines[:8]
        ] or [{"topic_name": "Core Foundations & Overview", "subtopics": [], "importance_level": "high"}]

        return {
            "subject_name": subject_override or filename.rsplit(".", 1)[0],
            "course_code": "",
            "academic_year": 2,
            "semester": 3,
            "university_name": "",
            "recommended_textbooks": [],
            "lab_experiments": [],
            "units": [
                {
                    "unit_number": 1,
                    "title": "Unit 1: Extracted Syllabus Topics",
                    "weightage_percent": 100,
                    "hours_allocated": 12,
                    "topics": topics,
                }
            ],
        }

    def generate_unit_guide(
        self,
        subject_name: str,
        unit_title: str,
        topics: list[dict],
    ) -> dict[str, dict]:
        """
        Generates structured lesson notes, formulas, code snippets, flashcards,
        and self-check MCQs for all topics in a unit in a single batched LLM call.
        Returns mapping: topic_name -> content_dict.
        """
        if not topics:
            return {}

        topic_lines = []
        for t in topics:
            name = t.get("topic_name", "")
            subs = ", ".join(t.get("subtopics") or [])
            topic_lines.append(f"- {name}" + (f" (subtopics: {subs})" if subs else ""))

        system_prompt = (
            "You are a Computer Science Textbook Author creating concise, exam-ready study guides.\n"
            "For EVERY topic listed, produce structured learning material so the student can study without chatting.\n"
            "CRITICAL: Respond STRICTLY in valid JSON matching this schema:\n"
            "{\n"
            '  "topics": {\n'
            '    "<exact topic_name>": {\n'
            '      "overview": "2-3 sentence clear conceptual summary.",\n'
            '      "key_points": ["Key takeaway 1", "Key takeaway 2", "Key takeaway 3"],\n'
            '      "exam_pitfalls": ["Common mistake or edge case to watch in exams"],\n'
            '      "formulas": [\n'
            '        {"name": "Complexity or Formula Name", "expression": "$$O(n \\\\log n)$$", "note": "Brief explanation"}\n'
            '      ],\n'
            '      "code_example": {"language": "python", "code": "# clean short illustrative snippet"},\n'
            '      "flashcards": [\n'
            '        {"front": "Concise term or question", "back": "Crisp definition or answer"}\n'
            '      ],\n'
            '      "quiz": [\n'
            '        {"question": "Self-check MCQ?", "options": ["A", "B", "C", "D"], "correct_index": 0, "explanation": "Why A is right"}\n'
            '      ]\n'
            '    }\n'
            '  }\n'
            "}\n"
            "Include 2-3 flashcards and 2 MCQs per topic. Wrap math expressions in $$...$$ or $...$."
        )

        user_prompt = (
            f"Subject: {subject_name}\n"
            f"Unit: {unit_title}\n"
            f"Topics to cover:\n" + "\n".join(topic_lines)
        )

        messages: list[ChatCompletionMessageParam] = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ]

        parsed_topics: dict[str, dict] = {}
        try:
            raw_output = llm_service.generate_response(messages, json_mode=True)
            cleaned = raw_output.strip()
            if cleaned.startswith("```json"):
                cleaned = cleaned[7:]
            if cleaned.startswith("```"):
                cleaned = cleaned[3:]
            if cleaned.endswith("```"):
                cleaned = cleaned[:-3]
            parsed = json.loads(cleaned.strip())
            if isinstance(parsed.get("topics"), dict):
                parsed_topics = parsed["topics"]
        except Exception as e:
            print(f"[SyllabusExtractionAgent] Unit guide generation fallback: {e}")

        # Ensure every requested topic has a valid structured entry
        result: dict[str, dict] = {}
        for t in topics:
            name = t.get("topic_name", "")
            subs = t.get("subtopics") or []
            entry = parsed_topics.get(name)
            if not isinstance(entry, dict) or not entry.get("overview"):
                entry = self._fallback_topic_guide(subject_name, unit_title, name, subs)
            result[name] = entry
        return result

    def _fallback_topic_guide(
        self,
        subject_name: str,
        unit_title: str,
        topic_name: str,
        subtopics: list[str],
    ) -> dict:
        subs_text = ", ".join(subtopics) if subtopics else f"core definitions and mechanisms of {topic_name}"
        return {
            "overview": (
                f"{topic_name} is a core module within {unit_title} ({subject_name}), "
                f"covering {subs_text}. Focus on invariants, asymptotic bounds, and exam problem patterns."
            ),
            "key_points": (
                [f"Subtopic focus: {s}" for s in subtopics[:3]]
                if subtopics
                else [
                    f"Understand foundational definitions and operations in {topic_name}.",
                    "Analyze time and space complexity trade-offs.",
                    "Practice standard edge cases and boundary conditions.",
                ]
            ),
            "exam_pitfalls": [
                f"Double-check boundary conditions and assumptions when applying {topic_name}."
            ],
            "formulas": [],
            "code_example": None,
            "flashcards": [
                {
                    "front": f"What is the primary goal of {topic_name}?",
                    "back": f"Covers {subs_text} in {subject_name}.",
                },
                {
                    "front": f"Which unit covers {topic_name}?",
                    "back": f"{unit_title} — {subject_name}.",
                },
            ],
            "quiz": [
                {
                    "question": f"Which area does '{topic_name}' belong to in {subject_name}?",
                    "options": [unit_title, "Unrelated Hardware Layer", "Deprecated Legacy Syntax", "None of the above"],
                    "correct_index": 0,
                    "explanation": f"{topic_name} is part of {unit_title} in your {subject_name} syllabus.",
                }
            ],
        }


syllabus_agent = SyllabusExtractionAgent()
