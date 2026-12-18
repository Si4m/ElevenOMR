import csv
from io import StringIO

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from .. import auth, models, schemas
from ..database import get_db

router = APIRouter(tags=["results"])


def _owned_exam(exam_id: int, db: Session, user: models.User) -> models.Exam:
    exam = db.query(models.Exam).filter(models.Exam.id == exam_id, models.Exam.owner_id == user.id).first()
    if not exam:
        raise HTTPException(status_code=404, detail="Exam not found")
    return exam


@router.get("/api/dashboard")
def dashboard(db: Session = Depends(get_db), user: models.User = Depends(auth.get_current_user)):
    exams = db.query(models.Exam).filter(models.Exam.owner_id == user.id).all()
    sheets = (
        db.query(models.Sheet)
        .join(models.Exam)
        .filter(models.Exam.owner_id == user.id, models.Sheet.status == "processed")
        .all()
    )
    scores = [sheet.score for sheet in sheets]
    return {
        "teacher_name": user.name,
        "total_exams": len(exams),
        "total_students": len({sheet.student_id for sheet in sheets}),
        "total_sheets": len(sheets),
        "average_marks": round(sum(scores) / len(scores), 2) if scores else 0,
        "highest_marks": max(scores, default=0),
        "lowest_marks": min(scores, default=0),
        "recent_exams": [
            {"id": exam.id, "title": exam.title, "subject": exam.subject, "class_name": exam.class_name,
             "created_at": exam.created_at, "sheet_count": len(exam.sheets)}
            for exam in sorted(exams, key=lambda item: item.created_at, reverse=True)[:5]
        ],
        "recent_results": [
            {"id": sheet.id, "exam_id": sheet.exam_id, "student_name": sheet.student_name,
             "student_id": sheet.student_id, "score": sheet.score, "created_at": sheet.created_at}
            for sheet in sorted(sheets, key=lambda item: item.created_at, reverse=True)[:6]
        ],
    }


@router.get("/api/exams/{exam_id}/results", response_model=list[schemas.SheetOut])
def exam_results(
    exam_id: int,
    db: Session = Depends(get_db),
    user: models.User = Depends(auth.get_current_user),
):
    _owned_exam(exam_id, db, user)
    return (
        db.query(models.Sheet)
        .filter(models.Sheet.exam_id == exam_id)
        .order_by(models.Sheet.score.desc(), models.Sheet.student_name)
        .all()
    )


@router.get("/api/results/{sheet_id}", response_model=schemas.SheetOut)
def result_detail(
    sheet_id: int,
    db: Session = Depends(get_db),
    user: models.User = Depends(auth.get_current_user),
):
    sheet = (
        db.query(models.Sheet)
        .join(models.Exam)
        .filter(models.Sheet.id == sheet_id, models.Exam.owner_id == user.id)
        .first()
    )
    if not sheet:
        raise HTTPException(status_code=404, detail="Result not found")
    return sheet


@router.get("/api/exams/{exam_id}/analytics")
def exam_analytics(
    exam_id: int,
    db: Session = Depends(get_db),
    user: models.User = Depends(auth.get_current_user),
):
    exam = _owned_exam(exam_id, db, user)
    sheets = db.query(models.Sheet).filter(
        models.Sheet.exam_id == exam_id, models.Sheet.status == "processed"
    ).all()
    scores = [sheet.score for sheet in sheets]
    pass_count = sum(sheet.score >= exam.pass_mark for sheet in sheets)
    questions = []
    for question in range(1, exam.num_questions + 1):
        key = exam.answer_key[str(question)]
        correct_count = sum(sheet.answers.get(str(question), "") == key for sheet in sheets)
        questions.append({
            "question": question,
            "correct": correct_count,
            "incorrect": sum(bool(sheet.answers.get(str(question))) and sheet.answers.get(str(question)) != key for sheet in sheets),
            "unanswered": sum(not sheet.answers.get(str(question)) for sheet in sheets),
            "correct_percent": round(correct_count / len(sheets) * 100, 1) if sheets else 0,
        })
    return {
        "student_count": len(sheets),
        "average": round(sum(scores) / len(scores), 2) if scores else 0,
        "highest": max(scores, default=0),
        "lowest": min(scores, default=0),
        "pass_count": pass_count,
        "fail_count": len(sheets) - pass_count,
        "questions": questions,
    }


@router.get("/api/exams/{exam_id}/export.csv")
def export_results(
    exam_id: int,
    db: Session = Depends(get_db),
    user: models.User = Depends(auth.get_current_user),
):
    exam = _owned_exam(exam_id, db, user)
    sheets = (
        db.query(models.Sheet)
        .filter(models.Sheet.exam_id == exam_id)
        .order_by(models.Sheet.score.desc(), models.Sheet.student_name)
        .all()
    )
    output = StringIO()
    writer = csv.writer(output)
    writer.writerow(["Rank", "Student ID", "Student Name", "Correct", "Wrong", "Unanswered", "Score", "Percentage", "Result", "Approved"])
    for rank, sheet in enumerate(sheets, start=1):
        writer.writerow([rank, sheet.student_id, sheet.student_name, sheet.correct, sheet.wrong,
                         sheet.unanswered, sheet.score, sheet.percentage, sheet.result_status, sheet.approved])
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="exam-{exam.id}-results.csv"'},
    )