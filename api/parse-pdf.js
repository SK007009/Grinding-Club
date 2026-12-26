/**
 * POST /api/parse-pdf
 *
 * Free/Pro custom test extraction. The browser renders PDF pages to JPEG, so
 * this function never parses or rasterises a PDF: it only authenticates the
 * caller, checks quota, and sends page images to a vision model in batches.
 *
 * Request  { images: [{ page: 1, data: "<base64 jpeg>" }], fileName?: string }
 * Header   Authorization: Bearer <supabase access token>
 * Response { questions: [...], meta, quota }
 *
 * Required server env (never VITE_*):
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 *   VISION_PROVIDER=gemini|groq
 *   GEMINI_API_KEY / GEMINI_MODEL
 *   GEMINI_FALLBACK_MODELS (optional comma-separated Gemini chain)
 *   GROQ_API_KEY   / GROQ_VISION_MODEL
 */
import { createClient } from "@supabase/supabase-js";
import { readJsonBody } from "./_lib/readJsonBody.js";

// maxDuration is configured for every /api/*.js handler in vercel.json. The
// body parser limit stays here because page images arrive as JSON payloads.
export const config = {
  api: { bodyParser: { sizeLimit: "8mb" } },
};

const MAX_PAGES = 30;
const MAX_TOTAL_BASE64 = 4_000_000; // ~3 MB of JPEG — keep under serverless body limits
const SUBJECTS = ["Physics", "Chemistry", "Mathematics"];

/** Match the effective tier and limits shown by the client and quota RPC. */
export function resolvePdfQuota(profile, now = Date.now()) {
  const timestamp = (value) => {
    if (typeof value !== "string" || !value.trim()) return null;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  };
  const raw = profile?.plan_tier;
  const trialEnds = timestamp(profile?.trial_ends_at);
  const paidEnds = timestamp(profile?.plan_expires_at);
  let tier = "starter";
  if (raw === "pro" && trialEnds !== null && trialEnds > now) tier = "pro";
  if ((raw === "pro_plus" || raw === "ultra") && (paidEnds === null || paidEnds > now)) tier = raw;
  if (tier === "starter" && now < Date.parse("2027-02-16T18:30:00Z")) tier = "pro";
  const limits = { starter: 3, pro: 10, pro_plus: 30, ultra: 0 };
  const used = Number.isFinite(profile?.pdf_parses_used) ? Math.max(0, Math.floor(profile.pdf_parses_used)) : 0;
  return { tier, used, limit: limits[tier], allowed: tier === "ultra" || used < limits[tier] };
}

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
  }
}

function activeProvider() {
  const provider = (process.env.VISION_PROVIDER || "gemini").toLowerCase();
  return provider === "groq" ? "groq" : "gemini";
}

const DEFAULT_GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.1-flash-lite",
];
const DEFAULT_GROQ_VISION_MODEL =
  "meta-llama/llama-4-scout-17b-16e-instruct";
// 404 is included deliberately: an unavailable/renamed model slug should
// cascade to the next model, while 400 (bad payload) still fails fast.
const RETRYABLE_UPSTREAM_STATUS = new Set([404, 429, 500, 502, 503, 504]);

/** Ordered, deduplicated chain: primary, configured fallbacks, then defaults. */
function geminiModelChain() {
  const primary = String(process.env.GEMINI_MODEL || "").trim();
  const fallbackEnv = String(process.env.GEMINI_FALLBACK_MODELS || "").trim();
  const fallbacks = fallbackEnv
    ? fallbackEnv
        .split(",")
        .map((model) => model.trim())
        .filter(Boolean)
    : DEFAULT_GEMINI_MODELS;
  const chain = primary ? [primary, ...fallbacks] : fallbacks;
  return [...new Set(chain)];
}

/** Capacity, rate-limit and timeout failures may cascade; 4xx may not. */
function isRetryableUpstream(error) {
  if (!error) return false;
  if (error.name === "AbortError" || error.name === "TimeoutError") return true;
  return RETRYABLE_UPSTREAM_STATUS.has(Number(error.status));
}

