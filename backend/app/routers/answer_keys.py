from pathlib import Path
from tempfile import NamedTemporaryFile

import cv2
import numpy as np
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from .. import auth, models
from ..omr.pipeline import process_sheet

router = APIRouter(prefix="/api/answer-keys", tags=["answer keys"])
MAX_UPLOAD_BYTES = 20 * 1024 * 1024


@router.post("/detect")
def detect_answer_key(
    num_questions: int = Form(..., ge=1, le=300),
    options_per_question: int = Form(default=4, ge=2, le=6),
    file: UploadFile = File(...),
    user: models.User = Depends(auth.get_current_user),
):
    del user
    if file.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(status_code=415, detail="Upload a JPG, PNG, or WebP answer-key image")
    data = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds the 20 MB limit")
    image = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise HTTPException(status_code=422, detail="File is not a readable image")
    with NamedTemporaryFile(suffix=Path(file.filename or ".png").suffix or ".png") as temp:
        if not cv2.imwrite(temp.name, image):
            raise HTTPException(status_code=500, detail="Could not read uploaded image")
        try:
            result = process_sheet(temp.name, num_questions, options_per_question)
        except (ValueError, cv2.error) as error:
            raise HTTPException(status_code=422, detail=f"Answer-key detection failed: {error}")
    return {
        "answers": result.answers,
        "confidence": result.confidence,
        "review_required": bool(result.review_questions) or result.confidence < 0.65 or len(result.answers) != num_questions,
        "review_questions": result.review_questions,
        "detected_questions": len(result.answers),
        "total_questions": num_questions,
    }