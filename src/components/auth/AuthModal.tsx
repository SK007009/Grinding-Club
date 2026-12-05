import { useEffect, useState, type FormEvent } from "react";
import {
  isSupabaseConfigured,
  signInWithGoogle,
  signInWithPassword,
  signUpWithPassword,
} from "../../lib/supabase";

export type AuthMode = "signin" | "signup";

interface AuthModalProps {
  open: boolean;
  mode: AuthMode;
  onClose: () => void;
}

export function AuthModal({ open, mode, onClose }: AuthModalProps) {
  const [tab, setTab] = useState<AuthMode>(mode);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(mode);
    setError(null);
    setMessage(null);
  }, [open, mode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleGoogle = async () => {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await signInWithGoogle(window.location.origin);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in failed.");
      setBusy(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);

    try {
      if (tab === "signup") {
        if (fullName.trim().length < 2) {
          throw new Error("Enter your full name.");
        }
        const result = await signUpWithPassword(
          email.trim(),
          password,
          fullName.trim(),
        );
        if (result.needsEmailConfirmation) {
          setMessage(
            "Account created. Check your email to confirm it, then sign in.",
          );
        } else {
          onClose();
        }
      } else {
        await signInWithPassword(email.trim(), password);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  };

  const isSignup = tab === "signup";

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-twilight-obsidian/80 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-[400px] overflow-hidden rounded-md border border-twilight-line bg-twilight-surface shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 px-5 pb-2 pt-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-twilight-gold">
              GRINDER'S CLUB
            </p>
            <h2 id="auth-title" className="text-[16px] font-bold text-twilight-ink">
              {isSignup ? "Create your account" : "Welcome back"}
            </h2>
            <p className="mt-0.5 text-[11.5px] text-twilight-muted">
              Save attempts, sync devices and unlock Pro analytics.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign-in dialog"
            className="-mr-1 -mt-1 rounded px-1.5 py-0.5 text-lg leading-none text-twilight-faint hover:bg-twilight-sunken hover:text-twilight-body"
          >
            ×
          </button>
        </div>

        <div className="px-5 pb-5">
          {!isSupabaseConfigured && (
            <p className="mb-3 rounded-sm border border-twilight-gold/25 bg-twilight-gold/10 px-2.5 py-2 text-[11.5px] text-twilight-gold-hover">
              Supabase is not configured. Set{" "}
              <code className="font-mono">VITE_SUPABASE_URL</code> and{" "}
              <code className="font-mono">VITE_SUPABASE_ANON_KEY</code>.
            </p>
          )}

          <button
            type="button"
            onClick={handleGoogle}
            disabled={busy || !isSupabaseConfigured}
            className="flex w-full items-center justify-center gap-2 rounded border border-twilight-edge bg-twilight-surface px-3 py-2 text-[12.5px] font-semibold text-twilight-ink hover:bg-twilight-sunken disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span
              aria-hidden
              className="flex h-4 w-4 items-center justify-center rounded-full bg-[#4285F4] text-[10px] font-bold text-twilight-ink"
            >
              G
            </span>
            Continue with Google
          </button>

          <div className="my-3 flex items-center gap-2 text-[10.5px] uppercase tracking-wide text-twilight-faint">
            <span className="h-px flex-1 bg-twilight-surface" />
            or
            <span className="h-px flex-1 bg-twilight-surface" />
          </div>

          <div className="mb-3 grid grid-cols-2 overflow-hidden rounded border border-twilight-line text-[12px] font-semibold">
            {(["signin", "signup"] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => {
                  setTab(value);
                  setError(null);
                  setMessage(null);
                }}
                aria-pressed={tab === value}
                className={`py-1.5 ${
                  tab === value
                    ? "bg-twilight-gold text-twilight-bg"
                    : "bg-twilight-surface text-twilight-body hover:bg-twilight-sunken"
                }`}
              >
                {value === "signin" ? "Sign In" : "Sign Up"}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="space-y-2.5">
            {isSignup && (
              <label className="block text-[11.5px] font-medium text-twilight-body">
                Full name
                <input
                  type="text"
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  placeholder="Your full name"
                  autoComplete="name"
                  className="mt-1 w-full rounded border border-twilight-edge bg-twilight-sunken px-2.5 py-2 text-[13px] text-twilight-ink focus:border-twilight-gold focus:outline-none focus:ring-2 focus:ring-twilight-gold/20"
                />
              </label>
            )}

            <label className="block text-[11.5px] font-medium text-twilight-body">
              Email
              <input
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="mt-1 w-full rounded border border-twilight-edge bg-twilight-sunken px-2.5 py-2 text-[13px] text-twilight-ink focus:border-twilight-gold focus:outline-none focus:ring-2 focus:ring-twilight-gold/20"
              />
            </label>

            <label className="block text-[11.5px] font-medium text-twilight-body">
              Password
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={isSignup ? "At least 6 characters" : "Your password"}
                autoComplete={isSignup ? "new-password" : "current-password"}
                className="mt-1 w-full rounded border border-twilight-edge bg-twilight-sunken px-2.5 py-2 text-[13px] text-twilight-ink focus:border-twilight-gold focus:outline-none focus:ring-2 focus:ring-twilight-gold/20"
              />
            </label>

            {error && (
              <p className="rounded-sm border border-state-not-answered/40 bg-state-not-answered/5 px-2.5 py-1.5 text-[11.5px] text-state-not-answered">
                {error}
              </p>
            )}
            {message && (
              <p className="rounded-sm border border-state-answered/40 bg-state-answered/10 px-2.5 py-1.5 text-[11.5px] text-state-answered">
                {message}
              </p>
            )}

            <button
              type="submit"
              disabled={busy || !isSupabaseConfigured}
              className="w-full rounded bg-twilight-gold px-3 py-2 text-[12.5px] font-semibold text-twilight-bg hover:bg-twilight-gold-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy
                ? "Please wait…"
                : isSignup
                  ? "Create Account"
                  : "Sign In"}
            </button>
          </form>

          <p className="mt-3 text-center text-[11px] text-twilight-muted">
            {isSignup ? "Already have an account?" : "New to Grinder's Club?"}{" "}
            <button
              type="button"
              onClick={() => {
                setTab(isSignup ? "signin" : "signup");
                setError(null);
                setMessage(null);
              }}
              className="font-semibold text-twilight-gold hover:underline"
            >
              {isSignup ? "Sign in" : "Create one"}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