function summariseUpstreamFailure(failures) {
  const timedOut = failures.some(
    ({ error }) =>
      error?.name === "AbortError" ||
      error?.name === "TimeoutError" ||
      Number(error?.status) === 504,
  );
  const rateLimited = failures.some(
    ({ error }) => Number(error?.status) === 429,
  );

  if (timedOut) {
    return new HttpError(
      502,
      "The vision model timed out after trying every available model. Try fewer pages or retry.",
      "upstream_timeout",
    );
  }
  if (rateLimited) {
    return new HttpError(
      429,
      "Every vision model is rate-limited right now. Wait a moment and retry; no credit was used.",
      "rate_limited",
    );
  }
  return new HttpError(
    503,
    "All vision models are temporarily overloaded. Try again in a moment; no credit was used.",
    "model_overloaded",
  );
}

/**
 * Runs one page batch through the ordered Gemini chain, then Groq when a key
 * is configured. Returns parsed JSON plus the model that produced it; it never
 * touches the quota counter; the handler reserves the import before calling it.
 */
async function extractBatch({ images, prompt, provider, geminiModels, groqModel }) {
  if (provider === "groq") {
    const text = await callGroq({ model: groqModel, images, prompt });
    return { parsed: parseModelJson(text), model: groqModel };
  }

  const failures = [];

  for (const model of geminiModels) {
    try {
      const text = await callGemini({ model, images, prompt });
      return { parsed: parseModelJson(text), model };
    } catch (error) {
      if (!isRetryableUpstream(error)) throw error;
      failures.push({ model, error });
      console.warn(
        `parse-pdf: ${model} unavailable (${error.status || error.name}); trying next model.`,
      );
    }
  }

  if (process.env.GROQ_API_KEY) {
    try {
      const text = await callGroq({ model: groqModel, images, prompt });
      return { parsed: parseModelJson(text), model: groqModel };
    } catch (error) {
      failures.push({ model: groqModel, error });
      if (!isRetryableUpstream(error)) throw error;
      console.warn(
        `parse-pdf: ${groqModel} unavailable (${error.status || error.name}).`,
      );
    }
  }

  throw summariseUpstreamFailure(failures);
}

// ---------------------------------------------------------------------------
// Model prompts and calls
// ---------------------------------------------------------------------------

function buildPrompt({ pages, startNumber }) {
  return `You are an exam question extraction engine for JEE Main papers.
The attached images are pages ${pages.join(", ")} of a question paper (Physics, Chemistry, Mathematics).

Extract EVERY numbered question visible in these images, starting at question ${startNumber} if the printed number is unreadable. A page may instead (or also) contain a standalone Answer Key table or list.

Return ONLY JSON of this exact shape:
{"questions":[{"qNum":1,"sourceNumber":1,"subject":"Physics","type":"mcq","chapter":"Kinematics","difficulty":"medium","statementLatex":"The value of $x$ is","options":["$1$","$2$","$3$","$4$"],"hasDiagram":false,"diagramPage":null,"correctOption":null,"solution":""}],"answerKey":{"1":"B"}}

Rules:
- subject is exactly "Physics", "Chemistry" or "Mathematics".
- chapter is the standard NCERT / JEE Main chapter name for the question (e.g. "Kinematics", "Thermodynamics", "Coordinate Geometry").
- difficulty is exactly "easy", "medium" or "hard".
- type is "mcq" for four-option questions and "numerical" for integer/decimal answer questions.
- For numerical questions, "options" must be [].
- statementLatex holds the complete question text; wrap every mathematical expression in $...$ (inline) or $$...$$ (block). Escape backslashes for JSON.
- Transcribe only options actually visible. Keep A, B, C, D in their labelled
  positions, using empty strings for missing options. Never infer or invent text.
  Wrap every mathematical option expression in $...$.
- hasDiagram is true only when the question references a figure, circuit, graph or image. diagramPage is the page number containing it.
- sourceNumber is the printed question number on the page when visible (e.g. 1, 21, 30); otherwise null. Never invent it.
- correctOption is the explicitly printed answer beside the question only (e.g. "Correct Option: D", "Ans. (2)", "Answer: 42"). Use null when no answer is printed. NEVER solve, infer or guess a question.
- solution is the full worked "Solution:" / "Sol." block printed beneath the question, converted to clean $...$ LaTeX. Use "" when no solution is printed. NEVER invent a solution.
- answerKey holds standalone answer-key tables/lists on the page: map each printed question number as a string to its printed answer token, e.g. {"1":"D","2":"B","21":"42"}. Use {} when the page has no answer-key table, and do not duplicate a question's inline correctOption here.
- Follow reading order across columns and pages. Associate options with their
  question even when they appear in the next column or page. Return partial
  fragments rather than skipping them. Set continuesOnNextPage and/or
  continuesPrevious when a fragment continues across the supplied page boundary.
  Include the printed sourceNumber when visible, including on continuations.
  A continuation may have an empty statement and partial labelled options.
- If options are visible, classify as mcq. Use needsReview:true when uncertain
  about the type, order, missing content or a crop. Do not fabricate missing text.
- For each question also return sourceRegions (one or more page regions covering
  the complete original question), visualRegions (statement diagrams or
  tables, excluding options, each with kind "diagram" or "table"), and optionRegions (an object
  keyed A, B, C, D for visible complete options, especially visual options).
  Each region is {"page":1,"box":[top,left,bottom,right]} with coordinates
  normalized to 0-1000 relative to the original page image. Include kind for
  visualRegions. Leave uncertain regions out and flag needsReview.
  Multiple regions may be used for separate columns or pages.
- Preserve table rows and columns using Markdown pipe tables with a divider
  row. Preserve literal LaTeX backslashes with valid JSON escaping. Do not invent
  questions or solve them.`;
}

