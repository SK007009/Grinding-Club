import { useCallback, useEffect, useRef, useState } from "react";
import { useTheme } from "../../context/ThemeContext";
import { BrandWordmark } from "../layout/BrandWordmark";

const TEST_START_SECONDS = 179 * 60 + 48;
const TEST_END_SECONDS = 179 * 60 + 45;

const PHASES = [
  { label: "01 TEST", duration: 4200 },
  { label: "02 ANALYSE", duration: 4600 },
  { label: "03 REPEAT", duration: 5200 },
] as const;

const OPTIONS = ["14 min", "20 min", "28 min", "7 min"];

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);

  return reduced;
}

function formatCountdown(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function TestPhase({
  countdown,
  reduced,
}: {
  countdown: string;
  reduced: boolean;
}) {
  return (
    <div
      className="flex h-full min-h-0 flex-col bg-white text-[#222222]"
      style={{ fontFamily: "Arial, Helvetica, 'Liberation Sans', sans-serif" }}
    >
      <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-[#C8D2E0] bg-[#EEF4FB] px-2">
        <span className="bg-[#1976D2] px-2 py-1 text-[7.5px] font-bold uppercase tracking-[0.08em] text-white">
          Physics Single Correct
        </span>
        <span className="hidden text-[7.5px] font-semibold text-[#52667A] sm:inline">
          Chemistry
        </span>
        <span className="hidden text-[7.5px] font-semibold text-[#52667A] sm:inline">
          Mathematics
        </span>
        <span className="ml-auto rounded border border-[#C8D2E0] bg-white px-2 py-1 font-mono text-[10px] font-bold tabular-nums text-[#12294A] shadow-sm">
          {countdown}
        </span>
      </div>

      <div className="flex min-h-0 flex-1 gap-2 p-2">
        <div className="relative min-w-0 flex-1">
          <div className="rounded-sm border border-[#C8D2E0] bg-white p-2 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-[8px] font-bold text-[#12294A]">Question No. 1</p>
              <p className="text-[7px] font-semibold text-[#52667A]">+4 | -1.0</p>
            </div>
            <div className="mt-1 h-px bg-[#DDE5EE]" />
            <p className="mt-1.5 text-[9px] leading-[1.45] text-[#26394D]">
              The half-life of a radioactive sample is 14 min. What time is
              required for 75% of the sample to decay?
            </p>

            <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1.5">
              {OPTIONS.map((option, index) => (
                <div key={option} className="flex items-center gap-1.5">
                  <span
                    className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border bg-white ${
                      index === 1
                        ? `border-[#1976D2] ${
                            reduced ? "bg-[#1976D2] shadow-[inset_0_0_0_3px_#ffffff]" : "nta-option-dot"
                          }`
                        : "border-[#7A90A8]"
                    }`}
                    aria-hidden
                  />
                  <span className="text-[8px] font-medium text-[#26394D]">
                    {option}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-2 flex justify-end">
              <span
                className={`inline-flex rounded-sm bg-[#1976D2] px-2.5 py-1 text-[7.5px] font-bold text-white shadow-sm ${
                  reduced ? "" : "nta-save"
                }`}
              >
                Save &amp; Next
              </span>
            </div>
          </div>

          {!reduced && (
            <span
              aria-hidden
              className="nta-pointer pointer-events-none absolute z-20 h-3.5 w-3.5 rounded-full border border-[#1976D2]/70 bg-[#1976D2]/20 shadow-[0_0_0_3px_rgba(25,118,210,0.10)]"
            />
          )}
        </div>

        <div className="w-[72px] shrink-0 border-l border-[#DCE5EF] pl-2">
          <p className="text-[6.5px] font-bold uppercase tracking-[0.08em] text-[#12294A]">
            Palette
          </p>
          <div className="mt-1.5 grid grid-cols-3 gap-1">
            {Array.from({ length: 9 }, (_, index) => (
              <span
                key={index}
                className={`flex aspect-square items-center justify-center rounded-[2px] text-[5.5px] font-bold ${
                  index === 0
                    ? `bg-[#E53935] text-white ${reduced ? "" : "nta-q1"}`
                    : index === 1
                      ? `bg-[#E0E0E0] text-[#455A64] ${reduced ? "" : "nta-q2"}`
                      : "bg-[#E0E0E0] text-[#455A64]"
                }`}
              >
                Q{index + 1}
              </span>
            ))}
          </div>

          <div className="mt-2 space-y-1 text-[5.5px] leading-tight text-[#52667A]">
            <p>
              <span className="mr-1 inline-block h-1.5 w-1.5 rounded-[1px] bg-[#E53935]" />
              Not Answered
            </p>
            <p>
              <span className="mr-1 inline-block h-1.5 w-1.5 rounded-[1px] bg-[#E0E0E0]" />
              Not Visited
            </p>
            <p>
              <span className="mr-1 inline-block h-1.5 w-1.5 rounded-[1px] bg-[#4CAF50]" />
              Answered
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function AnalysisPhase({
  isLight,
  reduced,
}: {
  isLight: boolean;
  reduced: boolean;
}) {
  const panel = isLight
    ? "border-[#C9E3F4] bg-white/80 text-[#0E2238]"
    : "border-white/10 bg-[#121E2D]/80 text-[#F4F2EE]";
  const muted = isLight ? "text-[#355470]" : "text-[#9CA8B8]";

  return (
    <div
      className={`relative h-full ${
        isLight ? "bg-[#F3FAFF]" : "bg-[#09111A]"
      } ${reduced ? "overflow-y-auto" : "overflow-hidden"}`}
    >
      <div
        className={`flex flex-col gap-3 p-3 ${
          reduced ? "" : "analysis-scroll animate-analysis-scroll"
        }`}
      >
        <div className="grid grid-cols-2 gap-3">
          <div className="relative h-[170px] overflow-hidden rounded-2xl bg-gradient-to-br from-[#2563EB] via-[#1D4ED8] to-[#1E40AF] p-3 text-white shadow-[0_16px_40px_-18px_rgba(37,99,235,0.9)]">
            <div
              aria-hidden
              className="absolute -right-10 -top-10 h-28 w-28 rounded-full border border-white/20"
            />
            <div
              aria-hidden
              className="absolute -bottom-14 -left-8 h-32 w-32 rounded-full bg-white/10 blur-2xl"
            />
            <p className="text-[7.5px] font-semibold uppercase tracking-[0.18em] text-white/70">
              Total Score
            </p>
            <p className="mt-2 text-[34px] font-semibold leading-none tracking-[-0.045em]">
              188{" "}
              <span className="text-[13px] font-medium text-white/55">/ 300</span>
            </p>
            <p className="mt-1.5 text-[8px] text-white/70">
              Latest mock · +22 vs last
            </p>
            <div className="absolute bottom-3 left-3 right-3">
              <div className="flex items-center justify-between text-[6.5px] uppercase tracking-[0.12em] text-white/65">
                <span>Accuracy</span>
                <span>62.7%</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-white/20">
                <div className="h-full w-[63%] rounded-full bg-white" />
              </div>
            </div>
          </div>

          <div className="relative h-[170px] overflow-hidden rounded-2xl bg-gradient-to-br from-[#7C3AED] via-[#6D28D9] to-[#4C1D95] p-3 text-white shadow-[0_16px_40px_-18px_rgba(109,40,217,0.9)]">
            <div
              aria-hidden
              className="absolute -right-12 top-10 h-24 w-24 rounded-full bg-white/10 blur-2xl"
            />
            <p className="text-[7.5px] font-semibold uppercase tracking-[0.18em] text-white/70">
              Est. Percentile
            </p>
            <p className="mt-2 text-[34px] font-semibold leading-none tracking-[-0.045em]">
              98.7
              <span className="text-[13px] font-medium text-white/55">%ile</span>
            </p>
            <p className="mt-1.5 text-[8px] text-white/70">
              Top 1.3% of testers
            </p>
            <div className="absolute bottom-3 left-3 right-3 flex items-end gap-1">
              {[38, 54, 46, 65, 78, 92, 100].map((height, index) => (
                <span
                  key={height}
                  className={`flex-1 rounded-t-[2px] bg-white/70${
                    index === 6 ? " bg-white" : ""
                  }`}
                  style={{ height: `${height * 0.25}px` }}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className={`h-[100px] rounded-2xl border p-2.5 ${panel}`}>
            <div className="flex items-center justify-between">
              <p className={`text-[7px] font-semibold uppercase tracking-[0.12em] ${muted}`}>
                Correct
              </p>
              <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
            </div>
            <p className="mt-3 text-[28px] font-semibold leading-none tracking-[-0.04em] text-[#10B981]">
              41
            </p>
            <p className={`mt-2 text-[7px] ${muted}`}>of 50 questions</p>
          </div>

          <div className={`h-[100px] rounded-2xl border p-2.5 ${panel}`}>
            <div className="flex items-center justify-between">
              <p className={`text-[7px] font-semibold uppercase tracking-[0.12em] ${muted}`}>
                Wrong
              </p>
              <span className="h-1.5 w-1.5 rounded-full bg-[#F43F5E]" />
            </div>
            <p className="mt-3 text-[28px] font-semibold leading-none tracking-[-0.04em] text-[#F43F5E]">
              8
            </p>
            <p className={`mt-2 text-[7px] ${muted}`}>−32 marks lost</p>
          </div>

          <div className={`h-[100px] rounded-2xl border p-2.5 ${panel}`}>
            <div className="flex items-center justify-between">
              <p className={`text-[7px] font-semibold uppercase tracking-[0.12em] ${muted}`}>
                Skipped
              </p>
              <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />
            </div>
            <p className="mt-3 text-[28px] font-semibold leading-none tracking-[-0.04em] text-[#F59E0B]">
              1
            </p>
            <p className={`mt-2 text-[7px] ${muted}`}>+4 marks left</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className={`h-[170px] rounded-2xl border p-3 ${panel}`}>
            <div className="flex items-center justify-between">
              <p className="text-[8px] font-semibold uppercase tracking-[0.12em]">
                Section Performance
              </p>
              <span className={`text-[6px] uppercase ${muted}`}>Grouped</span>
            </div>

            <div className="mt-4 space-y-3.5">
              {[
                { label: "Physics", value: 77, color: "#38BDF8", score: "19.25 / 25" },
                { label: "Chemistry", value: 81, color: "#6366F1", score: "20.25 / 25" },
                { label: "Maths", value: 64, color: "#10B981", score: "16.00 / 25" },
              ].map((section) => (
                <div key={section.label}>
                  <div className={`flex items-center justify-between text-[7px] ${muted}`}>
                    <span>{section.label}</span>
                    <span className="tabular-nums">{section.score}</span>
                  </div>
                  <div
                    className={`mt-1 h-2 overflow-hidden rounded-full ${
                      isLight ? "bg-[#D8E9F4]" : "bg-white/10"
                    }`}
                  >
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${section.value}%`, backgroundColor: section.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className={`h-[170px] rounded-2xl border p-3 ${panel}`}>
            <div className="flex items-center justify-between">
              <p className="text-[8px] font-semibold uppercase tracking-[0.12em]">
                Productive Time
              </p>
              <span className={`text-[6px] uppercase ${muted}`}>68%</span>
            </div>

            <div className="relative mt-3 flex h-[96px] items-center justify-center">
              <div
                className="absolute h-20 w-20 rounded-full"
                style={{
                  background:
                    "conic-gradient(#10B981 0 28%, #38BDF8 28% 52%, #6366F1 52% 68%, rgba(148,163,184,0.16) 68% 100%)",
                }}
              />
              <div
                className={`relative flex h-[62px] w-[62px] flex-col items-center justify-center rounded-full ${
                  isLight ? "bg-white" : "bg-[#121E2D]"
                }`}
              >
                <span className="text-[19px] font-semibold leading-none tracking-[-0.04em]">
                  68<span className="text-[8px]">%</span>
                </span>
                <span className={`mt-1 text-[5.5px] uppercase tracking-[0.12em] ${muted}`}>
                  Productive
                </span>
              </div>
            </div>

            <div className="mt-1 flex items-center justify-center gap-3 text-[5.5px]">
              <span className={muted}>
                <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                Correct
              </span>
              <span className={muted}>
                <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-[#6366F1]" />
                Reviewed
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className={`h-[170px] rounded-2xl border p-3 ${panel}`}>
            <p className="text-[8px] font-semibold uppercase tracking-[0.12em]">
              Painful Questions
            </p>
            <p className="mt-4 text-[30px] font-semibold leading-none tracking-[-0.04em]">
              4
              <span className={`ml-1 text-[8px] font-normal ${muted}`}>
                easy Qs missed
              </span>
            </p>
            <div
              className={`mt-4 rounded-xl border px-2.5 py-2 ${
                isLight
                  ? "border-[#B7E9D1] bg-[#EDFDF5] text-[#067A5B]"
                  : "border-[#10B981]/25 bg-[#10B981]/10 text-[#6EE7B7]"
              }`}
            >
              <p className="text-[7px] font-semibold uppercase tracking-[0.12em]">
                +16 marks recoverable
              </p>
              <p className={`mt-1 text-[6.5px] ${muted}`}>
                Topic: Rotational motion
              </p>
            </div>
          </div>

          <div className={`h-[170px] rounded-2xl border p-3 ${panel}`}>
            <p className="text-[8px] font-semibold uppercase tracking-[0.12em]">
              Time Analysis
            </p>
            <div className="mt-4 space-y-3">
              {[
                { label: "Overtimed", value: 74, color: "#F43F5E", time: "12m" },
                { label: "Perfectly Timed", value: 68, color: "#10B981", time: "68%" },
                { label: "Rushed", value: 39, color: "#F59E0B", time: "08m" },
              ].map((item) => (
                <div key={item.label}>
                  <div className={`flex items-center justify-between text-[7px] ${muted}`}>
                    <span>{item.label}</span>
                    <span className="tabular-nums">{item.time}</span>
                  </div>
                  <div
                    className={`mt-1 h-1.5 overflow-hidden rounded-full ${
                      isLight ? "bg-[#D8E9F4]" : "bg-white/10"
                    }`}
                  >
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${item.value}%`, backgroundColor: item.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {!reduced && (
        <>
          <div
            className={`absolute bottom-3 right-2 top-3 w-[3px] rounded-full ${
              isLight ? "bg-[#0E2238]/10" : "bg-white/10"
            }`}
          >
            <span className="analysis-thumb absolute left-0 h-10 w-full rounded-full bg-[#38BDF8]" />
          </div>
          <p
            className={`absolute bottom-2 right-5 text-[5.5px] uppercase tracking-[0.16em] ${muted}`}
          >
            Scrolling live analysis…
          </p>
        </>
      )}
    </div>
  );
}

function RepeatPhase({
  percentile,
  isLight,
  reduced,
}: {
  percentile: number;
  isLight: boolean;
  reduced: boolean;
}) {
  const panel = isLight
    ? "border-[#C9E3F4] bg-white/80 text-[#0E2238]"
    : "border-white/10 bg-[#121E2D]/80 text-[#F4F2EE]";
  const muted = isLight ? "text-[#355470]" : "text-[#9CA8B8]";

  const bars = [
    {
      test: "Test 1",
      value: 63,
      color: "#64748B",
      label: "Baseline",
      className: "",
      delay: "0ms",
    },
    {
      test: "Test 2",
      value: 78,
      color: "#38BDF8",
      label: "Fixed Easy Qs",
      className: "",
      delay: "650ms",
    },
    {
      test: "Test 3",
      value: 90,
      color: "#6366F1",
      label: "Cut Time Leaks",
      className: "",
      delay: "1300ms",
    },
    {
      test: "Test 4",
      value: 99,
      color: "#10B981",
      label: "Exam Ready",
      className: "bg-gradient-to-t from-[#10B981] to-[#F59E0B]",
      delay: "1950ms",
    },
  ];

  return (
    <div className={`flex h-full flex-col p-3 ${isLight ? "bg-[#F3FAFF]" : "bg-[#09111A]"}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className={`text-[8px] font-semibold uppercase tracking-[0.18em] ${muted}`}>
            Your Growth Across 4 Mocks
          </p>
          <p className={`mt-1 text-[9px] ${muted}`}>
            Test · Analyse · Repeat
          </p>
        </div>

        <div className={`shrink-0 rounded-2xl border px-2.5 py-1.5 text-right ${panel}`}>
          <div className="flex items-center justify-end gap-1.5">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#10B981]" />
            <span className={`text-[6px] font-semibold uppercase tracking-[0.12em] ${muted}`}>
              Live percentile
            </span>
          </div>
          <p className="mt-0.5 text-[23px] font-semibold leading-none tracking-[-0.04em]">
            {percentile}
            <span className="ml-0.5 text-[9px] font-medium text-[#10B981]">%ile</span>
          </p>
          <p className={`mt-1 text-[5.5px] uppercase tracking-[0.08em] ${muted}`}>
            63 → 99 · +36 jump
          </p>
        </div>
      </div>

      <div className={`relative mt-3 h-52 sm:h-56 lg:h-64 ${panel} rounded-2xl border`}>
        <div
          aria-hidden
          className="absolute inset-x-0 top-6 border-t border-dashed border-[#D8B586]"
        >
          <span className="absolute -top-2 right-2 rounded-full bg-[#D8B586] px-1.5 py-0.5 text-[5.5px] font-bold text-[#0B121B] shadow-sm">
            99%ile · DREAM NIT
          </span>
        </div>

        <div
          aria-hidden
          className={`pointer-events-none absolute inset-x-0 bottom-9 top-6 ${
            isLight ? "text-[#0E2238]/10" : "text-white/10"
          }`}
        >
          {[0, 25, 50, 75, 100].map((line) => (
            <div
              key={line}
              className="absolute inset-x-0 border-t border-current"
              style={{ top: `${line}%` }}
            />
          ))}
        </div>

        <div className="absolute inset-x-2 bottom-9 top-6 flex items-end justify-around gap-2 sm:gap-3">
          {bars.map((bar) => (
            <div
              key={bar.test}
              className="flex h-full w-full max-w-[52px] flex-col justify-end"
            >
              <div className="relative flex h-full flex-col justify-end">
                {bar.value === 99 && (
                  <span className="absolute -top-4 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#10B981] px-1.5 py-0.5 text-[5.5px] font-bold text-white shadow-sm">
                    99%ile
                  </span>
                )}
                <div
                  className={`w-full origin-bottom rounded-t-lg ${
                    bar.className
                  } ${reduced ? "" : "growth-bar"}`}
                  style={{
                    height: `${bar.value}%`,
                    backgroundColor: bar.className
                      ? undefined
                      : `${bar.color}${bar.value === 99 ? "" : "cc"}`,
                    animationDelay: bar.delay,
                  }}
                />
              </div>
            </div>
          ))}
        </div>

        <div className="absolute inset-x-2 bottom-2 grid grid-cols-4 gap-1 text-center">
          {bars.map((bar) => (
            <div key={bar.test} className="min-w-0">
              <p className="text-[6px] font-semibold uppercase tracking-[0.05em]">
                {bar.test}
              </p>
              <p
                className={`mt-0.5 truncate text-[5px] ${
                  bar.value === 99 ? "font-semibold text-[#B8842F]" : muted
                }`}
              >
                {bar.label}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function PhasePanel({
  index,
  countdown,
  percentile,
  isLight,
  reduced,
}: {
  index: number;
  countdown: string;
  percentile: number;
  isLight: boolean;
  reduced: boolean;
}) {
  if (index === 0) {
    return <TestPhase countdown={countdown} reduced={reduced} />;
  }
  if (index === 1) {
    return <AnalysisPhase isLight={isLight} reduced={reduced} />;
  }
  return (
    <RepeatPhase percentile={percentile} isLight={isLight} reduced={reduced} />
  );
}

export function TestAnalyseRepeatShowcase() {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const reduced = usePrefersReducedMotion();

  const [phase, setPhase] = useState(0);
  const [outgoingPhase, setOutgoingPhase] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [countdown, setCountdown] = useState(TEST_START_SECONDS);
  const [percentile, setPercentile] = useState(63);

  const phaseRef = useRef(0);
  const transitionTimer = useRef<number | null>(null);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const changePhase = useCallback(
    (next: number) => {
      const current = phaseRef.current;
      if (current === next) return;

      if (!reduced) {
        setOutgoingPhase(current);
        if (transitionTimer.current !== null) {
          window.clearTimeout(transitionTimer.current);
        }
        transitionTimer.current = window.setTimeout(
          () => setOutgoingPhase(null),
          460,
        );
      }

      phaseRef.current = next;
      setPhase(next);
    },
    [reduced],
  );

  useEffect(
    () => () => {
      if (transitionTimer.current !== null) {
        window.clearTimeout(transitionTimer.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (reduced || paused) return;
    const timer = window.setTimeout(() => {
      changePhase((phase + 1) % PHASES.length);
    }, PHASES[phase].duration);
    return () => window.clearTimeout(timer);
  }, [changePhase, paused, phase, reduced]);

  useEffect(() => {
    if (!paused) return;
    const timer = window.setTimeout(() => setPaused(false), 4400);
    return () => window.clearTimeout(timer);
  }, [paused]);

  useEffect(() => {
    if (phase !== 0) return;
    setCountdown(TEST_START_SECONDS);
    if (reduced) return;
    const timer = window.setInterval(() => {
      setCountdown((seconds) => Math.max(TEST_END_SECONDS, seconds - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, reduced]);

  useEffect(() => {
    if (phase !== 2) {
      setPercentile(63);
      return;
    }

    setPercentile(63);
    if (reduced) {
      setPercentile(99);
      return;
    }

    const timers = [
      window.setTimeout(() => setPercentile(78), 1400),
      window.setTimeout(() => setPercentile(90), 2050),
      window.setTimeout(() => setPercentile(99), 2750),
    ];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [phase, reduced]);

  const selectPhase = (index: number) => {
    setPaused(true);
    changePhase(index);
  };

  return (
    <div className="relative mx-auto w-full max-w-[720px]">
      <div
        aria-hidden
        className={`absolute -inset-5 rounded-[2.4rem] blur-3xl ${
          isLight ? "bg-[#BFE7FB]/75" : "bg-[#173A55]/55"
        }`}
      />
      <div
        aria-hidden
        className={`absolute -inset-10 rounded-[3rem] blur-3xl ${
          isLight ? "bg-[#D8B586]/20" : "bg-[#D8B586]/10"
        }`}
      />

      <div
        className={`relative overflow-hidden rounded-2xl border shadow-2xl backdrop-blur-xl ${
          isLight
            ? "border-[#A5D3EA] bg-white/85 shadow-[0_30px_80px_-30px_rgba(14,116,184,0.3)]"
            : "border-white/10 bg-[#0E1622]/90 shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)]"
        }`}
      >
        <div
          className={`flex items-center gap-2 border-b px-3 py-2 ${
            isLight
              ? "border-[#C9E3F4] bg-white/55 text-[#355470]"
              : "border-white/10 bg-white/[0.03] text-[#9CA8B8]"
          }`}
        >
          <div className="flex items-center gap-1" aria-hidden>
            {["#F87171", "#FBBF24", "#34D399"].map((color) => (
              <span
                key={color}
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: color }}
              />
            ))}
          </div>
          <span
            className={`mx-auto rounded px-2 py-0.5 text-[6.5px] ${
              isLight
                ? "bg-[#EAF5FC] text-[#355470]"
                : "bg-white/[0.04] text-[#9CA8B8]"
            }`}
          >
            protests.in/live
          </span>
          <span className="flex items-center gap-1 text-[6px] font-semibold uppercase tracking-[0.1em]">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#10B981]" />
            Live
          </span>
        </div>

        <div
          className={`border-b px-2.5 py-2 ${
            isLight
              ? "border-[#C9E3F4] bg-white/40"
              : "border-white/10 bg-white/[0.02]"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate">
                <BrandWordmark className="text-[7px] uppercase tracking-[0.18em]" />
              </p>
              <p
                className={`mt-0.5 truncate text-[8.5px] font-semibold tracking-[-0.01em] ${
                  isLight ? "text-[#0E2238]" : "text-[#F4F2EE]"
                }`}
              >
                Test · Analyse · Repeat
              </p>
            </div>
            <span
              className={`shrink-0 rounded-full border px-1.5 py-1 text-[5px] font-semibold uppercase tracking-[0.1em] ${
                isLight
                  ? "border-[#B7E9D1] bg-[#EDFDF5] text-[#067A5B]"
                  : "border-[#10B981]/25 bg-[#10B981]/10 text-[#6EE7B7]"
              }`}
            >
              Live loop
            </span>
          </div>

          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {PHASES.map((item, index) => {
              const active = phase === index;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => selectPhase(index)}
                  aria-current={active ? "step" : undefined}
                  className="group relative pb-1.5 text-left"
                >
                  <span
                    className={`block text-[7px] font-bold uppercase tracking-[0.1em] transition-colors sm:text-[7.5px] ${
                      active
                        ? isLight
                          ? "text-[#0E2238]"
                          : "text-[#F4F2EE]"
                        : isLight
                          ? "text-[#52708A] group-hover:text-[#0E2238]"
                          : "text-[#8294AA] group-hover:text-[#D7E0EB]"
                    }`}
                  >
                    {item.label}
                  </span>

                  <span
                    className={`absolute inset-x-0 bottom-0 h-[2px] overflow-hidden rounded-full ${
                      isLight ? "bg-[#B9D9EA]" : "bg-white/10"
                    }`}
                  >
                    {active && (
                      <span
                        key={`${item.label}-${paused ? "held" : "live"}`}
                        className={`block h-full origin-left bg-twilight-gold ${
                          paused || reduced
                            ? "scale-x-100"
                            : "animate-phase-fill"
                        }`}
                        style={{
                          animationDuration: `${item.duration}ms`,
                        }}
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="relative h-[440px] sm:h-[500px] lg:h-[clamp(430px,54vh,560px)]">
          {outgoingPhase !== null && outgoingPhase !== phase && (
            <div
              aria-hidden
              className={`absolute inset-0 z-0 ${
                reduced ? "hidden" : "phase-exit"
              }`}
            >
              <PhasePanel
                index={outgoingPhase}
                countdown={formatCountdown(countdown)}
                percentile={percentile}
                isLight={isLight}
                reduced={reduced}
              />
            </div>
          )}

          <div
            key={`phase-${phase}-${paused ? "paused" : "live"}`}
            className={`absolute inset-0 z-10 ${
              reduced ? "" : "phase-enter"
            }`}
          >
            <PhasePanel
              index={phase}
              countdown={formatCountdown(countdown)}
              percentile={percentile}
              isLight={isLight}
              reduced={reduced}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
