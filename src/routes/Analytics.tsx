import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { SiteHeader } from "../components/layout/SiteHeader";
import { useAuth } from "../context/AuthContext";
import { listAttemptRecords } from "../lib/attempts";
import { listTestAttempts, type TestAttempt } from "../lib/supabase";
import { estimateShiftPercentile } from "../lib/benchmarks";
import { formatDuration } from "../lib/format";

type HistoryItem = {
  id: string;
  title: string;
  date: number;
  score: number;
  maxScore: number;
  accuracy: number;
  time: number | null;
};

function cloudItem(attempt: TestAttempt): HistoryItem {
  const telemetry = attempt.responses_json;
  const duration = !Array.isArray(telemetry) ? telemetry.durationSec : null;
  return {
    id: attempt.id, title: attempt.test_title, date: Date.parse(attempt.created_at),
    score: attempt.score, maxScore: attempt.max_score, accuracy: attempt.accuracy,
    time: typeof duration === "number" && Number.isFinite(duration) ? duration : null,
  };
}

export default function Analytics() {
  const navigate = useNavigate();
  const { user, openAuthModal } = useAuth();
  const [local] = useState<HistoryItem[]>(() => listAttemptRecords().map(a => ({
    id: a.attemptId, title: a.testTitle, date: a.submittedAt, score: a.score,
    maxScore: a.maxScore, accuracy: a.accuracy, time: a.timeSeconds,
  })));
  const [cloud, setCloud] = useState<HistoryItem[]>([]);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setCloud([]);
    setError(false);
    if (user?.id) {
      void listTestAttempts(user.id).then(rows => {
        if (active) setCloud(rows.map(cloudItem));
      }).catch(() => { if (active) setError(true); });
    }
    return () => { active = false; };
  }, [user?.id]);
  const attempts = useMemo(() => {
    const merged = new Map(cloud.map(a => [a.id, a]));
    for (const a of local) merged.set(a.id, a);
    return [...merged.values()].sort((a, b) => b.date - a.date);
  }, [local, cloud]);
  const current = attempts.find(a => a.id === selected) ?? attempts[0];
  const percentile = current ? estimateShiftPercentile(current.score, current.title, current.maxScore) : null;

  return (
    <div className="min-h-screen bg-twilight-bg text-twilight-ink">
      <SiteHeader />
      <main className="mx-auto w-full max-w-[1000px] px-5 py-12">
        <p className="text-[10px] uppercase tracking-[0.3em] text-twilight-gold">Analytics</p>
        <h1 className="mt-2 font-display text-2xl font-semibold sm:text-3xl">Attempt history</h1>
        {error && <p role="alert" className="mt-3 text-sm text-twilight-muted">Cloud history could not be loaded. Local attempts are still available.</p>}
        {!current ? (
          <div className="glass-card mt-8 p-8">
            <h2>No submitted tests yet</h2>
            <p className="mt-2 text-sm text-twilight-muted">Complete a test to see your score, accuracy, time and estimated percentile here.</p>
            <button className="cbt-btn-secondary mt-4" onClick={() => navigate("/pyqs")}>Browse PYQ bank</button>
            {!user && <button className="cbt-btn-secondary ml-2" onClick={() => openAuthModal("signin")}>Sign in</button>}
          </div>
        ) : (
          <>
            <div role="tablist" aria-label="Attempted tests" className="mt-8 flex gap-2 overflow-x-auto pb-3">
              {attempts.map(a => (
                <button key={a.id} role="tab" aria-selected={a.id === current.id}
                  aria-controls="attempt-panel" onClick={() => setSelected(a.id)}
                  className={a.id === current.id ? "cbt-btn-primary shrink-0" : "cbt-btn-secondary shrink-0"}>
                  {a.title} · {new Date(a.date).toLocaleDateString()}
                </button>
              ))}
            </div>
            <section id="attempt-panel" role="tabpanel" className="glass-card mt-3 p-6">
              <h2 className="text-xl font-medium">{current.title}</h2>
              <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                {[
                  ["Score", current.score + " / " + current.maxScore],
                  ["Estimated percentile", percentile === null ? "Unavailable" : percentile.toFixed(2) + "%ile"],
                  ["Accuracy", current.accuracy.toFixed(1) + "%"],
                  ["Time taken", current.time === null ? "Unavailable" : formatDuration(current.time)],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg border border-twilight-line p-4">
                    <p className="text-xs text-twilight-muted">{label}</p>
                    <p className="mt-2 text-xl">{value}</p>
                  </div>
                ))}
              </div>
              <Link className="cbt-btn-secondary mt-5 inline-block" to={"/analysis/" + current.id}>Open detailed analysis</Link>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
