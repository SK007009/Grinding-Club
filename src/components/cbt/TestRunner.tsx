import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { QuestionImage } from "../QuestionImage";
import { useLocation, useNavigate } from "react-router-dom";
import type { Paper, Question, QuestionStatus } from "../../types";
import { formatCountdown } from "../../lib/format";
import { InlineMathText, MathText } from "../../lib/tex";
import { useAuth } from "../../context/AuthContext";
import {
  buildAttemptRecord,
  persistAttemptRecord,
  saveAttemptRecord,
  toNewTestAttempt,
} from "../../lib/attempts";
import { markAttemptSynced, saveAttempt } from "../../lib/indexedDb";
import { getAccountScope } from "../../lib/accountScope";
import { evaluate } from "../../lib/scoring";
import { saveTestAttempt } from "../../lib/supabase";
import {
  buildSections,
  flattenSections,
  globalQuestionNumbers,
  type RunnerSection,
} from "../../lib/sections";
import { canAnswerQuestion } from "../../lib/paperRules";
import {
  bootExam,
  canTick,
  clearSession,
  createSession,
  deriveStatus,
  finalizeSession,
  flushActiveQuestion,
  hasAnswer,
  loadSession,
  parseFreshFlag,
  saveSession,
  shouldAutoSubmit,
  shouldPersistSession,
  stripFreshFlag,
  subjectsFromIntervals,
  type ExamPhase,
  type TestSession,
} from "../../lib/session";
import { saveMistakesFromAttempt } from "../../lib/mistakesStore";
import {
  exitFullscreen,
  isFullscreen,
  toggleFullscreen,
} from "../../lib/fullscreen";
import { NumericKeypad } from "./NumericKeypad";
import { QuestionPalette } from "./QuestionPalette";
import { SubmitConfirmModal } from "./SubmitConfirmModal";

interface CbtTestRunnerProps {
  paper: Paper;
  candidateName: string;
  rollNumber?: string;
}

const HEADER_BG = "#222222";
const NTA_BLUE = "#1976D2";

/** Real wall-clock delta between two flushes; never a hardcoded `+1 s`. */
interface ClockDelta {
  deltaSec: number;
  elapsedSec: number;
}

/** Fold per-question 30-minute buckets into per-subject windows. */
function withIntervalJourney(
  session: TestSession,
  questions: Question[],
): TestSession {
  return {
    ...session,
    timeByBucket: subjectsFromIntervals(questions, session.intervalStats),
  };
}

