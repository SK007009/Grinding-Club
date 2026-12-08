import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTheme } from "../../context/ThemeContext";
import {
  defaultTrendMode,
  trendBenchmarkValue,
  trendMax,
  trendSeries,
  trendValue,
  trendWindow,
  type TrendMode,
  type TrendRange,
} from "../../lib/analytics";
import {
  listAttemptRecords,
  updateAttemptRecord,
  type AttemptRecord,
} from "../../lib/attempts";
import {
  fetchShiftBenchmark,
  getCachedBenchmark,
  getOfficialShiftBenchmark,
  normalizeShiftKey,
  saveCachedBenchmark,
  type ShiftBenchmark,
} from "../../lib/benchmarks";

const SCORE_COLOR = "#3B82F6";
const GOLD_COLOR = "#D8B586";

interface TrendPoint {
  attempt: AttemptRecord;
  shiftKey: string;
  benchmark: ShiftBenchmark | null;
}

function chronologicalAttempts(): AttemptRecord[] {
  return listAttemptRecords()
    .slice()
    .sort((a, b) => a.submittedAt - b.submittedAt);
}

function shiftKeyFor(attempt: AttemptRecord): string {
  return attempt.p99ShiftKey || normalizeShiftKey(attempt.testTitle);
}

function benchmarkFromRecord(
  attempt: AttemptRecord,
  shiftKey: string,
): ShiftBenchmark | null {
  if (typeof attempt.p99Score !== "number" || !Number.isFinite(attempt.p99Score)) {
    return null;
  }

  return {
    shiftKey,
    p99Score: Math.round(attempt.p99Score),
    p95Score:
      typeof attempt.p95Score === "number" ? Math.round(attempt.p95Score) : null,
    p90Score:
      typeof attempt.p90Score === "number" ? Math.round(attempt.p90Score) : null,
    sourceTitle: attempt.p99SourceTitle ?? null,
    sourceUrl: attempt.p99SourceUrl ?? null,
    isEstimated: Boolean(attempt.p99IsEstimated),
    cached: true,
  };
}

function applyBenchmarkToAttempts(
  records: AttemptRecord[],
  shiftKey: string,
  benchmark: ShiftBenchmark,
): void {
  for (const attempt of records) {
    if (shiftKeyFor(attempt) !== shiftKey) continue;
    updateAttemptRecord(attempt.attemptId, (record) => ({
      ...record,
      p99Score: benchmark.p99Score,
      p95Score: benchmark.p95Score,
      p90Score: benchmark.p90Score,
      p99SourceTitle: benchmark.sourceTitle,
      p99SourceUrl: benchmark.sourceUrl,
      p99IsEstimated: benchmark.isEstimated,
      p99ShiftKey: shiftKey,
    }));
  }
}

function shortDate(value: number): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function cardClass(isLight: boolean): string {
  return `rounded-2xl border p-4 backdrop-blur ${
    isLight
      ? "border-[#0E74B8]/15 bg-white/80 shadow-[0_18px_40px_-32px_rgba(14,34,56,0.35)]"
      : "border-white/8 bg-[#121C29]/80 shadow-[0_18px_50px_-34px_rgba(0,0,0,0.9)]"
  }`;
}

