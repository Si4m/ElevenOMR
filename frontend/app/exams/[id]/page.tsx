"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { useParams, useRouter } from "next/navigation";
import { API_URL, api, Exam, Result } from "../../../lib/api";

type Analytics = {
  student_count: number;
  average: number;
  highest: number;
  lowest: number;
  pass_count: number;
  fail_count: number;
  questions: Array<{ question: number; correct: number; incorrect: number; unanswered: number; correct_percent: number }>;
};
type ExamForm = Omit<Exam, "id" | "created_at" | "sheet_count" | "answer_key" | "exam_date"> & { exam_date: string };

export default function ExamPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [exam, setExam] = useState<Exam | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [editForm, setEditForm] = useState<ExamForm | null>(null);
  const [editKey, setEditKey] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [savingExam, setSavingExam] = useState(false);
  const [selected, setSelected] = useState<Result | null>(null);
  const [imageUrl, setImageUrl] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [identities, setIdentities] = useState<Array<{ student_name: string; student_id: string }>>([]);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfIdentities, setPdfIdentities] = useState<Array<{ student_name: string; student_id: string }>>([]);
  const [pdfChecking, setPdfChecking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");

  const load = useCallback(async () => {
    try {
      const [examData, resultData, stats] = await Promise.all([
        api<Exam>(`/api/exams/${id}`),
        api<Result[]>(`/api/exams/${id}/results`),
        api<Analytics>(`/api/exams/${id}/analytics`),
      ]);
      setExam(examData);
      setEditForm({
        title: examData.title,
        subject: examData.subject,
        class_name: examData.class_name,
        exam_date: examData.exam_date?.slice(0, 10) || "",
        num_questions: examData.num_questions,
        marks_per_question: examData.marks_per_question,
        negative_marks: examData.negative_marks,
        pass_mark: examData.pass_mark,
        options_per_question: examData.options_per_question,
      });
      setEditKey(Array.from({ length: examData.num_questions }, (_, index) => examData.answer_key[String(index + 1)] || "A"));
      setResults(resultData);
      setAnalytics(stats);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load exam");
    }
  }, [id]);

  useEffect(() => {
    if (!localStorage.getItem("smartomr_token")) router.replace("/login");
    else {
      const timer = window.setTimeout(() => { void load(); }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [router, load]);
  useEffect(() => {
    let activeUrl = "";
    let cancelled = false;
    if (selected) {
      const token = localStorage.getItem("smartomr_token");
      void fetch(`${API_URL}/api/exams/${id}/sheets/${selected.id}/image`, { headers: { Authorization: `Bearer ${token}` } })
        .then(async (response) => {
          if (!response.ok) throw new Error("Could not load the uploaded sheet image");
          const url = URL.createObjectURL(await response.blob());
          if (cancelled) URL.revokeObjectURL(url);
          else { activeUrl = url; setImageUrl(url); }
        })
        .catch((caught: Error) => setError(caught.message));
    }
    return () => { cancelled = true; if (activeUrl) URL.revokeObjectURL(activeUrl); setImageUrl(""); };
  }, [id, selected]);

  function onFiles(event: ChangeEvent<HTMLInputElement>) {
    const chosen = Array.from(event.target.files || []);
    setFiles(chosen);
    setIdentities(chosen.map((file) => ({ student_name: file.name.replace(/\.[^.]+$/, ""), student_id: "" })));
    setError("");
  }

  function updateIdentity(index: number, field: "student_name" | "student_id", value: string) {
    setIdentities((rows) => rows.map((row, i) => i === index ? { ...row, [field]: value } : row));
  }

  async function onPdfFile(file?: File) {
    setPdfFile(file || null);
    setPdfIdentities([]);
    if (!file) return;
    setPdfChecking(true);
    setError("");
    const body = new FormData();
    body.append("file", file);
    try {
      const { pages } = await api<{ pages: number }>(`/api/exams/${id}/sheets/pdf-page-count`, { method: "POST", body });
      setPdfIdentities(Array.from({ length: pages }, (_, index) => ({
        student_name: `${file.name.replace(/\.pdf$/i, "")} · page ${index + 1}`,
        student_id: "",
      })));
    } catch (caught) {
      setPdfFile(null);
      setError(caught instanceof Error ? caught.message : "Could not read PDF");
    } finally {
      setPdfChecking(false);
    }
  }

  function updatePdfIdentity(index: number, field: "student_name" | "student_id", value: string) {
    setPdfIdentities((rows) => rows.map((row, i) => i === index ? { ...row, [field]: value } : row));
  }

  async function uploadSheets(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!files.length) return;
    setUploading(true);
    setError("");
    const body = new FormData();
    files.forEach((file) => body.append("files", file));
    identities.forEach((identity) => {
      body.append("student_names", identity.student_name);
      body.append("student_ids", identity.student_id);
    });
    try {
      await api<Result[]>(`/api/exams/${id}/sheets/upload`, { method: "POST", body });
      setFiles([]);
      setIdentities([]);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not process sheets");
    } finally {
      setUploading(false);
    }
  }

  async function uploadPdf(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pdfFile) return;
    setUploadingPdf(true);
    setError("");
    const body = new FormData();
    body.append("file", pdfFile);
    pdfIdentities.forEach((identity) => {
      body.append("student_names", identity.student_name);
      body.append("student_ids", identity.student_id);
    });
    try {
      await api<Result[]>(`/api/exams/${id}/sheets/upload-pdf`, { method: "POST", body });
      setPdfFile(null);
      setPdfIdentities([]);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not process PDF");
    } finally {
      setUploadingPdf(false);
    }
  }

  async function saveExam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!exam || !editForm) return;
    setSavingExam(true);
    setError("");
    try {
      await api<Exam>(`/api/exams/${exam.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...editForm,
          exam_date: editForm.exam_date ? new Date(`${editForm.exam_date}T00:00:00`).toISOString() : null,
          answer_key: Object.fromEntries(editKey.slice(0, editForm.num_questions).map((answer, index) => [String(index + 1), answer])),
        }),
      });
      setEditing(false);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update exam settings");
    } finally {
      setSavingExam(false);
    }
  }

  async function exportCsv() {
    setError("");
    try {
      const token = localStorage.getItem("smartomr_token");
      const response = await fetch(`${API_URL}/api/exams/${id}/export.csv`, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error("Could not export results");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `exam-${id}-results.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not export results");
    }
  }

  const filtered = useMemo(() => results.filter((result) => {
    const matchesText = `${result.student_name} ${result.student_id}`.toLowerCase().includes(query.toLowerCase());
    const matchesFilter = filter === "all" || (filter === "review" ? result.review_required : filter === "pass" ? result.result_status === "pass" : result.result_status === "fail");
    return matchesText && matchesFilter;
  }), [results, query, filter]);

  if (!exam) return <div className="loading-screen">{error || "Loading exam…"}</div>;
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="/dashboard"><span className="brand-mark">S</span> smartomr</a>
        <div className="nav-caption">WORKSPACE</div>
        <a className="nav-item" href="/dashboard"><span>◫</span> Overview</a>
        <a className="nav-item active" href="/dashboard#exams"><span>▤</span> Exams</a>
        <div className="sidebar-bottom"><button className="nav-item logout" onClick={() => { localStorage.removeItem("smartomr_token"); router.replace("/login"); }}>↪ <span>Sign out</span></button></div>
      </aside>
      <main className="main-content">
        <header className="topbar"><div><a className="breadcrumb" href="/dashboard">Workspace / Exams /</a> {exam.title}</div><button className="button button-secondary button-small" onClick={exportCsv}>↓ Export CSV</button></header>
        <div className="page-content">
          <div className="page-heading"><div><span className="eyebrow">{exam.subject || "EXAM"}{exam.class_name ? ` · ${exam.class_name}` : ""}</span><h1>{exam.title}</h1><p className="muted">{exam.num_questions} questions · +{exam.marks_per_question} correct · −{exam.negative_marks} incorrect · Pass mark {exam.pass_mark}</p></div><div className="heading-actions"><button className="button button-secondary" onClick={() => setEditing(!editing)}>{editing ? "Close settings" : "Edit exam setup"}</button><a className="button button-secondary" href="/dashboard">← All exams</a></div></div>
          {error && <div className="error-box" role="alert">{error}</div>}
          {editing && editForm && <section className="panel edit-exam-panel"><div className="panel-heading"><div><h2>Edit exam configuration</h2><p>Saving updates the answer key and recalculates every existing result.</p></div></div>
            <form onSubmit={saveExam}>
              <div className="form-grid">
                <label>Exam name<input required value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} /></label>
                <label>Subject<input value={editForm.subject} onChange={(e) => setEditForm({ ...editForm, subject: e.target.value })} /></label>
                <label>Class / batch<input value={editForm.class_name} onChange={(e) => setEditForm({ ...editForm, class_name: e.target.value })} /></label>
                <label>Exam date<input type="date" value={editForm.exam_date} onChange={(e) => setEditForm({ ...editForm, exam_date: e.target.value })} /></label>
                <label>Questions<input type="number" min={1} max={300} value={editForm.num_questions} onChange={(e) => { const count = Math.max(1, Math.min(300, Number(e.target.value))); setEditForm({ ...editForm, num_questions: count, pass_mark: Math.min(editForm.pass_mark, count * editForm.marks_per_question) }); setEditKey((items) => Array.from({ length: count }, (_, index) => items[index] || "A")); }} /></label>
                <label>Marks per correct answer<input type="number" min={0.01} step="0.05" value={editForm.marks_per_question} onChange={(e) => setEditForm({ ...editForm, marks_per_question: Number(e.target.value) })} /></label>
                <label>Negative marks per wrong answer<input type="number" min={0} step="0.05" value={editForm.negative_marks} onChange={(e) => setEditForm({ ...editForm, negative_marks: Number(e.target.value) })} /></label>
                <label>Pass mark<input type="number" min={0} step="0.5" value={editForm.pass_mark} onChange={(e) => setEditForm({ ...editForm, pass_mark: Number(e.target.value) })} /></label>
                <label>Answer options<select value={editForm.options_per_question} onChange={(e) => { const count = Number(e.target.value); setEditForm({ ...editForm, options_per_question: count }); setEditKey((items) => items.map((answer) => answer.charCodeAt(0) - 65 < count ? answer : "A")); }}><option value={4}>A–D</option><option value={5}>A–E</option><option value={6}>A–F</option></select></label>
              </div>
              <div className="answer-key-title"><div><h3>Correct answers</h3><span className="muted">Check the full key before saving.</span></div></div>
              <div className="answer-grid">{editKey.map((answer, index) => <label className="answer-cell" key={index}><span>{index + 1}</span><select aria-label={`Correct answer for question ${index + 1}`} value={answer} onChange={(e) => setEditKey((items) => items.map((item, i) => i === index ? e.target.value : item))}><option value="">Select</option>{Array.from({ length: editForm.options_per_question }, (_, i) => String.fromCharCode(65 + i)).map((option) => <option key={option}>{option}</option>)}</select></label>)}</div>
              <div className="form-actions"><span className="muted">All results will be recalculated from saved student responses.</span><button className="button button-primary" disabled={savingExam}>{savingExam ? "Saving…" : "Save and recalculate"}</button></div>
            </form>
          </section>}
          <section className="stat-grid exam-stats">
            <Stat label="Students checked" value={analytics?.student_count ?? 0} />
            <Stat label="Average score" value={analytics?.average ?? 0} />
            <Stat label="Highest score" value={analytics?.highest ?? 0} />
            <Stat label="Pass / fail" value={`${analytics?.pass_count ?? 0} / ${analytics?.fail_count ?? 0}`} />
          </section>
          <section className="panel upload-panel">
            <div className="panel-heading"><div><h2>Check answer sheets</h2><p>Upload individual JPG, PNG, or WebP scans. Up to 100 sheets, 20 MB each.</p></div><span className="pill">OpenCV detection</span></div>
            <form onSubmit={uploadSheets}>
              <label className="dropzone"><span className="upload-symbol">↑</span><strong>Choose scanned answer sheets</strong><small>JPG, PNG or WebP · images stay private to your workspace</small><input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={onFiles} /></label>
              {files.length > 0 && <div className="upload-rows">{files.map((file, index) => <div className="upload-row" key={`${file.name}-${index}`}><span className="file-chip">IMG</span><span className="upload-filename">{file.name}</span><input aria-label={`Student name for ${file.name}`} placeholder="Student name" value={identities[index]?.student_name || ""} onChange={(e) => updateIdentity(index, "student_name", e.target.value)} /><input aria-label={`Student ID for ${file.name}`} required placeholder="Student ID / roll no." value={identities[index]?.student_id || ""} onChange={(e) => updateIdentity(index, "student_id", e.target.value)} /></div>)}</div>}
              <div className="form-actions"><span className="muted">{uploading ? `Processing batch of ${files.length} sheets…` : files.length ? `${files.length} file${files.length === 1 ? "" : "s"} selected` : "Detections marked for review when uncertain."}</span><button className="button button-primary" disabled={uploading || !files.length}>{uploading ? "Processing sheets…" : "Run OMR check"}</button></div>
            </form>
            <div className="pdf-uploader">
              <div><h3>Or upload a scanned PDF</h3><p className="muted">Each page is treated as one student sheet. Add a unique student ID for every page.</p></div>
              <form onSubmit={uploadPdf}>
                <label className="pdf-file-button">Choose PDF<input type="file" accept="application/pdf,.pdf" onChange={(event) => void onPdfFile(event.target.files?.[0])} /></label>
                {pdfChecking && <span className="muted">Reading PDF pages…</span>}
                {pdfFile && <span className="pdf-filename">{pdfFile.name}</span>}
                {pdfIdentities.length > 0 && <div className="upload-rows">{pdfIdentities.map((identity, index) => <div className="upload-row pdf-row" key={index}><span className="file-chip">P{index + 1}</span><span className="upload-filename">Page {index + 1}</span><input aria-label={`Student name for PDF page ${index + 1}`} placeholder="Student name" value={identity.student_name} onChange={(e) => updatePdfIdentity(index, "student_name", e.target.value)} /><input aria-label={`Student ID for PDF page ${index + 1}`} required placeholder="Student ID / roll no." value={identity.student_id} onChange={(e) => updatePdfIdentity(index, "student_id", e.target.value)} /></div>)}</div>}
                {pdfIdentities.length > 0 && <div className="form-actions"><span className="muted">{uploadingPdf ? `Processing ${pdfIdentities.length} PDF pages…` : `${pdfIdentities.length} page${pdfIdentities.length === 1 ? "" : "s"} queued`}</span><button className="button button-primary" disabled={uploadingPdf || uploading}>{uploadingPdf ? "Processing PDF pages…" : "Check PDF sheets"}</button></div>}
              </form>
            </div>
          </section>
          <section className="panel results-panel">
            <div className="panel-heading"><div><h2>Student results</h2><p>Results are ranked by score. Review flagged detections before approval.</p></div><div className="result-tools"><input aria-label="Search students" className="search-input" placeholder="Search name or ID…" value={query} onChange={(e) => setQuery(e.target.value)} /><select aria-label="Filter results" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="all">All results</option><option value="review">Needs review</option><option value="pass">Passed</option><option value="fail">Not passed</option></select></div></div>
            {filtered.length ? <div className="table-scroll"><table><thead><tr><th>STUDENT</th><th>CORRECT</th><th>WRONG</th><th>BLANK</th><th>SCORE</th><th>STATUS</th><th>REVIEW</th><th /></tr></thead><tbody>{filtered.map((result, index) => <tr key={result.id}><td><button className="table-main-link" onClick={() => router.push(`/results/${result.id}`)}>{result.student_name || result.student_id}</button><span className="table-sub">{result.student_id}{index === 0 && results.length > 1 ? " · Top score" : ""}</span></td><td>{result.correct}</td><td>{result.wrong}</td><td>{result.unanswered}</td><td className="score-cell">{result.score} <small>({result.percentage}%)</small></td><td><span className={`status-pill ${result.result_status}`}>{result.result_status}</span></td><td>{result.review_required ? <span className="review-pill">Review</span> : result.approved ? <span className="approved-pill">Approved</span> : <span className="muted">—</span>}</td><td><button className="arrow-link" onClick={() => setSelected(result)}>Review →</button></td></tr>)}</tbody></table></div> : <EmptyState title={results.length ? "No matching students" : "No sheets checked yet"} text={results.length ? "Change your search or filter." : "Upload a batch of answer sheets to see scores and analytics here."} />}
          </section>
          {analytics?.questions.length ? <section className="panel question-panel"><div className="panel-heading"><div><h2>Question performance</h2><p>Percentage of checked students selecting the correct answer.</p></div></div><div className="question-list">{analytics.questions.map((question) => <div className="question-row" key={question.question}><span className="question-number">Q{question.question}</span><div className="question-progress"><div style={{ width: `${question.correct_percent}%` }} /></div><strong>{question.correct_percent}%</strong><small>{question.incorrect} incorrect</small></div>)}</div></section> : null}
          <footer className="footer-note">SmartOMR · Teacher review remains part of every reliable result</footer>
        </div>
      </main>
      {selected && <ReviewPanel
        exam={exam}
        result={selected}
        imageUrl={imageUrl}
        onClose={() => setSelected(null)}
        onSaved={async () => { setSelected(null); await load(); }}
        onError={setError}
      />}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><span className="stat-icon">↗</span></div><strong>{value}</strong><small>Current exam</small></div>;
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="empty-state"><div className="empty-icon">▤</div><strong>{title}</strong><p>{text}</p></div>;
}

