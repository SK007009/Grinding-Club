import type { Subject } from "../../types";
import { ReportIssueButton } from "../feedback/ReportIssueButton";
import { MathText } from "../../lib/tex";
import {
  OPTION_IDS,
  type DraftQuestion,
  type ReviewWarning,
} from "../../lib/pdfExtraction";

interface DraftEditorProps {
  draft: DraftQuestion;
  selected: boolean;
  warnings?: ReviewWarning[];
  paperId?: string | null;
  onSelect: () => void;
  onChange: (patch: Partial<DraftQuestion>) => void;
  onDelete?: () => void;
}

const WARNING_LABELS: Record<ReviewWarning["code"], string> = {
  "missing-answer": "No answer",
  "missing-options": "Options",
  "diagram-not-attached": "Figure",
  "empty-statement": "No statement",
  "uncertain-layout": "Review layout",
};

const SUBJECTS: Subject[] = ["Physics", "Chemistry", "Mathematics"];

export function DraftEditor({
  draft,
  selected,
  warnings = [],
  paperId,
  onSelect,
  onChange,
  onDelete,
}: DraftEditorProps) {
  const switchType = (type: DraftQuestion["type"]) => {
    if (type === draft.type) return;
    onChange({
      type,
      options: draft.options.length ? draft.options : OPTION_IDS.map(() => ""),
    });
  };

  return (
    <article
      onClick={onSelect}
      className={`cursor-pointer rounded-sm border bg-twilight-surface shadow-cbt transition-colors ${
        selected
          ? "border-twilight-gold ring-1 ring-twilight-gold/40"
          : "border-twilight-line hover:border-twilight-edge"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-twilight-line px-3 py-2">
        <span className="rounded-[2px] bg-twilight-gold/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-twilight-gold">
          Q{draft.qNum}
        </span>
        <ReportIssueButton category="pdf_parse" context={{ paperId: paperId ?? undefined, questionNumber: draft.qNum, source: "custom_pdf" }} label={`Report question ${draft.qNum}`} />

        {warnings.map((warning) => (
          <span
            key={warning.code}
            title={warning.message}
            className="rounded-[2px] border border-twilight-gold/40 bg-twilight-gold/5 px-1.5 py-0.5 text-[10px] font-medium text-twilight-gold"
          >
            {WARNING_LABELS[warning.code]}
          </span>
        ))}

        <select
          value={draft.subject}
          onChange={(event) => onChange({ subject: event.target.value as Subject })}
          aria-label={`Subject for question ${draft.qNum}`}
          className="rounded-sm border border-twilight-edge bg-twilight-sunken px-1.5 py-0.5 text-[11.5px] text-twilight-body focus:border-twilight-gold focus:outline-none"
        >
          {SUBJECTS.map((subject) => (
            <option key={subject} value={subject}>
              {subject}
            </option>
          ))}
        </select>

        <div className="flex overflow-hidden rounded-sm border border-twilight-edge text-[11px]">
          {(["mcq", "numerical"] as const).map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => switchType(type)}
              className={`px-2 py-0.5 font-medium capitalize ${
                draft.type === type
                  ? "bg-twilight-gold text-twilight-bg"
                  : "bg-twilight-surface text-twilight-muted hover:bg-twilight-sunken"
              }`}
            >
              {type === "mcq" ? "MCQ" : "Numerical"}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-1 text-[11px] text-twilight-muted">
          <input
            type="checkbox"
            checked={draft.hasDiagram}
            onChange={(event) => onChange({ hasDiagram: event.target.checked })}
            className="h-3 w-3 accent-twilight-gold"
          />
          Figure
        </label>

        <div className="ml-auto flex items-center gap-1.5 text-[11px]">
          <span className="text-twilight-faint">Answer</span>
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
            className="w-16 rounded-sm border border-twilight-edge bg-twilight-sunken px-1.5 py-0.5 text-center font-mono text-[11.5px] text-twilight-ink focus:border-twilight-gold focus:outline-none focus:ring-1 focus:ring-twilight-gold/30"
          />
        </div>

        {onDelete && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onDelete();
            }}
            aria-label={`Delete question ${draft.qNum}`}
            className="rounded-sm border border-twilight-edge px-1.5 py-0.5 text-[10.5px] font-medium text-state-not-answered hover:border-state-not-answered/50 hover:bg-state-not-answered/5"
          >
            Delete
          </button>
        )}
      </div>

      <div className="space-y-2 px-3 py-2.5">
        {draft.sourceImage && (
          <div className="space-y-2 rounded border border-twilight-line p-2">
            <p className="text-[11px] text-twilight-muted">Original question</p>
            <img src={draft.sourceImage} alt={`Original question ${draft.qNum}`} loading="lazy"
              className="max-h-80 max-w-full bg-white object-contain" />
            <label className="flex items-center gap-2 text-[12px]">
              <input type="checkbox" checked={Boolean(draft.imageStatementOnly)}
                onChange={(event) => onChange({ imageStatementOnly: event.target.checked })} />
              Use the original question image in the exam
            </label>
          </div>
        )}
        {(draft.needsReview || draft.continuesPrevious || draft.continuesOnNextPage) && (
          <div className="rounded border border-amber-500/50 bg-amber-500/10 p-3">
          <p className="mb-2 text-sm">Check this question against the source page. If the figure is incomplete or includes nearby content, select the page and draw a replacement crop.</p>
          <button type="button" className="cbt-btn-secondary"
            onClick={() => onChange({ needsReview: false, continuesPrevious: false, continuesOnNextPage: false })}>
            Mark layout reviewed
          </button>
          </div>
        )}
        <textarea
          value={draft.statementLatex}
          onChange={(event) => onChange({ statementLatex: event.target.value })}
          rows={3}
          spellCheck={false}
          aria-label={`Question ${draft.qNum} statement (LaTeX)`}
          className="w-full resize-y rounded-sm border border-twilight-edge bg-twilight-sunken px-2 py-1.5 font-mono text-[11.5px] leading-5 text-twilight-body focus:border-twilight-gold focus:outline-none focus:ring-2 focus:ring-twilight-gold/20"
        />

        <div className="rounded-sm border border-twilight-line bg-twilight-sunken/60 px-2.5 py-1.5">
          <p className="text-[9.5px] font-semibold uppercase tracking-wide text-twilight-faint">
            Preview
          </p>
          <MathText text={draft.statementLatex}
            className="text-[12.5px] leading-6 text-twilight-ink" />
        </div>

        {draft.type === "mcq" ? (
          <div className="grid gap-1.5 sm:grid-cols-2">
            {OPTION_IDS.map((id, index) => {
              const option = draft.options[index] ?? "";
              const hasMath = Boolean(option.trim());
              return (
                <div key={id} className="flex flex-col gap-1">
                  <div className="flex items-center gap-1.5">
                    <span className="w-4 shrink-0 font-mono text-[11px] font-bold text-twilight-faint">
                      {id}
                    </span>
                    <input
                      value={option}
                      onChange={(event) => {
                        const options = [...draft.options];
                        options[index] = event.target.value;
                        onChange({ options });
                      }}
                      placeholder={`Option ${id}`}
                      className="min-w-0 flex-1 rounded-sm border border-twilight-edge bg-twilight-sunken px-1.5 py-1 font-mono text-[11.5px] text-twilight-ink focus:border-twilight-gold focus:outline-none"
                    />
                  </div>
                  {hasMath && (
                    <div
                      role="group"
                      aria-label={`Option ${id} preview`}
                      className="ml-5 overflow-x-auto rounded-sm border border-twilight-line bg-twilight-surface px-2 py-1"
                    >
                      <MathText
                        text={option}
                        className="text-[11.5px] leading-5 text-twilight-ink"
                      />
                    </div>
                  )}
                  {draft.optionImages?.[id] && (
                    <div className="ml-5">
                      <img src={draft.optionImages[id]} alt={`Source option ${id}`} loading="lazy"
                        className="max-h-32 max-w-full bg-white object-contain" />
                      <button type="button" className="text-[11px] text-twilight-muted"
                        onClick={() => {
                          const optionImages = { ...draft.optionImages };
                          delete optionImages[id];
                          onChange({ optionImages });
                        }}>Use text for option {id}</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-[11px] text-twilight-muted">
            Numerical answer — no options, scored +4 / −1 like Section A.
          </p>
        )}

        <div>
          <textarea
            value={draft.solution ?? ""}
            onChange={(event) => onChange({ solution: event.target.value })}
            rows={2}
            spellCheck={false}
            placeholder="Optional solution (LaTeX) — $…$"
            aria-label={`Question ${draft.qNum} solution (LaTeX)`}
            className="w-full resize-y rounded-sm border border-twilight-edge bg-twilight-sunken px-2 py-1.5 font-mono text-[11px] leading-5 text-twilight-body focus:border-twilight-gold focus:outline-none focus:ring-2 focus:ring-twilight-gold/20"
          />
          {draft.solution?.trim() ? (
            <div className="mt-1 rounded-sm border border-twilight-line bg-twilight-sunken/60 px-2.5 py-1.5">
              <p className="text-[9.5px] font-semibold uppercase tracking-wide text-twilight-faint">
                Solution preview
              </p>
              <MathText
                text={draft.solution}
                className="text-[12px] leading-6 text-twilight-body"
              />
            </div>
          ) : null}
        </div>

        {draft.diagram && (
          <div className="flex items-start gap-2 rounded-sm border border-twilight-line bg-twilight-sunken p-1.5">
            <img
              src={draft.diagram.src}
              alt={draft.diagram.alt}
              className="max-h-80 max-w-full rounded-sm border border-twilight-line bg-white object-contain"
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
