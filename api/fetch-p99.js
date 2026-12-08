/**
 * POST /api/fetch-p99
 *
 * Looks up the marks that corresponded to the 99th percentile for one exact
 * JEE Main shift, using Gemini Google Search grounding. Results are cached in
 * Supabase and served from there on later requests.
 *
 * Request  { shiftKey, paperTitle, maxScore?, forceRefresh? }
 * Response { p99Score, p95Score, p90Score, sourceTitle, sourceUrl,
 *            isEstimated, cached }
 */
import { createClient } from "@supabase/supabase-js";

export const config = {
  api: { bodyParser: { sizeLimit: "1mb" } },
};

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const TRUSTED_SOURCE = /(?:shiksha|vedantu|collegedunia)\.com/i;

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

function getSupabaseAdmin() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;

  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function integerOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : null;
}

function estimateResponse(maxScore) {
  return {
    p99Score: Math.round((maxScore || 300) * 0.63),
    p95Score: null,
    p90Score: null,
    sourceTitle: "Default Estimate",
    sourceUrl: null,
    isEstimated: true,
    cached: false,
  };
}

/**
 * Mirrors `clampP99` in `src/lib/benchmarks.ts`: a 300-mark mock keeps the
 * literal [100, 280] band, every other paper scales it proportionally.
 */
function clampP99(score, maxScore) {
  if (!Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0) {
    return null;
  }

  const rounded = Math.round(score);
  const low =
    maxScore === 300 ? 100 : Math.max(1, Math.round(maxScore * 0.33));
  const high =
    maxScore === 300
      ? 280
      : Math.min(maxScore, Math.round(maxScore * 0.94));

  return rounded < low || rounded > high ? null : rounded;
}

function lowerPercentile(value, p99Score) {
  const score = integerOrNull(value);
  return score !== null && score <= p99Score ? score : null;
}

/**
 * A cached row outside the requested paper's band is not trusted: re-clamp it,
 * and fall back to the estimate when the stored score is unusable.
 */
function cachedResponse(row, maxScore) {
  const p99Score = clampP99(integerOrNull(row.p99_score) ?? Number.NaN, maxScore);
  if (p99Score === null) return estimateResponse(maxScore);

  return {
    p99Score,
    p95Score: lowerPercentile(row.p95_score, p99Score),
    p90Score: lowerPercentile(row.p90_score, p99Score),
    sourceTitle: row.source_title ?? null,
    sourceUrl: row.source_url ?? null,
    isEstimated: Boolean(row.is_estimated),
    cached: true,
  };
}

/**
 * Only actual JEE Main shifts should spend a grounded search. Generic coaching
 * mocks usually still say "JEE Main" and may have a year, but they lack both a
 * calendar date and a shift number.
 */
function isOfficialJeeShift(paperTitle) {
  const monthPattern =
    "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|" +
    "jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|" +
    "nov(?:ember)?|dec(?:ember)?";

  const datePattern = new RegExp(
    `\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${monthPattern})\\b|` +
      `\\b(?:${monthPattern})\\s+\\d{1,2}(?:st|nd|rd|th)?\\b|` +
      `\\b\\d{1,2}[/-]\\d{1,2}\\b`,
    "i",
  );

  return (
    /\bjee\s*main\b/i.test(paperTitle) &&
    /\b20\d{2}\b/.test(paperTitle) &&
    datePattern.test(paperTitle) &&
    /\bshift\s*[- ]?[12]\b/i.test(paperTitle)
  );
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

function sourceUrlFromGrounding(payload) {
  const chunks =
    payload?.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const urls = chunks
    .map((chunk) => chunk?.web?.uri)
    .filter(
      (uri) => typeof uri === "string" && /^https?:\/\//i.test(uri),
    );

  return urls.find((uri) => TRUSTED_SOURCE.test(uri)) ?? urls[0] ?? null;
}

async function searchWithGemini({ paperTitle, maxScore }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new HttpError(503, "GEMINI_API_KEY is not configured.");

  const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const prompt = `Search shiksha.com, vedantu.com, collegedunia.com and other reputable JEE Main marks-vs-percentile analyses for the exact shift in "${paperTitle}".
Find the marks that corresponded to 99 percentile (and 95 / 90 percentile if those are reported) for that exact shift.
Return ONLY one raw JSON object, with no markdown fences and no prose:
{"found":true,"p99":175,"p95":125,"p90":100,"sourceName":"Shiksha","note":"Reported 175+ marks for 99 percentile"}
If no reliable data exists for this exact shift, return exactly {"found":false}. Do not guess.`;

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model,
    )}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        // Do not combine responseMimeType with google_search; Gemini rejects
        // that tool/response combination. Parse the raw JSON manually instead.
        tools: [{ google_search: {} }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 1024,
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

  const result = extractJsonObject(text);
  if (!result || result.found !== true) return null;

  const p99 = integerOrNull(result.p99);
  const upperBound = Math.min(280, Math.max(100, maxScore || 300));
  if (p99 === null || p99 < 100 || p99 > upperBound) return null;

  let p95 = integerOrNull(result.p95);
  let p90 = integerOrNull(result.p90);
  if (p95 !== null && (p95 < 0 || p95 > p99)) p95 = null;
  if (p90 !== null && (p90 < 0 || p90 > (p95 ?? p99))) p90 = null;

  return {
    p99,
    p95,
    p90,
    sourceTitle:
      typeof result.sourceName === "string" && result.sourceName.trim()
        ? result.sourceName.trim()
        : "Gemini Search",
    sourceUrl: sourceUrlFromGrounding(payload),
  };
}

