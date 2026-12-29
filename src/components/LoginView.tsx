import { useState } from "react";
import { supabase } from "../lib/supabase";
import { shadowEmail } from "../lib/planner";
import { BriefMark } from "./icons";

/**
 * Sign in with the Planner account (same Supabase project): username + password,
 * mapped to the Planner's shadow email. There's no sign-up here — use the Planner.
 */
export function LoginView() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: shadowEmail(username), password });
    if (error) setError(error.message === "Invalid login credentials" ? "Wrong username or password." : error.message);
    setBusy(false);
  }

  return (
    <Shell>
      <section className="panel panel--raised auth-card" aria-labelledby="h-auth">
        <span className="brackets" aria-hidden="true" />
        <form onSubmit={submit} className="form">
          <h2 className="h2" id="h-auth">
            Welcome back
          </h2>
          <p className="meta">Use your Planner username and password.</p>
          <label className="fld">
            <span className="lbl">Planner username</span>
            <input autoComplete="username" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} required className="input" />
          </label>
          <label className="fld">
            <span className="lbl">Password</span>
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required className="input" />
          </label>
          {error && (
            <p className="err" role="alert">
              <span aria-hidden="true">▲ </span>
              {error}
            </p>
          )}
          <button type="submit" disabled={busy} className="btn btn--primary auth-go">
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </section>
    </Shell>
  );
}

export function SetupNotice() {
  return (
    <Shell>
      <section className="panel pnl auth-card">
        <h2 className="h2">Supabase isn't connected yet</h2>
        <p className="meta">
          Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in <code>.env</code>, run <code>supabase/schema.sql</code> in the
          Supabase SQL Editor, then rebuild.
        </p>
      </section>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="auth">
      <div className="auth-in">
        <div className="auth-brand">
          <BriefMark size={48} className="mk" />
          <h1 className="h1">Daily Brief</h1>
          <p className="meta">Your AI work triage, synced with your Planner</p>
        </div>
        {children}
      </div>
    </main>
  );
}
