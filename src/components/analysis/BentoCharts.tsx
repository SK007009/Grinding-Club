import { useMemo, useState } from "react";
import { useTheme } from "../../context/ThemeContext";
import type { AnalysisQuestion, AnalysisSnapshot } from "../../lib/analytics";

const GREEN = "#10B981";
const ROSE = "#F43F5E";
const AMBER = "#F59E0B";
const SKY = "#38BDF8";
const ORANGE = "#F97316";
const VIOLET = "#8B5CF6";
const SLATE = "#64748B";

const IDEAL_SECONDS = {
  Chemistry: 90,
  Physics: 120,
  Mathematics: 150,
} as const;

export function formatMinutes(seconds: number): string {
  return `${Math.max(0, Math.round(seconds / 60))}m`;
}

function accuracyOf(correct: number, attempted: number): number {
  return attempted <= 0 ? 0 : (correct / attempted) * 100;
}

function cardClass(isLight: boolean): string {
  return `rounded-2xl border p-4 backdrop-blur ${
    isLight
      ? "border-[#0E74B8]/15 bg-white/80 shadow-[0_18px_40px_-32px_rgba(14,34,56,0.35)]"
      : "border-white/8 bg-[#121C29]/80 shadow-[0_18px_50px_-34px_rgba(0,0,0,0.9)]"
  }`;
}

/* -------------------------------------------------------------------------- */
/* Section performance — grouped bars, toggle, hover tooltip                   */
/* -------------------------------------------------------------------------- */

type SectionBucket = {
  key: string;
  label: string;
  correct: number;
  incorrect: number;
  unattempted: number;
  total: number;
  score: number;
  accuracy: number;
};

const SECTION_DEFS = [
  { key: "phy-a", label: "Phy Sec A", subject: "Physics", type: "single" },
  { key: "phy-b", label: "Phy Sec B", subject: "Physics", type: "numerical" },
  { key: "chem-a", label: "Chem Sec A", subject: "Chemistry", type: "single" },
  { key: "chem-b", label: "Chem Sec B", subject: "Chemistry", type: "numerical" },
  { key: "math-a", label: "Math Sec A", subject: "Mathematics", type: "single" },
  { key: "math-b", label: "Math Sec B", subject: "Mathematics", type: "numerical" },
] as const;

function typeOf(row: AnalysisQuestion): string {
  return row.question?.type ?? "single";
}

function buildBucket(
  key: string,
  label: string,
  rows: AnalysisQuestion[],
): SectionBucket {
  const correct = rows.filter((row) => row.status === "correct").length;
  const incorrect = rows.filter((row) => row.status === "incorrect").length;
  const unattempted = rows.filter((row) => row.status === "unattempted").length;
  const attempted = correct + incorrect;
  return {
    key,
    label,
    correct,
    incorrect,
    unattempted,
    total: rows.length,
    score: correct * 4 - incorrect,
    accuracy: accuracyOf(correct, attempted),
  };
}

