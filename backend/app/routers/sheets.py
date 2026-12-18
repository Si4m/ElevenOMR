from pathlib import Path
from datetime import datetime
from uuid import uuid4

import cv2
import numpy as np
import pymupdf as fitz
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import auth, models, schemas
from ..config import settings
from ..database import get_db
from ..omr.pipeline import process_sheet
from ..scoring import score_answers

router = APIRouter(prefix="/api/exams/{exam_id}/sheets", tags=["sheets"])
MAX_UPLOAD_BYTES = 20 * 1024 * 1024
ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp"}


def _owned_exam(exam_id: int, db: Session, user: models.User) -> models.Exam:
    exam = db.query(models.Exam).filter(models.Exam.id == exam_id, models.Exam.owner_id == user.id).first()
    if not exam:
        raise HTTPException(status_code=404, detail="Exam not found")
    return exam


def _process_upload(
    upload: UploadFile,
    exam: models.Exam,
    student_name: str,
    student_id: str,
    db: Session,
) -> models.Sheet:
    if upload.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(status_code=415, detail=f"{upload.filename}: upload a JPG, PNG, or WebP image")
    data = upload.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail=f"{upload.filename}: file exceeds the 20 MB limit")
    return _process_image(data, upload.filename or "sheet.png", exam, student_name, student_id, db)


def _process_image(
    data: bytes,
    original_filename: str,
    exam: models.Exam,
    student_name: str,
    student_id: str,
    db: Session,
) -> models.Sheet:
    decoded = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
    if decoded is None:
        raise HTTPException(status_code=422, detail=f"{original_filename}: file is not a readable image")
    if not student_id.strip():
        raise HTTPException(status_code=422, detail="Student ID / roll number is required")

    extension = Path(original_filename).suffix.lower()
    if extension not in {".jpg", ".jpeg", ".png", ".webp"}:
        extension = ".png"
    filename = f"{uuid4().hex}{extension}"
    target = Path(settings.UPLOAD_DIR) / filename
    target.parent.mkdir(parents=True, exist_ok=True)
    if not cv2.imwrite(str(target), decoded):
        raise HTTPException(status_code=500, detail="Could not store uploaded image")

    sheet = models.Sheet(
        exam_id=exam.id,
        student_name=student_name.strip(),
        student_id=student_id.strip(),
        image_path=filename,
        status="processing",
    )
    db.add(sheet)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        target.unlink(missing_ok=True)
        raise HTTPException(status_code=409, detail=f"A result already exists for student {student_id} in this exam")

    try:
        result = process_sheet(
            str(target),
            exam.num_questions,
            options_per_question=exam.options_per_question,
        )
        sheet.answers = result.answers
        sheet.review_questions = result.review_questions or (
            list(range(1, exam.num_questions + 1))
            if len(result.answers) != exam.num_questions else []
        )
        sheet.confidence = result.confidence
        sheet.status = "processed"
        sheet.review_required = bool(result.review_questions) or result.confidence < 0.65 or len(result.answers) != exam.num_questions
        sheet.error_message = (
            "Review recommended: multiple marks, low confidence, or incomplete question rows."
            if sheet.review_required else ""
        )
        for key, value in score_answers(exam, sheet.answers).items():
            setattr(sheet, key, value)
        sheet.processed_at = datetime.utcnow()
    except (ValueError, cv2.error) as error:
        sheet.status = "failed"
        sheet.review_required = True
        sheet.error_message = f"Image processing failed: {error}"
    db.commit()
    db.refresh(sheet)
    return sheet


@router.get("", response_model=list[schemas.SheetOut])
def list_sheets(exam_id: int, db: Session = Depends(get_db), user: models.User = Depends(auth.get_current_user)):
    exam = _owned_exam(exam_id, db, user)
    return db.query(models.Sheet).filter(models.Sheet.exam_id == exam.id).order_by(models.Sheet.created_at.desc()).all()


