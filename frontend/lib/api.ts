export const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = typeof window !== "undefined" ? localStorage.getItem("smartomr_token") : null;
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const response = await fetch(`${API_URL}${path}`, { ...init, headers });
  if (response.status === 401 && typeof window !== "undefined") {
    localStorage.removeItem("smartomr_token");
    window.dispatchEvent(new Event("smartomr:unauthorized"));
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail = body?.detail;
    throw new ApiError(Array.isArray(detail) ? detail.map((item) => item.msg).join(", ") : detail || "Request failed", response.status);
  }
  return response.json() as Promise<T>;
}

export type Exam = {
  id: number;
  title: string;
  subject: string;
  class_name: string;
  exam_date: string | null;
  num_questions: number;
  marks_per_question: number;
  negative_marks: number;
  pass_mark: number;
  options_per_question: number;
  answer_key: Record<string, string>;
  sheet_count: number;
  created_at: string;
};

export type Result = {
  id: number;
  exam_id: number;
  student_name: string;
  student_id: string;
  status: string;
  score: number;
  correct: number;
  wrong: number;
  unanswered: number;
  answers: Record<string, string>;
  review_questions: number[];
  confidence: number;
  review_required: boolean;
  approved: boolean;
  percentage: number;
  result_status: string;
  error_message: string;
};