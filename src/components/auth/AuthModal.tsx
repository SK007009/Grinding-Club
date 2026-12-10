import { useEffect, useState, type FormEvent } from "react";
import {
  AUTH_RETURN_PATH_KEY,
  buildOAuthRedirectUrl,
  isSupabaseConfigured,
  mapAuthErrorMessage,
  requestPasswordReset,
  signInWithGoogle,
  signInWithPassword,
  signUpWithPassword,
  updatePassword,
} from "../../lib/supabase";

export type AuthMode = "signin" | "signup" | "reset" | "update-password";

interface AuthModalProps {
  open: boolean;
  mode: AuthMode;
  onClose: () => void;
  callbackError?: string | null;
  onClearCallbackError?: () => void;
}

const TITLES: Record<AuthMode, string> = {
  signin: "Welcome back",
  signup: "Create your account",
  reset: "Reset your password",
  "update-password": "Choose a new password",
};

const SUBTITLES: Record<AuthMode, string> = {
  signin: "Save attempts, sync devices and unlock Pro analytics.",
  signup: "Save attempts, sync devices and unlock Pro analytics.",
  reset: "We'll email you a secure link to set a new password.",
  "update-password": "Your recovery link is verified. Set a new password.",
};

export function AuthModal({
  open,
  mode,
  onClose,
  callbackError = null,
  onClearCallbackError,
}: AuthModalProps) {
  const [view, setView] = useState<AuthMode>(mode);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setBusy(false);
      setError(null);
      setMessage(null);
      return;
    }
    setView(mode);
    setError(null);
    setMessage(null);
    setPassword("");
    setConfirmPassword("");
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
      let stored: string | null = null;
      try {
        stored = sessionStorage.getItem(AUTH_RETURN_PATH_KEY);
      } catch {
        stored = null;
      }
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      await signInWithGoogle(
        buildOAuthRedirectUrl(window.location.origin, stored ?? current),
      );
    } catch (err) {
      setError(mapAuthErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setMessage(null);

    if (view === "reset") {
      const cleanEmail = email.trim();
      if (!cleanEmail) {
        setError("Enter your email to receive the reset link.");
        return;
      }
      setBusy(true);
      try {
        await requestPasswordReset(cleanEmail);
        setMessage("Password reset email sent. Check your inbox.");
      } catch (err) {
        setError(mapAuthErrorMessage(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (view === "update-password") {
      if (password.trim().length === 0) {
        setError("Choose a password with at least 6 characters.");
        return;
      }
      if (password.length < 6) {
        setError("Choose a password with at least 6 characters.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }
      setBusy(true);
      try {
        await updatePassword(password);
        onClose();
      } catch (err) {
        setError(mapAuthErrorMessage(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    setBusy(true);

    try {
      if (view === "signup") {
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
      setError(
        err instanceof Error && err.message === "Enter your full name."
          ? err.message
          : mapAuthErrorMessage(err),
      );
    } finally {
      setBusy(false);
    }
  };

  const isSignup = view === "signup";
  const isReset = view === "reset";
  const isUpdate = view === "update-password";
  const showEmail = !isUpdate;
  const showPassword = !isReset && !isUpdate;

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
              {TITLES[view]}
            </h2>
            <p className="mt-0.5 text-[11.5px] text-twilight-muted">
              {SUBTITLES[view]}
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
          {callbackError && (
            <p
              role="alert"
              className="mb-3 flex items-start gap-2 rounded-sm border border-state-not-answered/40 bg-state-not-answered/5 px-2.5 py-2 text-[11.5px] text-state-not-answered"
            >
              <span className="min-w-0 flex-1">{callbackError}</span>
              <button
                type="button"
                aria-label="Dismiss auth error"
                onClick={() => onClearCallbackError?.()}
                className="shrink-0 text-twilight-faint hover:text-twilight-ink"
              >
                ×
              </button>
            </p>
          )}

          {!isSupabaseConfigured && (
            <p className="mb-3 rounded-sm border border-twilight-gold/25 bg-twilight-gold/10 px-2.5 py-2 text-[11.5px] text-twilight-gold-hover">
              Supabase is not configured. Set{" "}
              <code className="font-mono">VITE_SUPABASE_URL</code> and{" "}
              <code className="font-mono">VITE_SUPABASE_ANON_KEY</code>.
            </p>
          )}

          {!isReset && !isUpdate && (
            <>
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
                      setView(value);
                      setError(null);
                      setMessage(null);
                    }}
                    aria-pressed={view === value}
                    className={`py-1.5 ${
                      view === value
                        ? "bg-twilight-gold text-twilight-bg"
                        : "bg-twilight-surface text-twilight-body hover:bg-twilight-sunken"
                    }`}
                  >
                    {value === "signin" ? "Sign In" : "Sign Up"}
                  </button>
                ))}
              </div>
            </>
          )}

          <form
            onSubmit={handleSubmit}
            aria-label="Authentication form"
            className="space-y-2.5"
          >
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

            {showEmail && (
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
            )}

            {showPassword && (
              <label className="block text-[11.5px] font-medium text-twilight-body">
                Password
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={
                    isSignup ? "At least 6 characters" : "Your password"
                  }
                  autoComplete={isSignup ? "new-password" : "current-password"}
                  className="mt-1 w-full rounded border border-twilight-edge bg-twilight-sunken px-2.5 py-2 text-[13px] text-twilight-ink focus:border-twilight-gold focus:outline-none focus:ring-2 focus:ring-twilight-gold/20"
                />
              </label>
            )}

            {isUpdate && (
              <>
                <label className="block text-[11.5px] font-medium text-twilight-body">
                  New password
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="At least 6 characters"
                    autoComplete="new-password"
                    className="mt-1 w-full rounded border border-twilight-edge bg-twilight-sunken px-2.5 py-2 text-[13px] text-twilight-ink focus:border-twilight-gold focus:outline-none focus:ring-2 focus:ring-twilight-gold/20"
                  />
                </label>
                <label className="block text-[11.5px] font-medium text-twilight-body">
                  Confirm new password
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    placeholder="Repeat the new password"
                    autoComplete="new-password"
                    className="mt-1 w-full rounded border border-twilight-edge bg-twilight-sunken px-2.5 py-2 text-[13px] text-twilight-ink focus:border-twilight-gold focus:outline-none focus:ring-2 focus:ring-twilight-gold/20"
                  />
                </label>
              </>
            )}

            {error && (
              <p
                role="alert"
                className="rounded-sm border border-state-not-answered/40 bg-state-not-answered/5 px-2.5 py-1.5 text-[11.5px] text-state-not-answered"
              >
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
                : isReset
                  ? "Send reset link"
                  : isUpdate
                    ? "Update password"
                    : isSignup
                      ? "Create Account"
                      : "Sign In"}
            </button>

            {!isReset && !isUpdate && view === "signin" && (
              <button
                type="button"
                onClick={() => {
                  setView("reset");
                  setError(null);
                  setMessage(null);
                }}
                className="w-full text-center text-[11px] font-medium text-twilight-gold hover:underline"
              >
                Forgot password?
              </button>
            )}
          </form>

          {isReset || isUpdate ? (
            <p className="mt-3 text-center text-[11px] text-twilight-muted">
              <button
                type="button"
                onClick={() => {
                  setView("signin");
                  setError(null);
                  setMessage(null);
                }}
                className="font-semibold text-twilight-gold hover:underline"
              >
                Back to sign in
              </button>
            </p>
          ) : (
            <p className="mt-3 text-center text-[11px] text-twilight-muted">
              {isSignup ? "Already have an account?" : "New to Grinder's Club?"}{" "}
              <button
                type="button"
                onClick={() => {
                  setView(isSignup ? "signin" : "signup");
                  setError(null);
                  setMessage(null);
                }}
                className="font-semibold text-twilight-gold hover:underline"
              >
                {isSignup ? "Sign in" : "Create one"}
              </button>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
