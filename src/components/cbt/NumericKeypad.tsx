interface NumericKeypadProps {
  value: string | null;
  onChange: (value: string | null) => void;
}

const KEYS = ["7", "8", "9", "4", "5", "6", "1", "2", "3", "-", "0", "."];

/** NTA numerical input: display field + on-screen keypad (digits, minus, dot). */
export function NumericKeypad({ value, onChange }: NumericKeypadProps) {
  const answer = value ?? "";

  const append = (key: string) => {
    const next = `${answer}${key}`;
    // One optional leading minus, one decimal point, digits only.
    if (!/^-?\d*\.?\d*$/.test(next)) return;
    onChange(next);
  };

  return (
    <div className="mt-4">
      <p className="text-[12.5px] font-semibold text-slate-600">Your Answer</p>

      <div
        role="status"
        aria-live="polite"
        aria-label="Numerical answer"
        className="mt-1.5 flex h-11 w-full max-w-[330px] items-center rounded-sm border-2 border-nta-accent/40 bg-[#f7fbff] px-3 font-mono text-lg tracking-[0.25em] text-slate-800"
      >
        {answer ? (
          answer
        ) : (
          <span className="font-sans text-[13px] tracking-normal text-slate-400">
            Enter numeric value
          </span>
        )}
        <span
          aria-hidden
          className="ml-0.5 inline-block h-5 w-px animate-pulse bg-nta-accent"
        />
      </div>

      <div className="mt-3 flex w-full max-w-[330px] gap-2">
        <div className="grid flex-1 grid-cols-3 gap-1.5">
          {KEYS.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => append(key)}
              className="rounded-sm border border-slate-300 bg-gradient-to-b from-white to-slate-50 py-2 font-mono text-[15px] text-slate-800 shadow-sm hover:border-nta-accent/50 hover:bg-[#eef6ff] active:translate-y-px active:bg-slate-100"
            >
              {key}
            </button>
          ))}
        </div>

        <div className="flex w-[74px] flex-col gap-1.5">
          <button
            type="button"
            onClick={() => onChange(answer.slice(0, -1) || null)}
            aria-label="Backspace"
            className="flex-1 rounded-sm border border-slate-300 bg-slate-50 text-[13px] font-semibold text-slate-700 shadow-sm hover:bg-slate-100"
          >
            ⌫
          </button>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="flex-1 rounded-sm border border-slate-300 bg-slate-50 text-[11.5px] font-semibold text-slate-700 shadow-sm hover:bg-slate-100"
          >
            Clear
          </button>
        </div>
      </div>

      <p className="mt-2 text-[11px] text-slate-500">
        Enter only the numeric value — no units, fractions or symbols.
      </p>
    </div>
  );
}