export function CbtTestRunner({
  paper,
  candidateName,
  rollNumber,
}: CbtTestRunnerProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { profile } = useAuth();

  const sections = useMemo(
    () => buildSections(paper.questions, paper.sections, paper.marking),
    [paper.questions, paper.sections, paper.marking],
  );
  const orderedQuestions = useMemo(() => flattenSections(sections), [sections]);
  // Tabs and the submit summary show ONLY sections actually present; the
  // `currentSection` fallback keeps working for a paper with no questions.
  const presentSections = useMemo(
    () => sections.filter((section) => section.questions.length > 0),
    [sections],
  );
  // One global 1..N label per question, matching `QuestionMetric.number`.
  const questionNumbers = useMemo(
    () => globalQuestionNumbers(orderedQuestions),
    [orderedQuestions],
  );

  const [phase, setPhase] = useState<ExamPhase>("loading");
  const [session, setSession] = useState<TestSession | null>(null);
  const [limitNotice, setLimitNotice] = useState<string | null>(null);
  // null until the paper is ready: nothing can tick before the exam exists.
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [resumeCandidate, setResumeCandidate] = useState<TestSession | null>(null);

  const [instructionOpen, setInstructionOpen] = useState(true);
  const [fontScale, setFontScale] = useState(1);
  const [magnified, setMagnified] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);
  const answerRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const submittingRef = useRef(false);

  // Wall-clock anchors: `lastClockMsRef` is the epoch ms of the last flush and
  // `clockCarryMsRef` keeps the sub-second remainder, so a tick and a click
  // can never count the same second twice.
  const lastClockMsRef = useRef(Date.now());
  const clockCarryMsRef = useRef(0);
  // Latest session for event handlers (pagehide, clock math), so listeners
  // are bound once instead of on every tick.
  const sessionRef = useRef<TestSession | null>(null);
  const pendingForcePersistRef = useRef(false);
  const lastPersistedAtRef = useRef(0);

  useEffect(() => {
    const syncFullScreen = () => setFullScreen(isFullscreen());
    const events = [
      "fullscreenchange",
      "webkitfullscreenchange",
      "mozfullscreenchange",
      "MSFullscreenChange",
    ];
    events.forEach((event) =>
      document.addEventListener(event, syncFullScreen),
    );
    syncFullScreen();
    return () =>
      events.forEach((event) =>
        document.removeEventListener(event, syncFullScreen),
      );
  }, []);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  /** Real whole seconds since the previous flush; the remainder is carried. */
  const takeClock = useCallback((): ClockDelta => {
    const now = Date.now();
    const ms =
      Math.max(0, now - lastClockMsRef.current) + clockCarryMsRef.current;
    const deltaSec = Math.floor(ms / 1000);

    // The anchor moves to `now` and the remainder stays in the carry, so a
    // 1 s tick and a click never count the same fractional second twice.
    clockCarryMsRef.current = ms - deltaSec * 1000;
    lastClockMsRef.current = now;

    const startedAt = sessionRef.current?.startedAt ?? now;
    return {
      deltaSec,
      elapsedSec: Math.max(0, Math.round((now - startedAt) / 1000)),
    };
  }, []);

  /** Flush the clock into a question; a zero delta keeps the reference. */
  const flushActive = useCallback(
    (prev: TestSession, questionId: string | undefined, clock: ClockDelta) => {
      const flushed = flushActiveQuestion(
        prev,
        questionId,
        clock.deltaSec,
        clock.elapsedSec,
      );
      return flushed === prev
        ? prev
        : withIntervalJourney(flushed, orderedQuestions);
    },
    [orderedQuestions],
  );

  // `pagehide` (tab close, back/forward, mobile app switch) saves at once,
  // including the second in flight at that moment.
  useEffect(() => {
    const flush = () => {
      const latest = sessionRef.current;
      if (!latest) return;
      const flushed = flushActive(
        latest,
        orderedQuestions[latest.currentIndex]?.id,
        takeClock(),
      );
      saveSession({
        ...flushed,
        remainingSeconds: Math.max(
          0,
          Math.round((flushed.endsAt - Date.now()) / 1000),
        ),
      });
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [flushActive, orderedQuestions, takeClock]);

  // Bootstrap the attempt: `?fresh=1` wipes even when a run is already mounted,
  // otherwise a live session asks the candidate before hydrating.
  useEffect(() => {
    const fresh = parseFreshFlag(location.search);
    if (!fresh && (session || resumeCandidate)) return;

    const boot = bootExam({
      paper,
      search: location.search,
      now: Date.now(),
      readSession: loadSession,
    });

    if (fresh) {
      // Consume ONLY the flag: every other query param survives the refresh.
      navigate(
        { pathname: location.pathname, search: stripFreshFlag(location.search) },
        { replace: true },
      );
    }
    if (boot.wiped) clearSession(paper.paperId);

    setResumeCandidate(boot.phase === "ready" ? boot.session : null);
    setSession(boot.phase === "running" ? boot.session : null);
    setTimeLeft(boot.timeLeft);
    setPhase(boot.phase);
  }, [
    session,
    resumeCandidate,
    paper,
    location.pathname,
    location.search,
    navigate,
  ]);

  // Persist ONLY live, unexpired runs under cbt_active_<testId>: periodic
  // writes are throttled to 5 s, while an answer, navigation, mark toggle,
  // Clear Response or `pagehide` forces an immediate save (A5).
  useEffect(() => {
    if (phase !== "running" || !session || timeLeft === null) return;

    const now = Date.now();
    const force = pendingForcePersistRef.current;
    if (
      !shouldPersistSession({
        phase,
        timeLeft,
        lastPersistedAt: lastPersistedAtRef.current,
        now,
        force,
      })
    ) {
      return;
    }

    pendingForcePersistRef.current = false;
    lastPersistedAtRef.current = now;
    saveSession({ ...session, remainingSeconds: timeLeft });
  }, [phase, session, timeLeft]);

  // Countdown exists only while phase === "running".
  useEffect(() => {
    if (
      !canTick({
        phase,
        session,
        timeLeft,
        questionCount: orderedQuestions.length,
      })
    ) {
      return;
    }

    // `canTick` already rejects a null session; narrow it for this closure.
    const liveSession = session;
    if (!liveSession) return;

    const endsAt = liveSession.endsAt;
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
      setTimeLeft(remaining);

      // The tick books its OWN real delta, never a hardcoded `+1 s`, so it
      // cannot double count a second a click already flushed.
      const clock = takeClock();
      setSession((prev) => {
        if (!prev) return prev;
        const activeQuestion = orderedQuestions[prev.currentIndex];
        if (!activeQuestion) return { ...prev, remainingSeconds: remaining };

        const flushed = flushActiveQuestion(
          prev,
          activeQuestion.id,
          clock.deltaSec,
          clock.elapsedSec,
        );
        const next =
          flushed === prev
            ? prev
            : withIntervalJourney(flushed, orderedQuestions);
        return { ...next, remainingSeconds: remaining };
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [phase, orderedQuestions, session?.endsAt, takeClock, timeLeft === null]);

  // First visit marks Not Answered (red) and bumps the question's visit count.
  useEffect(() => {
    const activeQuestion = session
      ? orderedQuestions[session.currentIndex]
      : undefined;
    if (!activeQuestion) return;
    setSession((prev) => {
      if (!prev) return prev;
      const question = orderedQuestions[prev.currentIndex];
      if (!question) return prev;
      return {
        ...prev,
        visited: { ...prev.visited, [question.id]: true },
        visitCount: {
          ...prev.visitCount,
          [question.id]: (prev.visitCount[question.id] ?? 0) + 1,
        },
      };
    });
  }, [orderedQuestions, session?.currentIndex]);

  const goTo = useCallback(
    (index: number) => {
      const clamped = Math.min(Math.max(index, 0), orderedQuestions.length - 1);
      const target = orderedQuestions[clamped];
      if (!target) return;

      // Navigation flushes the in-flight second and saves immediately.
      const clock = takeClock();
      pendingForcePersistRef.current = true;
      setSession((prev) => {
        if (!prev) return prev;
        const flushed = flushActive(
          prev,
          orderedQuestions[prev.currentIndex]?.id,
          clock,
        );
        return {
          ...flushed,
          currentIndex: clamped,
          visited: { ...flushed.visited, [target.id]: true },
        };
      });
    },
    [orderedQuestions, takeClock, flushActive],
  );

  const currentQuestion = session
    ? orderedQuestions[session.currentIndex]
    : undefined;
  const currentSection: RunnerSection =
    sections.find((section) =>
      section.questions.some((question) => question.id === currentQuestion?.id),
    ) ?? sections[0];

  const localIndex = currentSection
    ? currentSection.questions.findIndex(
        (question) => question.id === currentQuestion?.id,
      )
    : -1;

  const setAnswer = (questionId: string, value: string | null) => {
    if (session && !canAnswerQuestion(paper, session, questionId, value)) {
      setLimitNotice(questionId);
      return;
    }
    setLimitNotice(null);
    const clock = takeClock();
    pendingForcePersistRef.current = true;
    setSession((prev) => {
      if (!prev) return prev;

      const flushed = flushActive(
        prev,
        orderedQuestions[prev.currentIndex]?.id,
        clock,
      );

      // Every answer change re-stamps when the student settled on it, so a
      // revisited question keeps the wall-clock second of the final decision.
      const answeredAt = { ...flushed.answeredAtElapsedSec };
      if (value === null || value.trim() === "") {
        delete answeredAt[questionId];
      } else {
        answeredAt[questionId] = clock.elapsedSec;
      }

      return {
        ...flushed,
        answers: { ...flushed.answers, [questionId]: value },
        visited: { ...flushed.visited, [questionId]: true },
        answeredAtElapsedSec: answeredAt,
      };
    });
  };

  const clearResponse = () => {
    if (!currentQuestion) return;
    setLimitNotice(null);
    const questionId = currentQuestion.id;
    const clock = takeClock();
    pendingForcePersistRef.current = true;
    setSession((prev) => {
      if (!prev) return prev;
      const flushed = flushActive(prev, questionId, clock);
      const answeredAt = { ...flushed.answeredAtElapsedSec };
      delete answeredAt[questionId];
      return {
        ...flushed,
        answers: { ...flushed.answers, [questionId]: null },
        visited: { ...flushed.visited, [questionId]: true },
        answeredAtElapsedSec: answeredAt,
      };
    });
  };

  const toggleBookmark = () => {
    if (!currentQuestion) return;
    const questionId = currentQuestion.id;
    const clock = takeClock();
    pendingForcePersistRef.current = true;
    setSession((prev) => {
      if (!prev) return prev;
      const flushed = flushActive(prev, questionId, clock);
      return {
        ...flushed,
        marked: {
          ...flushed.marked,
          [questionId]: !flushed.marked[questionId],
        },
      };
    });
  };

  const markForReviewNext = () => {
    if (!currentQuestion || !session) return;
    const nextIndex = Math.min(session.currentIndex + 1, orderedQuestions.length - 1);
    const nextQuestion = orderedQuestions[nextIndex];
    const clock = takeClock();
    pendingForcePersistRef.current = true;
    setSession((prev) => {
      if (!prev) return prev;
      const flushed = flushActive(prev, currentQuestion.id, clock);
      return {
        ...flushed,
        marked: { ...flushed.marked, [currentQuestion.id]: true },
        currentIndex: nextIndex,
        visited: nextQuestion
          ? { ...flushed.visited, [nextQuestion.id]: true }
          : flushed.visited,
      };
    });
  };

  const saveNext = () => {
    if (!currentQuestion || !session) return;
    const nextIndex = Math.min(session.currentIndex + 1, orderedQuestions.length - 1);
    const nextQuestion = orderedQuestions[nextIndex];
    const clock = takeClock();
    pendingForcePersistRef.current = true;
    setSession((prev) => {
      if (!prev) return prev;
      const flushed = flushActive(prev, currentQuestion.id, clock);

      // Save & Next locks the answer and records the wall-clock second it
      // was locked at (REQ-5.2), so the 30-minute bucket never depends on
      // the next redraw.
      const answeredAt = { ...flushed.answeredAtElapsedSec };
      if (hasAnswer(flushed, currentQuestion.id)) {
        answeredAt[currentQuestion.id] = clock.elapsedSec;
      }

      return {
        ...flushed,
        marked: { ...flushed.marked, [currentQuestion.id]: false },
        currentIndex: nextIndex,
        visited: nextQuestion
          ? { ...flushed.visited, [nextQuestion.id]: true }
          : flushed.visited,
        answeredAtElapsedSec: answeredAt,
      };
    });
  };

  const startFresh = useCallback(() => {
    submittingRef.current = false;
    clearSession(paper.paperId);
    const created = createSession(paper);

    // Re-anchor the wall clock: the discarded attempt's tail seconds must
    // never leak into the fresh one.
    lastClockMsRef.current = Date.now();
    clockCarryMsRef.current = 0;
    lastPersistedAtRef.current = 0;
    pendingForcePersistRef.current = true;

    setResumeCandidate(null);
    setSession(created);
    setTimeLeft(created.remainingSeconds);
    setPhase("running");
  }, [paper]);

  const submitTest = useCallback(async () => {
    if (!session || phase !== "running" || submittingRef.current) return;
    submittingRef.current = true;

    try {
      // Submit flushes the in-flight tail second, then freezes the snapshot:
      // clear the resume slot → finalise → evaluate → persist → navigate.
      const clock = takeClock();
      const activeId = orderedQuestions[session.currentIndex]?.id;
      const flushed = flushActive(session, activeId, clock);
      const finalSession = finalizeSession(
        flushed,
        Date.now(),
        clock.elapsedSec,
        activeId,
      );

      setConfirmOpen(false);
      setPhase("submitting");
      clearSession(paper.paperId);

      const result = evaluate(paper, finalSession);
      const record = buildAttemptRecord(paper, finalSession, result);
      // Local history FIRST (synchronously), then the IndexedDB copy is
      // best-effort: an IDB rejection resolves `false` and never blocks the
      // analysis navigation (REQ-8.1).
      const persisted = persistAttemptRecord(record, {
        local: saveAttemptRecord,
        indexedDb: (entry) =>
          saveAttempt({
            id: entry.attemptId,
            paperId: entry.testId,
            paperTitle: entry.testTitle,
            answers: entry.session.answers,
            score: entry.score,
            maxScore: entry.maxScore,
            submittedAt: entry.submittedAt,
            synced: false,
          }),
      });

      // Mistakes Hub feed: wrong, missed-easy/slow and bookmarked questions
      // are captured in the same submit, never behind a separate button.
      void saveMistakesFromAttempt(paper, record, profile).catch(() => {});

      // Best-effort cloud copy; paywall/RLS/network failures never block.
      void saveTestAttempt(toNewTestAttempt(record), profile).then(async () => {
        if (await persisted.indexedDb && profile?.id && getAccountScope() === profile.id) {
          await markAttemptSynced(record.attemptId);
        }
      }).catch(() => {});

      setSession(finalSession);
      setTimeLeft(finalSession.remainingSeconds);
      setPhase("submitted");
      await exitFullscreen();
      navigate(`/analysis/${record.attemptId}`, { replace: true });
    } catch {
      // A failed submit must stay retryable: reset ONLY here, never in a
      // `finally`, because a successful submit keeps `submittingRef` locked
      // through exit/navigation so auto-submit cannot refire.
      submittingRef.current = false;
      setPhase("running");
    }
  }, [session, phase, paper, profile, navigate, orderedQuestions, takeClock, flushActive]);

  // Auto-submit only from a live, fully-loaded run.
  useEffect(() => {
    if (
      shouldAutoSubmit({
        phase,
        timeLeft,
        questionCount: orderedQuestions.length,
      })
    ) {
      void submitTest();
    }
  }, [phase, timeLeft, orderedQuestions.length, submitTest]);

  const resumePrevious = useCallback(() => {
    if (!resumeCandidate) return;
    const remaining = Math.max(
      0,
      Math.round((resumeCandidate.endsAt - Date.now()) / 1000),
    );
    if (remaining <= 0) {
      startFresh();
      return;
    }
    setSession({
      ...resumeCandidate,
      currentIndex: Math.min(
        Math.max(resumeCandidate.currentIndex, 0),
        Math.max(orderedQuestions.length - 1, 0),
      ),
      remainingSeconds: remaining,
    });
    setTimeLeft(remaining);
    lastClockMsRef.current = Date.now();
    clockCarryMsRef.current = 0;
    lastPersistedAtRef.current = 0;
    pendingForcePersistRef.current = true;
    setResumeCandidate(null);
    setPhase("running");
  }, [resumeCandidate, orderedQuestions.length, startFresh]);

  const statuses = useMemo<Record<string, QuestionStatus>>(
    () =>
      session
        ? Object.fromEntries(
            orderedQuestions.map((question) => [
              question.id,
              deriveStatus(session, question.id),
            ]),
          )
        : {},
    [orderedQuestions, session],
  );

  const paperTag =
    (paper.title.match(/\b20\d{2}\b/)?.[0]
      ? `JEE Main ${paper.title.match(/\b20\d{2}\b/)?.[0]}`
      : "JEE Main");

  const zoom = fontScale * (magnified ? 1.2 : 1);

  const switchSection = (section: RunnerSection) => {
    if (section.questions.length === 0) return;
    goTo(section.startIndex);
  };

  const scrollTabs = (direction: number) => {
    tabsRef.current?.scrollBy({ left: direction * 220, behavior: "smooth" });
  };

  if (phase === "ready" && resumeCandidate) {
    const remaining = Math.max(
      0,
      Math.round((resumeCandidate.endsAt - Date.now()) / 1000),
    );
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-6">
        <div className="w-full max-w-md rounded-sm border border-[#D0D7DE] bg-white p-6 shadow-sm">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[#1976D2]">
            Session found
          </p>
          <h1 className="mt-2 text-[17px] font-bold text-[#222]">
            Resume Previous Session
          </h1>
          <p className="mt-2 text-[12.5px] leading-6 text-slate-600">
            An in-progress attempt for {paper.title} has{" "}
            <strong className="font-mono text-[#222]">
              {formatCountdown(remaining)}
            </strong>{" "}
            left. Resume it with your saved answers, or start fresh and discard
            them.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={resumePrevious}
              className="rounded bg-[#1976D2] px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-[#1565C0]"
            >
              Resume Previous Session
            </button>
            <button
              type="button"
              onClick={startFresh}
              className="rounded border border-[#D0D7DE] bg-white px-4 py-2 text-[12.5px] font-semibold text-[#333] hover:bg-[#F6F8FA]"
            >
              Start Fresh
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === "loading" || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-6 text-[13px] text-slate-600">
        Loading test…
      </div>
    );
  }

  if (phase === "submitting" || phase === "submitted") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-6 text-[13px] text-slate-600">
        Saving your attempt and opening the analysis…
      </div>
    );
  }

  if (!currentQuestion || !currentSection) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-6 text-[13px] text-slate-600">
        This paper has no questions yet.
      </div>
    );
  }

  const secondsLeft = timeLeft ?? session.remainingSeconds;

  return (
          <div className="flex min-h-screen flex-col bg-white">
      {/* Top bar */}
      <header style={{ backgroundColor: HEADER_BG }} className="text-white">
        <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center gap-3 px-4 py-3">
          <h1
            className="w-full text-[13.5px] font-bold leading-snug sm:w-auto sm:min-w-0 sm:flex-1 sm:text-[15px]"
            style={{ color: "#FFD400" }}
            title={paper.title}
          >
            {paper.title}
          </h1>
          {paper.sourceAttribution && <div className="hidden text-[11px] text-white/85 sm:block">
            {paper.sourceAttribution} {paper.sourceUrl && <a href={paper.sourceUrl}
              target="_blank" rel="noopener noreferrer" className="underline">Original paper</a>}
          </div>}

          <div className="flex w-full flex-wrap items-center gap-2 text-[11.5px] text-white/85 sm:ml-auto sm:w-auto sm:gap-4">
            <div className="flex items-center gap-1.5">
              <span className="hidden sm:inline">Accessibility</span>
              <button
                type="button"
                onClick={() => setFontScale((value) => Math.max(0.8, Number((value - 0.1).toFixed(2))))}
                aria-label="Decrease font size"
                className="flex h-6 w-7 items-center justify-center rounded border border-white/25 bg-white/10 font-semibold hover:bg-white/20"
              >
                A-
              </button>
              <button
                type="button"
                onClick={() => setFontScale((value) => Math.min(1.4, Number((value + 0.1).toFixed(2))))}
                aria-label="Increase font size"
                className="flex h-6 w-7 items-center justify-center rounded border border-white/25 bg-white/10 font-semibold hover:bg-white/20"
              >
                A+
              </button>
            </div>

            <button
              type="button"
              onClick={() => setMagnified((value) => !value)}
              aria-pressed={magnified}
              className={`flex items-center gap-1.5 rounded border px-2 py-1 font-semibold ${
                magnified
                  ? "border-amber-300 bg-amber-400 text-[#222]"
                  : "border-white/25 bg-white/10 text-white/85 hover:bg-white/20"
              }`}
            >
              <span aria-hidden>⌕</span> Screen Magnifier
            </button>

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              aria-pressed={fullScreen}
              className="flex items-center gap-1.5 rounded border border-white/25 bg-white/10 px-2 py-1 font-semibold text-white/85 hover:bg-white/20"
            >
              {fullScreen ? (
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M9 4v5H4" />
                  <path d="M15 20v-5h5" />
                  <path d="M20 9h-5V4" />
                  <path d="M4 15h5v5" />
                </svg>
              ) : (
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M4 9V4h5" />
                  <path d="M20 15v5h-5" />
                  <path d="M15 4h5v5" />
                  <path d="M9 20H4v-5" />
                </svg>
              )}
              {fullScreen ? "Exit Full Screen" : "Full Screen"}
            </button>
          </div>
        </div>
      </header>

      {/* Blue exam badge row */}
      <div className="border-b border-[#D0D7DE] bg-white">
        <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center gap-3 px-4 py-2">
          <span
            className="rounded-full px-3 py-1 text-[11.5px] font-semibold text-white"
            style={{ backgroundColor: NTA_BLUE }}
          >
            {paperTag}
          </span>
          <span className="hidden text-[11px] text-slate-500 sm:inline">
            {candidateName}
            {rollNumber ? ` · ${rollNumber}` : ""}
          </span>
        </div>
      </div>

      {/* Sections + Time Left */}
      <div className="border-b border-[#D0D7DE] bg-white">
        <div className="mx-auto flex w-full max-w-[1400px] items-center gap-3 px-4 py-1.5">
          <span className="text-[13px] font-bold text-[#222]">Sections</span>
          <span
            className={`ml-auto font-mono text-[13px] font-bold ${
              secondsLeft <= 300 ? "text-[#E53935]" : "text-[#222]"
            }`}
          >
            Time Left : {formatCountdown(secondsLeft)}
          </span>
        </div>
      </div>

      {/* Rectangular section tabs with scroll arrows */}
      <div className="border-b border-[#D0D7DE] bg-white">
        <div className="mx-auto flex w-full max-w-[1400px] items-center gap-1.5 px-2 py-1.5">
          <button
            type="button"
            onClick={() => scrollTabs(-1)}
            aria-label="Scroll sections left"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[3px] border border-[#C8D6E5] bg-white text-[14px] font-bold text-[#1976D2] hover:bg-[#F1F7FC]"
          >
            ‹
          </button>
          <div
            ref={tabsRef}
            className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto scroll-smooth"
          >
            {presentSections.map((section) => {
              const active = section.id === currentSection.id;
              const tooltip = `${section.questions.length} question${
                section.questions.length === 1 ? "" : "s"
              } · Maximum ${section.maxMarks} marks · +${section.marking.correct} / ${section.marking.incorrect}`;

              return (
                <button
                  key={section.id}
                  type="button"
                  onClick={() => switchSection(section)}
                  aria-current={active ? "page" : undefined}
                  title={tooltip}
                  className={`flex shrink-0 items-center gap-1.5 rounded-[3px] border px-3 py-1 text-[11.5px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    active
                      ? "border-[#1976D2] bg-[#1976D2] font-bold text-white"
                      : "border-[#C8D6E5] bg-white font-medium text-[#1976D2] hover:bg-[#F1F7FC]"
                  }`}
                >
                  {section.label}
                  <span
                    aria-label={tooltip}
                    className={`flex h-3.5 w-3.5 items-center justify-center rounded-full border text-[8px] font-bold leading-none ${
                      active
                        ? "border-white/80 text-white"
                        : "border-[#1976D2]/60 text-[#1976D2]"
                    }`}
                  >
                    i
                  </span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => scrollTabs(1)}
            aria-label="Scroll sections right"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[3px] border border-[#C8D6E5] bg-white text-[14px] font-bold text-[#1976D2] hover:bg-[#F1F7FC]"
          >
            ›
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col gap-3 bg-white p-3 lg:flex-row lg:items-start">
        <main aria-label="Current question" className="min-w-0 flex-1 bg-white">
          <section className="rounded-sm border border-[#D0D7DE] bg-white shadow-sm">
            {/* Question type / marking */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D0D7DE] px-3 py-2 text-[11.5px] text-[#444]">
              <span>
                Question Type:{" "}
                <strong className="font-bold text-[#222]">
                  {currentQuestion.type === "single" ? "Single Correct" : "Numerical"}
                </strong>
              </span>
              <span>
                Marks for correct answer:{" "}
                <strong className="font-bold text-[#16A34A]">
                  +{currentSection.marking.correct}
                </strong>{" "}
                | Negative Marks: <strong className="font-bold text-[#DC2626]">{currentSection.marking.incorrect.toFixed(1)}</strong>
              </span>
            </div>

            {/* Question number / bookmark / scroll */}
            <div className="flex flex-wrap items-center gap-2 border-b border-[#D0D7DE] px-3 py-2">
              <h2 className="text-[13px] font-bold text-[#222]">
                Question No.{" "}
                {questionNumbers.get(currentQuestion.id) ?? localIndex + 1}
              </h2>

              <button
                type="button"
                onClick={toggleBookmark}
                aria-pressed={Boolean(session.marked[currentQuestion.id])}
                className={`rounded-[3px] border px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                  session.marked[currentQuestion.id]
                    ? "border-[#673AB7] bg-[#673AB7] text-white"
                    : "border-[#D0D7DE] bg-white text-slate-500 hover:bg-[#F6F8FA]"
                }`}
              >
                {session.marked[currentQuestion.id] ? "Bookmarked" : "Bookmark"}
              </button>

              <button
                type="button"
                onClick={() =>
                  answerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })
                }
                aria-label="Scroll to options"
                className="ml-auto flex h-7 w-7 items-center justify-center rounded-full text-[13px] font-bold text-white shadow-sm"
                style={{ backgroundColor: NTA_BLUE }}
              >
                ↓
              </button>
            </div>

            {/* Instruction card + question body */}
            <div className="px-3 py-3">
              <div className="rounded-none border border-[#4A4A4A] bg-white">
                <button
                  type="button"
                  onClick={() => setInstructionOpen((value) => !value)}
                  aria-expanded={instructionOpen}
                  className="relative flex w-full items-center justify-center px-9 py-2 text-center"
                >
                  <span className="text-[12.5px] font-bold text-[#222]">
                    {currentSection.label} (Maximum Marks: {currentSection.maxMarks})
                  </span>
                  <span aria-hidden className="absolute right-2 top-1.5 text-[11px] text-[#666]">
                    {instructionOpen ? "▴" : "▾"}
                  </span>
                </button>
                {instructionOpen && (
                  <ul className="list-disc space-y-1 px-7 pb-3 pt-1 text-[11.5px] leading-5 text-[#222]">
                    {currentSection.attemptLimit !== undefined && (
                      <li>
                        Attempt up to {currentSection.attemptLimit} questions in this section.
                        Clear a response to choose another question.
                        {" "}({currentSection.questions.filter((q) => hasAnswer(session, q.id)).length} selected)
                      </li>
                    )}
                    {currentSection.type === "single" ? (
                      <>
                        <li>
                          This section contains{" "}
                          <strong>{currentSection.questions.length}</strong> questions.
                        </li>
                        <li>
                          Each question has 4 options A, B, C, D.{" "}
                          <strong>ONLY ONE</strong> of these 4 options is the correct
                          answer.
                        </li>
                        <li>
                          For each question, choose the option corresponding to the
                          correct answer.
                        </li>
                        <li>
                          Answer to each question will be evaluated{" "}
                          <u>according to the following marking scheme</u>:
                          <div className="mt-1 space-y-0.5 pl-6 italic">
                            <p>
                              Full Marks : <strong>+{currentSection.marking.correct}</strong> If{" "}
                              <strong>ONLY</strong> the correct option is chosen
                            </p>
                            <p>
                              Unanswered Marks : <strong>{currentSection.marking.unattempted}</strong> If the question is
                              unanswered
                            </p>
                            <p>
                              Incorrect Marks : <strong>{currentSection.marking.incorrect}</strong> In all other cases.
                            </p>
                          </div>
                        </li>
                      </>
                    ) : (
                      <>
                        <li>
                          This section contains{" "}
                          <strong>{currentSection.questions.length}</strong> questions.
                        </li>
                        <li>
                          The answer to each question is a{" "}
                          <strong>NUMERICAL VALUE</strong>.
                        </li>
                        <li>
                          Enter the correct numerical value using the on-screen
                          virtual numeric keypad.
                        </li>
                        <li>
                          Answer to each question will be evaluated{" "}
                          <u>according to the following marking scheme</u>:
                          <div className="mt-1 space-y-0.5 pl-6 italic">
                            <p>
                              Full Marks : <strong>+{currentSection.marking.correct}</strong> If{" "}
                              <strong>ONLY</strong> the correct numerical value is
                              entered
                            </p>
                            <p>
                              Unanswered Marks : <strong>{currentSection.marking.unattempted}</strong> If the question is
                              unanswered
                            </p>
                            <p>
                              Incorrect Marks : <strong>{currentSection.marking.incorrect}</strong> In all other cases.
                            </p>
                          </div>
                        </li>
                      </>
                    )}
                  </ul>
                )}
              </div>

              <div className="mt-3" style={{ zoom }}>
                {!currentQuestion.imageStatementOnly && <MathText
                  text={currentQuestion.question}
                  className="text-[14.5px] leading-[1.9] text-[#222]"
                />}

                {currentQuestion.diagram && (
                  <figure className="mt-3 rounded-sm border border-[#D0D7DE] bg-white p-3">
                    <div className="flex min-h-[120px] items-center justify-center overflow-hidden rounded-sm bg-white p-1">
                      <QuestionImage
                        src={currentQuestion.diagram.src}
                        alt={currentQuestion.diagram.alt}
                        loading="eager"
                        draggable={false}
                        className={currentQuestion.imageStatementOnly
                          ? "h-auto w-full bg-white object-contain"
                          : "max-h-[340px] w-auto max-w-full bg-white object-contain"}
                      />
                    </div>
                    {currentQuestion.diagram.caption && (
                      <figcaption className="mt-2 text-center text-[11px] text-slate-500">
                        {currentQuestion.diagram.caption}
                      </figcaption>
                    )}
                  </figure>
                )}

                <div ref={answerRef} className="mt-4 scroll-mt-4">
                  {limitNotice === currentQuestion.id && (
                    <p role="status" className="mb-3 text-sm text-red-700">
                      This section has reached its attempt limit. Clear a response in this section to choose another question.
                    </p>
                  )}
                  {currentQuestion.type === "single" ? (
                    <fieldset aria-label={`Answer options for question ${questionNumbers.get(currentQuestion.id) ?? localIndex + 1}`}>
                      {(currentQuestion.options ?? []).map((option) => {
                        const selected =
                          session.answers[currentQuestion.id] === option.id;
                        return (
                          <label
                            key={option.id}
                            className="flex cursor-pointer items-start gap-3 py-2"
                          >
                            <input
                              type="radio"
                              name={currentQuestion.id}
                              value={option.id}
                              checked={selected}
                              onChange={() => setAnswer(currentQuestion.id, option.id)}
                              className="mt-1 h-4 w-4 shrink-0 accent-[#1976D2]"
                            />
                            <div className="min-w-0 flex-1 text-[14px] leading-6 text-[#222]">
                              {currentQuestion.imageStatementOnly ? option.id : option.diagramRef ? (
                                <span className="flex flex-col items-start gap-1.5">
                                  <img
                                    src={option.diagramRef}
                                    alt={`Diagram for option ${option.id}`}
                                    loading="lazy"
                                    draggable={false}
                                    className="max-h-[150px] w-auto max-w-full bg-white object-contain"
                                  />
                                  {!option.imageOnly && !isDiagramPlaceholder(option.text) && (
                                    <span>
                                      <InlineMathText text={option.text} />
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <MathText text={option.text} />
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </fieldset>
                  ) : (
                    <NumericKeypad
                      value={session.answers[currentQuestion.id] ?? null}
                      onChange={(value) => setAnswer(currentQuestion.id, value)}
                    />
                  )}
                </div>
              </div>
            </div>
          </section>
        </main>

        <div className="w-full bg-white lg:sticky lg:top-3 lg:w-80 lg:shrink-0">
          <QuestionPalette
            candidateName={candidateName}
            rollNumber={rollNumber}
            section={currentSection}
            allQuestions={orderedQuestions}
            statuses={statuses}
            currentQuestionId={currentQuestion.id}
            onJump={goTo}
          />
        </div>
      </div>

      {/* Bottom action bar */}
      <footer className="sticky bottom-0 z-30 border-t border-[#D0D7DE] bg-white px-3 pb-[calc(env(safe-area-inset-bottom)+2rem)] pt-2.5 shadow-[0_-2px_8px_rgba(15,23,42,0.06)]">
        <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={markForReviewNext}
              className="rounded border border-[#D0D7DE] bg-white px-3.5 py-1.5 text-[12px] font-semibold text-[#333] hover:bg-[#F6F8FA]"
            >
              Mark for Review &amp; Next
            </button>
            <button
              type="button"
              onClick={clearResponse}
              className="rounded border border-[#D0D7DE] bg-white px-3.5 py-1.5 text-[12px] font-semibold text-[#333] hover:bg-[#F6F8FA]"
            >
              Clear Response
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={saveNext}
              className="rounded px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1565C0]"
              style={{ backgroundColor: NTA_BLUE }}
            >
              Save &amp; Next
            </button>
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              className="rounded px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1565C0]"
              style={{ backgroundColor: NTA_BLUE }}
            >
              Submit
            </button>
          </div>
        </div>
      </footer>

      {confirmOpen && (
        <SubmitConfirmModal
          paperTitle={paper.title}
          sections={presentSections}
          session={session}
          statuses={statuses}
          timeLeftSeconds={secondsLeft}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={submitTest}
        />
      )}
    </div>
  );
}

/** Kept local so the section type is not needed by callers. */
export type { RunnerSection };

/** authored option text can be a placeholder for an attached option figure */
function isDiagramPlaceholder(text: string): boolean {
  return /^\[diagram option [a-d]\]$/i.test(text.trim());
}