@router.post("/upload", response_model=list[schemas.SheetOut], status_code=status.HTTP_201_CREATED)
def upload_sheets(
    exam_id: int,
    files: list[UploadFile] = File(...),
    student_names: list[str] = Form(...),
    student_ids: list[str] = Form(...),
    db: Session = Depends(get_db),
    user: models.User = Depends(auth.get_current_user),
):
    exam = _owned_exam(exam_id, db, user)
    if not files or len(files) > 100:
        raise HTTPException(status_code=422, detail="Upload between 1 and 100 image files")
    if len(files) != len(student_ids) or len(files) != len(student_names):
        raise HTTPException(status_code=422, detail="Provide a student name and ID for every uploaded image")
    normalized_ids = [student_id.strip() for student_id in student_ids]
    if any(not student_id for student_id in normalized_ids):
        raise HTTPException(status_code=422, detail="Student ID / roll number is required for every sheet")
    if len(set(normalized_ids)) != len(normalized_ids):
        raise HTTPException(status_code=422, detail="Student IDs must be unique within the upload")
    existing_ids = {
        row[0] for row in db.query(models.Sheet.student_id).filter(
            models.Sheet.exam_id == exam.id,
            models.Sheet.student_id.in_(normalized_ids),
        ).all()
    }
    if existing_ids:
        raise HTTPException(status_code=409, detail=f"A result already exists for student {', '.join(existing_ids)}")
    for upload in files:
        if upload.content_type not in ALLOWED_IMAGE_TYPES:
            raise HTTPException(status_code=415, detail=f"{upload.filename}: upload a JPG, PNG, or WebP image")
        data = upload.file.read(MAX_UPLOAD_BYTES + 1)
        upload.file.seek(0)
        if len(data) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail=f"{upload.filename}: file exceeds the 20 MB limit")
        if cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR) is None:
            raise HTTPException(status_code=422, detail=f"{upload.filename}: file is not a readable image")
    return [
        _process_upload(upload, exam, name, student_id, db)
        for upload, name, student_id in zip(files, student_names, student_ids)
    ]


def _read_pdf(upload: UploadFile) -> bytes:
    if upload.content_type != "application/pdf":
        raise HTTPException(status_code=415, detail="Upload a PDF document")
    data = upload.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="PDF exceeds the 20 MB limit")
    return data


@router.post("/pdf-page-count")
def pdf_page_count(
    exam_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: models.User = Depends(auth.get_current_user),
):
    _owned_exam(exam_id, db, user)
    data = _read_pdf(file)
    try:
        with fitz.open(stream=data, filetype="pdf") as document:
            if document.is_encrypted:
                raise HTTPException(status_code=422, detail="Password-protected PDFs are not supported")
            pages = len(document)
    except (fitz.FileDataError, RuntimeError) as error:
        raise HTTPException(status_code=422, detail=f"Could not read PDF: {error}")
    if pages < 1 or pages > 100:
        raise HTTPException(status_code=422, detail="PDF must contain between 1 and 100 pages")
    return {"pages": pages}


@router.post("/upload-pdf", response_model=list[schemas.SheetOut], status_code=status.HTTP_201_CREATED)
def upload_pdf_sheets(
    exam_id: int,
    file: UploadFile = File(...),
    student_names: list[str] = Form(...),
    student_ids: list[str] = Form(...),
    db: Session = Depends(get_db),
    user: models.User = Depends(auth.get_current_user),
):
    exam = _owned_exam(exam_id, db, user)
    data = _read_pdf(file)
    try:
        document = fitz.open(stream=data, filetype="pdf")
    except (fitz.FileDataError, RuntimeError) as error:
        raise HTTPException(status_code=422, detail=f"Could not read PDF: {error}")
    with document:
        if document.is_encrypted:
            raise HTTPException(status_code=422, detail="Password-protected PDFs are not supported")
        if len(document) < 1 or len(document) > 100:
            raise HTTPException(status_code=422, detail="PDF must contain between 1 and 100 pages")
        if len(student_ids) != len(document) or len(student_names) != len(document):
            raise HTTPException(status_code=422, detail="Provide a student name and ID for every PDF page")
        if any(not student_id.strip() for student_id in student_ids):
            raise HTTPException(status_code=422, detail="Student ID / roll number is required for every PDF page")
        if len(set(student_id.strip() for student_id in student_ids)) != len(student_ids):
            raise HTTPException(status_code=422, detail="Student IDs must be unique within the PDF")
        existing_ids = {
            row[0] for row in db.query(models.Sheet.student_id).filter(
                models.Sheet.exam_id == exam.id,
                models.Sheet.student_id.in_([student_id.strip() for student_id in student_ids]),
            ).all()
        }
        if existing_ids:
            raise HTTPException(status_code=409, detail=f"A result already exists for student {', '.join(existing_ids)}")
        results = []
        for index, page in enumerate(document):
            rect = page.rect
            if rect.width <= 0 or rect.height <= 0 or rect.width * rect.height * 2.25 > 25_000_000:
                raise HTTPException(status_code=422, detail=f"PDF page {index + 1} has unsupported dimensions")
            try:
                pixmap = page.get_pixmap(matrix=fitz.Matrix(1.5, 1.5), alpha=False)
            except RuntimeError as error:
                raise HTTPException(status_code=422, detail=f"Could not render PDF page {index + 1}: {error}")
            image_data = pixmap.tobytes("png")
            results.append(_process_image(
                image_data,
                f"{Path(file.filename or 'scan.pdf').stem}-page-{index + 1}.png",
                exam,
                student_names[index],
                student_ids[index],
                db,
            ))
    return results