export function ScoreTrendChart({
  activeAttemptId,
}: {
  activeAttemptId?: string;
}) {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const navigate = useNavigate();

  const [mode, setMode] = useState<TrendMode>(() => {
    const open = chronologicalAttempts().find(
      (attempt) => attempt.attemptId === activeAttemptId,
    );
    return defaultTrendMode(open ?? null);
  });
  const [range, setRange] = useState<TrendRange>("last10");

  const [attempts, setAttempts] = useState<AttemptRecord[]>(() =>
    chronologicalAttempts(),
  );
  const [benchmarks, setBenchmarks] = useState<Record<string, ShiftBenchmark>>(
    {},
  );
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const records = chronologicalAttempts();
    setAttempts(records);
    setError(null);
    setFetching(false);

    const nextBenchmarks: Record<string, ShiftBenchmark> = {};
    const pending = new Map<
      string,
      { shiftKey: string; paperTitle: string; maxScore: number }
    >();

    for (const attempt of records) {
      const shiftKey = shiftKeyFor(attempt);
      // Verified 2026 tables resolve first: no cache read, no /api/fetch-p99.
      const official = getOfficialShiftBenchmark(shiftKey, attempt.maxScore);
      const cached = official
        ? null
        : getCachedBenchmark(shiftKey, attempt.maxScore);
      const stored = benchmarkFromRecord(attempt, shiftKey);
      const benchmark = official ?? cached ?? stored;

      if (benchmark) {
        nextBenchmarks[shiftKey] = benchmark;
        if (!official && !cached) saveCachedBenchmark(benchmark);
        applyBenchmarkToAttempts(records, shiftKey, benchmark);
        continue;
      }

      if (!pending.has(shiftKey)) {
        pending.set(shiftKey, {
          shiftKey,
          paperTitle: attempt.testTitle,
          maxScore: attempt.maxScore,
        });
      }
    }

    if (cancelled) return;
    setBenchmarks(nextBenchmarks);

    if (pending.size === 0) {
      return () => {
        cancelled = true;
      };
    }

    setFetching(true);
    void (async () => {
      for (const item of pending.values()) {
        if (cancelled) return;

        try {
          const benchmark = await fetchShiftBenchmark(item);
          if (cancelled) return;

          setBenchmarks((previous) => ({
            ...previous,
            [item.shiftKey]: benchmark,
          }));
          applyBenchmarkToAttempts(records, item.shiftKey, benchmark);
        } catch (err) {
          if (!cancelled) {
            setError(
              err instanceof Error
                ? err.message
                : "Could not fetch the 99%ile cutoff.",
            );
          }
        }
      }

      if (!cancelled) setFetching(false);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const points = useMemo<TrendPoint[]>(() => {
    const newestFirst = attempts
      .slice()
      .sort((a, b) => b.submittedAt - a.submittedAt);

    return trendWindow(trendSeries(newestFirst, mode), range)
      .slice()
      .sort((a, b) => a.submittedAt - b.submittedAt)
      .map((attempt) => {
        const shiftKey = shiftKeyFor(attempt);
        return {
          attempt,
          shiftKey,
          benchmark:
            benchmarks[shiftKey] ?? benchmarkFromRecord(attempt, shiftKey),
        };
      });
  }, [attempts, benchmarks, mode, range]);

  const refreshBenchmark = async () => {
    // Refresh the dot under the cursor, or the newest attempt when nothing is
    // hovered. The tooltip stays visible while the pointer moves to the legend.
    const target = (hovered === null ? null : points[hovered]) ??
      points[points.length - 1];
    if (!target || fetching) return;

    setFetching(true);
    setError(null);

    try {
      const benchmark = await fetchShiftBenchmark({
        shiftKey: target.shiftKey,
        paperTitle: target.attempt.testTitle,
        maxScore: target.attempt.maxScore,
        forceRefresh: true,
      });

      setBenchmarks((previous) => ({
        ...previous,
        [target.shiftKey]: benchmark,
      }));
      applyBenchmarkToAttempts(attempts, target.shiftKey, benchmark);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not refresh the 99%ile cutoff.",
      );
    } finally {
      setFetching(false);
    }
  };

  // Only a truly empty history hides the card; a filter that matches nothing
  // must keep the toggles reachable so the user can switch back (REQ-5.1).
  if (attempts.length === 0) return null;

  const chartW = 760;
  const chartH = 300;
  const padL = 38;
  const padR = 16;
  const top = 28;
  const base = 248;
  const plotW = chartW - padL - padR;
  const plotH = base - top;

  const benchmarkValueOf = (point: TrendPoint) =>
    trendBenchmarkValue(
      point.benchmark?.p99Score ?? null,
      point.attempt.maxScore,
      mode,
    );

  // A single attempt has no segment to draw, so plot a full-width dashed line
  // at the shift cutoff plus its label (Task 2.19).
  const singleBenchmarkValue =
    points.length === 1 ? benchmarkValueOf(points[0]) : null;

  const rawMax = Math.max(
    100,
    ...points.map((point) =>
      Math.max(trendMax(point.attempt, mode), benchmarkValueOf(point) ?? 0),
    ),
  );
  const yMax = mode === "percent" ? 100 : Math.ceil(rawMax / 50) * 50;

  const xFor = (index: number) =>
    points.length === 1
      ? padL + plotW / 2
      : padL + (index / (points.length - 1)) * plotW;

  const yFor = (value: number) =>
    base - (Math.max(0, Math.min(yMax, value)) / yMax) * plotH;

  const scorePath = points
    .map(
      (point, index) =>
        `${index === 0 ? "M" : "L"} ${xFor(index)} ${yFor(
          trendValue(point.attempt, mode),
        )}`,
    )
    .join(" ");

  const benchmarkSegments: Array<Array<{ point: TrendPoint; index: number }>> =
    [];
  let segment: Array<{ point: TrendPoint; index: number }> = [];

  points.forEach((point, index) => {
    if (point.benchmark) {
      segment.push({ point, index });
    } else if (segment.length > 0) {
      benchmarkSegments.push(segment);
      segment = [];
    }
  });
  if (segment.length > 0) benchmarkSegments.push(segment);

  const hoveredPoint = hovered === null ? null : points[hovered] ?? null;
  const hoveredGap =
    hoveredPoint?.benchmark === null || hoveredPoint?.benchmark === undefined
      ? null
      : hoveredPoint.benchmark.p99Score - hoveredPoint.attempt.score;
  const tooltipLeft =
    hovered === null
      ? 50
      : Math.min(82, Math.max(18, (xFor(hovered) / chartW) * 100));

  const tickValues = [0, 0.25, 0.5, 0.75, 1].map((tick) => ({
    value: Math.round(yMax * tick),
    y: base - tick * plotH,
  }));

  const labelEvery = Math.max(1, Math.ceil(points.length / 6));

  return (
    <div
      className={`${cardClass(isLight)} relative`}
      onMouseLeave={() => setHovered(null)}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[12px] font-bold text-twilight-ink">
            Score Trend &amp; Shift 99%ile
          </h3>
          <p className="mt-0.5 text-[10px] text-twilight-muted">
            Live shift-wise cutoff, grounded from trusted education sites.
          </p>
        </div>
        {fetching && (
          <span
            role="status"
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[9px] font-semibold ${
              isLight
                ? "border-[#D8B586]/50 bg-[#D8B586]/15 text-[#855F27]"
                : "border-[#D8B586]/35 bg-[#D8B586]/10 text-[#D8B586]"
            }`}
          >
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#D8B586]" />
            Fetching live 99%ile cutoff...
          </span>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: "full" as const, label: "Full Mocks (300)" },
            { id: "percent" as const, label: "All Tests (%)" },
          ]
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setMode(item.id)}
            aria-pressed={mode === item.id}
            className={`rounded-full border px-2.5 py-0.5 text-[9.5px] font-semibold transition-colors ${
              mode === item.id
                ? "border-transparent bg-twilight-gold text-twilight-bg"
                : "border-twilight-line text-twilight-muted hover:border-twilight-gold/40"
            }`}
          >
            {item.label}
          </button>
        ))}
        <span aria-hidden className="mx-1 h-3 w-px bg-twilight-line" />
        {(
          [
            { id: "last10" as const, label: "Last 10" },
            { id: "all" as const, label: "All" },
          ]
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setRange(item.id)}
            aria-pressed={range === item.id}
            className={`rounded-full border px-2.5 py-0.5 text-[9.5px] font-semibold transition-colors ${
              range === item.id
                ? "border-transparent bg-twilight-gold text-twilight-bg"
                : "border-twilight-line text-twilight-muted hover:border-twilight-gold/40"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[9.5px] text-twilight-muted">
        <span className="inline-flex items-center gap-1">
          <span
            aria-hidden
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: SCORE_COLOR }}
          />
          Your score
        </span>
        <span className="inline-flex items-center gap-1">
          <span
            aria-hidden
            className="h-0 w-4 border-t-2 border-dashed"
            style={{ borderColor: GOLD_COLOR }}
          />
          99%ile cutoff
          <button
            type="button"
            onClick={() => void refreshBenchmark()}
            disabled={fetching}
            aria-label="Refresh hovered or latest shift 99%ile cutoff"
            title="Refresh hovered or latest shift 99%ile cutoff"
            className={`inline-flex h-4 w-4 items-center justify-center rounded-full border text-[11px] leading-none transition-colors disabled:cursor-wait disabled:opacity-40 ${
              isLight
                ? "border-[#0E74B8]/20 bg-white text-[#355470] hover:border-[#D8B586] hover:text-[#855F27]"
                : "border-white/10 bg-white/5 text-slate-400 hover:border-[#D8B586]/60 hover:text-[#D8B586]"
            }`}
          >
            ↻
          </button>
        </span>
        <span className="text-twilight-faint">
          Dashed line = shift cutoff
        </span>
      </div>

      {points.length === 1 && (
        <p className="mt-2 text-[10px] text-twilight-muted" role="status">
          Only one attempt so far — the dashed line shows this paper's 99%ile
          cutoff. Take another test to see a trend.
        </p>
      )}

      <div className="relative mt-2">
        {points.length === 0 ? (
          <div
            className={`rounded-xl border px-4 py-6 text-center ${
              isLight
                ? "border-[#0E74B8]/15 bg-white/70"
                : "border-white/8 bg-white/5"
            }`}
          >
            <p className="text-[11.5px] font-semibold text-twilight-ink">
              No 300-mark full mocks attempted yet
            </p>
            <p className="mt-1 text-[10.5px] text-twilight-muted">
              Switch to All Tests (%) to view custom tests.
            </p>
          </div>
        ) : (
          <>
        {hoveredPoint && (
          <div
            className={`absolute top-1 z-20 w-56 -translate-x-1/2 rounded-xl border p-2.5 text-[10px] shadow-xl ${
              isLight
                ? "border-slate-200 bg-white text-slate-700"
                : "border-white/10 bg-[#0F1A26] text-slate-200"
            }`}
            style={{ left: `${tooltipLeft}%` }}
          >
            <p className="truncate text-[10px] font-bold text-twilight-ink">
              {hoveredPoint.attempt.testTitle}
            </p>
            <div className="mt-1 grid grid-cols-2 gap-x-2 gap-y-0.5">
              <span>Your Score</span>
              <span className="text-right font-mono font-bold text-twilight-ink">
                {hoveredPoint.attempt.score} / {hoveredPoint.attempt.maxScore}
              </span>
              <span>Shift 99%ile</span>
              <span className="text-right font-mono font-bold text-twilight-ink">
                {hoveredPoint.benchmark
                  ? `${hoveredPoint.benchmark.p99Score} / ${hoveredPoint.attempt.maxScore}`
                  : "—"}
              </span>
              <span>Gap to 99%ile</span>
              <span
                className={`text-right font-mono font-bold ${
                  hoveredGap === null
                    ? "text-twilight-muted"
                    : hoveredGap >= 0
                      ? isLight
                        ? "text-emerald-600"
                        : "text-emerald-400"
                      : isLight
                        ? "text-rose-600"
                        : "text-rose-400"
                }`}
              >
                {hoveredGap === null
                  ? "—"
                  : `${hoveredGap > 0 ? "+" : ""}${hoveredGap}`}
              </span>
            </div>

            <div className="mt-1.5 flex items-center gap-1.5">
              {hoveredPoint.benchmark ? (
                hoveredPoint.benchmark.isEstimated ? (
                  <span className="inline-flex rounded-full border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-500">
                    Estimated
                  </span>
                ) : hoveredPoint.benchmark.sourceUrl ? (
                  <a
                    href={hoveredPoint.benchmark.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex max-w-[160px] items-center gap-0.5 truncate rounded-full border border-twilight-gold/30 bg-twilight-gold/10 px-1.5 py-0.5 text-[9px] font-semibold text-twilight-gold hover:underline"
                  >
                    via {hoveredPoint.benchmark.sourceTitle ?? "source"} ↗
                  </a>
                ) : (
                  <span className="inline-flex rounded-full border border-twilight-line bg-twilight-sunken px-1.5 py-0.5 text-[9px] font-semibold text-twilight-muted">
                    via {hoveredPoint.benchmark.sourceTitle ?? "Gemini Search"}
                  </span>
                )
              ) : (
                <span className="text-[9px] text-twilight-faint">
                  {fetching ? "Fetching cutoff…" : "Cutoff unavailable"}
                </span>
              )}
            </div>
          </div>
        )}

        <svg
          viewBox={`0 0 ${chartW} ${chartH}`}
          className="h-auto w-full"
          role="img"
          aria-label="Score trend with live shift-wise 99th percentile cutoffs"
        >
          {tickValues.map((tick) => (
            <g key={tick.value}>
              <line
                x1={padL}
                x2={chartW - padR}
                y1={tick.y}
                y2={tick.y}
                stroke={isLight ? "#0E74B8" : "#FFFFFF"}
                strokeOpacity={isLight ? 0.1 : 0.07}
              />
              <text
                x={padL - 6}
                y={tick.y + 3}
                textAnchor="end"
                fontSize="9"
                fill="currentColor"
                opacity="0.55"
              >
                {tick.value}
              </text>
            </g>
          ))}

          <path
            d={scorePath}
            fill="none"
            stroke={SCORE_COLOR}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {singleBenchmarkValue !== null && (
            <g data-testid="trend-benchmark-line">
              <line
                x1={padL}
                x2={chartW - padR}
                y1={yFor(singleBenchmarkValue)}
                y2={yFor(singleBenchmarkValue)}
                stroke={GOLD_COLOR}
                strokeWidth="2"
                strokeDasharray="6 5"
              />
              <text
                x={chartW - padR}
                y={yFor(singleBenchmarkValue) - 6}
                textAnchor="end"
                fontSize="9"
                fontWeight="700"
                fill={GOLD_COLOR}
              >
                {`99%ile: ${singleBenchmarkValue}`}
              </text>
            </g>
          )}

          {benchmarkSegments.map((benchmarkSegment) => {
            const path = benchmarkSegment
              .map(
                ({ point, index }, position) =>
                  `${position === 0 ? "M" : "L"} ${xFor(index)} ${yFor(
                    trendBenchmarkValue(
                      point.benchmark?.p99Score ?? null,
                      point.attempt.maxScore,
                      mode,
                    ) ?? 0,
                  )}`,
              )
              .join(" ");

            return (
              <path
                key={`benchmark-${benchmarkSegment[0]?.index ?? 0}`}
                d={path}
                fill="none"
                stroke={GOLD_COLOR}
                strokeWidth="2"
                strokeDasharray="6 5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          })}

          {points.map((point, index) => {
            const x = xFor(index);
            const y = yFor(trendValue(point.attempt, mode));
            const active = point.attempt.attemptId === activeAttemptId;

            return (
              <g
                key={point.attempt.attemptId}
                data-testid={`trend-point-${point.attempt.attemptId}`}
                data-active={active ? "true" : "false"}
                onMouseEnter={() => setHovered(index)}
                onClick={() =>
                  navigate(`/analysis/${point.attempt.attemptId}`)
                }
                style={{ cursor: "pointer" }}
              >
                <circle cx={x} cy={y} r="12" fill="transparent" />
                <circle
                  cx={x}
                  cy={y}
                  r={active ? 6 : 4.5}
                  fill={SCORE_COLOR}
                  stroke={isLight ? "#FFFFFF" : "#0F1A26"}
                  strokeWidth="2"
                  pointerEvents="none"
                />
                {active && (
                  <circle
                    cx={x}
                    cy={y}
                    r="9.5"
                    fill="none"
                    stroke={GOLD_COLOR}
                    strokeWidth="1.5"
                    pointerEvents="none"
                  />
                )}
                <title>
                  {`${point.attempt.testTitle}: ${point.attempt.score}/${point.attempt.maxScore}`}
                </title>
              </g>
            );
          })}

          {points.map((point, index) => {
            if (index % labelEvery !== 0 && index !== points.length - 1) {
              return null;
            }

            return (
              <text
                key={`label-${point.attempt.attemptId}`}
                x={xFor(index)}
                y={base + 18}
                textAnchor="middle"
                fontSize="9"
                fill="currentColor"
                opacity="0.55"
              >
                {shortDate(point.attempt.submittedAt)}
              </text>
            );
          })}
        </svg>
          </>
        )}
      </div>

      {error && (
        <p className="mt-1 text-[9px] text-rose-500" role="status">
          {error}
        </p>
      )}
    </div>
  );
}
