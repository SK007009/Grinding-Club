import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { Paper, Question, QuestionStatus } from "../../types";
import { formatCountdown } from "../../lib/format";
import { InlineMathText, MathText } from "../../lib/tex";
import { useAuth } from "../../context/AuthContext";
import {
  buildAttemptRecord,
  saveAttemptRecord,
  toNewTestAttempt,
} from "../../lib/attempts";
import { evaluate } from "../../lib/scoring";
import { saveTestAttempt } from "../../lib/supabase";
import {
  buildSections,
  flattenSections,
  type RunnerSection,
} from "../../lib/sections";
import {
  clearSession,
  createSession,
  deriveStatus,
  emptyIntervals,
  intervalBucket,
  loadSession,
  saveSession,
  subjectsFromIntervals,
  type TestSession,
} from "../../lib/session";
import { saveMistakesFromAttempt } from "../../lib/mistakesStore";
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

type TestPhase = "loading" | "ready" | "running" | "submitting" | "submitted";

/** Exam seconds elapsed since the paper started (absolute, refresh-safe). */
function elapsedSeconds(startedAt: number): number {
  return Math.max(0, Math.round((Date.now() - startedAt) / 1000));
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
    () => buildSections(paper.questions, paper.sections),
    [paper.questions, paper.sections],
  );
  const orderedQuestions = useMemo(() => flattenSections(sections), [sections]);

  const [phase, setPhase] = useState<TestPhase>("loading");
  const [session, setSession] = useState<TestSession | null>(null);
  // null until the paper is ready: nothing can tick before the exam exists.
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [resumeCandidate, setResumeCandidate] = useState<TestSession | null>(null);

  const [instructionOpen, setInstructionOpen] = useState(true);
  const [fontScale, setFontScale] = useState(1);
  const [magnified, setMagnified] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const answerRef = useRef<HTMLDivElement>(null);
  const submittingRef = useRef(false);

  // Bootstrap the attempt exactly once: fresh runs clear stale state, otherwise
  // a live session asks the candidate before hydrating.
  useEffect(() => {
    if (session || resumeCandidate) return;

    const fresh = new URLSearchParams(location.search).get("fresh") === "1";
    if (fresh) {
      clearSession(paper.paperId);
      // Consume the flag so a later refresh can offer Resume instead of wiping.
      window.history.replaceState({}, "", window.location.pathname);
    }

    const stored = fresh ? null : loadSession(paper.paperId);
    if (stored?.status === "active") {
      const remaining = Math.max(
        0,
        Math.round((stored.endsAt - Date.now()) / 1000),
      );
      if (remaining > 0) {
        setResumeCandidate(stored);
        setTimeLeft(remaining);
        setPhase("ready");
        return;
      }
      clearSession(paper.paperId);
    }

    const created = createSession(paper);
    setSession(created);
    setTimeLeft(created.remainingSeconds);
    setPhase("running");
  }, [session, resumeCandidate, paper, location.search]);

  // Persist ONLY live, unexpired runs under cbt_active_<testId>.
  useEffect(() => {
    if (phase !== "running" || !session || timeLeft === null || timeLeft <= 0) {
      return;
    }
    saveSession({ ...session, remainingSeconds: timeLeft });
  }, [phase, session, timeLeft]);

  // Countdown exists only while phase === "running".
  useEffect(() => {
    if (
      phase !== "running" ||
      orderedQuestions.length === 0 ||
      !session ||
      timeLeft === null
    ) {
      return;
    }

    const endsAt = session.endsAt;
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
      setTimeLeft(remaining);
      setSession((prev) => {
        if (!prev) return prev;
        const activeQuestion = orderedQuestions[prev.currentIndex];
        const timeSpent = { ...prev.timeSpent };
        const intervalStats = { ...prev.intervalStats };

        if (activeQuestion) {
          timeSpent[activeQuestion.id] = (timeSpent[activeQuestion.id] ?? 0) + 1;
          // The same tick is filed into its 30-minute window, so per-question
          // totals and interval telemetry can never drift apart.
          const bucket = intervalBucket(elapsedSeconds(prev.startedAt));
          const slots = [
            ...(intervalStats[activeQuestion.id] ?? emptyIntervals()),
          ];
          slots[bucket] = (slots[bucket] ?? 0) + 1;
          intervalStats[activeQuestion.id] = slots;
        }

        return { ...prev, timeSpent, intervalStats, remainingSeconds: remaining };
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [phase, orderedQuestions, session?.endsAt, timeLeft === null]);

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
      setSession((prev) =>
        !prev
          ? prev
          : withIntervalJourney(
              {
                ...prev,
                currentIndex: clamped,
                visited: { ...prev.visited, [target.id]: true },
              },
              orderedQuestions,
            ),
      );
    },
    [orderedQuestions],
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
    setSession((prev) => {
      if (!prev) return prev;

      // Every answer change re-stamps when the student settled on it, so a
      // revisited question keeps the time of the final decision.
      const answeredAt = { ...prev.answeredAtElapsedSec };
      if (value === null || value.trim() === "") {
        delete answeredAt[questionId];
      } else {
        answeredAt[questionId] = elapsedSeconds(prev.startedAt);
      }

      return {
        ...prev,
        answers: { ...prev.answers, [questionId]: value },
        visited: { ...prev.visited, [questionId]: true },
        answeredAtElapsedSec: answeredAt,
      };
    });
  };

  const clearResponse = () => {
    if (!currentQuestion) return;
    const questionId = currentQuestion.id;
    setSession((prev) => {
      if (!prev) return prev;
      const answeredAt = { ...prev.answeredAtElapsedSec };
      delete answeredAt[questionId];
      return withIntervalJourney(
        {
          ...prev,
          answers: { ...prev.answers, [questionId]: null },
          visited: { ...prev.visited, [questionId]: true },
          answeredAtElapsedSec: answeredAt,
        },
        orderedQuestions,
      );
    });
  };

  const toggleBookmark = () => {
    if (!currentQuestion) return;
    setSession((prev) =>
      !prev
        ? prev
        : {
            ...prev,
            marked: {
              ...prev.marked,
              [currentQuestion.id]: !prev.marked[currentQuestion.id],
            },
          },
    );
  };

  const markForReviewNext = () => {
    if (!currentQuestion || !session) return;
    const nextIndex = Math.min(session.currentIndex + 1, orderedQuestions.length - 1);
    const nextQuestion = orderedQuestions[nextIndex];
    setSession((prev) =>
      !prev
        ? prev
        : withIntervalJourney(
            {
              ...prev,
              marked: { ...prev.marked, [currentQuestion.id]: true },
              currentIndex: nextIndex,
              visited: nextQuestion
                ? { ...prev.visited, [nextQuestion.id]: true }
                : prev.visited,
            },
            orderedQuestions,
          ),
    );
  };

  const saveNext = () => {
    if (!currentQuestion || !session) return;
    const nextIndex = Math.min(session.currentIndex + 1, orderedQuestions.length - 1);
    const nextQuestion = orderedQuestions[nextIndex];
    setSession((prev) =>
      !prev
        ? prev
        : withIntervalJourney(
            {
              ...prev,
              marked: { ...prev.marked, [currentQuestion.id]: false },
              currentIndex: nextIndex,
              visited: nextQuestion
                ? { ...prev.visited, [nextQuestion.id]: true }
                : prev.visited,
            },
            orderedQuestions,
          ),
    );
  };

  const startFresh = useCallback(() => {
    submittingRef.current = false;
    clearSession(paper.paperId);
    const created = createSession(paper);
    setResumeCandidate(null);
    setSession(created);
    setTimeLeft(created.remainingSeconds);
    setPhase("running");
  }, [paper]);

  const submitTest = useCallback(async () => {
    if (!session || phase !== "running" || submittingRef.current) return;
    submittingRef.current = true;

    const submittedAt = Date.now();
    const finalSession: TestSession = {
      ...session,
      status: "submitted",
      submittedAt,
      remainingSeconds: Math.max(
        0,
        Math.round((session.endsAt - submittedAt) / 1000),
      ),
    };

    setConfirmOpen(false);
    setPhase("submitting");
    clearSession(paper.paperId);

    const result = evaluate(paper, finalSession);
    const record = buildAttemptRecord(paper, finalSession, result);
    // Local history FIRST: guests, offline devices and expired tokens still
    // get a working analysis route.
    saveAttemptRecord(record);

    // Mistakes Hub feed: wrong, missed-easy/slow and bookmarked questions are
    // captured in the same submit, never behind a separate button.
    void saveMistakesFromAttempt(paper, record, profile).catch(() => {});

    // Best-effort cloud copy; paywall/RLS/network failures never block.
    void saveTestAttempt(toNewTestAttempt(record), profile).catch(() => {});

    setSession(finalSession);
    setTimeLeft(finalSession.remainingSeconds);
    setPhase("submitted");
    navigate(`/analysis/${record.attemptId}`, { replace: true });
  }, [session, phase, paper, profile, navigate]);

  // Auto-submit only from a live, fully-loaded run.
  useEffect(() => {
    if (
      phase === "running" &&
      timeLeft === 0 &&
      orderedQuestions.length > 0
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

  if (phase === "ready" && resumeCandidate) {
    const remaining = Math.max(
      0,
      Math.round((resumeCandidate.endsAt - Date.now()) / 1000),
    );
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F8FA] p-6">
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
      <div className="flex min-h-screen items-center justify-center bg-[#F6F8FA] p-6 text-[13px] text-slate-600">
        Loading test…
      </div>
    );
  }

  if (phase === "submitting" || phase === "submitted") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F8FA] p-6 text-[13px] text-slate-600">
        Saving your attempt and opening the analysis…
      </div>
    );
  }

  if (!currentQuestion || !currentSection) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F8FA] p-6 text-[13px] text-slate-600">
        This paper has no questions yet.
      </div>
    );
  }

  const secondsLeft = timeLeft ?? session.remainingSeconds;

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F8FA]">
      {/* Top bar */}
      <header style={{ backgroundColor: HEADER_BG }} className="text-white">
        <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center gap-3 px-4 py-3">
          <h1
            className="min-w-0 flex-1 truncate text-[13.5px] font-bold uppercase tracking-wide sm:text-[15px]"
            style={{ color: "#FFD400" }}
            title="JEE Main Mock Test UPDATED AS PER LATEST NTA PATTERN"
          >
            JEE Main Mock Test UPDATED AS PER LATEST NTA PATTERN
          </h1>

          <div className="ml-auto flex items-center gap-4 text-[11.5px] text-white/85">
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
          </div>
        </div>
      </header>

      {/* Sub-bar */}
      <div className="border-b border-[#D0D7DE] bg-white">
        <div className="mx-auto flex w-full max-w-[1400px] items-center gap-3 px-4 py-2">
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
          <span
            className={`ml-auto font-mono text-[13px] font-semibold ${
              secondsLeft <= 300 ? "text-[#E53935]" : "text-[#222]"
            }`}
          >
            Time Left : {formatCountdown(secondsLeft)}
          </span>
        </div>
      </div>

      {/* Six-tab section strip */}
      <div className="border-b border-[#D0D7DE] bg-[#F6F8FA]">
        <div className="mx-auto flex w-full max-w-[1400px] gap-2 overflow-x-auto px-4 py-2">
          {sections.map((section) => {
            const active = section.id === currentSection.id;
            const tooltip = `${section.questions.length} question${
              section.questions.length === 1 ? "" : "s"
            } · Maximum ${section.maxMarks} marks · +4 / −1`;

            return (
              <button
                key={section.id}
                type="button"
                onClick={() => switchSection(section)}
                disabled={section.questions.length === 0}
                aria-current={active ? "page" : undefined}
                title={tooltip}
                className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  active
                    ? "text-white"
                    : "border-[#D0D7DE] bg-white text-[#1976D2] hover:bg-[#E6F3FA]"
                }`}
                style={active ? { backgroundColor: NTA_BLUE, borderColor: NTA_BLUE } : undefined}
              >
                {section.label}
                <span
                  aria-label={tooltip}
                  className={`flex h-3.5 w-3.5 items-center justify-center rounded-full border text-[8px] font-bold leading-none ${
                    active
                      ? "border-white/70 text-white"
                      : "border-[#1976D2]/60 text-[#1976D2]"
                  }`}
                >
                  i
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Body */}
      <div className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col gap-3 p-3 lg:flex-row lg:items-start">
        <main className="min-w-0 flex-1">
          <section className="rounded-sm border border-[#D0D7DE] bg-white shadow-sm">
            {/* Question type / marking */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D0D7DE] px-3 py-2 text-[11.5px] text-[#444]">
              <span>
                Question Type:{" "}
                <strong className="font-semibold text-[#222]">
                  {currentQuestion.type === "single" ? "Multiple Choice" : "Numerical Value"}
                </strong>
              </span>
              <span>
                Marks for correct answer: <strong className="text-[#2E7D32]">+4</strong>{" "}
                | Negative Marks: <strong className="text-[#C62828]">1</strong>
              </span>
            </div>

            {/* Question number / bookmark / scroll */}
            <div className="flex flex-wrap items-center gap-2 border-b border-[#D0D7DE] px-3 py-2">
              <h2 className="text-[13px] font-bold text-[#222]">
                Question No. {localIndex + 1}
                <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                  / {currentSection.questions.length}
                </span>
              </h2>

              <button
                type="button"
                onClick={toggleBookmark}
                aria-pressed={Boolean(session.marked[currentQuestion.id])}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                  session.marked[currentQuestion.id]
                    ? "border-[#673AB7] bg-[#673AB7] text-white"
                    : "border-[#D0D7DE] bg-white text-[#673AB7] hover:bg-[#F3EEFB]"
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
              <div className="overflow-hidden rounded-sm border border-[#D0D7DE]">
                <button
                  type="button"
                  onClick={() => setInstructionOpen((value) => !value)}
                  aria-expanded={instructionOpen}
                  className="flex w-full items-center justify-between gap-2 bg-[#F6F8FA] px-3 py-2 text-left"
                >
                  <span className="text-[12px] font-semibold text-[#222]">
                    {currentSection.label} (Maximum Marks: {currentSection.maxMarks})
                  </span>
                  <span aria-hidden className="text-[11px] text-[#1D5B96]">
                    {instructionOpen ? "▴" : "▾"}
                  </span>
                </button>
                {instructionOpen && (
                  <ul className="list-disc space-y-1 px-7 py-2 text-[11.5px] leading-5 text-[#444]">
                    <li>
                      {currentSection.type === "single"
                        ? "Each question has four options. Only one option is correct."
                        : "Enter the numerical value using the on-screen keypad. Only digits, a decimal point and a minus sign are allowed."}
                    </li>
                    <li>
                      Marking scheme: +4 for every correct answer, −1 for every
                      incorrect answer.
                    </li>
                    <li>Unattempted questions score 0. All questions are compulsory.</li>
                  </ul>
                )}
              </div>

              <div className="mt-3" style={{ zoom }}>
                <MathText
                  text={currentQuestion.question}
                  className="text-[14.5px] leading-[1.9] text-[#222]"
                />

                {currentQuestion.diagram && (
                  <figure className="mt-3 rounded-sm border border-[#D0D7DE] bg-white p-3">
                    <div className="flex min-h-[120px] items-center justify-center overflow-hidden rounded-sm bg-white p-1">
                      <img
                        src={currentQuestion.diagram.src}
                        alt={currentQuestion.diagram.alt}
                        loading="lazy"
                        draggable={false}
                        className="max-h-[340px] w-auto max-w-full bg-white object-contain"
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
                  {currentQuestion.type === "single" ? (
                    <fieldset className="space-y-2" aria-label="Answer options">
                      <legend className="mb-1.5 text-[11.5px] font-semibold text-[#444]">
                        Choose the correct option
                      </legend>
                      {(currentQuestion.options ?? []).map((option) => {
                        const selected =
                          session.answers[currentQuestion.id] === option.id;
                        return (
                          <label
                            key={option.id}
                            className={`flex cursor-pointer items-start gap-3 rounded-[3px] border px-3 py-2 transition-colors ${
                              selected
                                ? "border-[#4CAF50] bg-[#4CAF50]/5"
                                : "border-[#D0D7DE] hover:border-[#1976D2]/50 hover:bg-[#F6F8FA]"
                            }`}
                          >
                            <input
                              type="radio"
                              name={currentQuestion.id}
                              value={option.id}
                              checked={selected}
                              onChange={() => setAnswer(currentQuestion.id, option.id)}
                              className="sr-only"
                            />
                            <span
                              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11.5px] font-bold ${
                                selected
                                  ? "border-[#4CAF50] bg-[#4CAF50] text-white"
                                  : "border-[#9E9E9E] bg-white text-[#555]"
                              }`}
                            >
                              {option.id}
                            </span>
                            <span className="min-w-0 flex-1 pt-0.5 text-[14px] leading-6 text-[#222]">
                              {option.diagramRef ? (
                                <span className="flex flex-col items-start gap-1.5">
                                  <span className="flex items-start justify-center rounded-sm border border-[#D0D7DE] bg-white p-2">
                                    <img
                                      src={option.diagramRef}
                                      alt={`Diagram for option ${option.id}`}
                                      loading="lazy"
                                      draggable={false}
                                      className="max-h-[150px] w-auto max-w-full bg-white object-contain"
                                    />
                                  </span>
                                  {!isDiagramPlaceholder(option.text) && (
                                    <span>
                                      <InlineMathText text={option.text} />
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <InlineMathText text={option.text} />
                              )}
                            </span>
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

        <div className="w-full lg:sticky lg:top-3 lg:w-80 lg:shrink-0">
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
      <footer className="sticky bottom-0 z-20 border-t border-[#D0D7DE] bg-white px-3 py-2.5 shadow-[0_-2px_8px_rgba(15,23,42,0.06)]">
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
          sections={sections}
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
