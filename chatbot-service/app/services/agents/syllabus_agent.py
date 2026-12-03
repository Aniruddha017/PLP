import json
from groq.types.chat import ChatCompletionMessageParam
from app.services.llm_service import llm_service


class SyllabusExtractionAgent:
    """
    Extracts structured university curriculum (units, topics, subtopics,
    exam weightage, textbooks, and lab experiments) from raw syllabus text.
    """

    def extract_syllabus(
        self,
        raw_text: str,
        filename: str = "syllabus.pdf",
        subject_override: str | None = None,
        semester_override: int | None = None,
        year_override: int | None = None,
        university_override: str | None = None,
    ) -> dict:
        truncated_text = (raw_text or "")[:14000]

        system_prompt = (
            "You are an expert Academic Curriculum Parser for Indian & Global Universities (especially AKTU, VTU, Autonomous Engineering Colleges).\n"
            "Extract the syllabus into clean, structured JSON.\n"
            "CRITICAL: Respond STRICTLY in valid JSON matching this schema:\n"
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
            parsed = json.loads(cleaned.strip())
        except Exception as e:
            print(f"[SyllabusExtractionAgent] JSON extraction fallback: {e}")
            parsed = self._fallback_extract(truncated_text, filename, subject_override)

        if subject_override and subject_override.strip():
            parsed["subject_name"] = subject_override.strip()
        if semester_override:
            parsed["semester"] = int(semester_override)
            if not year_override:
                parsed["academic_year"] = (int(semester_override) + 1) // 2
        if year_override:
            parsed["academic_year"] = int(year_override)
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
