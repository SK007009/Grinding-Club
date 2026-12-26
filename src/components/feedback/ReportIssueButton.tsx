import { useId, useState, type FormEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "../../context/AuthContext";
import { useDialogFocus } from "../../lib/useDialogFocus";

type Category = "bug" | "question_error" | "pdf_parse" | "billing" | "feature" | "other";
export interface ReportContext { paperId?: string; questionNumber?: number; source?: "pyq" | "custom_pdf" }
interface Props { category?: Category; context?: ReportContext; label?: string; className?: string }

export function ReportIssueButton({ category = "bug", context, label = "Report issue / feedback", className }: Props) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className={className ?? "text-xs font-semibold text-twilight-muted hover:text-twilight-gold"}
      onClick={(event: MouseEvent<HTMLButtonElement>) => { event.stopPropagation(); setOpen(true); }}>{label}</button>
    {open && <ReportDialog initialCategory={category} context={context} onClose={() => setOpen(false)} />}
  </>;
}

function ReportDialog({ initialCategory, context, onClose }: { initialCategory: Category; context?: ReportContext; onClose: () => void }) {
  const { user, session } = useAuth();
  const [category, setCategory] = useState<Category>(initialCategory);
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState(user?.email ?? "");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const titleId = useId();
  const dialogRef = useDialogFocus(true, onClose);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/report-issue", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ category, message: message.trim(), email: email.trim(), website, pageUrl: window.location.pathname, context }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Could not send your report. Please try again.");
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send your report. Please try again.");
    } finally { setBusy(false); }
  }

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" onClick={(event) => { event.stopPropagation(); if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        onClick={(event) => event.stopPropagation()} className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg border border-twilight-line bg-twilight-surface p-5 text-twilight-ink shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <h2 id={titleId} className="font-display text-lg font-semibold">Report an issue or share feedback</h2>
          <button type="button" aria-label="Close report dialog" onClick={onClose} className="text-xl text-twilight-muted hover:text-twilight-ink">×</button>
        </div>
        {sent ? <div role="status" className="mt-4 text-sm">Thanks for letting us know. Your report has been received.</div> :
          <form onSubmit={submit} className="mt-4 space-y-4">
            {context?.questionNumber && <p className="text-xs text-twilight-muted">Reporting question {context.questionNumber}. {context.paperId ? "The paper and question reference will be included." : "The question number and source will be included."}</p>}
            <label className="block text-sm font-semibold">Category
              <select value={category} onChange={(e) => setCategory(e.target.value as Category)} className="mt-1 block w-full rounded border border-twilight-edge bg-twilight-sunken p-2 text-sm">
                <option value="bug">Website issue</option><option value="question_error">Question or solution</option><option value="pdf_parse">PDF extraction</option><option value="billing">Billing</option><option value="feature">Feature request</option><option value="other">Other</option>
              </select>
            </label>
            <label className="block text-sm font-semibold">Message
              <textarea required minLength={5} maxLength={2000} rows={5} value={message} onChange={(e) => setMessage(e.target.value)} className="mt-1 block w-full rounded border border-twilight-edge bg-twilight-sunken p-2 text-sm" placeholder="Tell us what happened or what you would like to see." />
            </label>
            <label className="block text-sm font-semibold">Email <span className="font-normal text-twilight-muted">(optional, for a reply)</span>
              <input type="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 block w-full rounded border border-twilight-edge bg-twilight-sunken p-2 text-sm" />
            </label>
            <div className="hidden" aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label></div>
            {error && <p role="alert" className="text-sm text-state-not-answered">{error}</p>}
            <p className="text-xs text-twilight-muted">The current page and any question reference shown above are included. Please don’t include passwords or payment details.</p>
            <button type="submit" disabled={busy} className="cbt-btn-primary px-4 py-2 text-sm">{busy ? "Sending…" : "Send report"}</button>
          </form>}
      </div>
    </div>, document.body,
  );
}