async function callGemini({ model, images, prompt }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new HttpError(503, "GEMINI_API_KEY is not configured.");

  const parts = [{ text: prompt }];
  for (const image of images) {
    parts.push({ text: `Page ${image.page}:` });
    parts.push({ inline_data: { mime_type: "image/jpeg", data: image.data } });
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
      apiKey,
    )}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.1,
          maxOutputTokens: 8192,
        },
      }),
      // 18 s per attempt so a stalled chain still fits the 60 s function limit.
      signal: AbortSignal.timeout(18_000),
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
    if (response.status === 429) {
      throw new HttpError(
        429,
        "The vision model is rate-limited right now. Wait a moment and retry; no credit was used.",
        "rate_limited",
      );
    }
    // Other 4xx payload errors (e.g. 400) are not capacity problems: fail
    // fast instead of walking the fallback chain. 404 is retryable (above).
    if (response.status >= 400 && response.status < 500) {
      throw new HttpError(
        response.status,
        payload?.error?.message ||
          `Gemini rejected the request (HTTP ${response.status}).`,
      );
    }
    throw new HttpError(
      502,
      payload?.error?.message ||
        raw.trim() ||
        `Gemini request failed (HTTP ${response.status}).`,
    );
  }

  const text = (payload?.candidates?.[0]?.content?.parts || [])
    .map((part) => part?.text)
    .filter(Boolean)
    .join("");
  if (!text) throw new HttpError(502, "Gemini returned an empty response.");
  return text;
}

async function callGroq({ model, images, prompt }) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new HttpError(503, "GROQ_API_KEY is not configured.");

  const content = [{ type: "text", text: prompt }];
  for (const image of images) {
    content.push({ type: "text", text: `Page ${image.page}:` });
    content.push({
      type: "image_url",
      image_url: { url: `data:image/jpeg;base64,${image.data}` },
    });
  }

  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [{ role: "user", content }],
    }),
    // Groq is the last fallback: 15 s keeps a stalled attempt inside the
    // 60-second function budget after the Gemini attempts.
    signal: AbortSignal.timeout(15_000),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 429) {
      throw new HttpError(
        429,
        "The vision model is rate-limited right now. Wait a moment and retry; no credit was used.",
        "rate_limited",
      );
    }
    if (response.status >= 400 && response.status < 500) {
      throw new HttpError(
        response.status,
        payload?.error?.message ||
          `Groq rejected the request (HTTP ${response.status}).`,
      );
    }
    throw new HttpError(
      502,
      payload?.error?.message || `Groq request failed (HTTP ${response.status}).`,
    );
  }

  const text = payload?.choices?.[0]?.message?.content;
  if (!text) throw new HttpError(502, "Groq returned an empty response.");
  return text;
}