export function SectionPerformanceChart({
  analysis,
}: {
  analysis: AnalysisSnapshot;
}) {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const [mode, setMode] = useState<"sections" | "subjects">("sections");
  const [hovered, setHovered] = useState<number | null>(null);

  const rows = useMemo(() => {
    if (mode === "subjects") {
      return (["Physics", "Chemistry", "Mathematics"] as const)
        .filter((subject) =>
          analysis.questions.some((row) => row.subject === subject),
        )
        .map((subject) =>
          buildBucket(
            subject,
            subject === "Mathematics" ? "Math" : subject,
            analysis.questions.filter((row) => row.subject === subject),
          ),
        );
    }

    return SECTION_DEFS.filter((def) =>
      analysis.questions.some(
        (row) => row.subject === def.subject && typeOf(row) === def.type,
      ),
    ).map((def) =>
      buildBucket(
        def.key,
        def.label,
        analysis.questions.filter(
          (row) => row.subject === def.subject && typeOf(row) === def.type,
        ),
      ),
    );
  }, [analysis.questions, mode]);

  const chartW = 760;
  const chartH = 300;
  const padL = 34;
  const padR = 12;
  const top = 24;
  const base = 248;
  const groupW = Math.max(1, (chartW - padL - padR) / Math.max(rows.length, 1));
  const barW = Math.min(20, groupW * 0.2);
  const gap = 4;
  const max = Math.max(
    1,
    ...rows.flatMap((row) => [row.correct, row.incorrect, row.unattempted]),
  );
  const height = (value: number) =>
    value <= 0 ? 0 : Math.max(3, (value / max) * (base - top));

  const hoveredRow = hovered === null ? null : rows[hovered];
  const tooltipLeft =
    hovered === null
      ? 50
      : Math.min(
          84,
          Math.max(
            16,
            ((padL + hovered * groupW + groupW / 2) / chartW) * 100,
          ),
        );

  return (
    <div className={`${cardClass(isLight)} relative`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[12px] font-bold text-twilight-ink">
          Section Performance
        </h3>
        <div
          className={`flex rounded-full border p-0.5 ${
            isLight ? "border-[#0E74B8]/20 bg-[#EAF5FC]" : "border-white/10 bg-white/5"
          }`}
        >
          {(
            [
              { id: "sections", label: "All 6 Sections" },
              { id: "subjects", label: "By Subject (P / C / M)" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setMode(item.id);
                setHovered(null);
              }}
              aria-pressed={mode === item.id}
              className={`rounded-full px-2.5 py-1 text-[10px] font-semibold transition-colors ${
                mode === item.id
                  ? isLight
                    ? "bg-[#0E2238] text-white"
                    : "bg-[#D8B586] text-[#0B121B]"
                  : "text-twilight-muted hover:text-twilight-ink"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="relative mt-3">
        {hoveredRow && (
          <div
            className={`pointer-events-none absolute top-0 z-20 w-44 -translate-x-1/2 rounded-xl border p-2.5 text-[10px] shadow-xl ${
              isLight
                ? "border-slate-200 bg-white text-slate-700"
                : "border-white/10 bg-[#0F1A26] text-slate-200"
            }`}
            style={{ left: `${tooltipLeft}%` }}
          >
            <p className="text-[10.5px] font-bold text-twilight-ink">
              {hoveredRow.label}
            </p>
            <div className="mt-1 grid grid-cols-2 gap-x-2 gap-y-0.5">
              <span>Correct</span>
              <span className="text-right font-bold" style={{ color: GREEN }}>
                {hoveredRow.correct}
              </span>
              <span>Incorrect</span>
              <span className="text-right font-bold" style={{ color: ROSE }}>
                {hoveredRow.incorrect}
              </span>
              <span>Unattempted</span>
              <span className="text-right font-bold" style={{ color: SLATE }}>
                {hoveredRow.unattempted}
              </span>
              <span>Section score</span>
              <span className="text-right font-bold">{hoveredRow.score}</span>
              <span>Accuracy</span>
              <span className="text-right font-bold">
                {hoveredRow.accuracy.toFixed(1)}%
              </span>
            </div>
          </div>
        )}

        <svg
          viewBox={`0 0 ${chartW} ${chartH}`}
          className="h-auto w-full"
          role="img"
          aria-label="Section-wise correct, incorrect and unattempted counts"
        >
          <defs>
            <pattern
              id="sectionStripe"
              width="8"
              height="8"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width="8" height="8" fill="transparent" />
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="8"
                stroke={isLight ? "#0E2238" : "#FFFFFF"}
                strokeOpacity="0.1"
                strokeWidth="3"
              />
            </pattern>
          </defs>

          {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
            const y = base - (base - top) * tick;
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  x2={chartW - padR}
                  y1={y}
                  y2={y}
                  stroke={isLight ? "#0E74B8" : "#FFFFFF"}
                  strokeOpacity={isLight ? 0.1 : 0.07}
                />
                <text
                  x={padL - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9"
                  fill="currentColor"
                  opacity="0.45"
                >
                  {Math.round(max * tick)}
                </text>
              </g>
            );
          })}

          {rows.map((row, index) => {
            const groupX = padL + index * groupW;
            const barsWidth = barW * 3 + gap * 2;
            const startX = groupX + (groupW - barsWidth) / 2;
            const centerX = groupX + groupW / 2;
            return (
              <g
                key={row.key}
                onMouseEnter={() => setHovered(index)}
                onMouseLeave={() => setHovered(null)}
              >
                {hovered === index && (
                  <rect
                    x={groupX + 2}
                    y={top}
                    width={groupW - 4}
                    height={base - top}
                    fill="url(#sectionStripe)"
                    rx="10"
                  />
                )}
                {[
                  { value: row.correct, color: GREEN },
                  { value: row.incorrect, color: ROSE },
                  { value: row.unattempted, color: isLight ? SLATE : "#94A3B8" },
                ].map((bar, barIndex) => {
                  const barHeight = height(bar.value);
                  return (
                    <rect
                      key={barIndex}
                      x={startX + barIndex * (barW + gap)}
                      y={base - barHeight}
                      width={barW}
                      height={barHeight}
                      rx={8}
                      fill={bar.color}
                    />
                  );
                })}
                <rect
                  x={groupX}
                  y={top}
                  width={groupW}
                  height={base - top}
                  fill="transparent"
                />
                <text
                  x={centerX}
                  y={base + 17}
                  textAnchor="middle"
                  fontSize="9.5"
                  fill="currentColor"
                  opacity="0.72"
                >
                  {row.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-twilight-muted">
        {[
          { color: GREEN, label: "Correct" },
          { color: ROSE, label: "Incorrect" },
          { color: isLight ? SLATE : "#94A3B8", label: "Unattempted" },
        ].map((item) => (
          <span key={item.label} className="inline-flex items-center gap-1">
            <span
              aria-hidden
              className="h-2 w-2 rounded-[2px]"
              style={{ backgroundColor: item.color }}
            />
            {item.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Segmented radial arc gauge                                                  */
/* -------------------------------------------------------------------------- */

export function RadialGaugeCard({ analysis }: { analysis: AnalysisSnapshot }) {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const [mode, setMode] = useState<"productive" | "accuracy">("productive");

  const accuracy = accuracyOf(analysis.correct, analysis.attempted);
  const value = Math.max(
    0,
    Math.min(100, mode === "productive" ? analysis.time.productivePct : accuracy),
  );
  const segments = 30;
  const startAngle = 150;
  const sweep = 240;
  const activeSegments = Math.round((value / 100) * segments);

  return (
    <div className={cardClass(isLight)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[12px] font-bold text-twilight-ink">
          {mode === "productive" ? "Productive Time" : "Overall Accuracy"}
        </h3>
        <div
          className={`flex rounded-full border p-0.5 ${
            isLight ? "border-[#0E74B8]/20 bg-[#EAF5FC]" : "border-white/10 bg-white/5"
          }`}
        >
          {(
            [
              { id: "productive", label: "Time" },
              { id: "accuracy", label: "Accuracy" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setMode(item.id)}
              aria-pressed={mode === item.id}
              className={`rounded-full px-2 py-0.5 text-[9.5px] font-semibold ${
                mode === item.id
                  ? isLight
                    ? "bg-[#0E2238] text-white"
                    : "bg-[#D8B586] text-[#0B121B]"
                  : "text-twilight-muted"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="relative mx-auto mt-2 aspect-square w-full max-w-[230px]">
        <svg viewBox="0 0 240 240" className="h-full w-full">
          {Array.from({ length: segments }, (_, index) => {
            const angle =
              ((startAngle + (index * sweep) / segments) * Math.PI) / 180;
            const active = index < activeSegments;
            const color = active
              ? index / segments < 0.45
                ? SKY
                : GREEN
              : isLight
                ? "#CBD5E1"
                : "#334155";
            return (
              <line
                key={index}
                x1={120 + Math.cos(angle) * 96}
                y1={120 + Math.sin(angle) * 96}
                x2={120 + Math.cos(angle) * 78}
                y2={120 + Math.sin(angle) * 78}
                stroke={color}
                strokeWidth="6.5"
                strokeLinecap="round"
                opacity={active ? 1 : 0.6}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[42px] font-bold leading-none tracking-tight text-twilight-ink">
            {Math.round(value)}%
          </span>
          <span className="mt-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-twilight-muted">
            {mode === "productive" ? "Productive" : "Accuracy"}
          </span>
        </div>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2">
        <div
          className={`rounded-xl border p-2.5 ${
            isLight
              ? "border-emerald-200 bg-emerald-50"
              : "border-emerald-500/25 bg-emerald-500/10"
          }`}
        >
          <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-twilight-muted">
            Productive Time
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-[18px] font-bold text-twilight-ink">
            {formatMinutes(analysis.time.productiveSec)}
            <span
              className="rounded-full px-1.5 py-0.5 text-[8px] font-bold"
              style={{ backgroundColor: `${GREEN}22`, color: GREEN }}
            >
              Correct
            </span>
          </p>
        </div>
        <div
          className={`rounded-xl border p-2.5 ${
            isLight
              ? "border-rose-200 bg-rose-50"
              : "border-rose-500/25 bg-rose-500/10"
          }`}
        >
          <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-twilight-muted">
            Wasted Time
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-[18px] font-bold text-twilight-ink">
            {formatMinutes(analysis.time.unproductiveSec)}
            <span
              className="rounded-full px-1.5 py-0.5 text-[8px] font-bold"
              style={{ backgroundColor: `${ROSE}22`, color: ROSE }}
            >
              Wrong / Skipped
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Timing classification — clickable horizontal bars                            */
/* -------------------------------------------------------------------------- */

type TimingKey =
  | "perfect"
  | "overtimeCorrect"
  | "overtimeMiss"
  | "rushedWrong"
  | "smartSkip"
  | "onPace";

const TIMING_CATEGORIES: Array<{
  key: TimingKey;
  label: string;
  color: string;
  note: string;
}> = [
  {
    key: "perfect",
    label: "Perfectly Timed",
    color: GREEN,
    note: "Correct within the subject's ideal time",
  },
  {
    key: "overtimeCorrect",
    label: "Overtimed — Correct",
    color: AMBER,
    note: "Correct, but past the ideal threshold",
  },
  {
    key: "overtimeMiss",
    label: "Overtimed — Wrong/Skipped",
    color: ROSE,
    note: "More than 120s with 0 or -1 marks",
  },
  {
    key: "rushedWrong",
    label: "Rushed Wrong",
    color: ORANGE,
    note: "Incorrect in under 30s",
  },
  {
    key: "smartSkip",
    label: "Smart Skip",
    color: SKY,
    note: "Left unattempted in under 30s",
  },
  {
    key: "onPace",
    label: "On-Pace Miss",
    color: SLATE,
    note: "Wrong or skipped within the middle window",
  },
];

export function timingCategory(row: AnalysisQuestion): TimingKey {
  const ideal = IDEAL_SECONDS[row.subject] ?? 120;
  if (row.status === "correct") {
    return row.timeSec <= ideal ? "perfect" : "overtimeCorrect";
  }
  if (row.status === "incorrect" && row.timeSec < 30) return "rushedWrong";
  if (row.status === "unattempted" && row.timeSec < 30) return "smartSkip";
  if (row.timeSec > 120) return "overtimeMiss";
  return "onPace";
}

export function TimingClassificationChart({
  analysis,
  jumpToQuestion,
}: {
  analysis: AnalysisSnapshot;
  jumpToQuestion: (questionId: string) => void;
}) {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const [active, setActive] = useState<TimingKey | null>(null);

  const rows = useMemo(
    () =>
      TIMING_CATEGORIES.map((category) => {
        const questions = analysis.questions.filter(
          (row) => timingCategory(row) === category.key,
        );
        return {
          ...category,
          count: questions.length,
          minutes: Math.round(
            questions.reduce((total, row) => total + row.timeSec, 0) / 60,
          ),
          questions,
        };
      }),
    [analysis.questions],
  );

  const maxCount = Math.max(1, ...rows.map((row) => row.count));
  const maxMinutes = Math.max(1, ...rows.map((row) => row.minutes));
  const activeRow = rows.find((row) => row.key === active) ?? null;

  return (
    <div className={cardClass(isLight)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[12px] font-bold text-twilight-ink">
          Question Timing Classification
        </h3>
        <span className="text-[10px] text-twilight-muted">
          Count + minutes burned
        </span>
      </div>

      <div className="mt-3 space-y-1.5">
        {rows.map((row) => (
          <button
            key={row.key}
            type="button"
            onClick={() => setActive(active === row.key ? null : row.key)}
            aria-pressed={active === row.key}
            className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border px-2.5 py-2 text-left transition-colors ${
              active === row.key
                ? isLight
                  ? "border-[#0E74B8]/35 bg-[#EAF5FC]"
                  : "border-white/20 bg-white/8"
                : isLight
                  ? "border-transparent hover:bg-white/70"
                  : "border-transparent hover:bg-white/5"
            }`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  aria-hidden
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: row.color }}
                />
                <p className="truncate text-[11px] font-semibold text-twilight-ink">
                  {row.label}
                </p>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-twilight-sunken">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${(row.count / maxCount) * 100}%`,
                    backgroundColor: row.color,
                  }}
                />
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-twilight-sunken">
                <div
                  className="h-full rounded-full opacity-60"
                  style={{
                    width: `${(row.minutes / maxMinutes) * 100}%`,
                    backgroundColor: row.color,
                  }}
                />
              </div>
            </div>
            <div className="text-right">
              <p className="text-[15px] font-bold leading-none text-twilight-ink">
                {row.count}
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-twilight-muted">
                {row.minutes}m
              </p>
            </div>
          </button>
        ))}
      </div>

      {activeRow && (
        <div className="mt-3 rounded-xl border border-twilight-line bg-twilight-sunken/60 p-2.5">
          <p className="text-[10px] font-semibold text-twilight-ink">
            {activeRow.label} · {activeRow.note}
          </p>
          <div className="mt-2 max-h-48 space-y-1 overflow-y-auto pr-1">
            {activeRow.questions.map((row) => (
              <button
                key={row.qId}
                type="button"
                onClick={() => jumpToQuestion(row.qId)}
                className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-[10.5px] hover:bg-white/10"
              >
                <span className="font-mono font-bold text-twilight-gold">
                  Q{row.number}
                </span>
                <span className="min-w-0 flex-1 truncate text-twilight-muted">
                  {row.subject} · {row.chapter}
                </span>
                <span className="font-mono text-twilight-faint">
                  {Math.round(row.timeSec)}s
                </span>
                <span
                  className="font-semibold"
                  style={{
                    color:
                      row.status === "correct"
                        ? GREEN
                        : row.status === "incorrect"
                          ? ROSE
                          : SLATE,
                  }}
                >
                  {row.status === "correct"
                    ? "Correct"
                    : row.status === "incorrect"
                      ? "Wrong"
                      : "Skipped"}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <p className="mt-2 text-[9.5px] text-twilight-faint">
        Click any bar to inspect the exact questions. Ideal: Chem ≤90s, Phy ≤120s,
        Math ≤150s.
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Quality of time + Top 5 sinks                                               */
/* -------------------------------------------------------------------------- */

export function TimeQualityPanel({ analysis }: { analysis: AnalysisSnapshot }) {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const { time } = analysis;
  const productive = time.productivePct;
  const negative = time.negativePct;
  const zero = time.zeroPct;
  const donut = `conic-gradient(${GREEN} 0 ${productive}%, ${ROSE} ${productive}% ${
    productive + negative
  }%, #94A3B8 ${productive + negative}% 100%)`;

  return (
    <div className={cardClass(isLight)}>
      <h3 className="text-[12px] font-bold text-twilight-ink">
        Quality of Time Spent
      </h3>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <div
          className="relative h-28 w-28 shrink-0 rounded-full"
          style={{ background: donut }}
          role="img"
          aria-label={`Correct time ${productive}%, incorrect time ${negative}%, unattempted time ${zero}%`}
        >
          <div
            className={`absolute inset-[15px] flex flex-col items-center justify-center rounded-full ${
              isLight ? "bg-white" : "bg-[#121C29]"
            }`}
          >
            <span className="text-[20px] font-bold leading-none text-twilight-ink">
              {Math.round(productive)}%
            </span>
            <span className="mt-0.5 text-[8px] uppercase tracking-[0.1em] text-twilight-muted">
              productive
            </span>
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-twilight-sunken">
            {[
              { pct: productive, color: GREEN },
              { pct: negative, color: ROSE },
              { pct: zero, color: "#94A3B8" },
            ].map((segment, index) =>
              segment.pct > 0 ? (
                <div
                  key={index}
                  style={{
                    width: `${segment.pct}%`,
                    backgroundColor: segment.color,
                  }}
                  className="h-full"
                />
              ) : null,
            )}
          </div>
          <ul className="mt-2 space-y-1 text-[10.5px]">
            {[
              { label: "Correct time", pct: productive, minutes: time.productiveSec / 60, color: GREEN },
              { label: "Incorrect time", pct: negative, minutes: time.negativeSec / 60, color: ROSE },
              { label: "Unattempted time", pct: zero, minutes: time.zeroSec / 60, color: "#94A3B8" },
            ].map((row) => (
              <li key={row.label} className="flex items-center gap-1.5">
                <span
                  aria-hidden
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: row.color }}
                />
                <span className="text-twilight-muted">{row.label}</span>
                <span className="ml-auto font-mono font-semibold text-twilight-ink">
                  {Math.round(row.minutes)}m · {row.pct}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-4 border-t border-twilight-line pt-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-twilight-muted">
          Top 5 Time Sinks
        </p>
        <div className="mt-1.5 space-y-1">
          {analysis.sinks.map((row) => (
            <div
              key={row.qId}
              className="flex items-center gap-2 text-[10.5px]"
            >
              <span className="font-mono font-bold text-twilight-gold">
                Q{row.number}
              </span>
              <span className="min-w-0 flex-1 truncate text-twilight-muted">
                {row.chapter}
              </span>
              <span
                className="font-semibold"
                style={{
                  color:
                    row.status === "incorrect"
                      ? ROSE
                      : row.status === "unattempted"
                        ? SLATE
                        : GREEN,
                }}
              >
                {row.status === "correct"
                  ? "Correct"
                  : row.status === "incorrect"
                    ? "Wrong"
                    : "Skipped"}
              </span>
              <span className="font-mono text-twilight-faint">
                {formatMinutes(row.timeSec)}
              </span>
            </div>
          ))}
          {analysis.sinks.length === 0 && (
            <p className="text-[10.5px] text-twilight-muted">
              No time losses recorded.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Subject time vs recommended pace                                            */
/* -------------------------------------------------------------------------- */

const RECOMMENDED_MINUTES = {
  Physics: 55,
  Chemistry: 40,
  Mathematics: 85,
} as const;

export function SubjectTimeChart({ analysis }: { analysis: AnalysisSnapshot }) {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const rows = analysis.pacing.subjects.filter((row) => row.total > 0);

  const chartW = 400;
  const chartH = 190;
  const padL = 26;
  const padR = 10;
  const top = 18;
  const base = 140;
  const groupW = Math.max(
    1,
    (chartW - padL - padR) / Math.max(rows.length, 1),
  );
  const barW = Math.min(22, groupW * 0.25);
  const gap = 5;
  const max = Math.max(
    1,
    ...rows.map((row) => row.timeSec / 60),
    ...rows.map((row) => RECOMMENDED_MINUTES[row.subject as keyof typeof RECOMMENDED_MINUTES] ?? 0),
  );
  const height = (value: number) =>
    Math.max(2, (value / max) * (base - top));

  return (
    <div className={cardClass(isLight)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[12px] font-bold text-twilight-ink">
          Subject Time Split
        </h3>
        <span className="text-[10px] text-twilight-muted">
          Actual vs target pace
        </span>
      </div>

      <svg
        viewBox={`0 0 ${chartW} ${chartH}`}
        className="mt-1 h-auto w-full"
        role="img"
        aria-label="Actual subject time compared with JEE Main pacing targets"
      >
        {[0, 0.5, 1].map((tick) => {
          const y = base - (base - top) * tick;
          return (
            <line
              key={tick}
              x1={padL}
              x2={chartW - padR}
              y1={y}
              y2={y}
              stroke={isLight ? "#0E74B8" : "#FFFFFF"}
              strokeOpacity={isLight ? 0.1 : 0.07}
            />
          );
        })}
        {rows.map((row, index) => {
          const groupX = padL + index * groupW;
          const startX = groupX + (groupW - (barW * 2 + gap)) / 2;
          const actual = row.timeSec / 60;
          const target =
            RECOMMENDED_MINUTES[
              row.subject as keyof typeof RECOMMENDED_MINUTES
            ] ?? 0;
          return (
            <g key={row.subject}>
              <rect
                x={startX}
                y={base - height(actual)}
                width={barW}
                height={height(actual)}
                rx="7"
                fill={VIOLET}
              />
              <rect
                x={startX + barW + gap}
                y={base - height(target)}
                width={barW}
                height={height(target)}
                rx="7"
                fill={isLight ? "#94A3B8" : "#64748B"}
                opacity="0.6"
              />
              <text
                x={startX + barW + gap / 2}
                y={base + 16}
                textAnchor="middle"
                fontSize="10"
                fill="currentColor"
                opacity="0.72"
              >
                {row.short}
              </text>
              <text
                x={startX + barW / 2}
                y={base - height(actual) - 5}
                textAnchor="middle"
                fontSize="9"
                fill="currentColor"
                opacity="0.75"
              >
                {Math.round(actual)}m
              </text>
            </g>
          );
        })}
      </svg>

      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[9.5px] text-twilight-muted">
        <span className="inline-flex items-center gap-1">
          <span
            aria-hidden
            className="h-2 w-2 rounded-[2px]"
            style={{ backgroundColor: VIOLET }}
          />
          Actual
        </span>
        <span className="inline-flex items-center gap-1">
          <span
            aria-hidden
            className="h-2 w-2 rounded-[2px]"
            style={{ backgroundColor: isLight ? "#94A3B8" : "#64748B" }}
          />
          Target (Phy 55m · Chem 40m · Math 85m)
        </span>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2">
        {rows.map((row) => (
          <div
            key={row.subject}
            className={`rounded-lg border px-2 py-1.5 ${
              isLight
                ? "border-[#0E74B8]/15 bg-white/70"
                : "border-white/8 bg-white/5"
            }`}
          >
            <p className="text-[9.5px] text-twilight-muted">
              {row.subject === "Mathematics" ? "Math" : row.subject}
            </p>
            <p className="mt-0.5 flex items-center justify-between gap-1">
              <span className="font-mono text-[13px] font-bold text-twilight-ink">
                {row.marksPerMinute}
              </span>
              <span
                className="rounded-full px-1.5 py-0.5 text-[8px] font-bold"
                style={{
                  backgroundColor: `${row.marksPerMinute >= 0 ? GREEN : ROSE}20`,
                  color: row.marksPerMinute >= 0 ? GREEN : ROSE,
                }}
              >
                marks/min
              </span>
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 30-minute interval journey                                                  */
/* -------------------------------------------------------------------------- */

export function IntervalJourneyChart({
  analysis,
}: {
  analysis: AnalysisSnapshot;
}) {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const intervals = analysis.pacing.intervals;

  const chartW = 760;
  const chartH = 230;
  const padL = 30;
  const padR = 14;
  const top = 32;
  const base = 184;
  const groupW = Math.max(
    1,
    (chartW - padL - padR) / Math.max(intervals.length, 1),
  );
  const barW = Math.min(16, groupW * 0.18);
  const gap = 4;
  const max = Math.max(1, ...intervals.flatMap((row) => [row.correct, row.incorrect]));
  const height = (value: number) =>
    value <= 0 ? 0 : Math.max(2, (value / max) * (base - top));

  const peak = intervals
    .filter((row) => row.attempted > 0)
    .slice()
    .sort((a, b) => b.netMarks - a.netMarks)[0];
  const stamina = new Set(analysis.pacing.badges);
  if (intervals[0]?.attempted === 0 && intervals.some((row) => row.attempted > 0)) {
    stamina.add("Slow Start");
  }
  if (peak && peak.netMarks > 0) stamina.add(`Peak Window: ${peak.label}`);
  if (intervals[5] && intervals[5].netMarks < 0) {
    stamina.add("Final-Hour Fatigue");
  }
  if (stamina.has("Final-Hour Accuracy Drop")) {
    stamina.delete("Final-Hour Accuracy Drop");
    stamina.add("Final-Hour Fatigue");
  }

  return (
    <div className={cardClass(isLight)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[12px] font-bold text-twilight-ink">
          30-Minute Interval Journey
        </h3>
        <span className="text-[10px] text-twilight-muted">
          Correct vs incorrect · net marks
        </span>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        {[...stamina].map((badge) => (
          <span
            key={badge}
            className="rounded-full border px-2 py-0.5 text-[9px] font-semibold"
            style={{
              borderColor: `${VIOLET}55`,
              backgroundColor: `${VIOLET}18`,
              color: isLight ? "#4C1D95" : "#C4B5FD",
            }}
          >
            {badge}
          </span>
        ))}
      </div>

      <svg
        viewBox={`0 0 ${chartW} ${chartH}`}
        className="mt-1 h-auto w-full"
        role="img"
        aria-label="Correct and incorrect attempts and net marks in each 30-minute window"
      >
        {[0, 0.5, 1].map((tick) => {
          const y = base - (base - top) * tick;
          return (
            <line
              key={tick}
              x1={padL}
              x2={chartW - padR}
              y1={y}
              y2={y}
              stroke={isLight ? "#0E74B8" : "#FFFFFF"}
              strokeOpacity={isLight ? 0.1 : 0.07}
            />
          );
        })}
        {intervals.map((row, index) => {
          const groupX = padL + index * groupW;
          const startX = groupX + (groupW - (barW * 2 + gap)) / 2;
          return (
            <g key={row.index}>
              <rect
                x={startX}
                y={base - height(row.correct)}
                width={barW}
                height={height(row.correct)}
                rx="6"
                fill={GREEN}
              />
              <rect
                x={startX + barW + gap}
                y={base - height(row.incorrect)}
                width={barW}
                height={height(row.incorrect)}
                rx="6"
                fill={ROSE}
              />
              <text
                x={groupX + groupW / 2}
                y={top - 12}
                textAnchor="middle"
                fontSize="9"
                fontWeight="700"
                fill={row.netMarks >= 0 ? GREEN : ROSE}
              >
                {row.netMarks > 0 ? "+" : ""}
                {row.netMarks}
              </text>
              <text
                x={groupX + groupW / 2}
                y={base + 16}
                textAnchor="middle"
                fontSize="9"
                fill="currentColor"
                opacity="0.7"
              >
                {row.label}
              </text>
              <text
                x={groupX + groupW / 2}
                y={base + 29}
                textAnchor="middle"
                fontSize="8.5"
                fill="currentColor"
                opacity="0.45"
              >
                {Math.round(row.timeSec / 60)}m
              </text>
            </g>
          );
        })}
      </svg>

      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[9.5px] text-twilight-muted">
        <span className="inline-flex items-center gap-1">
          <span
            aria-hidden
            className="h-2 w-2 rounded-[2px]"
            style={{ backgroundColor: GREEN }}
          />
          Correct
        </span>
        <span className="inline-flex items-center gap-1">
          <span
            aria-hidden
            className="h-2 w-2 rounded-[2px]"
            style={{ backgroundColor: ROSE }}
          />
          Incorrect
        </span>
        <span className="ml-auto text-twilight-faint">
          Net marks above each block
        </span>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Heatmap                                                                     */
/* -------------------------------------------------------------------------- */

export function QuestionHeatmap({
  analysis,
  jumpToQuestion,
}: {
  analysis: AnalysisSnapshot;
  jumpToQuestion: (questionId: string) => void;
}) {
  const { theme } = useTheme();
  const isLight = theme === "light";

  return (
    <div className={cardClass(isLight)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[12px] font-bold text-twilight-ink">
          Time per Question
        </h3>
        <span className="text-[10px] text-twilight-muted">
          Click any tile to open its solution
        </span>
      </div>
      <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(58px,1fr))] gap-2">
        {analysis.questions.map((row, index) => {
          const label = `Q${row.number ?? index + 1}`;
          const tone =
            row.status === "correct"
              ? isLight
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-emerald-500/35 bg-emerald-500/12 text-emerald-300"
              : row.status === "incorrect"
                ? isLight
                  ? "border-rose-200 bg-rose-50 text-rose-700"
                  : "border-rose-500/35 bg-rose-500/12 text-rose-300"
                : isLight
                  ? "border-[#0E74B8]/15 bg-white/75 text-[#355470]"
                  : "border-white/8 bg-white/5 text-slate-400";
          return (
            <button
              key={row.qId}
              type="button"
              title={`${label} (${row.subject}) • ${formatMinutes(
                row.timeSec,
              )} • ${row.status}`}
              onClick={() => jumpToQuestion(row.qId)}
              className={`flex min-h-[56px] flex-col items-center justify-center overflow-hidden rounded-xl border px-1 py-1.5 text-center transition-transform hover:-translate-y-0.5 ${tone}`}
            >
              <span className="font-mono text-[11px] font-bold leading-none">
                {label}
              </span>
              <span className="mt-1 font-mono text-[9px] leading-none opacity-60">
                {formatMinutes(row.timeSec)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
