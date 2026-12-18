from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from .. import auth, models, schemas
from ..database import get_db
from ..scoring import score_answers

router = APIRouter(prefix="/api/exams", tags=["exams"])


def _validate_answer_key(payload: schemas.ExamCreate) -> None:
    allowed = "ABCDEF"[:payload.options_per_question]
    missing = [str(n) for n in range(1, payload.num_questions + 1) if str(n) not in payload.answer_key]
    invalid = {
        question: answer for question, answer in payload.answer_key.items()
        if not question.isdigit()
        or not 1 <= int(question) <= payload.num_questions
        or answer.upper() not in allowed
    }
    if missing:
        raise HTTPException(status_code=422, detail=f"Missing answers for question(s): {', '.join(missing[:10])}")
    if invalid:
        raise HTTPException(status_code=422, detail=f"Answers must use: {', '.join(allowed)}")
    if payload.pass_mark > payload.num_questions * payload.marks_per_question:
        raise HTTPException(status_code=422, detail="Pass mark cannot exceed the maximum exam score")


@router.get("", response_model=list[schemas.ExamOut])
def list_exams(db: Session = Depends(get_db), user: models.User = Depends(auth.get_current_user)):
    exams = db.query(models.Exam).filter(models.Exam.owner_id == user.id).order_by(models.Exam.created_at.desc()).all()
    for exam in exams:
        exam.sheet_count = len(exam.sheets)
    return exams


@router.post("", response_model=schemas.ExamOut, status_code=status.HTTP_201_CREATED)
def create_exam(payload: schemas.ExamCreate, db: Session = Depends(get_db), user: models.User = Depends(auth.get_current_user)):
    _validate_answer_key(payload)
    values = payload.model_dump()
    values["answer_key"] = {question: answer.upper() for question, answer in payload.answer_key.items()}
    exam = models.Exam(**values, owner_id=user.id)
    db.add(exam)
    db.commit()
    db.refresh(exam)
    exam.sheet_count = 0
    return exam


@router.get("/{exam_id}", response_model=schemas.ExamOut)
def get_exam(exam_id: int, db: Session = Depends(get_db), user: models.User = Depends(auth.get_current_user)):
    exam = db.query(models.Exam).filter(models.Exam.id == exam_id, models.Exam.owner_id == user.id).first()
    if not exam:
        raise HTTPException(status_code=404, detail="Exam not found")
    exam.sheet_count = len(exam.sheets)
    return exam


@router.patch("/{exam_id}", response_model=schemas.ExamOut)
def update_exam(
    exam_id: int,
    payload: schemas.ExamUpdate,
    db: Session = Depends(get_db),
    user: models.User = Depends(auth.get_current_user),
):
    _validate_answer_key(payload)
    exam = db.query(models.Exam).filter(models.Exam.id == exam_id, models.Exam.owner_id == user.id).first()
    if not exam:
        raise HTTPException(status_code=404, detail="Exam not found")
    values = payload.model_dump()
    values["answer_key"] = {question: answer.upper() for question, answer in payload.answer_key.items()}
    for field, value in values.items():
        setattr(exam, field, value)
    for sheet in exam.sheets:
        for field, value in score_answers(exam, sheet.answers or {}).items():
            setattr(sheet, field, value)
        sheet.approved = False
    db.commit()
    db.refresh(exam)
    exam.sheet_count = len(exam.sheets)
    return exam