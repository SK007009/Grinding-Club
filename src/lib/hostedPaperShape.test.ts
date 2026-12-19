import { describe, expect, it } from "vitest";
import { mapHostedPaper, type HostedPaperJson } from "./hostedPapers";

describe("hosted bank formats", () => {
  it("maps id, key and root-relative diagrams in the published format", () => {
    const raw = {
      id: "paper", title: "Paper", durationMinutes: 180,
      diagramBasePath: "/diagrams/paper",
      marking: { correct: 4, incorrect: -1, unattempted: 0 },
      questions: [{
        id: "q1", questionNumber: 1, subject: "Physics", section: "Section A",
        type: "mcq", statement: "Statement", correctAnswer: "A",
        hasDiagram: true, diagramRef: "q1.webp",
        options: [{ key: "A", text: "Option", diagramRef: "a.webp" }],
      }],
    };
    const paper = mapHostedPaper(raw as unknown as HostedPaperJson, "route-id");
    expect(paper.paperId).toBe("route-id");
    expect(paper.sections).toHaveLength(1);
    expect(paper.questions[0].options?.[0]).toMatchObject({
      id: "A", diagramRef: "/diagrams/paper/a.webp",
    });
    expect(paper.questions[0].diagram?.src).toBe("/diagrams/paper/q1.webp");
  });
  it("preserves source images and final-key exceptions", () => {
    const raw = {
      title: "JEE Main", durationMinutes: 180, sourceUrl: "https://nta.ac.in/paper.pdf",
      sourceAttribution: "Source: National Testing Agency, Government of India",
      questions: [{ id: "q", questionNumber: 1, subject: "Physics", section: "Section A",
        type: "mcq", statement: "Question 1", correctAnswer: "A", acceptedAnswers: ["C"],
        imageStatementOnly: true, bonus: true, diagramRef: "/diagrams/q.webp", hasDiagram: true,
        options: [{ key: "A", text: "A" }, { key: "C", text: "C" }] }],
    };
    const paper = mapHostedPaper(raw);
    expect(paper.sourceAttribution).toContain("National Testing Agency");
    expect(paper.questions[0]).toMatchObject({
      imageStatementOnly: true, bonus: true, acceptedAnswers: ["C"],
    });
  });
});