@router.patch("/{sheet_id}", response_model=schemas.SheetOut)
def correct_sheet(
    exam_id: int,
    sheet_id: int,
    payload: schemas.SheetCorrection,
    db: Session = Depends(get_db),
    user: models.User = Depends(auth.get_current_user),
):
    exam = _owned_exam(exam_id, db, user)
    sheet = db.query(models.Sheet).filter(models.Sheet.id == sheet_id, models.Sheet.exam_id == exam.id).first()
    if not sheet:
        raise HTTPException(status_code=404, detail="Result not found")
    allowed = "ABCDEF"[:exam.options_per_question]
    expected_questions = {str(n) for n in range(1, exam.num_questions + 1)}
    if set(payload.answers) != expected_questions:
        raise HTTPException(status_code=422, detail="Answers must include every question exactly once")
    if any((answer or "").strip().upper() not in allowed + "" for answer in payload.answers.values()):
        raise HTTPException(status_code=422, detail=f"Answers must be blank or one of: {', '.join(allowed)}")
    if not payload.student_id.strip():
        raise HTTPException(status_code=422, detail="Student ID / roll number is required")
    sheet.student_name = payload.student_name.strip()
    sheet.student_id = payload.student_id.strip()
    sheet.answers = {q: a.strip().upper() for q, a in payload.answers.items()}
    sheet.review_questions = []
    sheet.status = "processed"
    sheet.review_required = False
    sheet.approved = False
    sheet.error_message = ""
    for key, value in score_answers(exam, sheet.answers).items():
        setattr(sheet, key, value)
    sheet.processed_at = datetime.utcnow()
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="That student ID already has a result in this exam")
    db.refresh(sheet)
    return sheet


@router.post("/{sheet_id}/approve", response_model=schemas.SheetOut)
def approve_sheet(
    exam_id: int,
    sheet_id: int,
    db: Session = Depends(get_db),
    user: models.User = Depends(auth.get_current_user),
):
    _owned_exam(exam_id, db, user)
    sheet = db.query(models.Sheet).filter(models.Sheet.id == sheet_id, models.Sheet.exam_id == exam_id).first()
    if not sheet:
        raise HTTPException(status_code=404, detail="Result not found")
    if sheet.status != "processed":
        raise HTTPException(status_code=409, detail="Only successfully processed results can be approved")
    sheet.review_required = False
    sheet.approved = True
    db.commit()
    db.refresh(sheet)
    return sheet


@router.get("/{sheet_id}/image")
def get_sheet_image(
    exam_id: int,
    sheet_id: int,
    db: Session = Depends(get_db),
    user: models.User = Depends(auth.get_current_user),
):
    _owned_exam(exam_id, db, user)
    sheet = db.query(models.Sheet).filter(models.Sheet.id == sheet_id, models.Sheet.exam_id == exam_id).first()
    if not sheet:
        raise HTTPException(status_code=404, detail="Result not found")
    image_path = Path(settings.UPLOAD_DIR) / sheet.image_path
    if not image_path.is_file():
        raise HTTPException(status_code=404, detail="Uploaded image is no longer available")
    return FileResponse(image_path)