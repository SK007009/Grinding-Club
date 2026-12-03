import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CbtTestRunner } from "../components/cbt/TestRunner";
import { useAuth } from "../context/AuthContext";
import { getPaperById, loadPaperById } from "../lib/papers";
import type { Paper } from "../types";

export default function TestRunnerRoute() {
  const { testId } = useParams<{ testId: string }>();
  const { user, profile } = useAuth();
  const [paper, setPaper] = useState<Paper | null>(() => getPaperById(testId));
  const [state, setState] = useState<"loading" | "ready" | "missing">(() =>
    getPaperById(testId) ? "ready" : "loading",
  );

  useEffect(() => {
    if (paper) {
      setState("ready");
      return;
    }

    let cancelled = false;
    setState("loading");

    loadPaperById(testId)
      .then((loaded) => {
        if (cancelled) return;
        setPaper(loaded);
        setState(loaded ? "ready" : "missing");
      })
      .catch(() => {
        if (!cancelled) setState("missing");
      });

    return () => {
      cancelled = true;
    };
  }, [testId, paper]);

  if (state === "loading") {
    return (
      <div className="nta-exam-scope flex min-h-screen items-center justify-center p-6">
        <p className="text-[13px] text-[#444]">Loading paper…</p>
      </div>
    );
  }

  if (!paper) return <TestNotFound testId={testId} />;

  const candidateName =
    profile?.full_name?.trim() ||
    user?.email?.split("@")[0] ||
    "Guest Aspirant";

  // CRITICAL: the NTA exam lives inside its own light-theme scope so the
  // twilight app styles can never bleed into the CBT interface.
  return (
    <div className="nta-exam-scope">
      <CbtTestRunner paper={paper} candidateName={candidateName} />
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
          to="/test/sample"
          className="mt-4 inline-flex rounded bg-[#1976D2] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#1565C0]"
        >
          Open the sample paper
        </Link>
      </div>
    </div>
  );
}
