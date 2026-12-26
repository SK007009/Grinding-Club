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
        {["Physics Numerical", "Chemistry Single Correct", "Chemistry Numerical", "Mathematics Single Correct", "Mathematics Numerical"].map(section => (
          <span key={section} className="text-[6px] font-semibold text-[#52667A]">{section}</span>
        ))}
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

            <div className="mt-2 grid grid-cols-1 gap-y-1.5">
              {OPTIONS.map((option, index) => (
                <div key={option} className="flex items-center gap-1.5">
                  <span
                    className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border bg-white ${
                      index === 2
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

        <div className="w-[25%] shrink-0 border border-[#B3D4E8] bg-[#E6F3FA]">
          <div className="border-b border-[#B3D4E8] p-2 text-[7px] font-semibold">Candidate</div>
          <div className="grid grid-cols-2 gap-1 p-2 text-[6px]"><span>Answered (0)</span><span>Not Answered (1)</span><span>Not Visited (74)</span><span>Marked (0)</span><span className="col-span-2">Answered &amp; Marked (0)</span></div>
          <div className="bg-[#1D5B96] px-2 py-1.5 text-[7px] font-semibold text-white">Physics Single Correct<br /><span className="font-normal">Choose a Question</span></div>
          <div className="grid grid-cols-5 gap-0.5 p-1.5">
            {Array.from({ length: 20 }, (_, index) => (
              <span key={index} className={`flex aspect-square w-full max-w-5 items-center justify-center rounded-sm border text-[7px] font-bold ${index === 0 ? `border-[#E53935] bg-[#E53935] text-white ${reduced ? "" : "nta-q1"}` : "border-[#9E9E9E] bg-white text-[#444]"}`}>{index + 1}</span>
            ))}
          </div>
          <div className="mx-2 flex justify-between border-t border-[#B3D4E8] py-1 text-[6px] text-[#1D5B96]"><span>Answered 0/20</span><span>Max Marks 80</span></div>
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
      <div className={`flex flex-col gap-3 p-3 ${reduced ? "" : "analysis-scroll animate-analysis-scroll"}`}>
        <div className={`rounded-2xl border p-3 ${panel}`}><p className="text-[7px] font-semibold uppercase tracking-[0.2em] text-[#B8842F]">Analysis · Executive Report</p><div className="mt-1 flex items-center justify-between gap-2"><div><p className="text-[13px]">JEE Main · Previous Year Paper</p><p className={`mt-1 text-[7px] ${muted}`}>Submitted after the test</p></div><span className="rounded bg-[#B8842F] px-2 py-1.5 text-[7px] font-bold text-white">Clean Re-Attempt (26)</span></div></div>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-gradient-to-br from-blue-600 via-blue-700 to-indigo-800 p-3 text-white"><p className="text-[8px] font-semibold uppercase">Total Score</p><p className="mt-3 text-[30px] font-extrabold">188 <span className="text-[11px] text-white/70">/ 300</span></p><div className="mt-3 flex flex-wrap gap-1 text-[6px] font-semibold">{["Phy 64", "Chem 68", "Math 56", "Positive: +196 | Lost: -8"].map(x => <span key={x} className="rounded-full bg-white/10 px-2 py-1">{x}</span>)}</div></div>
          <div className="rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-purple-700 p-3 text-white"><div className="flex justify-between text-[8px] font-semibold uppercase"><span>Est. Percentile</span><span className="rounded-full bg-white/15 px-2 py-1">View &gt;</span></div><p className="mt-3 text-[30px] font-extrabold">98.7 <span className="text-[11px] text-white/70">%ile</span></p><p className="mt-3 rounded-full bg-white/10 px-2 py-1 text-[6px] font-semibold">Rank ~#19,500–#21,000 · Attempted 57/75</p></div>
        </div>
        <div className="grid grid-cols-5 gap-1.5">{[{label:"CORRECT", value:"49", pill:"+196 marks", color:"#10B981"}, {label:"WRONG", value:"8", pill:"-8 marks lost", color:"#F43F5E"}, {label:"SKIPPED", value:"18", pill:"24% of paper", color:"#F59E0B"}, {label:"ACCURACY", value:"85.96%", pill:"49 / 57 attempted", color:"#38BDF8"}, {label:"TIME TAKEN", value:"2h 45m", pill:"Avg 132s / Q", color:"#A78BFA"}].map(stat => <div key={stat.label} className={`min-w-0 rounded-xl border p-2 ${panel}`}><p className="truncate text-[6px] font-bold" style={{color: stat.color}}>{stat.label}</p><p className="mt-2 text-[13px] font-bold" style={{color: stat.color}}>{stat.value}</p><p className={`mt-2 text-[5px] ${muted}`}>{stat.pill}</p></div>)}</div>
        <div className={`h-[170px] rounded-2xl border p-3 ${panel}`}><p className="text-[8px] font-semibold uppercase">Section Performance</p><div className="mt-4 space-y-4">{[{label:"Physics", score:"64 / 100", width:"64%"}, {label:"Chemistry", score:"68 / 100", width:"68%"}, {label:"Mathematics", score:"56 / 100", width:"56%"}].map(section => <div key={section.label}><div className={`flex justify-between text-[7px] ${muted}`}><span>{section.label}</span><span>{section.score}</span></div><div className="mt-1 h-2 rounded-full bg-slate-500/20"><div className="h-full rounded-full bg-[#38BDF8]" style={{width: section.width}} /></div></div>)}</div></div>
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
