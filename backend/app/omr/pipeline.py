"""SmartOMR processing pipeline.

Expected answer sheet layout (canonical grid, 1200x1600 after warp):
  - 4 fiducial squares at the corners (30x30 px in canonical image)
  - Grid of bubbles: rows = questions, cols = options
  - We locate all bubbles via contour detection, cluster them, and read the
    darkest (most-filled) per row.
"""
import cv2
import numpy as np
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

@dataclass
class OMRResult:
    answers: Dict[str, str]        # {"1": "A", ...}
    confidence: float              # 0..1
    num_questions: int
    debug_image_path: Optional[str] = None
    review_questions: List[int] = field(default_factory=list)


# ---------- Corner detection ----------

def _order_points(pts: np.ndarray) -> np.ndarray:
    """Order 4 points: TL, TR, BR, BL."""
    pts = pts.astype("float32")
    s = pts.sum(axis=1)
    d = np.diff(pts, axis=1).ravel()
    return np.array([
        pts[np.argmin(s)],   # TL
        pts[np.argmin(d)],   # TR
        pts[np.argmax(s)],   # BR
        pts[np.argmax(d)],   # BL
    ], dtype="float32")


def find_document_corners(img_gray: np.ndarray) -> Optional[np.ndarray]:
    """Find the 4 corners of the answer sheet (largest 4-vertex contour)."""
    blur = cv2.GaussianBlur(img_gray, (5, 5), 0)
    edges = cv2.Canny(blur, 50, 150)
    edges = cv2.dilate(edges, np.ones((3, 3), np.uint8), iterations=2)
    contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return None
    contours = sorted(contours, key=cv2.contourArea, reverse=True)[:5]
    img_area = img_gray.shape[0] * img_gray.shape[1]
    for c in contours:
        peri = cv2.arcLength(c, True)
        approx = cv2.approxPolyDP(c, 0.02 * peri, True)
        if len(approx) == 4 and cv2.contourArea(c) > 0.2 * img_area:
            return _order_points(approx.reshape(4, 2))
    return None


def warp_to_canonical(img: np.ndarray, corners: np.ndarray, w: int = 1200, h: int = 1600) -> np.ndarray:
    dst = np.array([[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]], dtype="float32")
    M = cv2.getPerspectiveTransform(corners, dst)
    return cv2.warpPerspective(img, M, (w, h), flags=cv2.INTER_CUBIC)


# ---------- Bubble detection ----------