export default async function handler(req, res) {
  try {
    res.setHeader("Cache-Control", "no-store");

    if (req.method === "OPTIONS") {
      res.setHeader("Allow", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      return res.status(204).end();
    }

    if (req.method !== "POST") {
      res.setHeader("Allow", "POST, OPTIONS");
      return res.status(405).json({ error: "Method not allowed. Use POST." });
    }

    const body = await readJsonBody(req);
    const shiftKey =
      typeof body?.shiftKey === "string" ? body.shiftKey.trim() : "";
    const paperTitle =
      typeof body?.paperTitle === "string" ? body.paperTitle.trim() : "";
    const parsedMaxScore = Number(body?.maxScore);
    const maxScore =
      Number.isFinite(parsedMaxScore) && parsedMaxScore > 0
        ? Math.round(parsedMaxScore)
        : 300;
    const forceRefresh = body?.forceRefresh === true;

    if (!shiftKey || shiftKey.length > 200 || !paperTitle) {
      throw new HttpError(400, "shiftKey and paperTitle are required.");
    }

    const admin = getSupabaseAdmin();

    if (admin && !forceRefresh) {
      try {
        const { data, error } = await admin
          .from("shift_benchmarks")
          .select(
            "shift_key, paper_title, p99_score, p95_score, p90_score, source_title, source_url, is_estimated, updated_at",
          )
          .eq("shift_key", shiftKey)
          .maybeSingle();

        if (error) throw error;
        if (data) return res.status(200).json(cachedResponse(data, maxScore));
      } catch (error) {
        // A cache read failure must not block the live lookup.
        console.error("fetch-p99: cache read failed:", error);
      }
    }

    if (!isOfficialJeeShift(paperTitle)) {
      return res.status(200).json(estimateResponse(maxScore));
    }

    let result = null;
    try {
      result = await searchWithGemini({ paperTitle, maxScore });
    } catch (error) {
      console.error("fetch-p99: grounded lookup failed:", error);
    }

    if (!result) return res.status(200).json(estimateResponse(maxScore));

    if (admin) {
      try {
        const { error } = await admin.from("shift_benchmarks").upsert(
          {
            shift_key: shiftKey,
            paper_title: paperTitle,
            p99_score: result.p99,
            p95_score: result.p95,
            p90_score: result.p90,
            source_title: result.sourceTitle,
            source_url: result.sourceUrl,
            is_estimated: false,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "shift_key" },
        );
        if (error) throw error;
      } catch (error) {
        // Supabase may not be configured; the live result is still useful.
        console.error("fetch-p99: cache upsert failed:", error);
      }
    }

    return res.status(200).json({
      p99Score: result.p99,
      p95Score: result.p95,
      p90Score: result.p90,
      sourceTitle: result.sourceTitle,
      sourceUrl: result.sourceUrl,
      isEstimated: false,
      cached: false,
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error("fetch-p99 failed:", error);
    return res
      .status(500)
      .json({ error: "Unexpected error while fetching the 99%ile cutoff." });
  }
}
