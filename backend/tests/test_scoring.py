import unittest
from unittest.mock import patch
from tempfile import NamedTemporaryFile

from app.models import Exam
from app.omr.pipeline import process_sheet
from app.scoring import score_answers
import cv2
import numpy as np


class ScoringTests(unittest.TestCase):
    def make_exam(self):
        return Exam(
            num_questions=4,
            marks_per_question=1,
            negative_marks=0.25,
            pass_mark=2,
            answer_key={"1": "A", "2": "B", "3": "C", "4": "D"},
        )

    def test_scoring_applies_negative_marks_and_keeps_unanswered_at_zero(self):
        result = score_answers(self.make_exam(), {"1": "A", "2": "X", "3": "", "4": "D"})

        self.assertEqual(result["correct"], 2)
        self.assertEqual(result["wrong"], 1)
        self.assertEqual(result["unanswered"], 1)
        self.assertEqual(result["score"], 1.75)
        self.assertEqual(result["percentage"], 43.75)
        self.assertEqual(result["result_status"], "fail")

    def test_unreadable_layout_requires_review_instead_of_guessing_question_mapping(self):
        image = np.full((300, 300, 3), 255, dtype=np.uint8)
        with patch("app.omr.pipeline.cv2.imread", return_value=image):
            result = process_sheet("unused.png", num_questions=3, options_per_question=4)

        self.assertEqual(result.answers, {})
        self.assertEqual(result.review_questions, [1, 2, 3])
        self.assertEqual(result.confidence, 0)

    def test_reads_filled_bubbles_and_flags_multiple_marks(self):
        image = np.full((1600, 1200, 3), 255, dtype=np.uint8)
        for row in range(4):
            for option in range(4):
                center = (300 + option * 100, 400 + row * 100)
                cv2.circle(image, center, 15, (0, 0, 0), 3)
                if option == row or (row == 0 and option == 1):
                    cv2.circle(image, center, 10, (0, 0, 0), -1)
        with NamedTemporaryFile(suffix=".png") as file:
            self.assertTrue(cv2.imwrite(file.name, image))
            result = process_sheet(file.name, num_questions=4, options_per_question=4)

        self.assertEqual(result.answers, {"1": "", "2": "B", "3": "C", "4": "D"})
        self.assertEqual(result.review_questions, [1])


if __name__ == "__main__":
    unittest.main()
