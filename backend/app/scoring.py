from . import models


def score_answers(exam: models.Exam, answers: dict[str, str]) -> dict[str, float | int | str]:
    correct = wrong = unanswered = 0
    for question in range(1, exam.num_questions + 1):
        response = (answers.get(str(question)) or "").strip().upper()
        key = (exam.answer_key.get(str(question)) or "").strip().upper()
        if not response:
            unanswered += 1
        elif response == key:
            correct += 1
        else:
            wrong += 1

    score = correct * exam.marks_per_question - wrong * exam.negative_marks
    maximum = exam.num_questions * exam.marks_per_question
    percentage = (score / maximum * 100) if maximum else 0
    return {
        "correct": correct,
        "wrong": wrong,
        "unanswered": unanswered,
        "score": round(score, 2),
        "percentage": round(percentage, 2),
        "result_status": "pass" if score >= exam.pass_mark else "fail",
    }
