/**
 * Runs the official PYQ difficulty audit for up to N papers.
 *
 * Usage: node scripts/tag-10-papers.mjs [--base http://127.0.0.1:5175] [--limit 10] [--dry]
 *
 * Reads the hosted paper bank, builds the same payload the browser sends to
 * POST /api/audit-difficulty, skips papers that already have a locked audit,
 * and prints one line per paper.
 */
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
function arg(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
}
const base = arg("--base", "http://127.0.0.1:5175");
const limit = Number(arg("--limit", "10"));
const dry = args.includes("--dry");

const bank = JSON.parse(readFileSync("src/data/hostedPyq.json", "utf8"));

function buildPayload(entry) {
  const paper = JSON.parse(readFileSync(`public${entry.questionPath}`, "utf8"));
  let solutions = {};
  if (entry.solutionPath) {
    try {
      const raw = JSON.parse(readFileSync(`public${entry.solutionPath}`, "utf8"));
      solutions = raw?.solutions ?? raw ?? {};
    } catch {
      solutions = {};
    }
  }
  const questions = paper.questions.map((question) => ({
    id: question.id,
    questionNumber: question.questionNumber,
    subject: question.subject,
    type: question.type,
    prompt: String(question.statement ?? ""),
    solution: String(
      solutions[question.id]?.solution ?? question.solution ?? "",
    ),
  }));
  const covered = questions.filter((q) => q.solution.trim()).length;
  return { payload: { paperId: entry.paperId, isPyq: true, questions }, covered };
}

let tagged = 0;
for (const entry of bank) {
  if (tagged >= limit) break;

  const status = await fetch(
    `${base}/api/audit-difficulty?paperId=${encodeURIComponent(entry.paperId)}`,
  );
  const state = await status.json().catch(() => ({}));
  if (state.locked === true) continue;

  const { payload, covered } = buildPayload(entry);
  const ratio = payload.questions.length ? covered / payload.questions.length : 0;
  if (ratio < 0.8) {
    console.log(`SKIP ${entry.paperId} (solution coverage ${covered}/${payload.questions.length})`);
    continue;
  }
  if (dry) {
    console.log(`DRY ${entry.paperId} (${covered}/${payload.questions.length} solutions)`);
    tagged += 1;
    continue;
  }

  const started = Date.now();
  const response = await fetch(`${base}/api/audit-difficulty`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => ({}));
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (response.ok && body.locked === true) {
    tagged += 1;
    console.log(`OK ${entry.paperId} (${Object.keys(body.tags ?? {}).length} tags, ${seconds}s)`);
  } else {
    console.log(`FAIL ${entry.paperId} HTTP ${response.status} ${JSON.stringify(body).slice(0, 300)} (${seconds}s)`);
  }
}
console.log(`done: ${tagged} papers tagged`);
