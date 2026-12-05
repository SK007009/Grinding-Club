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

const MAX_PAGES = 12;
const MAX_TOTAL_BASE64 = 4_000_000; // ~3 MB of JPEG — keep under serverless body limits
const SUBJECTS = ["Physics", "Chemistry", "Mathematics"];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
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

Extract EVERY numbered question visible in these images, starting at question ${startNumber} if the number is unreadable.

Return ONLY JSON of this exact shape:
{"questions":[{"qNum":1,"subject":"Physics","type":"mcq","chapter":"Kinematics","difficulty":"medium","statementLatex":"The value of $x$ is","options":["$1$","$2$","$3$","$4$"],"hasDiagram":false,"diagramPage":null,"correctOption":null}]}

Rules:
- subject is exactly "Physics", "Chemistry" or "Mathematics".
- chapter is the standard NCERT / JEE Main chapter name for the question (e.g. "Kinematics", "Thermodynamics", "Coordinate Geometry").
- difficulty is exactly "easy", "medium" or "hard".
- type is "mcq" for four-option questions and "numerical" for integer/decimal answer questions.
- For numerical questions, "options" must be [].
- statementLatex holds the complete question text; wrap every mathematical expression in $...$ (inline) or $$...$$ (block). Escape backslashes for JSON.
- options must contain exactly 4 strings for MCQs, with LaTeX wrapped in $...$ where needed.
- hasDiagram is true only when the question references a figure, circuit, graph or image. diagramPage is the page number containing it.
- correctOption must always be null. Never include answers or solutions.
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

function parseModelJson(text) {
  const cleaned = String(text ?? "")
    .replace(/```json/gi, "```")
    .replace(/```/g, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    // Fall through to extracting the outermost object/array.
  }

  const objectStart = cleaned.indexOf("{");
  const objectEnd = cleaned.lastIndexOf("}");
  if (objectStart !== -1 && objectEnd > objectStart) {
    try {
      return JSON.parse(cleaned.slice(objectStart, objectEnd + 1));
    } catch {
      // ignore
    }
  }

  const arrayStart = cleaned.indexOf("[");
  const arrayEnd = cleaned.lastIndexOf("]");
  if (arrayStart !== -1 && arrayEnd > arrayStart) {
    try {
      return JSON.parse(cleaned.slice(arrayStart, arrayEnd + 1));
    } catch {
      // ignore
    }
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
            String(item?.options?.[index] ?? "").trim(),
          )
        : [];

    const diagramPage = Number(item?.diagramPage);
    questions.push({
      qNum: offset + questions.length + 1,
      subject: normaliseSubject(item?.subject),
      type,
      chapter: normaliseChapter(item?.chapter),
      difficulty: normaliseDifficulty(item?.difficulty),
      statementLatex,
      options,
      hasDiagram: Boolean(item?.hasDiagram),
      diagramPage:
        Number.isFinite(diagramPage) && diagramPage > 0 ? Math.round(diagramPage) : null,
      // The answer key always comes from the user, never the model.
      correctOption: null,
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
    // Missing flag means first batch for older clients. Newer clients send
    // isFirstBatch: false for every batch after the first.
    const isFirstBatch = body?.isFirstBatch !== false;

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("plan_tier, pdf_parses_used, pdf_parse_limit")
      .eq("id", userId)
      .maybeSingle();

    if (profileError) throw new HttpError(500, "Could not read your quota.");
    if (!profile) throw new HttpError(403, "No profile exists for this account.");

    const isPro = profile.plan_tier === "pro";
    if (
      isFirstBatch &&
      !isPro &&
      profile.pdf_parses_used >= profile.pdf_parse_limit
    ) {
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

      questions.push(...normaliseQuestions(parseModelJson(text), questions.length));
      batches += 1;
    }

    if (questions.length === 0) {
      throw new HttpError(
        422,
        "No numbered questions were detected. Try a clearer scan or a different page range.",
      );
    }

    // One PDF costs one parse: only the first batch increments the counter.
    // Later batches for the same PDF skip both the limit check and increment.
    let quotaUsed = profile.pdf_parses_used;
    if (isFirstBatch) {
      const nextUsed = profile.pdf_parses_used + 1;
      const { error: bumpError } = await admin
        .from("profiles")
        .update({ pdf_parses_used: nextUsed })
        .eq("id", userId);
      if (bumpError) {
        console.error("parse-pdf: quota increment failed:", bumpError.message);
      } else {
        quotaUsed = nextUsed;
      }
    }

    return res.status(200).json({
      questions,
      meta: {
        pages: images.map((image) => image.page),
        provider,
        model,
        batches,
        extractedCount: questions.length,
        isFirstBatch,
      },
      quota: {
        used: quotaUsed,
        limit: profile.pdf_parse_limit,
        tier: profile.plan_tier,
      },
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error("parse-pdf failed:", error);
    return res
      .status(500)
      .json({ error: "Unexpected error while extracting questions." });
  }
}
