import type { CSSProperties, ReactNode } from "react";
import type { Question, QuestionStatus } from "../../types";
import type { RunnerSection } from "../../lib/sections";
import { STATUS_META } from "../../lib/status";

interface QuestionPaletteProps {
  candidateName: string;
  rollNumber?: string;
  section: RunnerSection;
  allQuestions: Question[];
  statuses: Record<string, QuestionStatus>;
  currentQuestionId: string;
  onJump: (globalIndex: number) => void;
}

const SHAPES: Record<
  QuestionStatus,
  { className: string; style?: CSSProperties }
> = {
  answered: {
    className: "bg-[#4CAF50] text-white",
    style: { clipPath: "polygon(50% 0%, 100% 35%, 100% 100%, 0% 100%, 0% 35%)" },
  },
  notAnswered: {
    className: "bg-[#E53935] text-white",
    style: { clipPath: "polygon(0% 0%, 100% 0%, 100% 65%, 50% 100%, 0% 65%)" },
  },
  notVisited: {
    className: "rounded-[3px] border border-[#9E9E9E] bg-[#E0E0E0] text-[#616161]",
  },
  marked: {
    className: "rounded-full bg-[#673AB7] text-white",
  },
  answeredMarked: {
    className: "rounded-full bg-[#673AB7] text-white",
  },
};

function StatusShape({
  status,
  size = "sm",
  muted = false,
  children,
}: {
  status: QuestionStatus;
  size?: "sm" | "lg";
  /** Current-question tint: the shape itself dims, with no ring or circle. */
  muted?: boolean;
  children?: ReactNode;
}) {
  const shape = SHAPES[status];

  return (
    <span className="relative inline-flex items-center justify-center">
      <span
        className={`inline-flex items-center justify-center ${shape.className} ${
          size === "sm" ? "h-4 w-4" : "h-8 w-8 text-[11.5px] font-semibold"
        } ${muted ? "palette-active-muted" : ""}`}
        style={
          muted
            ? {
                ...shape.style,
                filter: "saturate(0.45) brightness(0.88)",
              }
            : shape.style
        }
      >
        {children}
      </span>
      {status === "answeredMarked" && (
        <span
          aria-hidden
          className={`absolute rounded-full border border-white bg-[#4CAF50] ${
            size === "sm" ? "-bottom-0.5 -right-0.5 h-1.5 w-1.5" : "-bottom-1 -right-1 h-2.5 w-2.5"
          }`}
        />
      )}
    </span>
  );
}

export function QuestionPalette({
  candidateName,
  rollNumber,
  section,
  allQuestions,
  statuses,
  currentQuestionId,
  onJump,
}: QuestionPaletteProps) {
  const counts = allQuestions.reduce<Record<QuestionStatus, number>>(
    (acc, question) => {
      acc[statuses[question.id] ?? "notVisited"] += 1;
      return acc;
    },
    { answered: 0, notAnswered: 0, notVisited: 0, marked: 0, answeredMarked: 0 },
  );

  const sectionAnswered = section.questions.filter(
    (question) =>
      statuses[question.id] === "answered" ||
      statuses[question.id] === "answeredMarked",
  ).length;

  return (
    <aside aria-label="Question navigation and status" className="w-full overflow-hidden rounded-sm border border-[#B3D4E8] bg-[#E6F3FA] shadow-sm lg:w-80">
      {/* Candidate */}
      <div className="flex items-center gap-2 border-b border-[#B3D4E8] bg-[#E6F3FA] px-3 py-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#9E9E9E] bg-white">
          <svg viewBox="0 0 24 24" aria-hidden className="h-6 w-6 fill-[#9E9E9E]">
            <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-4.2 0-7 2.1-7 4.7V21h14v-2.3c0-2.6-2.8-4.7-7-4.7Z" />
          </svg>
        </span>
        <div className="min-w-0">
          <p className="truncate text-[12.5px] font-semibold text-[#222]">
            {candidateName}
          </p>
          {rollNumber && (
            <p className="text-[10.5px] text-[#555]">Roll No. {rollNumber}</p>
          )}
        </div>
      </div>

      {/* Status legend — live counts across the entire test */}
      <div className="border-b border-[#B3D4E8] px-3 py-2.5">
        <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[10.5px] leading-4 text-[#333]">
          {(
            [
              "answered",
              "notAnswered",
              "notVisited",
              "marked",
              "answeredMarked",
            ] as QuestionStatus[]
          ).map((status) => (
            <div
              key={status}
              className={`flex items-start gap-1.5 ${
                status === "answeredMarked" ? "col-span-2" : ""
              }`}
            >
              <span className="mt-0.5 shrink-0">
                <StatusShape status={status} />
              </span>
              <span className="min-w-0">
                {STATUS_META[status].label}
                <span className="ml-1 font-semibold text-[#1D5B96]">
                  ({counts[status]})
                </span>
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Active section */}
      <div className="bg-[#1D5B96] px-3 py-2 text-white">
        <p className="text-[12.5px] font-semibold leading-5">{section.label}</p>
        <p className="text-[10px] uppercase tracking-[0.12em] text-white/70">
          Choose a Question
        </p>
      </div>

      <div className="px-3 py-3">
        {section.questions.length === 0 ? (
          <p className="rounded-sm border border-dashed border-[#9EBCd1] bg-white/60 px-2 py-4 text-center text-[11px] text-[#1D5B96]">
            No questions in this section yet.
          </p>
        ) : (
          <div className="grid grid-cols-4 gap-2">
            {section.questions.map((question, index) => {
              const status = statuses[question.id] ?? "notVisited";
              const isCurrent = question.id === currentQuestionId;

              return (
                <button
                  key={question.id}
                  type="button"
                  onClick={() => onJump(section.startIndex + index)}
                  aria-label={`Question ${index + 1}: ${STATUS_META[status].label}`}
                  aria-current={isCurrent ? "step" : undefined}
                  className="flex h-11 w-11 items-center justify-center transition-transform hover:-translate-y-px"
                >
                  <StatusShape status={status} size="lg" muted={isCurrent}>
                    {index + 1}
                  </StatusShape>
                </button>
              );
            })}
          </div>
        )}

        <div className="mt-3 flex justify-between border-t border-[#B3D4E8] pt-2 text-[10.5px] text-[#1D5B96]">
          <span>
            Answered{" "}
            <strong>
              {sectionAnswered}/{section.questions.length}
            </strong>
          </span>
          <span>Max Marks {section.maxMarks}</span>
        </div>
      </div>
    </aside>
  );
}
