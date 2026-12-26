/**
 * /api/audit-difficulty
 *
 * One-time, immutable difficulty audit for official PYQ papers. The audit is
 * produced by Gemini from a strict 4-factor rubric and stored permanently in
 * Supabase `pyq_difficulty_audits`; the browser then freezes the "Tag
 * Questions" control for that paperId forever.
 *
 * GET  ?paperId=<id>
 *   -> { locked: true, paperId, tags, auditedAt } | { locked: false, paperId, tags: null }
 *
 * POST { paperId, isPyq, questions: [{ id, questionNumber?, subject, type, prompt, solution? }] }
 *   -> { locked: true, alreadyAudited, paperId, tags, auditedAt }
 *
 * A partial or failed batch never writes and never locks: every question must
 * receive a valid "Easy" | "Medium" | "Hard" tag before the insert happens.
 */
import { createClient } from "@supabase/supabase-js";
import { readJsonBody } from "./_lib/readJsonBody.js";
import { loadTrustedAuditPaper } from "./_lib/trustedAuditPaper.js";

export const config = {
  api: { bodyParser: { sizeLimit: "4mb" } },
};

const DEFAULT_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.1-flash-lite",
];
/** 404 and capacity/rate failures cascade to the next model; 400 fails fast. */
const RETRYABLE_UPSTREAM_STATUS = new Set([404, 429, 500, 502, 503, 504]);
const TABLE = "pyq_difficulty_audits";
const BATCH_SIZE = 25;
const MAX_QUESTIONS = 400;
const MIN_SOLUTION_COVERAGE = 0.8;
const DIFFICULTIES = new Set(["Easy", "Medium", "Hard"]);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

function getSupabaseAdmin() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;

  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function normalizePaperId(value) {
  return typeof value === "string" ? value.trim().slice(0, 200) : "";
}

/** Vercel populates `req.query`; Vite's dev middleware only knows `req.url`. */
function queryParam(req, name) {
  const direct = req.query?.[name];
  if (direct !== undefined) return Array.isArray(direct) ? direct[0] : direct;
  try {
    return new URL(req.url ?? "", "http://localhost").searchParams.get(name) ?? undefined;
  } catch {
    return undefined;
  }
}

function auditResponse(row) {
  return {
    locked: true,
    paperId: row.paper_id,
    tags: row.tags_json,
    auditedAt: row.audited_at ?? null,
  };
}

async function readAudit(admin, paperId) {
  const { data, error } = await admin
    .from(TABLE)
    .select("paper_id, tags_json, audited_at")
    .eq("paper_id", paperId)
    .maybeSingle();

  if (error) throw error;
  return data ?? null;
}

