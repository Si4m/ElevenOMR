"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "../../lib/api";

type AuthResponse = { access_token: string; user: { name: string } };

export default function LoginPage() {
  const router = useRouter();
  const [registering, setRegistering] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      const body: Record<string, string> = {
        email: String(form.get("email")),
        password: String(form.get("password")),
      };
      if (registering) body.name = String(form.get("name"));
      const result = await api<AuthResponse>(registering ? "/api/auth/register" : "/api/auth/login", {
        method: "POST",
        body: JSON.stringify(body),
      });
      localStorage.setItem("smartomr_token", result.access_token);
      router.replace("/dashboard");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-layout">
      <section className="auth-intro">
        <Link className="brand brand-light" href="/"> <span className="brand-mark">S</span> smartomr</Link>
        <div className="intro-copy">
          <div className="eyebrow eyebrow-light">LESS PAPERWORK. MORE TEACHING.</div>
          <h1>Results, without<br />the paperwork.</h1>
          <p>Check answer sheets, review every mark, and share results with confidence.</p>
        </div>
        <div className="intro-foot">A clear view of every answer.</div>
      </section>
      <section className="auth-form-wrap">
        <form className="auth-card" onSubmit={submit}>
          <span className="eyebrow">TEACHER WORKSPACE</span>
          <h2>{registering ? "Create your account" : "Welcome back"}</h2>
          <p className="muted">{registering ? "Start managing your exams in one place." : "Sign in to continue to your dashboard."}</p>
          {registering && <label>Your name<input name="name" autoComplete="name" required minLength={1} placeholder="Alex Morgan" /></label>}
          <label>Email address<input name="email" type="email" autoComplete="email" required placeholder="you@school.edu" /></label>
          <label>Password<input name="password" type="password" autoComplete={registering ? "new-password" : "current-password"} required minLength={6} placeholder="At least 6 characters" /></label>
          {error && <div className="error-box" role="alert">{error}</div>}
          <button className="button button-primary button-wide" disabled={busy}>{busy ? "Please wait…" : registering ? "Create account" : "Sign in"}</button>
          <p className="auth-switch">{registering ? "Already have an account?" : "New to SmartOMR?"}{" "}
            <button type="button" className="text-button" onClick={() => { setError(""); setRegistering(!registering); }}>
              {registering ? "Sign in" : "Create account"}
            </button>
          </p>
        </form>
        <div className="auth-note">Your student records are private to your account.</div>
      </section>
    </main>
  );
}