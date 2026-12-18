from sqlalchemy import Column, Integer, String, Float, ForeignKey, DateTime, JSON, Text, Boolean, UniqueConstraint
from sqlalchemy.orm import relationship
from datetime import datetime
from .database import Base

class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True)
    email = Column(String, unique=True, index=True, nullable=False)
    name = Column(String, nullable=False)
    hashed_password = Column(String, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    exams = relationship("Exam", back_populates="owner", cascade="all, delete-orphan")


class Exam(Base):
    __tablename__ = "exams"
    id = Column(Integer, primary_key=True)
    title = Column(String, nullable=False)
    subject = Column(String, default="")
    class_name = Column(String, default="")
    exam_date = Column(DateTime, nullable=True)
    num_questions = Column(Integer, default=50)
    marks_per_question = Column(Float, default=1.0)
    negative_marks = Column(Float, default=0.0)
    pass_mark = Column(Float, default=0.0)
    options_per_question = Column(Integer, default=4)  # A-D or A-E
    answer_key = Column(JSON, nullable=False)  # {"1": "A", "2": "C", ...}
    owner_id = Column(Integer, ForeignKey("users.id"))
    created_at = Column(DateTime, default=datetime.utcnow)

    owner = relationship("User", back_populates="exams")
    sheets = relationship("Sheet", back_populates="exam", cascade="all, delete-orphan")


class Sheet(Base):
    __tablename__ = "sheets"
    __table_args__ = (UniqueConstraint("exam_id", "student_id", name="uq_exam_student"),)
    id = Column(Integer, primary_key=True)
    exam_id = Column(Integer, ForeignKey("exams.id"))
    student_name = Column(String, default="")
    student_id = Column(String, default="")
    image_path = Column(String, nullable=False)
    status = Column(String, default="pending")  # pending | processed | failed
    score = Column(Float, default=0.0)
    correct = Column(Integer, default=0)
    wrong = Column(Integer, default=0)
    unanswered = Column(Integer, default=0)
    answers = Column(JSON, default=dict)  # {"1": "A", ...}
    review_questions = Column(JSON, default=list)
    confidence = Column(Float, default=0.0)
    review_required = Column(Boolean, default=True)
    approved = Column(Boolean, default=False)
    percentage = Column(Float, default=0.0)
    result_status = Column(String, default="pending")
    error_message = Column(Text, default="")
    created_at = Column(DateTime, default=datetime.utcnow)
    processed_at = Column(DateTime, nullable=True)

    exam = relationship("Exam", back_populates="sheets")