function ReviewPanel({ exam, result, imageUrl, onClose, onSaved, onError }: {
  exam: Exam; result: Result; imageUrl: string; onClose: () => void; onSaved: () => Promise<void>; onError: (message: string) => void;
}) {
  const [answers, setAnswers] = useState(result.answers);
  const [name, setName] = useState(result.student_name);
  const [studentId, setStudentId] = useState(result.student_id);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const options = Array.from({ length: exam.options_per_question }, (_, i) => String.fromCharCode(65 + i));
  async function save(approve: boolean) {
    setBusy(true);
    setMessage("");
    try {
      await api(`/api/exams/${exam.id}/sheets/${result.id}`, {
        method: "PATCH",
        body: JSON.stringify({ student_name: name, student_id: studentId, answers }),
      });
      if (approve) await api(`/api/exams/${exam.id}/sheets/${result.id}/approve`, { method: "POST" });
      await onSaved();
    } catch (caught) {
      const text = caught instanceof Error ? caught.message : "Could not save result";
      setMessage(text);
      onError(text);
    } finally {
      setBusy(false);
    }
  }
  const currentScore = useMemo(() => {
    let correct = 0;
    let wrong = 0;
    for (let q = 1; q <= exam.num_questions; q++) {
      const value = answers[String(q)] || "";
      if (!value) continue;
      if (value === exam.answer_key[String(q)]) correct++;
      else wrong++;
    }
    return correct * exam.marks_per_question - wrong * exam.negative_marks;
  }, [answers, exam]);
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="review-modal" role="dialog" aria-modal="true" aria-labelledby="review-title">
      <div className="review-header"><div><span className="eyebrow">RESULT REVIEW · {result.student_id}</span><h2 id="review-title">Review detected answers</h2><p className="muted">Check the scan and correct any uncertain marks.</p></div><button className="icon-button" onClick={onClose} aria-label="Close review">×</button></div>
      <div className="review-body">
        <div className="review-image-wrap">{imageUrl ? <ReviewImage src={imageUrl} alt={`Uploaded answer sheet for ${result.student_name}`} /> : <div className="image-loading">Loading private scan…</div>}</div>
        <div className="review-answers">
          <div className="review-identities"><label>Student name<input value={name} onChange={(e) => setName(e.target.value)} /></label><label>Student ID<input value={studentId} onChange={(e) => setStudentId(e.target.value)} /></label></div>
          <div className="live-score"><span>Recalculated score</span><strong>{currentScore} <small>/ {exam.num_questions * exam.marks_per_question}</small></strong></div>
          <div className="answer-review-grid">{Array.from({ length: exam.num_questions }, (_, i) => {
            const q = String(i + 1);
            const changed = (answers[q] || "") !== (result.answers[q] || "");
            const correct = answers[q] === exam.answer_key[q];
            const needsReview = result.review_questions?.includes(i + 1);
            return <label className={`review-answer ${needsReview || !answers[q] || changed ? "uncertain" : correct ? "is-correct" : "is-wrong"}`} key={q}><span>Q{i + 1}</span><select aria-label={`Answer for question ${i + 1}`} value={answers[q] || ""} onChange={(e) => setAnswers({ ...answers, [q]: e.target.value })}><option value="">Blank</option>{options.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>;
          })}</div>
          {message && <div className="error-box">{message}</div>}
        </div>
      </div>
      <div className="review-footer"><span className="muted">Changes update the score immediately when saved.</span><div><button className="button button-secondary" onClick={onClose}>Cancel</button><button className="button button-secondary" disabled={busy} onClick={() => void save(false)}>{busy ? "Saving…" : "Save corrections"}</button><button className="button button-primary" disabled={busy} onClick={() => void save(true)}>Save & approve</button></div></div>
    </section>
  </div>;
}

function ReviewImage({ src, alt }: { src: string; alt: string }) {
  return <Image src={src} alt={alt} width={1100} height={1400} unoptimized />;
}