def _find_bubble_candidates(warped_gray: np.ndarray) -> List[Tuple[int, int, int, int, float]]:
    """Return list of (x, y, w, h, area) for circular-ish contours."""
    # Adaptive threshold handles uneven lighting
    thr = cv2.adaptiveThreshold(
        warped_gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY_INV, 25, 10
    )
    # Small morphological open to kill noise
    kernel = np.ones((3, 3), np.uint8)
    thr = cv2.morphologyEx(thr, cv2.MORPH_OPEN, kernel, iterations=1)

    contours, _ = cv2.findContours(thr, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    H, W = warped_gray.shape
    min_a, max_a = int(H * W * 0.00015), int(H * W * 0.004)
    out = []
    for c in contours:
        area = cv2.contourArea(c)
        if not (min_a < area < max_a):
            continue
        x, y, w, h = cv2.boundingRect(c)
        aspect = w / float(h) if h else 0
        if 0.6 < aspect < 1.6:  # roughly circular
            out.append((x, y, w, h, area))
    return out


def _cluster_rows(bubbles: List[Tuple[int, int, int, int, float]]) -> List[List[Tuple]]:
    """Group bubbles into question rows by y-coordinate."""
    if not bubbles:
        return []
    bubbles = sorted(bubbles, key=lambda b: b[1])
    avg_h = np.median([b[3] for b in bubbles])
    rows: List[List[Tuple]] = []
    for b in bubbles:
        cy = b[1] + b[3] / 2
        placed = False
        for row in rows:
            row_cy = np.mean([r[1] + r[3] / 2 for r in row])
            if abs(cy - row_cy) < avg_h * 0.6:
                row.append(b)
                placed = True
                break
        if not placed:
            rows.append([b])
    # Sort each row left-to-right
    for row in rows:
        row.sort(key=lambda b: b[0])
    rows.sort(key=lambda r: np.mean([x[1] for x in r]))
    return rows


def _fill_ratio(warped_gray: np.ndarray, x: int, y: int, w: int, h: int) -> float:
    """Measure ink in the bubble center, excluding the printed outline."""
    pad = max(2, round(min(w, h) * 0.25))
    crop = warped_gray[max(0, y + pad): y + h - pad, max(0, x + pad): x + w - pad]
    if crop.size == 0:
        return 0.0
    # Otsu on the crop itself — robust to local lighting
    _, bin_crop = cv2.threshold(crop, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    return float(np.count_nonzero(bin_crop)) / bin_crop.size


def _normalize_rows(rows: List[List[Tuple]], options_per_question: int) -> List[List[Tuple]]:
    """Keep only rows that look like a full question row (>=2 bubbles, <= max+1)."""
    out = []
    for row in rows:
        # merge possible duplicates from double contours
        uniq = []
        for b in row:
            if not uniq or abs(b[0] - uniq[-1][0]) > 6:
                uniq.append(b)
        if len(uniq) == options_per_question:
            out.append(uniq)
    return out


def process_sheet(
    image_path: str,
    num_questions: int,
    options_per_question: int = 4,
    debug_out: Optional[str] = None,
) -> OMRResult:
    """Run the full OMR pipeline on one image."""
    img = cv2.imread(image_path)
    if img is None:
        raise ValueError("Could not read image")
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

    corners = find_document_corners(gray)
    if corners is not None:
        warped = warp_to_canonical(gray, corners)
    else:
        # Fallback: resize directly
        warped = cv2.resize(gray, (1200, 1600))

    bubbles = _find_bubble_candidates(warped)
    rows = _cluster_rows(bubbles)
    rows = _normalize_rows(rows, options_per_question)

    # If too many rows detected, keep the longest contiguous block of `num_questions`
    if len(rows) > num_questions:
        # Drop rows that are likely a header/footer (largest gap)
        gaps = [np.mean([r[1] for r in rows[i + 1]]) - np.mean([r[1] for r in rows[i]])
                for i in range(len(rows) - 1)]
        # Keep rows between the two largest gaps
        drop = len(rows) - num_questions
        # Simpler: keep rows closest to the median y-spacing
        median_gap = np.median(gaps) if gaps else 0
        ys = [np.mean([x[1] for x in r]) for r in rows]
        best_start = 0
        best_score = float("inf")
        for i in range(len(rows) - num_questions + 1):
            block = ys[i:i + num_questions]
            spacings = np.diff(block)
            score = np.std(spacings) if len(spacings) else 0
            if score < best_score:
                best_score, best_start = score, i
        rows = rows[best_start: best_start + num_questions]

    if len(rows) != num_questions:
        return OMRResult(
            answers={},
            confidence=0.0,
            num_questions=num_questions,
            debug_image_path=debug_out,
            review_questions=list(range(1, num_questions + 1)),
        )

    answers: Dict[str, str] = {}
    confidences: List[float] = []
    review_questions: List[int] = []
    option_letters = "ABCDEF"

    for q_idx, row in enumerate(rows, start=1):
        ratios = [_fill_ratio(warped, b[0], b[1], b[2], b[3]) for b in row]
        if not ratios:
            continue
        # Sort ratios descending; margin between top-1 and top-2 = confidence
        sorted_idx = np.argsort(ratios)[::-1]
        top = ratios[sorted_idx[0]]
        second = ratios[sorted_idx[1]] if len(sorted_idx) > 1 else 0.0
        margin = top - second

        # A second dark bubble is ambiguous; leave it unanswered until teacher review.
        if top >= 0.15 and second >= 0.15:
            answers[str(q_idx)] = ""
            review_questions.append(q_idx)
            confidences.append(0.0)
            continue
        if top < 0.15:
            answers[str(q_idx)] = ""      # blank
            confidences.append(min(1.0, (0.15 - top) / 0.15))
        else:
            best_letter = option_letters[sorted_idx[0]]
            answers[str(q_idx)] = best_letter
            # confidence = margin normalized, capped
            conf = min(1.0, max(0.0, margin / 0.35))
            confidences.append(conf)

    overall_conf = float(np.mean(confidences)) if confidences else 0.0

    if debug_out:
        debug = cv2.cvtColor(warped, cv2.COLOR_GRAY2BGR)
        for row in rows:
            for b in row:
                cv2.rectangle(debug, (b[0], b[1]), (b[0] + b[2], b[1] + b[3]), (0, 0, 255), 2)
        cv2.imwrite(debug_out, debug)

    return OMRResult(
        answers=answers,
        confidence=overall_conf,
        num_questions=num_questions,
        debug_image_path=debug_out,
        review_questions=review_questions,
    )