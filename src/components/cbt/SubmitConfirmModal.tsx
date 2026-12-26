import type { QuestionStatus } from "../../types";
import type { TestSession } from "../../lib/session";
import type { RunnerSection } from "../../lib/sections";
import { formatCountdown } from "../../lib/format";
import { useDialogFocus } from "../../lib/useDialogFocus";

interface SubmitConfirmModalProps {
  paperTitle: string;
  sections: RunnerSection[];
  session: TestSession;
  statuses: Record<string, QuestionStatus>;
  timeLeftSeconds: number;
  onCancel: () => void;
  onConfirm: () => void;
}

interface SectionStateCounts {
  label: string;
  total: number;
  counts: Record<QuestionStatus, number>;
}

/**
 * The five official NTA states as disjoint columns: an answered-and-marked
 * question counts in its own column, so the columns always reconcile with
 * the section total and no question is dropped (REQ-5.4).
 */
const STATE_COLUMNS: Array<[QuestionStatus, string]> = [
  ["answered", "Answered"],
  ["answeredMarked", "Ans & Marked"],
  ["notAnswered", "Not Answered"],
  ["marked", "Marked"],
  ["notVisited", "Not Visited"],
];

function emptyCounts(): Record<QuestionStatus, number> {
  return {
    notVisited: 0,
    notAnswered: 0,
    answered: 0,
    marked: 0,
    answeredMarked: 0,
  };
}

/** Counts from `statuses`, never from `hasAnswer` (design Task 1.11). */
function countSection(
  section: RunnerSection,
  statuses: Record<string, QuestionStatus>,
): SectionStateCounts {
  const counts = emptyCounts();

  for (const question of section.questions) {
    const status = statuses[question.id] ?? "notVisited";
    counts[status] += 1;
  }

  return { label: section.label, total: section.questions.length, counts };
}

export function SubmitConfirmModal({
  paperTitle,
  sections,
  statuses,
  timeLeftSeconds,
  onCancel,
  onConfirm,
}: SubmitConfirmModalProps) {
  const dialogRef = useDialogFocus(true, onCancel);
  const rows = sections.map((section) => countSection(section, statuses));

  // Answered-and-marked is still an attempted answer.
  const attempted = rows.reduce(
    (sum, row) => sum + row.counts.answered + row.counts.answeredMarked,
    0,
  );
  const total = rows.reduce((sum, row) => sum + row.total, 0);

  const counts = Object.values(statuses).reduce<Record<string, number>>(
    (acc, status) => {
      acc[status] = (acc[status] ?? 0) + 1;
      return acc;
    },
    {},
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="submit-title"
        tabIndex={-1}
        className="max-h-full w-full max-w-2xl overflow-y-auto rounded-sm border border-[#D0D7DE] bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between bg-[#1976D2] px-4 py-2.5 text-white">
          <h2 id="submit-title" className="text-[13.5px] font-semibold">
            Submit Test — Confirmation
          </h2>
          <span className="font-mono text-[12px] text-white/80">
            Time Left : {formatCountdown(timeLeftSeconds)}
          </span>
        </div>

        <div className="px-4 py-3">
          <p className="text-[12.5px] leading-5 text-[#333]">
            <span className="font-semibold">{paperTitle}</span>
            <br />
            You have attempted <strong>{attempted}</strong> of{" "}
            <strong>{total}</strong> questions. You cannot change answers after
            submitting.
          </p>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-[11.5px]">
              <thead>
                <tr className="border-b border-[#D0D7DE] text-left text-[10px] uppercase tracking-wide text-slate-500">
                  <th className="py-1.5 pr-2 font-semibold">Section</th>
                  <th className="py-1.5 text-right font-semibold">Total</th>
                  {STATE_COLUMNS.map(([key, label]) => (
                    <th key={key} className="py-1.5 text-right font-semibold">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.label} className="border-b border-slate-100">
                    <td className="py-1.5 pr-2 font-medium text-[#333]">
                      {row.label}
                    </td>
                    <td className="py-1.5 text-right font-mono font-semibold text-[#222]">
                      {row.total}
                    </td>
                    {STATE_COLUMNS.map(([key]) => (
                      <td
                        key={key}
                        className={`py-1.5 text-right font-mono ${
                          row.counts[key] > 0 ? "text-[#222]" : "text-slate-400"
                        }`}
                      >
                        {row.counts[key]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-sm border border-[#D0D7DE] bg-[#F6F8FA] p-2.5 text-[11px] text-[#333] sm:grid-cols-3">
            {(
              [
                ["answered", "Answered"],
                ["notAnswered", "Not Answered"],
                ["notVisited", "Not Visited"],
                ["marked", "Marked for Review"],
                ["answeredMarked", "Answered & Marked"],
              ] as Array<[QuestionStatus, string]>
            ).map(([status, label]) => (
              <div key={status} className="flex items-center justify-between gap-2">
                <span className="truncate">{label}</span>
                <span className="font-mono text-slate-500">{counts[status] ?? 0}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-[#D0D7DE] bg-[#F6F8FA] px-4 py-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="rounded border border-[#D0D7DE] bg-white px-3.5 py-1.5 text-[12.5px] font-semibold text-[#333] hover:bg-slate-50"
          >
            Continue Test
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded bg-[#1976D2] px-3.5 py-1.5 text-[12.5px] font-semibold text-white hover:bg-[#1565C0]"
          >
            Yes, Submit Test
          </button>
        </div>
      </div>
    </div>
  );
}
