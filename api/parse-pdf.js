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
 *   GROQ_API_KEY   / GROQ_VISION_MODEL
 */
import { createClient } from "@supabase/supabase-js";

// maxDuration is configured for every /api/*.js handler in vercel.json. The
// body parser limit stays here because page images arrive as JSON payloads.
export const config = {
  api: { bodyParser: { sizeLimit: "8mb" } },
};

const MAX_PAGES = 30;
const MAX_TOTAL_BASE64 = 4_000_000; // ~3 MB of JPEG — keep under serverless body limits
const SUBJECTS = ["Physics", "Chemistry", "Mathematics"];

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
  }
}

/** One PDF costs one parse; only the final request of the paper bumps it. */
async function incrementParseQuota(admin, userId, used) {
  const nextUsed = used + 1;
  const { error } = await admin
    .from("profiles")
    .update({ pdf_parses_used: nextUsed })
    .eq("id", userId);
  if (error) {
    console.error("parse-pdf: quota increment failed:", error.message);
    return used;
  }
  return nextUsed;
}

async function readJsonBody(req) {
  if (req.body !== undefined && req.body !== null && req.body !== "") {
    if (typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
      return req.body;
    }

    const raw = Buffer.isBuffer(req.body)
      ? req.body.toString("utf8")
      : String(req.body);

    try {
      return JSON.parse(raw || "{}");
    } catch {
      throw new HttpError(400, "Request body must be valid JSON.");
    }
  }

  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};

  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.");
  }
}

function activeProvider() {
  const provider = (process.env.VISION_PROVIDER || "gemini").toLowerCase();
  return provider === "groq" ? "groq" : "gemini";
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
- options must contain exactly 4 strings for MCQs, with LaTeX wrapped in $...$ where needed.
- hasDiagram is true only when the question references a figure, circuit, graph or image. diagramPage is the page number containing it.
- sourceNumber is the printed question number on the page when visible (e.g. 1, 21, 30); otherwise null. Never invent it.
- correctOption is the explicitly printed answer beside the question only (e.g. "Correct Option: D", "Ans. (2)", "Answer: 42"). Use null when no answer is printed. NEVER solve, infer or guess a question.
- solution is the full worked "Solution:" / "Sol." block printed beneath the question, converted to clean $...$ LaTeX. Use "" when no solution is printed. NEVER invent a solution.
- answerKey holds standalone answer-key tables/lists on the page: map each printed question number as a string to its printed answer token, e.g. {"1":"D","2":"B","21":"42"}. Use {} when the page has no answer-key table, and do not duplicate a question's inline correctOption here.
- Do not invent questions, and skip anything cut off at a page edge.`;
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
      signal: AbortSignal.timeout(45_000),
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
    // Surface Google's own message verbatim so model/config errors are obvious.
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
    // Two Groq calls run sequentially for one two-page request, so keep each
    // call short enough to stay inside the 60-second function budget.
    signal: AbortSignal.timeout(25_000),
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

function normaliseQuestions(raw, offset) {
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.questions)
      ? raw.questions
      : [];

  const questions = [];
  for (const item of list) {
    const statementLatex =
      typeof item?.statementLatex === "string" ? item.statementLatex.trim() : "";
    if (!statementLatex) continue;

    const type = item?.type === "numerical" ? "numerical" : "mcq";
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

function readImages(body) {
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

  if (totalLength > MAX_TOTAL_BASE64) {
    throw new HttpError(
      413,
      "These page images are too large to upload together. Scan fewer pages at a time.",
    );
  }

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

    const { admin, userId } = await authenticate(req);
    const body = await readJsonBody(req);
    // Missing flag means a single/legacy caller, which may increment. Newer
    // clients send isFinalBatch: false for every non-final batch.
    const isFinalBatch = body?.isFinalBatch !== false;
    const hasPriorQuestions = body?.hasPriorQuestions === true;

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("plan_tier, pdf_parses_used, pdf_parse_limit")
      .eq("id", userId)
      .maybeSingle();

    if (profileError) throw new HttpError(500, "Could not read your quota.");
    if (!profile) throw new HttpError(403, "No profile exists for this account.");

    const isPro = profile.plan_tier === "pro";
    // Every batch of a multi-request paper re-checks the quota.
    if (!isPro && profile.pdf_parses_used >= profile.pdf_parse_limit) {
      return res.status(402).json({
        error: "Your free PDF extraction limit is used up. Upgrade to Pro for unlimited imports.",
        code: "pdf_limit",
        quota: {
          used: profile.pdf_parses_used,
          limit: profile.pdf_parse_limit,
          tier: profile.plan_tier,
        },
      });
    }

    const images = readImages(body);
    const provider = activeProvider();
    const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    const model =
      provider === "gemini"
        ? GEMINI_MODEL
        : process.env.GROQ_VISION_MODEL || "llama-3.2-11b-vision-preview";

    // Groq's vision preview is most reliable with one image per call; Gemini
    // handles a few pages per request and saves round trips.
    const batchSize = provider === "gemini" ? 3 : 1;
    const questions = [];
    const answerKey = {};
    let batches = 0;

    for (let start = 0; start < images.length; start += batchSize) {
      const batch = images.slice(start, start + batchSize);
      const prompt = buildPrompt({
        pages: batch.map((image) => image.page),
        startNumber: questions.length + 1,
      });

      const text =
        provider === "gemini"
          ? await callGemini({ model, images: batch, prompt })
          : await callGroq({ model, images: batch, prompt });

      const parsed = parseModelJson(text);
      questions.push(...normaliseQuestions(parsed, questions.length));
      // Standalone answer-key pages carry no statements; merge their map.
      Object.assign(answerKey, normaliseAnswerKeyMap(parsed?.answerKey));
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

    // Stateless atomic quota: never increment a non-final batch, and only
    // increment after the extraction above succeeded.
    let quotaUsed = profile.pdf_parses_used;
    if (isFinalBatch) {
      quotaUsed = await incrementParseQuota(
        admin,
        userId,
        profile.pdf_parses_used,
      );
    }

    return res.status(200).json({
      questions,
      answerKey,
      meta: {
        pages: images.map((image) => image.page),
        provider,
        model,
        batches,
        extractedCount: questions.length,
        isFinalBatch,
        hasPriorQuestions,
      },
      quota: {
        used: quotaUsed,
        limit: profile.pdf_parse_limit,
        tier: profile.plan_tier,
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