// ---------------------------------------------------------------------------
// Output normalisation — the model is untrusted input
// ---------------------------------------------------------------------------

/** Tolerates the trailing commas vision models add before `}` / `]`. */
function parseJsonLoose(candidate) {
  try {
    return JSON.parse(candidate);
  } catch {
    try {
      return JSON.parse(candidate.replace(/,\s*([}\]])/g, "$1"));
    } catch {
      return undefined;
    }
  }
}

function parseModelJson(text) {
  const cleaned = String(text ?? "")
    .replace(/```json/gi, "```")
    .replace(/```/g, "")
    .trim();

  const whole = parseJsonLoose(cleaned);
  if (whole !== undefined) return whole;

  const objectStart = cleaned.indexOf("{");
  const objectEnd = cleaned.lastIndexOf("}");
  if (objectStart !== -1 && objectEnd > objectStart) {
    const parsed = parseJsonLoose(cleaned.slice(objectStart, objectEnd + 1));
    if (parsed !== undefined) return parsed;
  }

  const arrayStart = cleaned.indexOf("[");
  const arrayEnd = cleaned.lastIndexOf("]");
  if (arrayStart !== -1 && arrayEnd > arrayStart) {
    const parsed = parseJsonLoose(cleaned.slice(arrayStart, arrayEnd + 1));
    if (parsed !== undefined) return parsed;
  }

  throw new HttpError(502, "Vision model returned invalid JSON.");
}

function normaliseSubject(value) {
  const text = String(value ?? "").toLowerCase();
  if (text.startsWith("math")) return "Mathematics";
  if (text.startsWith("chem")) return "Chemistry";
  return SUBJECTS.includes(value) ? value : "Physics";
}

function normaliseChapter(value) {
  const chapter = String(value ?? "").trim();
  return chapter || "Uncategorized";
}

function normaliseDifficulty(value) {
  const text = String(value ?? "").trim().toLowerCase();
  if (text === "easy" || text === "hard") return text;
  return "medium";
}

/** Removes a leading `(A)`, `B)`, `3.` or `Option D:` label from option text. */
function stripOptionLabel(value) {
  return String(value ?? "")
    .replace(/^option\s+[A-Da-d1-4]\s*[:.)-]?\s+/i, "")
    .replace(/^\(?([A-Da-d])[).:]\s+/, "")
    .replace(/^([1-4])[).:]\s+/, "")
    .trim();
}

/** `(A)` / `Option A` / `a` / `1` → A..D for MCQ; numeric strings for numerical. */
function normaliseAnswerToken(value, type) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (type === "numerical") {
    return /^-?\d+(?:\.\d+)?$/.test(text) ? text : null;
  }
  const compact = text
    .replace(/^option\s+/i, "")
    .replace(/[().]/g, "")
    .trim()
    .toUpperCase();
  if (/^[A-D]$/.test(compact)) return compact;
  if (/^[1-4]$/.test(compact)) return "ABCD"[Number(compact) - 1];
  return null;
}

/** Standalone answer-key tables keyed by printed number: {"1":"D"}. */
function normaliseAnswerKeyMap(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result = {};
  for (const [key, value] of Object.entries(raw)) {
    const label = String(key ?? "").trim();
    if (!/^\d{1,3}$/.test(label)) continue;
    const answer = String(value ?? "").trim();
    if (!answer) continue;
    result[String(Number(label))] = answer;
  }
  return result;
}

export function normaliseQuestions(raw, offset = 0) {
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.questions)
      ? raw.questions
      : [];

  const questions = [];
  for (const item of list) {
    const statementLatex =
      typeof item?.statementLatex === "string" ? item.statementLatex.trim() : "";
    if (!statementLatex && item?.continuesPrevious !== true) continue;

    const hasOptions = Array.isArray(item?.options) &&
      item.options.some((option) => String(option ?? "").trim());
    const type = item?.type === "numerical" && !hasOptions ? "numerical" : "mcq";
    const options =
      type === "mcq"
        ? Array.from({ length: 4 }, (_, index) =>
            stripOptionLabel(item?.options?.[index]),
          )
        : [];

    const diagramPage = Number(item?.diagramPage);
    const sourceNumber = Number(item?.sourceNumber);
    const solution = typeof item?.solution === "string" ? item.solution.trim() : "";
    questions.push({
      sourceRegions: item.sourceRegions,
      visualRegions: item.visualRegions,
      optionRegions: item.optionRegions,
      continuesPrevious: item.continuesPrevious === true,
      continuesOnNextPage: item.continuesOnNextPage === true,
      needsReview: item.needsReview === true ||
        (item.type === "numerical" && hasOptions),
      qNum: offset + questions.length + 1,
      subject: normaliseSubject(item?.subject),
      type,
      chapter: normaliseChapter(item?.chapter),
      difficulty: normaliseDifficulty(item?.difficulty),
      sourceNumber:
        Number.isFinite(sourceNumber) && sourceNumber > 0
          ? Math.round(sourceNumber)
          : null,
      statementLatex,
      options,
      hasDiagram: Boolean(item?.hasDiagram),
      diagramPage:
        Number.isFinite(diagramPage) && diagramPage > 0 ? Math.round(diagramPage) : null,
      // Only an explicitly printed answer is kept; blank stays null.
      correctOption: normaliseAnswerToken(item?.correctOption, type),
      solution,
    });
  }

  return questions;
}

// ---------------------------------------------------------------------------
// Auth + quota
// ---------------------------------------------------------------------------

async function authenticate(req) {
  const header = req.headers?.authorization || req.headers?.Authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) throw new HttpError(401, "Sign in to extract questions.");

  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new HttpError(
      503,
      "Server is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.",
    );
  }

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) {
    throw new HttpError(401, "Your session has expired. Sign in again.");
  }

  return { admin, userId: data.user.id };
}

export function readImages(body) {
  const images = body?.images;
  if (!Array.isArray(images) || images.length === 0) {
    throw new HttpError(400, "No page images were supplied.");
  }
  if (images.length > MAX_PAGES) {
    throw new HttpError(
      413,
      `Select at most ${MAX_PAGES} pages per extraction and scan longer papers in ranges.`,
    );
  }

  let totalLength = 0;
  const normalised = images.map((image, index) => {
    const page = Number(image?.page);
    const data = String(image?.data ?? "").replace(/^data:image\/jpe?g;base64,/, "");
    if (!data) throw new HttpError(400, `Page image ${index + 1} is empty.`);

    totalLength += data.length;
    if (totalLength > MAX_TOTAL_BASE64) {
      throw new HttpError(
        413,
        "These page images are too large to upload together. Scan fewer pages at a time.",
      );
    }

    let bytes;
    try {
      bytes = Buffer.from(data, "base64");
    } catch {
      throw new HttpError(400, `Page image ${index + 1} is not valid base64.`);
    }
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
      throw new HttpError(415, "Page images must be JPEG.");
    }

    return {
      page: Number.isFinite(page) && page > 0 ? Math.round(page) : index + 1,
      data,
    };
  });

  return normalised;
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

export default async function handler(req, res) {
  try {
    res.setHeader("Cache-Control", "no-store");

    if (req.method === "OPTIONS") {
      res.setHeader("Allow", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      return res.status(204).end();
    }

    if (req.method !== "POST") {
      res.setHeader("Allow", "POST, OPTIONS");
      return res.status(405).json({ error: "Method not allowed. Use POST." });
    }

    if (process.env.PDF_EXTRACTION_ENABLED !== "true") {
      throw new HttpError(503, "PDF extraction is temporarily unavailable. Please try again later.");
    }

    const { admin, userId } = await authenticate(req);
    const body = await readJsonBody(req, 8 * 1024 * 1024, HttpError);
    // The final flag must agree with the server-validated batch position.
    const isFinalBatch = body?.isFinalBatch !== false;
    const hasPriorQuestions = body?.hasPriorQuestions === true;

    const images = readImages(body);
    const jobId = body?.jobId;
    const batchIndex = body?.batchIndex;
    const totalBatches = body?.totalBatches;
    if (typeof jobId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId) ||
        !Number.isInteger(batchIndex) || !Number.isInteger(totalBatches) || images.length > 2 ||
        isFinalBatch !== (batchIndex === totalBatches - 1)) {
      throw new HttpError(400, "Invalid extraction job. Start the import again.");
    }
    const { data: claim, error: claimError } = await admin.rpc("claim_pdf_import_batch", {
      p_user_id: userId, p_job_id: jobId, p_batch: batchIndex,
      p_total: totalBatches, p_pages: images.length,
    });
    if (claimError || !claim || typeof claim.status !== "string") {
      console.error("parse-pdf: reservation unavailable", claimError?.message);
      throw new HttpError(503, "PDF extraction is temporarily unavailable. Please try again later.");
    }
    if (claim.status === "quota") return res.status(402).json({ error: "Your PDF extraction allowance is used up.", code: "pdf_limit", quota: { used: claim.used, limit: claim.limit, tier: claim.tier } });
    if (claim.status === "rate_limited") throw new HttpError(429, "The daily PDF extraction limit has been reached. Please try again later.");
    if (claim.status !== "ok") throw new HttpError(409, "This extraction job has expired or its batch was already processed. Start again.");
    const provider = activeProvider();
    const geminiModels = geminiModelChain();
    const groqModel =
      process.env.GROQ_VISION_MODEL || DEFAULT_GROQ_VISION_MODEL;

    // Groq's vision preview is most reliable with one image per call; Gemini
    // handles a few pages per request and saves round trips.
    const batchSize = provider === "gemini" ? 3 : 1;
    const questions = [];
    const answerKey = {};
    const modelsUsed = [];
    let batches = 0;

    for (let start = 0; start < images.length; start += batchSize) {
      const batch = images.slice(start, start + batchSize);
      const prompt = buildPrompt({
        pages: batch.map((image) => image.page),
        startNumber: questions.length + 1,
      });

      // Gemini chain → Groq fallback. The reservation was already consumed.
      const result = await extractBatch({
        images: batch,
        prompt,
        provider,
        geminiModels,
        groqModel,
      });

      modelsUsed.push(result.model);
      questions.push(...normaliseQuestions(result.parsed, questions.length));
      // Standalone answer-key pages carry no statements; merge their map.
      Object.assign(answerKey, normaliseAnswerKeyMap(result.parsed?.answerKey));
      batches += 1;
    }

    // A blank tail page must not discard the earlier batches. It is only a
    // failure when this request found neither questions nor an answer key.
    const hasAnswerKey = Object.keys(answerKey).length > 0;
    if (questions.length === 0 && !hasPriorQuestions && !hasAnswerKey) {
      throw new HttpError(
        422,
        "No numbered questions were detected. Try a clearer scan or a different page range.",
      );
    }

    const quotaUsed = claim.used;

    return res.status(200).json({
      questions,
      answerKey,
      meta: {
        pages: images.map((image) => image.page),
        provider,
        model: modelsUsed[modelsUsed.length - 1] ?? null,
        modelsUsed: [...new Set(modelsUsed)],
        batches,
        extractedCount: questions.length,
        isFinalBatch,
        hasPriorQuestions,
      },
      quota: {
        used: quotaUsed,
        limit: claim.limit,
        tier: claim.tier,
      },
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({
        error: error.message,
        ...(error.code ? { code: error.code } : {}),
      });
    }
    if (error?.name === "AbortError" || error?.name === "TimeoutError") {
      return res.status(502).json({
        error: "The vision model timed out. Try fewer pages or retry.",
        code: "upstream_timeout",
      });
    }
    console.error("parse-pdf failed:", error);
    return res
      .status(500)
      .json({ error: "Unexpected error while extracting questions." });
  }
}
