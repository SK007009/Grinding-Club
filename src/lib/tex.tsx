import { Fragment, useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

/** Escape OCR blank lines inside text commands before handing them to KaTeX. */
function repairMathBlanks(math: string): string {
  return math.replace(/\\(?:text|mathrm|textrm)\{[^{}]*\}/g, (match) =>
    match.replace(/(?<!\\)_{2,}/g, (blank) => blank.replace(/_/g, "\\_")),
  );
}

/** Never throw on malformed LaTeX; render KaTeX's inline error instead. */
function MathSpan({ math, displayMode }: { math: string; displayMode: boolean }) {
  const html = useMemo(
    () =>
      katex.renderToString(repairMathBlanks(math), {
        displayMode,
        throwOnError: false,
        strict: false,
      }),
    [math, displayMode],
  );

  return displayMode ? (
    <span className="block" dangerouslySetInnerHTML={{ __html: html }} />
  ) : (
    <span dangerouslySetInnerHTML={{ __html: html }} />
  );
}

/**
 * Splits a string on `$$...$$` (block) and `$...$` (inline) segments.
 * Everything outside the delimiters is rendered as plain text.
 */
const MATH_TOKEN = /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g;

/** Repair common double-escaped line breaks outside math. Preserve commands
 * such as \nabla and \neq. Bare mathematical options are also common in OCR.
 */
export function prepareMathText(text: string): string {
  const cleaned = text.split(MATH_TOKEN).map((part) =>
    part.startsWith("$") ? part : part.replace(/\\n(?=[^a-z]|$)/g, "\n"),
  ).join("");
  if (!cleaned.includes("$") && /^\s*(?:\\[A-Za-z]+|[\d({+\-])/.test(cleaned) &&
      /\\[A-Za-z]+/.test(cleaned)) return "$" + cleaned.trim() + "$";
  if (!cleaned.includes("$") && /^\s*[A-Za-z0-9]+[_^]/.test(cleaned) &&
      !/\s{2,}/.test(cleaned)) return "$" + cleaned.trim() + "$";
  return cleaned;
}

const TABLE_DIVIDER = /^\s*\|?\s*:?-{2,}[\s:|-]*$/;

interface MathTextProps {
  text: string;
  className?: string;
}

interface TableBlock {
  header: string[];
  rows: string[][];
}

type StatementBlock =
  | { kind: "text"; text: string }
  | { kind: "table"; table: TableBlock };

function renderInline(text: string, keyPrefix: string) {
  return text.split(MATH_TOKEN).map((part, index) => {
    const key = `${keyPrefix}-${index}`;
    if (part.startsWith("$$") && part.endsWith("$$") && part.length > 4) {
      return (
        <span key={key} className="my-2 block overflow-x-auto">
          <MathSpan math={part.slice(2, -2).trim()} displayMode />
        </span>
      );
    }
    if (part.startsWith("$") && part.endsWith("$") && part.length > 2) {
      return <MathSpan key={key} math={part.slice(1, -1)} displayMode={false} />;
    }
    return <Fragment key={key}>{part}</Fragment>;
  });
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

/**
 * Authoring format: prose separated by `\n` (kept as line breaks) plus
 * GitHub-style pipe tables (`| ... |` header, `|---|` divider, body rows).
 * Tables may contain `$...$` maths in any cell.
 */
function parseStatement(text: string): StatementBlock[] {
  const lines = text.split("\n");
  const blocks: StatementBlock[] = [];
  let buffer: string[] = [];

  const flush = () => {
    const joined = buffer.join("\n").trim();
    if (joined) blocks.push({ kind: "text", text: joined });
    buffer = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const next = lines[index + 1] ?? "";

    if (line.trim().startsWith("|") && TABLE_DIVIDER.test(next)) {
      flush();

      const header = splitTableRow(line);
      const rows: string[][] = [];
      let cursor = index + 2;
      while (cursor < lines.length && lines[cursor].trim().startsWith("|")) {
        rows.push(splitTableRow(lines[cursor]));
        cursor += 1;
      }

      index = cursor - 1;
      blocks.push({ kind: "table", table: { header, rows } });
      continue;
    }

    buffer.push(line);
  }

  flush();
  return blocks;
}

function StatementTable({ table }: { table: TableBlock }) {
  return (
    <div className="my-2 overflow-x-auto">
      <table className="w-full min-w-[240px] border-collapse text-[12.5px] leading-5">
        <thead>
          <tr>
            {table.header.map((cell, index) => (
              <th
                key={index}
                scope="col"
                className="border border-[#D0D7DE] bg-[#F6F8FA] px-2 py-1 text-left align-top font-semibold text-[#222]"
              >
                {renderInline(cell, `th${index}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, cellIndex) => (
                <td
                  key={cellIndex}
                  className="border border-[#D0D7DE] px-2 py-1 align-top text-[#333]"
                >
                  {renderInline(cell, `r${rowIndex}c${cellIndex}`)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MathText({ text, className }: MathTextProps) {
  const blocks = useMemo(() => parseStatement(prepareMathText(text)), [text]);

  return (
    <div className={className}>
      {blocks.map((block, index) =>
        block.kind === "table" ? (
          <StatementTable key={index} table={block.table} />
        ) : (
          <div key={index} className="whitespace-pre-line">
            {renderInline(block.text, `t${index}`)}
          </div>
        ),
      )}
    </div>
  );
}

/** Inline-only variant for option labels and compact metadata. */
export function InlineMathText({ text }: { text: string }) {
  const prepared = prepareMathText(text);
  return (
    <span>
      {prepared.split(/(\$[^$\n]+?\$)/g).map((part, index) =>
        part.startsWith("$") && part.endsWith("$") && part.length > 2 ? (
          <MathSpan key={index} math={part.slice(1, -1)} displayMode={false} />
        ) : (
          <Fragment key={index}>{part}</Fragment>
        ),
      )}
    </span>
  );
}
