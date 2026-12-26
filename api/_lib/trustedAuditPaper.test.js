import { expect, it } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadTrustedAuditPaper } from "./trustedAuditPaper.js";

it("loads text and solutions from a registered paper", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "audit-paper-"));
  try {
    await Promise.all(["src/data", "public/papers", "public/solutions"].map((dir) => mkdir(path.join(root, dir), { recursive: true })));
    await writeFile(path.join(root, "src/data/hostedPyq.json"), JSON.stringify([{ paperId: "official", questionPath: "/papers/a.json", solutionPath: "/solutions/a.json" }]));
    await writeFile(path.join(root, "public/papers/a.json"), JSON.stringify({ questions: [{ id: "q1", statement: "A sufficiently long question statement." }] }));
    await writeFile(path.join(root, "public/solutions/a.json"), JSON.stringify({ solutions: { q1: { solution: "A worked solution" } } }));
    const questions = await loadTrustedAuditPaper("official", root);
    expect(questions[0].solution).toBe("A worked solution");
  } finally { await rm(root, { recursive: true, force: true }); }
});

it("rejects unknown and image-only papers", async () => {
  expect(await loadTrustedAuditPaper("../../untrusted")).toBeNull();
  expect(await loadTrustedAuditPaper("jee-main-2026-04-02-shift-2")).toBeNull();
});
