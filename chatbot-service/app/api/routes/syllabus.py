from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from app.api.routes.journey import get_current_user_sync_optional
from app.schemas.syllabus import SyllabusResponse
from app.services.syllabus_service import syllabus_service

router = APIRouter(
    prefix="/syllabus",
    tags=["Syllabus"],
)


@router.post("/upload", response_model=SyllabusResponse)
async def upload_syllabus(
    file: UploadFile = File(...),
    subject_name: str | None = Form(None),
    semester: int | None = Form(None),
    academic_year: int | None = Form(None),
    university_name: str | None = Form(None),
    current_user=Depends(get_current_user_sync_optional),
):
    if not current_user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required to upload and save a syllabus.",
        )

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    try:
        result = syllabus_service.ingest_syllabus(
            user_id=current_user.id,
            file_bytes=file_bytes,
            filename=file.filename or "syllabus.pdf",
            subject_override=subject_name,
            semester_override=semester,
            year_override=academic_year,
            university_override=university_name,
        )
        return result
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Syllabus extraction failed: {str(e)}")


@router.get("/", response_model=list[SyllabusResponse])
def list_syllabi(current_user=Depends(get_current_user_sync_optional)):
    if not current_user:
        return []
    return syllabus_service.get_user_syllabi(current_user.id)


@router.post("/units/{unit_id}/generate-guide")
def generate_unit_guide(
    unit_id: str,
    current_user=Depends(get_current_user_sync_optional),
):
    if not current_user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    try:
        return syllabus_service.generate_unit_guide(current_user.id, unit_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Unit guide generation failed: {str(e)}")


@router.delete("/{syllabus_id}")
def delete_syllabus(
    syllabus_id: str,
    current_user=Depends(get_current_user_sync_optional),
):
    if not current_user:
        raise HTTPException(status_code=401, detail="Authentication required.")
    syllabus_service.delete_syllabus(current_user.id, syllabus_id)
    return {"status": "deleted", "id": syllabus_id}
