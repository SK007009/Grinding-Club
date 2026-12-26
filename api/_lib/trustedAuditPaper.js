import { readFile } from "node:fs/promises";
import path from "node:path";

/** Load audit inputs exclusively from the packaged, registered paper bank. */
export async function loadTrustedAuditPaper(paperId, root = process.cwd()) {
  const registry = JSON.parse(await readFile(path.join(root, "src/data/hostedPyq.json"), "utf8"));
  const entry = registry.find((item) => item.paperId === paperId);
  if (!entry || !entry.solutionPath) return null;
  const safePath = (value, folder) => {
    if (typeof value !== "string" || !new RegExp(`^/${folder}/[a-zA-Z0-9_-]+\\.json$`).test(value)) throw new Error("Invalid registered paper path");
    return path.join(root, "public", value.slice(1));
  };
  const [paper, sidecar] = await Promise.all([
    readFile(safePath(entry.questionPath, "papers"), "utf8").then(JSON.parse),
    readFile(safePath(entry.solutionPath, "solutions"), "utf8").then(JSON.parse),
  ]);
  if (!Array.isArray(paper.questions) || !paper.questions.length || paper.questions.length > 400) return null;
  const solutions = sidecar.solutions ?? sidecar.questions ?? {};
  const questions = paper.questions.map((question) => {
    const raw = solutions[question.id] ?? solutions[String(question.questionNumber)];
    const options = Array.isArray(question.options) ? question.options : [];
    const optionText = options.map((option) => typeof option === "string" ? option : `${option?.key ?? ""}: ${option?.text ?? ""}`).join("\n");
    return {
      id: question.id, questionNumber: question.questionNumber, subject: question.subject,
      type: question.type, prompt: typeof question.statement === "string" && optionText ? `${question.statement}\n${optionText}` : question.statement,
      solution: typeof raw === "string" ? raw : raw?.solution ?? raw?.text ?? "",
      imageStatementOnly: question.imageStatementOnly,
      hasDiagram: question.hasDiagram || question.diagramRef || question.optionImages || options.some((option) => option && typeof option === "object" && (option.diagramRef || option.image || option.imageUrl)),
    };
  });
  // A text-only model cannot evaluate a placeholder or a missing figure.
  if (questions.some((q) => q.imageStatementOnly || q.hasDiagram || typeof q.prompt !== "string" || q.prompt.trim().length < 20)) return null;
  if (questions.filter((q) => typeof q.solution === "string" && q.solution.trim()).length / questions.length < 0.8) return null;
  return questions;
}
