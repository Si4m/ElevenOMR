from pydantic import BaseModel, ConfigDict, EmailStr, Field
from typing import Optional, Dict
from datetime import datetime

class UserCreate(BaseModel):
    email: EmailStr
    name: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=6)

class UserOut(BaseModel):
    id: int
    email: str
    name: str
    model_config = ConfigDict(from_attributes=True)

class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut

class ExamCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    subject: str = ""
    class_name: str = ""
    exam_date: Optional[datetime] = None
    num_questions: int = Field(ge=1, le=300)
    marks_per_question: float = Field(default=1.0, gt=0, le=100)
    negative_marks: float = Field(default=0.0, ge=0, le=100)
    pass_mark: float = Field(default=0.0, ge=0)
    options_per_question: int = Field(default=4, ge=2, le=6)
    answer_key: Dict[str, str]

class ExamUpdate(ExamCreate):
    pass

class ExamOut(ExamCreate):
    id: int
    created_at: datetime
    sheet_count: int = 0
    model_config = ConfigDict(from_attributes=True)

class SheetOut(BaseModel):
    id: int
    exam_id: int
    student_name: str
    student_id: str
    status: str
    score: float
    correct: int
    wrong: int
    unanswered: int
    answers: Dict[str, str]
    review_questions: list[int]
    confidence: float
    review_required: bool
    approved: bool
    percentage: float
    result_status: str
    error_message: str
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)

class SheetCorrection(BaseModel):
    student_name: str = ""
    student_id: str = ""
    answers: Dict[str, str]