import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { InlineMathText, MathText, prepareMathText } from "./tex";
import { buildPaper, draftsFromPaper, normalizeExtraction, reviewWarnings } from "./pdfExtraction";

describe("PDF source fidelity", () => {
  it("renders extracted blank placeholders in questions, options and saved solutions without KaTeX errors", () => {
    const text = String.raw`The value of $2a-b+c=\text{___}$.`;
    for (const html of [
      renderToStaticMarkup(<MathText text={text} />),
      renderToStaticMarkup(<InlineMathText text={String.raw`$\text{___}$`} />),
      renderToStaticMarkup(<MathText text={String.raw`$x=\text{___ units}$`} />),
    ]) {
      expect(html).toContain("katex");
      expect(html).not.toContain("katex-error");
      expect(html).toContain("___");
    }
    const normal = renderToStaticMarkup(<MathText text={String.raw`$x_i+\text{value}$`} />);
    expect(normal).not.toContain("katex-error");
  });
  it("preserves contradictory options for review", () => {
    const [question] = normalizeExtraction([{
      type: "numerical", statementLatex: "Choose one", options: ["$x$", "$y$"],
    }]);
    expect(question.type).toBe("mcq");
    expect(question.needsReview).toBe(true);
    expect(question.options).toEqual(["$x$", "$y$", "", ""]);
  });

  it("round trips source images and option crops through the paper", () => {
    const [draft] = draftsFromPaper(buildPaper([{
      id: "d", qNum: 1, subject: "Physics", type: "mcq", statementLatex: "Choose",
      options: ["", "", "", ""], hasDiagram: false, diagramPage: null, answer: "A",
      sourceImage: "data:image/png;base64,source", imageStatementOnly: true,
      optionImages: { A: "data:image/png;base64,option" },
    }], "Test", {}, "pdf-test").questions);
    expect(draft.imageStatementOnly).toBe(true);
    expect(draft.sourceImage).toContain("source");
    expect(draft.optionImages?.A).toContain("option");
    expect(reviewWarnings([draft]).some((warning) => warning.code === "missing-options")).toBe(true);
  });

  it("renders bare mathematical options and preserves LaTeX commands", () => {
    expect(prepareMathText(String.raw`\frac{1}{2}`)).toBe(String.raw`$\frac{1}{2}$`);
    expect(prepareMathText(String.raw`$ \nabla x $`)).toContain(String.raw`\nabla`);
    expect(prepareMathText(String.raw`First\n2nd`)).toBe("First\n2nd");
    expect(renderToStaticMarkup(<MathText text={String.raw`\frac{1}{2}`} />)).toContain("katex");
  });

  it("renders pipe tables with mathematical cells", () => {
    const html = renderToStaticMarkup(<MathText text={"| A | B |\n|---|---|\n| $x$ | 2 |"} />);
    expect(html).toContain("<table");
    expect(html).toContain("katex");
  });

  it("wraps bare powers and subscripts in math delimiters", () => {
    expect(prepareMathText("x^2")).toBe("$x^2$");
    expect(prepareMathText("v_1")).toBe("$v_1$");
  });
});
