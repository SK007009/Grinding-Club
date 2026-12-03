import type { Subject } from "../../types";
import { MathText } from "../../lib/tex";
import { OPTION_IDS, type DraftQuestion } from "../../lib/pdfExtraction";

interface DraftEditorProps {
  draft: DraftQuestion;
  selected: boolean;
  onSelect: () => void;
  onChange: (patch: Partial<DraftQuestion>) => void;
}

const SUBJECTS: Subject[] = ["Physics", "Chemistry", "Mathematics"];

export function DraftEditor({ draft, selected, onSelect, onChange }: DraftEditorProps) {
  const switchType = (type: DraftQuestion["type"]) => {
    if (type === draft.type) return;
    onChange({
      type,
      options: type === "mcq" ? OPTION_IDS.map(() => "") : [],
    });
  };

  return (
    <article
      onClick={onSelect}
      className={`cursor-pointer rounded-sm border bg-white shadow-cbt transition-colors ${
        selected
          ? "border-nta-accent ring-1 ring-nta-accent/40"
          : "border-nta-line hover:border-slate-300"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2">
        <span className="rounded-[2px] bg-nta-navy px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">
          Q{draft.qNum}
        </span>

        <select
          value={draft.subject}
          onChange={(event) => onChange({ subject: event.target.value as Subject })}
          aria-label={`Subject for question ${draft.qNum}`}
          className="rounded-sm border border-slate-200 bg-white px-1.5 py-0.5 text-[11.5px] text-slate-600 focus:border-nta-accent focus:outline-none"
        >
          {SUBJECTS.map((subject) => (
            <option key={subject} value={subject}>
              {subject}
            </option>
          ))}
        </select>

        <div className="flex overflow-hidden rounded-sm border border-slate-200 text-[11px]">
          {(["mcq", "numerical"] as const).map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => switchType(type)}
              className={`px-2 py-0.5 font-medium capitalize ${
                draft.type === type
                  ? "bg-nta-navy text-white"
                  : "bg-white text-slate-500 hover:bg-slate-50"
              }`}
            >
              {type === "mcq" ? "MCQ" : "Numerical"}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-1 text-[11px] text-slate-500">
          <input
            type="checkbox"
            checked={draft.hasDiagram}
            onChange={(event) => onChange({ hasDiagram: event.target.checked })}
            className="h-3 w-3 accent-nta-accent"
          />
          Figure
        </label>

        <div className="ml-auto flex items-center gap-1.5 text-[11px]">
          <span className="text-slate-400">Answer</span>
          <input
            value={draft.answer}
            onChange={(event) =>
              onChange({
                answer:
                  draft.type === "mcq"
                    ? event.target.value.toUpperCase().slice(0, 1)
                    : event.target.value,
              })
            }
            placeholder={draft.type === "mcq" ? "A–D" : "42"}
            aria-label={`Correct answer for question ${draft.qNum}`}
            className="w-16 rounded-sm border border-slate-300 px-1.5 py-0.5 text-center font-mono text-[11.5px] focus:border-nta-accent focus:outline-none focus:ring-1 focus:ring-nta-accent/30"
          />
        </div>
      </div>

      <div className="space-y-2 px-3 py-2.5">
        <textarea
          value={draft.statementLatex}
          onChange={(event) => onChange({ statementLatex: event.target.value })}
          rows={3}
          spellCheck={false}
          aria-label={`Question ${draft.qNum} statement (LaTeX)`}
          className="w-full resize-y rounded-sm border border-slate-300 px-2 py-1.5 font-mono text-[11.5px] leading-5 text-slate-700 focus:border-nta-accent focus:outline-none focus:ring-2 focus:ring-nta-accent/20"
        />

        <div className="rounded-sm border border-slate-200 bg-slate-50/60 px-2.5 py-1.5">
          <p className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">
            Preview
          </p>
          {draft.statementLatex.includes("$") ? (
            <MathText
              text={draft.statementLatex}
              className="text-[12.5px] leading-6 text-slate-800"
            />
          ) : (
            <p className="text-[11.5px] text-slate-500">
              Wrap maths in <code className="font-mono">$…$</code> to render it:{" "}
              <code className="font-mono">{"$v = u + at$"}</code>
            </p>
          )}
        </div>

        {draft.type === "mcq" ? (
          <div className="grid gap-1.5 sm:grid-cols-2">
            {OPTION_IDS.map((id, index) => (
              <div key={id} className="flex items-center gap-1.5">
                <span className="w-4 shrink-0 font-mono text-[11px] font-bold text-slate-400">
                  {id}
                </span>
                <input
                  value={draft.options[index] ?? ""}
                  onChange={(event) => {
                    const options = [...draft.options];
                    options[index] = event.target.value;
                    onChange({ options });
                  }}
                  placeholder={`Option ${id}`}
                  className="min-w-0 flex-1 rounded-sm border border-slate-300 px-1.5 py-1 font-mono text-[11.5px] focus:border-nta-accent focus:outline-none"
                />
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-slate-500">
            Numerical answer — no options, scored +4 / −1 like Section A.
          </p>
        )}

        {draft.diagram && (
          <div className="flex items-start gap-2 rounded-sm border border-slate-200 bg-slate-50 p-1.5">
            <img
              src={draft.diagram.src}
              alt={draft.diagram.alt}
              className="max-h-24 rounded-sm border border-slate-200 bg-white object-contain"
            />
            <button
              type="button"
              onClick={() => onChange({ diagram: undefined, hasDiagram: false })}
              className="text-[11px] font-medium text-state-not-answered hover:underline"
            >
              Remove snippet
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
