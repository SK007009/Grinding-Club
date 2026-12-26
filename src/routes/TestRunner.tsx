import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CbtTestRunner } from "../components/cbt/TestRunner";
import { useAuth } from "../context/AuthContext";
import {
  getPaperById,
  loadPaperById,
  paperMatchesTestId,
} from "../lib/papers";
import type { Paper } from "../types";

export default function TestRunnerRoute() {
  const { testId } = useParams<{ testId: string }>();
  return <PaperRoute key={testId} testId={testId} />;
}

function PaperRoute({ testId }: { testId?: string }) {
  const { user, profile } = useAuth();
  const [paper, setPaper] = useState<Paper | null>(() => getPaperById(testId));
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">(() =>
    getPaperById(testId) ? "ready" : "loading",
  );

  useEffect(() => {
    if (paperMatchesTestId(paper, testId)) {
      setState("ready");
      return;
    }

    // A cached paper for another testId belongs to another route (A1): it is
    // never rendered (see the guard below) and the new id is loaded instead.
    let cancelled = false;
    setState("loading");

    loadPaperById(testId)
      .then((loaded) => {
        if (cancelled) return;
        setPaper(loaded);
        setState(loaded ? "ready" : "missing");
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });

    return () => {
      cancelled = true;
    };
  }, [testId, paper, retry]);

  // A stale paper must never render while its replacement is loading.
  if (state === "loading" || (paper && !paperMatchesTestId(paper, testId))) {
    return (
      <div className="nta-exam-scope flex min-h-screen items-center justify-center p-6">
        <div
          role="status"
          aria-live="polite"
          aria-busy="true"
          className="w-full max-w-3xl"
        >
          <span className="sr-only">Loading paper…</span>
          <div aria-hidden="true" className="animate-pulse space-y-3">
            <div className="h-10 w-full rounded bg-slate-200" />
            <div className="h-6 w-2/3 rounded bg-slate-200" />
            <div className="h-40 w-full rounded bg-slate-100" />
          </div>
        </div>
      </div>
    );
  }

  if (state === "error") return (
    <main className="p-8">
      <h1>The paper could not be loaded</h1>
      <button className="cbt-btn-primary mt-4" onClick={() => setRetry(value => value + 1)}>Retry loading paper</button>
      <Link className="ml-4 underline" to="/pyqs">Browse PYQ papers</Link>
    </main>
  );
  if (!paper) return <TestNotFound testId={testId} />;

  const candidateName =
    profile?.full_name?.trim() ||
    user?.email?.split("@")[0] ||
    "Guest Aspirant";

  // CRITICAL: the NTA exam lives inside its own light-theme scope so the
  // twilight app styles can never bleed into the CBT interface. `key` remounts
  // the whole runner on a paper change, so no session/refs/timers survive.
  return (
    <div className="nta-exam-scope">
      <CbtTestRunner
        key={paper.paperId}
        paper={paper}
        candidateName={candidateName}
      />
    </div>
  );
}

function TestNotFound({ testId }: { testId?: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F6F8FA] p-6">
      <div className="w-full max-w-md rounded-sm border border-[#D0D7DE] bg-white p-6 shadow-sm">
        <h1 className="text-base font-bold text-[#222]">Test not found</h1>
        <p className="mt-2 text-[13px] leading-6 text-slate-600">
          No paper is registered for{" "}
          <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[12px]">
            {testId ?? "(missing id)"}
          </code>
          . PYQ papers are resolved from the CDN manifest; bundled tests are listed
          in <code className="font-mono text-[12px]">src/lib/papers.ts</code>.
        </p>
        <Link
          to="/pyqs"
          className="mt-4 inline-flex rounded bg-[#1976D2] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#1565C0]"
        >
          Browse PYQ papers
        </Link>
      </div>
    </div>
  );
}
