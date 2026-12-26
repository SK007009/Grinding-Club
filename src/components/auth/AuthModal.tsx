import { useEffect, useRef, useState, type FormEvent } from "react";
import { BrandWordmark } from "../layout/BrandWordmark";
import { useDialogFocus } from "../../lib/useDialogFocus";
import {
  AUTH_RETURN_PATH_KEY,
  buildOAuthRedirectUrl,
  isSupabaseConfigured,
  mapAuthErrorMessage,
  requestPasswordReset,
  resendSignupConfirmation,
  signInWithGoogle,
  signInWithPassword,
  signUpWithPassword,
  updatePassword,
} from "../../lib/supabase";

export type AuthMode = "signin" | "signup" | "reset" | "update-password";

interface FieldErrors {
  fullName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const fullNameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmPasswordRef = useRef<HTMLInputElement>(null);
  const dialogRef = useDialogFocus(open, onClose);

  useEffect(() => {
    setConfirmationEmail(null);
    setFieldErrors({});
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

  if (!open) return null;

  const clearFieldError = (field: keyof FieldErrors) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  /** Show field-level messages and move focus to the first invalid field. */
  const failValidation = (next: FieldErrors) => {
    setFieldErrors(next);
    setError(null);
    setMessage(null);
    const order: Array<keyof FieldErrors> = [
      "fullName",
      "email",
      "password",
      "confirmPassword",
    ];
    const first = order.find((field) => next[field]);
    const refs = {
      fullName: fullNameRef,
      email: emailRef,
      password: passwordRef,
      confirmPassword: confirmPasswordRef,
    };
    if (first) refs[first].current?.focus();
  };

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
    setConfirmationEmail(null);
    setFieldErrors({});
    const cleanEmail = email.trim();

    if (view === "reset") {
      if (!cleanEmail) {
        failValidation({
          email: "Enter your email to receive the reset link.",
        });
        return;
      }
      if (!EMAIL_PATTERN.test(cleanEmail)) {
        failValidation({ email: "Enter a valid email address." });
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
      if (password.length < 6) {
        failValidation({
          password: "Choose a password with at least 6 characters.",
        });
        return;
      }
      if (password !== confirmPassword) {
        failValidation({ confirmPassword: "Passwords do not match." });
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

    const validation: FieldErrors = {};
    if (view === "signup" && fullName.trim().length < 2) {
      validation.fullName = "Enter your full name.";
    }
    if (!cleanEmail) {
      validation.email = "Enter your email address.";
    } else if (!EMAIL_PATTERN.test(cleanEmail)) {
      validation.email = "Enter a valid email address.";
    }
    if (view === "signup") {
      if (password.length < 6) {
        validation.password = "Choose a password with at least 6 characters.";
      }
    } else if (password.length === 0) {
      validation.password = "Enter your password.";
    }
    if (Object.keys(validation).length > 0) {
      failValidation(validation);
      return;
    }

    setBusy(true);

    try {
      if (view === "signup") {
        const result = await signUpWithPassword(
          cleanEmail,
          password,
          fullName.trim(),
        );
        if (result.needsEmailConfirmation) {
          setConfirmationEmail(cleanEmail);
          setMessage(
            "Check your inbox and spam folder for a confirmation link. If you already confirmed your email, sign in.",
          );
        } else {
          onClose();
        }
      } else {
        await signInWithPassword(cleanEmail, password);
        onClose();
      }
    } catch (err) {
      if (view === "signin" && typeof err === "object" && err !== null &&
          "code" in err && err.code === "email_not_confirmed") {
        setConfirmationEmail(cleanEmail);
      }
      setError(mapAuthErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const resendConfirmation = async () => {
    if (!confirmationEmail) return;
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      await resendSignupConfirmation(confirmationEmail);
      setMessage("Check your inbox for a new confirmation link.");
    } catch (err) {
      setError(mapAuthErrorMessage(err));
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
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className="max-h-full w-full max-w-[400px] overflow-y-auto rounded-md border border-twilight-line bg-twilight-surface shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 px-5 pb-2 pt-4">
          <div>
            <BrandWordmark className="text-[10px] uppercase tracking-[0.16em]" />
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
            aria-describedby={error ? "auth-form-error" : undefined}
            className="space-y-2.5"
          >
            {isSignup && (
              <div>
                <label className="block text-[11.5px] font-medium text-twilight-body">
                  Full name
                  <input
                    ref={fullNameRef}
                    id="auth-full-name"
                    type="text"
                    required
                    minLength={2}
                    value={fullName}
                    aria-invalid={fieldErrors.fullName ? true : undefined}
                    aria-describedby={
                      fieldErrors.fullName ? "auth-full-name-error" : undefined
                    }
                    onChange={(event) => {
                      setFullName(event.target.value);
                      clearFieldError("fullName");
                    }}
                    placeholder="Your full name"
                    autoComplete="name"
                    className={`mt-1 w-full rounded border bg-twilight-sunken px-2.5 py-2 text-[13px] text-twilight-ink focus:outline-none focus:ring-2 ${
                      fieldErrors.fullName
                        ? "border-state-not-answered focus:border-state-not-answered focus:ring-state-not-answered/20"
                        : "border-twilight-edge focus:border-twilight-gold focus:ring-twilight-gold/20"
                    }`}
                  />
                </label>
                {fieldErrors.fullName && (
                  <p
                    id="auth-full-name-error"
                    className="mt-1 text-[11px] font-medium text-state-not-answered"
                  >
                    {fieldErrors.fullName}
                  </p>
                )}
              </div>
            )}

            {showEmail && (
              <div>
                <label className="block text-[11.5px] font-medium text-twilight-body">
                  Email
                  <input
                    ref={emailRef}
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    aria-invalid={fieldErrors.email ? true : undefined}
                    aria-describedby={
                      fieldErrors.email ? "auth-email-error" : undefined
                    }
                    onChange={(event) => {
                      setEmail(event.target.value);
                      setConfirmationEmail(null);
                      clearFieldError("email");
                    }}
                    placeholder="you@example.com"
                    autoComplete="email"
                    className={`mt-1 w-full rounded border bg-twilight-sunken px-2.5 py-2 text-[13px] text-twilight-ink focus:outline-none focus:ring-2 ${
                      fieldErrors.email
                        ? "border-state-not-answered focus:border-state-not-answered focus:ring-state-not-answered/20"
                        : "border-twilight-edge focus:border-twilight-gold focus:ring-twilight-gold/20"
                    }`}
                  />
                </label>
                {fieldErrors.email && (
                  <p
                    id="auth-email-error"
                    className="mt-1 text-[11px] font-medium text-state-not-answered"
                  >
                    {fieldErrors.email}
                  </p>
                )}
              </div>
            )}

            {showPassword && (
              <div>
                <label className="block text-[11.5px] font-medium text-twilight-body">
                  Password
                  <input
                    ref={passwordRef}
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    aria-invalid={fieldErrors.password ? true : undefined}
                    aria-describedby={
                      fieldErrors.password ? "auth-password-error" : undefined
                    }
                    onChange={(event) => {
                      setPassword(event.target.value);
                      clearFieldError("password");
                    }}
                    placeholder={
                      isSignup ? "At least 6 characters" : "Your password"
                    }
                    autoComplete={isSignup ? "new-password" : "current-password"}
                    className={`mt-1 w-full rounded border bg-twilight-sunken px-2.5 py-2 text-[13px] text-twilight-ink focus:outline-none focus:ring-2 ${
                      fieldErrors.password
                        ? "border-state-not-answered focus:border-state-not-answered focus:ring-state-not-answered/20"
                        : "border-twilight-edge focus:border-twilight-gold focus:ring-twilight-gold/20"
                    }`}
                  />
                </label>
                {fieldErrors.password && (
                  <p
                    id="auth-password-error"
                    className="mt-1 text-[11px] font-medium text-state-not-answered"
                  >
                    {fieldErrors.password}
                  </p>
                )}
              </div>
            )}

            {isUpdate && (
              <>
                <div>
                  <label className="block text-[11.5px] font-medium text-twilight-body">
                    New password
                    <input
                      ref={passwordRef}
                      id="auth-new-password"
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      aria-invalid={fieldErrors.password ? true : undefined}
                      aria-describedby={
                        fieldErrors.password ? "auth-password-error" : undefined
                      }
                      onChange={(event) => {
                        setPassword(event.target.value);
                        clearFieldError("password");
                      }}
                      placeholder="At least 6 characters"
                      autoComplete="new-password"
                      className={`mt-1 w-full rounded border bg-twilight-sunken px-2.5 py-2 text-[13px] text-twilight-ink focus:outline-none focus:ring-2 ${
                        fieldErrors.password
                          ? "border-state-not-answered focus:border-state-not-answered focus:ring-state-not-answered/20"
                          : "border-twilight-edge focus:border-twilight-gold focus:ring-twilight-gold/20"
                      }`}
                    />
                  </label>
                  {fieldErrors.password && (
                    <p
                      id="auth-password-error"
                      className="mt-1 text-[11px] font-medium text-state-not-answered"
                    >
                      {fieldErrors.password}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-[11.5px] font-medium text-twilight-body">
                    Confirm new password
                    <input
                      ref={confirmPasswordRef}
                      id="auth-confirm-password"
                      type="password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      aria-invalid={fieldErrors.confirmPassword ? true : undefined}
                      aria-describedby={
                        fieldErrors.confirmPassword
                          ? "auth-confirm-password-error"
                          : undefined
                      }
                      onChange={(event) => {
                        setConfirmPassword(event.target.value);
                        clearFieldError("confirmPassword");
                      }}
                      placeholder="Repeat the new password"
                      autoComplete="new-password"
                      className={`mt-1 w-full rounded border bg-twilight-sunken px-2.5 py-2 text-[13px] text-twilight-ink focus:outline-none focus:ring-2 ${
                        fieldErrors.confirmPassword
                          ? "border-state-not-answered focus:border-state-not-answered focus:ring-state-not-answered/20"
                          : "border-twilight-edge focus:border-twilight-gold focus:ring-twilight-gold/20"
                      }`}
                    />
                  </label>
                  {fieldErrors.confirmPassword && (
                    <p
                      id="auth-confirm-password-error"
                      className="mt-1 text-[11px] font-medium text-state-not-answered"
                    >
                      {fieldErrors.confirmPassword}
                    </p>
                  )}
                </div>
              </>
            )}

            {error && (
              <p
                id="auth-form-error"
                role="alert"
                className="rounded-sm border border-state-not-answered/40 bg-state-not-answered/5 px-2.5 py-1.5 text-[11.5px] text-state-not-answered"
              >
                {error}
              </p>
            )}
            {message && (
              <p role="status" className="rounded-sm border border-state-answered/40 bg-state-answered/10 px-2.5 py-1.5 text-[11.5px] text-state-answered">
                {message}
              </p>
            )}
            {confirmationEmail && (view === "signup" || view === "signin") && (
              <button type="button" disabled={busy} onClick={resendConfirmation}
                className="text-[12px] font-medium text-twilight-gold hover:underline">
                Resend confirmation email
              </button>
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
              {isSignup ? "Already have an account?" : "New to Protests?"}{" "}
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
