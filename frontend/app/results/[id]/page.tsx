"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api, Exam, Result } from "../../../lib/api";

export default function ResultPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [result, setResult] = useState<Result | null>(null);
  const [exam, setExam] = useState<Exam | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!localStorage.getItem("smartomr_token")) { router.replace("/login"); return; }
    void api<Result>(`/api/results/${id}`).then(async (item) => {
      setResult(item);
      setExam(await api<Exam>(`/api/exams/${item.exam_id}`));
    }).catch((caught) => setError(caught instanceof Error ? caught.message : "Could not load result"));
  }, [id, router]);
  if (!result || !exam) return <div className="loading-screen">{error || "Loading student result…"}</div>;
  return <div className="app-shell">
    <aside className="sidebar"><a className="brand" href="/dashboard"><span className="brand-mark">S</span> smartomr</a><div className="nav-caption">WORKSPACE</div><a className="nav-item" href="/dashboard">◫ <span>Overview</span></a><a className="nav-item active" href={`/exams/${exam.id}`}>▤ <span>Exam results</span></a><div className="sidebar-bottom"><button className="nav-item logout" onClick={() => { localStorage.removeItem("smartomr_token"); router.replace("/login"); }}>↪ <span>Sign out</span></button></div></aside>
    <main className="main-content"><header className="topbar"><div><a className="breadcrumb" href="/dashboard">Workspace /</a> <a className="breadcrumb" href={`/exams/${exam.id}`}>{exam.title} /</a> Student result</div></header>
      <div className="page-content">
        <div className="page-heading"><div><span className="eyebrow">{result.student_id} · {exam.title}</span><h1>{result.student_name || result.student_id}</h1><p className="muted">Individual answer sheet result and answer-by-answer breakdown.</p></div><a className="button button-secondary" href={`/exams/${exam.id}`}>← Back to results</a></div>
        <section className="stat-grid">
          <ResultStat label="Final score" value={`${result.score} / ${exam.num_questions * exam.marks_per_question}`} />
          <ResultStat label="Percentage" value={`${result.percentage}%`} />
          <ResultStat label="Correct answers" value={result.correct} />
          <ResultStat label="Wrong / unanswered" value={`${result.wrong} / ${result.unanswered}`} />
        </section>
        <section className="panel detail-panel"><div className="panel-heading"><div><h2>Answer breakdown</h2><p>Correct answer key compared with the checked response.</p></div><span className={`status-pill ${result.result_status}`}>{result.result_status}</span></div>
          <div className="answer-breakdown">{Array.from({ length: exam.num_questions }, (_, index) => {
            const q = String(index + 1);
            const selected = result.answers[q] || "";
            const right = exam.answer_key[q];
            const kind = !selected ? "blank" : selected === right ? "correct" : "wrong";
            return <div className={`breakdown-card ${kind}`} key={q}><div className="breakdown-top"><span>Question {index + 1}</span><span className={`mini-status ${kind}`}>{kind}</span></div><div className="breakdown-answers"><span>Your answer<strong>{selected || "Blank"}</strong></span>{kind !== "correct" && <span>Correct answer<strong>{right}</strong></span>}</div></div>;
          })}</div>
        </section>
        {result.review_required && <div className="review-notice">This sheet is still marked for teacher review. <a href={`/exams/${exam.id}`}>Open exam results to review it.</a></div>}
      </div>
    </main>
  </div>;
}

function ResultStat({ label, value }: { label: string; value: string | number }) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><span className="stat-icon">✓</span></div><strong>{value}</strong><small>Exam result</small></div>;
}