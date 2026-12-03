import type { QuestionStatus } from "../../types";
import type { TestSession } from "../../lib/session";
import { hasAnswer } from "../../lib/session";
import type { RunnerSection } from "../../lib/sections";
import { formatCountdown } from "../../lib/format";

interface SubmitConfirmModalProps {
  paperTitle: string;
  sections: RunnerSection[];
  session: TestSession;
  statuses: Record<string, QuestionStatus>;
  timeLeftSeconds: number;
  onCancel: () => void;
  onConfirm: () => void;
}

export function SubmitConfirmModal({
  paperTitle,
  sections,
  session,
  statuses,
  timeLeftSeconds,
  onCancel,
  onConfirm,
}: SubmitConfirmModalProps) {
  const rows = sections.map((section) => {
    const attempted = section.questions.filter((question) =>
      hasAnswer(session, question.id),
    ).length;
    return {
      label: section.label,
      total: section.questions.length,
      attempted,
    };
  });

  const attempted = rows.reduce((sum, row) => sum + row.attempted, 0);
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
        role="dialog"
        aria-modal="true"
        aria-labelledby="submit-title"
        className="w-full max-w-xl overflow-hidden rounded-sm border border-[#D0D7DE] bg-white shadow-2xl"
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

          <table className="mt-3 w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="border-b border-[#D0D7DE] text-left text-[10.5px] uppercase tracking-wide text-slate-500">
                <th className="py-1.5 font-semibold">Section</th>
                <th className="py-1.5 text-right font-semibold">Attempted</th>
                <th className="py-1.5 text-right font-semibold">Unattempted</th>
                <th className="py-1.5 text-right font-semibold">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className="border-b border-slate-100">
                  <td className="py-1.5 font-medium text-[#333]">{row.label}</td>
                  <td className="py-1.5 text-right font-mono text-[#2E7D32]">
                    {row.attempted}
                  </td>
                  <td className="py-1.5 text-right font-mono text-[#C62828]">
                    {row.total - row.attempted}
                  </td>
                  <td className="py-1.5 text-right font-mono text-slate-500">
                    {row.total}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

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