function extractJsonObject(text) {
  const cleaned = String(text ?? "")
    .replace(/```json/gi, "```")
    .replace(/```/g, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) return null;

  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * Accepts either `{ difficulties: [{ id, difficulty }] }`,
 * `{ results: [...] }` or a bare `{ "<id>": "Easy" }` map, then requires a
 * valid tag for every id in this batch.
 */
function normalizeBatchTags(payload, ids) {
  if (!payload || typeof payload !== "object") return null;

  const source =
    (Array.isArray(payload.difficulties) && payload.difficulties) ||
    (Array.isArray(payload.results) && payload.results) ||
    (Array.isArray(payload.tags) && payload.tags) ||
    payload;
  const map = {};

  if (Array.isArray(source)) {
    for (const row of source) {
      if (!row || typeof row !== "object") continue;
      const id = row.id ?? row.qId ?? row.questionId ?? row.question_id;
      const value = row.difficulty ?? row.level ?? row.tag;
      if (typeof id === "string") map[id] = value;
    }
  } else {
    for (const [id, value] of Object.entries(source)) {
      map[id] =
        typeof value === "string"
          ? value
          : value && typeof value === "object"
            ? (value.difficulty ?? value.level ?? value.tag)
            : null;
    }
  }

  const tags = {};
  for (const id of ids) {
    const value = map[id];
    if (!DIFFICULTIES.has(value)) return null;
    tags[id] = value;
  }
  return tags;
}

function rubricPrompt(batch) {
  const questions = batch.map((question, index) => {
    const number = question.questionNumber ?? index + 1;
    return [
      `Q${number} (id: ${question.id})`,
      `subject: ${question.subject}`,
      `type: ${question.type}`,
      `statement: ${String(question.prompt ?? "").slice(0, 1800)}`,
      `worked solution: ${String(question.solution ?? "").slice(0, 3000) || "(none provided)"}`,
    ].join("\n");
  });

  return `You are a JEE Main examiner. Classify every question below as exactly "Easy", "Medium" or "Hard" using this 4-factor rubric. Score all four factors, then pick the overall level.

1. Number of concepts used — 1 direct concept = Easy; 2 combined concepts = Medium; 3+ concepts or cross-chapter synthesis = Hard.
2. Length of solution — short 1-3 steps = Easy; 4-7 steps = Medium; long multi-stage or case-splitting solution = Hard.
3. Depth of solution — direct formula/recall = Easy; a standard transformation = Medium; a non-obvious insight, trick or synthesis = Hard.
4. Length of calculation involved — minimal arithmetic = Easy; moderate algebra/calculus = Medium; heavy, error-prone computation = Hard.

Weigh all four factors. Do not tag a question Hard only because its statement is long, or Easy only because its answer is a single number.

Return ONLY one raw JSON object, no markdown fences, no prose:
{"difficulties":[{"id":"<exact question id>","difficulty":"Easy","reason":"one short sentence"}]}
Every question id below must appear exactly once, and "difficulty" must be exactly Easy, Medium or Hard.

QUESTIONS:
${questions.join("\n\n")}`;
}

/** Ordered, deduplicated chain: configured model first, then defaults. */
function geminiModelChain() {
  const primary = String(process.env.GEMINI_MODEL || "").trim();
  const configured = primary ? [primary, ...DEFAULT_MODELS] : DEFAULT_MODELS;
  return [...new Set(configured)];
}

async function auditBatch(batch, apiKey, model) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model,
    )}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: rubricPrompt(batch) }] }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 8192,
          responseMimeType: "application/json",
        },
      }),
      signal: AbortSignal.timeout(60_000),
    },
  );

  const raw = await response.text();
  let payload = {};
  try {
    payload = raw ? JSON.parse(raw) : {};
  } catch {
    payload = {};
  }

  if (!response.ok) {
    const failure = new HttpError(
      response.status === 404 || response.status === 429
        ? response.status
        : 502,
      payload?.error?.message ||
        raw.trim() ||
        `Gemini request failed (HTTP ${response.status}).`,
    );
    failure.model = model;
    throw failure;
  }

  const text = (payload?.candidates?.[0]?.content?.parts || [])
    .map((part) => part?.text)
    .filter(Boolean)
    .join("");
  if (!text) throw new HttpError(502, "Gemini returned an empty audit response.");

  const ids = batch.map((question) => question.id);
  const tags = normalizeBatchTags(extractJsonObject(text), ids);
  if (!tags) {
    throw new HttpError(
      502,
      "The difficulty audit was incomplete for one or more questions.",
    );
  }
  return tags;
}

/** Tries each model in the chain; only capacity/rate failures cascade. */
async function auditBatchWithFallback(batch, apiKey) {
  let lastError = null;
  for (const model of geminiModelChain()) {
    try {
      const tags = await auditBatch(batch, apiKey, model);
      return { tags, model };
    } catch (error) {
      lastError = error;
      const retryable =
        error?.name === "TimeoutError" ||
        error?.name === "AbortError" ||
        RETRYABLE_UPSTREAM_STATUS.has(Number(error?.status));
      if (!retryable) throw error;
    }
  }
  throw lastError ?? new HttpError(502, "No difficulty audit model is available.");
}

async function runAudit(questions) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new HttpError(503, "GEMINI_API_KEY is not configured.");

  const allTags = {};
  let usedModel = "";

  for (let index = 0; index < questions.length; index += BATCH_SIZE) {
    const batch = questions.slice(index, index + BATCH_SIZE);
    const { tags, model } = await auditBatchWithFallback(batch, apiKey);
    usedModel = model;
    Object.assign(allTags, tags);
  }

  // Final atomicity gate: one missing id means nothing is written.
  for (const question of questions) {
    if (!DIFFICULTIES.has(allTags[question.id])) {
      throw new HttpError(
        502,
        "The difficulty audit did not tag every question; nothing was saved.",
      );
    }
  }

  return { tags: allTags, model: usedModel };
}

function normalizeQuestions(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new HttpError(400, "questions must be a non-empty array.");
  }
  if (value.length > MAX_QUESTIONS) {
    throw new HttpError(400, `At most ${MAX_QUESTIONS} questions can be audited.`);
  }

  const seen = new Set();
  return value.map((item) => {
    if (!item || typeof item !== "object") {
      throw new HttpError(400, "Every question must be an object.");
    }
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const prompt = typeof item.prompt === "string" ? item.prompt.trim() : "";
    if (!id || !prompt) {
      throw new HttpError(400, "Every question needs an id and a prompt.");
    }
    if (seen.has(id)) {
      throw new HttpError(400, `Duplicate question id: ${id}`);
    }
    seen.add(id);

    return {
      id,
      questionNumber:
        Number.isFinite(Number(item.questionNumber))
          ? Number(item.questionNumber)
          : undefined,
      subject: typeof item.subject === "string" ? item.subject : "",
      type: typeof item.type === "string" ? item.type : "single",
      prompt,
      solution: typeof item.solution === "string" ? item.solution : "",
    };
  });
}

export default async function handler(req, res) {
  try {
    res.setHeader("Cache-Control", "no-store");

    if (req.method === "OPTIONS") {
      res.setHeader("Allow", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      return res.status(204).end();
    }

    if (req.method !== "GET" && req.method !== "POST") {
      res.setHeader("Allow", "GET, POST, OPTIONS");
      return res.status(405).json({ error: "Method not allowed. Use GET or POST." });
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new HttpError(
        503,
        "Supabase is not configured, so the difficulty audit cannot be stored.",
      );
    }

    if (req.method === "GET") {
      const paperId = normalizePaperId(queryParam(req, "paperId"));
      if (!paperId) throw new HttpError(400, "paperId is required.");

      const row = await readAudit(admin, paperId);
      if (!row) {
        return res.status(200).json({ locked: false, paperId, tags: null });
      }
      return res.status(200).json(auditResponse(row));
    }

    // Public callers cannot yet prove the supplied paper is authentic. Do not
    // spend provider credits or permanently write shared tags on their behalf.
    if (process.env.DIFFICULTY_AUDITS_ENABLED !== "true") {
      return res.status(503).json({ error: "New difficulty audits are temporarily unavailable." });
    }

    const body = await readJsonBody(req, 4 * 1024 * 1024, HttpError);
    const paperId = normalizePaperId(body?.paperId);
    if (!paperId) throw new HttpError(400, "paperId is required.");
    const auth = req.headers?.authorization || req.headers?.Authorization || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (!token) throw new HttpError(401, "Sign in to request a difficulty audit.");
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData?.user) throw new HttpError(401, "Your session has expired. Sign in again.");

    // Idempotency first: an existing audit is returned without calling Gemini.
    const existing = await readAudit(admin, paperId);
    if (existing) {
      return res.status(200).json({
        ...auditResponse(existing),
        alreadyAudited: true,
      });
    }

    const trusted = await loadTrustedAuditPaper(paperId);
    if (!trusted) throw new HttpError(422, "This paper cannot be audited from the available text and solutions.");
    const questions = normalizeQuestions(trusted);

    // A permanent lock must never come from prompt-only guesses: the same 80%
    // solution gate the dashboard shows is enforced here, before Gemini runs.
    const coveredCount = questions.filter(
      (question) =>
        typeof question.solution === "string" &&
        question.solution.trim().length > 0,
    ).length;
    if (coveredCount / questions.length < MIN_SOLUTION_COVERAGE) {
      return res.status(422).json({
        error:
          "At least 80% of questions must include solutions before running a permanent difficulty audit.",
        coveredCount,
        totalCount: questions.length,
      });
    }

    const { data: claim, error: claimError } = await admin.rpc("claim_difficulty_audit", { p_user_id: authData.user.id, p_paper_id: paperId });
    if (claimError || !claim) throw new HttpError(503, "Difficulty audits are temporarily unavailable.");
    if (claim === "exists") {
      const row = await readAudit(admin, paperId);
      if (row) return res.status(200).json({ ...auditResponse(row), alreadyAudited: true });
    }
    if (claim !== "ok") throw new HttpError(429, "An audit has recently been requested or the daily limit has been reached. Try again later.");

    const { tags, model } = await runAudit(questions);

    // Insert once and never overwrite: a concurrent request that won this race
    // is re-read so both callers see the same frozen tags. `model` and
    // `question_count` are NOT NULL columns in the production table.
    const { error } = await admin.from(TABLE).upsert(
      {
        paper_id: paperId,
        tags_json: tags,
        model,
        question_count: questions.length,
        audited_at: new Date().toISOString(),
      },
      { onConflict: "paper_id", ignoreDuplicates: true },
    );
    if (error) throw error;

    const stored = await readAudit(admin, paperId);
    if (!stored) {
      throw new HttpError(500, "The difficulty audit could not be stored.");
    }

    return res.status(200).json({
      ...auditResponse(stored),
      alreadyAudited: false,
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error("audit-difficulty failed:", error);
    return res
      .status(500)
      .json({ error: "Unexpected error while auditing question difficulty." });
  }
}
