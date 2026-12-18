"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api, Exam } from "../../lib/api";

type DashboardData = {
  teacher_name: string;
  total_exams: number;
  total_students: number;
  total_sheets: number;
  average_marks: number;
  highest_marks: number;
  lowest_marks: number;
  recent_exams: Array<{ id: number; title: string; subject: string; class_name: string; sheet_count: number; created_at: string }>;
  recent_results: Array<{ id: number; exam_id: number; student_name: string; student_id: string; score: number; created_at: string }>;
};

const blankExam = {
  title: "", subject: "", class_name: "", exam_date: "", num_questions: 20,
  marks_per_question: 1, negative_marks: 0.25, pass_mark: 10, options_per_question: 4,
};

export default function DashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(null);
  const [exams, setExams] = useState<Exam[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(blankExam);
  const [key, setKey] = useState<string[]>(Array(20).fill("A"));
  const [keyNotice, setKeyNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [summary, examList] = await Promise.all([
        api<DashboardData>("/api/dashboard"),
        api<Exam[]>("/api/exams"),
      ]);
      setData(summary);
      setExams(examList);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load dashboard");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!localStorage.getItem("smartomr_token")) router.replace("/login");
    else {
      const timer = window.setTimeout(() => { void load(); }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [router, load]);

  function setQuestionCount(count: number) {
    const safe = Math.max(1, Math.min(300, count));
    setForm({ ...form, num_questions: safe, pass_mark: Math.min(form.pass_mark, safe * form.marks_per_question) });
    setKey((current) => Array.from({ length: safe }, (_, index) => current[index] || "A"));
  }

  async function detectKey(file?: File) {
    if (!file) return;
    setKeyNotice("Detecting marks with OpenCV…");
    const body = new FormData();
    body.append("file", file);
    body.append("num_questions", String(form.num_questions));
    body.append("options_per_question", String(form.options_per_question));
    try {
      const detected = await api<{ answers: Record<string, string>; confidence: number; review_required: boolean; detected_questions: number }>("/api/answer-keys/detect", { method: "POST", body });
      setKey((current) => current.map((answer, index) => detected.answers[String(index + 1)] ?? ""));
      setKeyNotice(`Detected ${detected.detected_questions} of ${form.num_questions} answers. ${detected.review_required ? "Please verify the highlighted key manually." : "Please verify before saving."}`);
    } catch (caught) {
      setKeyNotice(caught instanceof Error ? caught.message : "Could not detect answer key");
    }
  }

  async function createExam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const answerKey = Object.fromEntries(key.slice(0, form.num_questions).map((answer, index) => [String(index + 1), answer]));
      const exam = await api<Exam>("/api/exams", {
        method: "POST",
        body: JSON.stringify({ ...form, exam_date: form.exam_date ? new Date(`${form.exam_date}T00:00:00`).toISOString() : null, answer_key: answerKey }),
      });
      router.push(`/exams/${exam.id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create exam");
    } finally {
      setSaving(false);
    }
  }

  const scoreBars = useMemo(() => (data?.recent_results || []).slice(0, 6).reverse(), [data]);

  if (loading) return <div className="loading-screen">Loading your workspace…</div>;
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="/dashboard"><span className="brand-mark">S</span> smartomr</a>
        <div className="nav-caption">WORKSPACE</div>
        <a className="nav-item active" href="/dashboard"><span>◫</span> Overview</a>
        <a className="nav-item" href="#exams"><span>▤</span> Exams <span className="nav-count">{exams.length}</span></a>
        <div className="sidebar-bottom">
          <div className="teacher-card"><span className="avatar">{(data?.teacher_name || "T").slice(0, 1).toUpperCase()}</span><div><strong>{data?.teacher_name || "Teacher"}</strong><small>Workspace</small></div></div>
          <button className="nav-item logout" onClick={() => { localStorage.removeItem("smartomr_token"); router.replace("/login"); }}>↪ <span>Sign out</span></button>
        </div>
      </aside>
      <main className="main-content">
        <header className="topbar"><div><span className="breadcrumb">Workspace /</span> Overview</div><div className="topbar-meta"><span className="status-dot" /> Private teacher workspace</div></header>
        <div className="page-content">
          <div className="page-heading">
            <div><span className="eyebrow">YOUR WORKSPACE</span><h1>Good day, {data?.teacher_name || "teacher"}</h1><p className="muted">A clear picture of your exams and student results.</p></div>
            <button className="button button-primary" onClick={() => { setCreating(!creating); setError(""); }}>＋ Create an exam</button>
          </div>
          {error && !creating && <div className="error-box">{error}</div>}
          {creating && <section className="panel create-panel">
            <div className="panel-heading"><div><h2>Create a new exam</h2><p>Set your marking scheme and enter the correct answers.</p></div><button className="icon-button" onClick={() => setCreating(false)} aria-label="Close">×</button></div>
            <form onSubmit={createExam}>
              <div className="form-grid">
                <label>Exam name<input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Midterm assessment" /></label>
                <label>Subject<input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="e.g. Mathematics" /></label>
                <label>Class / batch<input value={form.class_name} onChange={(e) => setForm({ ...form, class_name: e.target.value })} placeholder="e.g. Class 10A" /></label>
                <label>Exam date<input type="date" value={form.exam_date} onChange={(e) => setForm({ ...form, exam_date: e.target.value })} /></label>
                <label>Questions<input type="number" min={1} max={300} value={form.num_questions} onChange={(e) => setQuestionCount(Number(e.target.value))} /></label>
                <label>Marks per correct answer<input type="number" min={0.01} step="0.05" value={form.marks_per_question} onChange={(e) => setForm({ ...form, marks_per_question: Number(e.target.value) })} /></label>
                <label>Negative marks per wrong answer<input type="number" min={0} step="0.05" value={form.negative_marks} onChange={(e) => setForm({ ...form, negative_marks: Number(e.target.value) })} /></label>
                <label>Pass mark<input type="number" min={0} step="0.5" value={form.pass_mark} onChange={(e) => setForm({ ...form, pass_mark: Number(e.target.value) })} /></label>
                <label>Answer options<select value={form.options_per_question} onChange={(e) => { const count = Number(e.target.value); setForm({ ...form, options_per_question: count }); setKey((items) => items.map((answer) => answer.charCodeAt(0) - 65 < count ? answer : "A")); }}><option value={4}>A–D</option><option value={5}>A–E</option><option value={6}>A–F</option></select></label>
              </div>
              <div className="answer-key-title"><div><h3>Answer key</h3><span className="muted">Choose the correct option for each question.</span></div><div className="answer-key-tools"><label className="button button-secondary key-upload">↑ Detect from image<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void detectKey(event.target.files?.[0])} /></label><span className="pill">{form.num_questions} questions</span></div></div>
              {keyNotice && <div className="notice-box">{keyNotice}</div>}
              <div className="answer-grid">
                {key.slice(0, form.num_questions).map((answer, index) => <label className="answer-cell" key={index}><span>{index + 1}</span><select aria-label={`Correct answer for question ${index + 1}`} value={answer} onChange={(e) => setKey((items) => items.map((item, i) => i === index ? e.target.value : item))}><option value="">Select</option>{Array.from({ length: form.options_per_question }, (_, i) => String.fromCharCode(65 + i)).map((option) => <option key={option}>{option}</option>)}</select></label>)}
              </div>
              {error && <div className="error-box">{error}</div>}
              <div className="form-actions"><button type="button" className="button button-secondary" onClick={() => setCreating(false)}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? "Creating…" : "Create exam & continue"}</button></div>
            </form>
          </section>}

          <section className="stat-grid dashboard-stats">
            <Stat label="Total exams" value={data?.total_exams ?? 0} icon="▤" />
            <Stat label="Students evaluated" value={data?.total_students ?? 0} icon="♙" />
            <Stat label="Sheets checked" value={data?.total_sheets ?? 0} icon="✓" />
            <Stat label="Average score" value={`${data?.average_marks ?? 0}`} icon="↗" />
            <Stat label="Highest score" value={data?.highest_marks ?? 0} icon="↑" />
            <Stat label="Lowest score" value={data?.lowest_marks ?? 0} icon="↓" />
          </section>
          <div className="content-grid">
            <section className="panel chart-panel">
              <div className="panel-heading"><div><h2>Recent performance</h2><p>Scores from your latest checked sheets</p></div><span className="pill subtle">Last {scoreBars.length} results</span></div>
              {scoreBars.length ? <div className="bar-chart" aria-label="Recent student marks chart">{scoreBars.map((result) => {
                const max = Math.max(...scoreBars.map((item) => item.score), 1);
                return <div className="bar-item" key={result.id}><div className="bar-value">{result.score}</div><div className="bar-track"><div className="bar-fill" style={{ height: `${Math.max(4, result.score / max * 100)}%` }} /></div><div className="bar-label">{result.student_name || result.student_id}</div></div>;
              })}</div> : <EmptyState title="No results yet" text="Once you check your first answer sheet, student scores will appear here." />}
            </section>
            <section className="panel recent-panel">
              <div className="panel-heading"><div><h2>Recent activity</h2><p>Latest evaluated students</p></div></div>
              {data?.recent_results.length ? <div className="activity-list">{data.recent_results.map((item) => <a className="activity-row" href={`/results/${item.id}`} key={item.id}><span className="avatar avatar-small">{(item.student_name || "S").slice(0, 1).toUpperCase()}</span><div className="activity-name"><strong>{item.student_name || item.student_id}</strong><small>{item.student_id}</small></div><span className="score-small">{item.score}</span></a>)}</div> : <EmptyState title="Nothing to review" text="Your recent checking history will show up here." />}
            </section>
          </div>
          <section className="panel exams-panel" id="exams">
            <div className="panel-heading"><div><h2>Your exams</h2><p>Manage answer keys and check student sheets.</p></div><span className="pill subtle">{exams.length} total</span></div>
            {exams.length ? <div className="table-scroll"><table><thead><tr><th>EXAM</th><th>CLASS</th><th>QUESTIONS</th><th>SHEETS</th><th>CREATED</th><th /></tr></thead><tbody>{exams.map((exam) => <tr key={exam.id}><td><a className="table-main-link" href={`/exams/${exam.id}`}>{exam.title}</a><span className="table-sub">{exam.subject || "No subject"}</span></td><td>{exam.class_name || "—"}</td><td>{exam.num_questions}</td><td>{exam.sheet_count}</td><td>{new Date(exam.created_at).toLocaleDateString()}</td><td><a className="arrow-link" href={`/exams/${exam.id}`}>Open →</a></td></tr>)}</tbody></table></div> : <EmptyState title="Create your first exam" text="Add an answer key and marking scheme to start checking OMR sheets." action={<button className="button button-secondary" onClick={() => setCreating(true)}>Create an exam</button>} />}
          </section>
          <footer className="footer-note">SmartOMR · Built for careful, transparent checking</footer>
        </div>
      </main>
    </div>
  );
}

function Stat({ label, value, icon }: { label: string; value: string | number; icon: string }) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><span className="stat-icon">{icon}</span></div><strong>{value}</strong><small>All time</small></div>;
}

function EmptyState({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return <div className="empty-state"><div className="empty-icon">▤</div><strong>{title}</strong><p>{text}</p>{action}</div>;
}