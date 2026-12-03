from concurrent.futures import ThreadPoolExecutor

from app.db.supabase import get_supabase_admin_client
from app.services.document_parser import DocumentParserService
from app.services.agents.syllabus_agent import syllabus_agent


class SyllabusService:
    def __init__(self):
        self.parser = DocumentParserService()

    def ingest_syllabus(
        self,
        user_id: str,
        file_bytes: bytes,
        filename: str,
        subject_override: str | None = None,
        semester_override: int | None = None,
        year_override: int | None = None,
        university_override: str | None = None,
    ) -> dict:
        parsed_doc = self.parser.parse_document(file_bytes, filename)
        raw_text = parsed_doc.get("full_text", "")
        if not raw_text.strip():
            raise ValueError("Could not extract readable text from the uploaded syllabus.")

        extracted = syllabus_agent.extract_syllabus(
            raw_text=raw_text,
            filename=filename,
            subject_override=subject_override,
            semester_override=semester_override,
            year_override=year_override,
            university_override=university_override,
        )

        db = get_supabase_admin_client()

        # 1. Insert custom_syllabi row
        sem_val = extracted.get("semester")
        if sem_val is not None:
            sem_val = max(1, min(8, int(sem_val)))
        year_val = extracted.get("academic_year")
        if year_val is not None:
            year_val = max(1, min(4, int(year_val)))

        syllabus_res = (
            db.table("custom_syllabi")
            .insert({
                "user_id": user_id,
                "subject_name": extracted.get("subject_name") or filename,
                "course_code": extracted.get("course_code") or "",
                "academic_year": year_val,
                "semester": sem_val,
                "university_name": extracted.get("university_name") or "",
                "recommended_textbooks": extracted.get("recommended_textbooks") or [],
                "lab_experiments": extracted.get("lab_experiments") or [],
                "is_active": True,
            })
            .execute()
        )
        syllabus_row = syllabus_res.data[0]
        syllabus_id = syllabus_row["id"]

        # 2. Insert units & topics defensively
        units_out = []
        raw_units = extracted.get("units") or []
        if not isinstance(raw_units, list):
            raw_units = []
        for u_idx, unit in enumerate(raw_units, start=1):
            if isinstance(unit, str):
                unit = {"unit_number": u_idx, "title": unit, "topics": [{"topic_name": unit, "subtopics": [], "importance_level": "medium"}]}
            elif not isinstance(unit, dict):
                continue

            try:
                unit_num = int(unit.get("unit_number") or u_idx)
            except (TypeError, ValueError):
                unit_num = u_idx
            try:
                weight_pct = int(unit.get("weightage_percent") or 20)
            except (TypeError, ValueError):
                weight_pct = 20
            try:
                hours_alloc = int(unit.get("hours_allocated") or 10)
            except (TypeError, ValueError):
                hours_alloc = 10

            unit_res = (
                db.table("syllabus_units")
                .insert({
                    "syllabus_id": syllabus_id,
                    "user_id": user_id,
                    "unit_number": unit_num,
                    "title": str(unit.get("title") or f"Unit {unit_num}")[:150],
                    "weightage_percent": max(1, min(100, weight_pct)),
                    "hours_allocated": max(1, min(100, hours_alloc)),
                })
                .execute()
            )
            unit_row = unit_res.data[0]
            unit_id = unit_row["id"]

            topics_out = []
            raw_topics = unit.get("topics") or []
            if not isinstance(raw_topics, list):
                raw_topics = []
            for t_idx, topic in enumerate(raw_topics, start=1):
                if isinstance(topic, str):
                    topic = {"topic_name": topic, "subtopics": [], "importance_level": "medium"}
                elif not isinstance(topic, dict):
                    continue
                imp = str(topic.get("importance_level") or "medium").lower()
                if imp not in {"high", "medium", "low"}:
                    imp = "medium"
                subtopics = topic.get("subtopics") or []
                if not isinstance(subtopics, list):
                    subtopics = []
                topic_res = (
                    db.table("syllabus_topics")
                    .insert({
                        "unit_id": unit_id,
                        "syllabus_id": syllabus_id,
                        "user_id": user_id,
                        "topic_name": str(topic.get("topic_name") or f"Topic {t_idx}")[:150],
                        "order_index": t_idx,
                        "subtopics": subtopics,
                        "importance_level": imp,
                        "mastery_percentage": 0,
                    })
                    .execute()
                )
                topics_out.append(topic_res.data[0])

            units_out.append({**unit_row, "topics": topics_out})

        if user_id:
            from app.services.checkpoint_service import checkpoint_service
            checkpoint_service.invalidate_cache(user_id)
        return {**syllabus_row, "units": units_out}

    def get_user_syllabi(self, user_id: str) -> list[dict]:
        db = get_supabase_admin_client()
        syllabi_res = (
            db.table("custom_syllabi")
            .select("*")
            .eq("user_id", user_id)
            .eq("is_active", True)
            .order("created_at", desc=True)
            .execute()
        )
        syllabi = syllabi_res.data or []
        if not syllabi:
            return []

        syllabus_ids = [s["id"] for s in syllabi]

        def fetch_units():
            return (
                get_supabase_admin_client()
                .table("syllabus_units")
                .select("*")
                .in_("syllabus_id", syllabus_ids)
                .order("unit_number", desc=False)
                .execute()
            ).data or []

        def fetch_topics():
            return (
                get_supabase_admin_client()
                .table("syllabus_topics")
                .select("*")
                .in_("syllabus_id", syllabus_ids)
                .order("order_index", desc=False)
                .execute()
            ).data or []

        with ThreadPoolExecutor(max_workers=2) as pool:
            f_units = pool.submit(fetch_units)
            f_topics = pool.submit(fetch_topics)
            units_data = f_units.result()
            topics_data = f_topics.result()

        topics_by_unit: dict[str, list[dict]] = {}
        for t in topics_data:
            topics_by_unit.setdefault(t["unit_id"], []).append(t)

        units_by_syllabus: dict[str, list[dict]] = {}
        for u in units_data:
            u_with_topics = {**u, "topics": topics_by_unit.get(u["id"], [])}
            units_by_syllabus.setdefault(u["syllabus_id"], []).append(u_with_topics)

        return [{**s, "units": units_by_syllabus.get(s["id"], [])} for s in syllabi]

    def delete_syllabus(self, user_id: str, syllabus_id: str) -> bool:
        db = get_supabase_admin_client()
        db.table("custom_syllabi").delete().eq("id", syllabus_id).eq("user_id", user_id).execute()
        if user_id:
            from app.services.checkpoint_service import checkpoint_service
            checkpoint_service.invalidate_cache(user_id)
        return True

    def generate_unit_guide(self, user_id: str, unit_id: str) -> dict:
        """
        Generates and caches structured lesson notes, formulas, flashcards, and MCQs
        for all uncached topics in a syllabus unit using a single batched LLM call.
        """
        db = get_supabase_admin_client()
        unit_res = (
            db.table("syllabus_units")
            .select("id, syllabus_id, unit_number, title")
            .eq("id", unit_id)
            .eq("user_id", user_id)
            .maybe_single()
            .execute()
        )
        unit = unit_res.data if unit_res else None
        if not unit:
            raise ValueError("Syllabus unit not found.")

        syl_res = (
            db.table("custom_syllabi")
            .select("subject_name")
            .eq("id", unit["syllabus_id"])
            .eq("user_id", user_id)
            .maybe_single()
            .execute()
        )
        subject_name = (syl_res.data or {}).get("subject_name") or "Computer Science"

        topics_res = (
            db.table("syllabus_topics")
            .select("*")
            .eq("unit_id", unit_id)
            .eq("user_id", user_id)
            .order("order_index", desc=False)
            .execute()
        )
        topics = topics_res.data or []
        uncached = [t for t in topics if not t.get("cached_content")]

        if uncached:
            unit_label = f"Unit {unit.get('unit_number', 1)}: {unit.get('title', '')}"
            generated_map = syllabus_agent.generate_unit_guide(
                subject_name=subject_name,
                unit_title=unit_label,
                topics=uncached,
            )
            for t in uncached:
                content = generated_map.get(t["topic_name"])
                if content:
                    t["cached_content"] = content
                    try:
                        (
                            db.table("syllabus_topics")
                            .update({"cached_content": content})
                            .eq("id", t["id"])
                            .eq("user_id", user_id)
                            .execute()
                        )
                    except Exception as e:
                        print(f"[SyllabusService] Cache save warning for topic {t['id']}: {e}")

        return {**unit, "topics": topics}


syllabus_service = SyllabusService()
