/**
 * Live shift 99%ile benchmark cache.
 *
 * The server owns the durable Supabase cache. This module keeps a fast local
 * copy (`p99_benchmarks_v1`) so repeat dashboard visits plot immediately
 * without another Gemini request.
 */
export const P99_CACHE_KEY = "p99_benchmarks_v1";

export interface ShiftBenchmark {
  shiftKey: string;
  p99Score: number;
  p95Score: number | null;
  p90Score: number | null;
  sourceTitle: string | null;
  sourceUrl: string | null;
  isEstimated: boolean;
  cached: boolean;
}

export interface FetchP99Input {
  shiftKey: string;
  paperTitle: string;
  maxScore: number;
  forceRefresh?: boolean;
}

interface FetchP99Response {
  p99Score?: number;
  p95Score?: number | null;
  p90Score?: number | null;
  sourceTitle?: string | null;
  sourceUrl?: string | null;
  isEstimated?: boolean;
  cached?: boolean;
  error?: string;
}

const MONTHS: Record<string, string> = {
  jan: "01",
  january: "01",
  feb: "02",
  february: "02",
  mar: "03",
  march: "03",
  apr: "04",
  april: "04",
  may: "05",
  jun: "06",
  june: "06",
  jul: "07",
  july: "07",
  aug: "08",
  august: "08",
  sep: "09",
  sept: "09",
  september: "09",
  oct: "10",
  october: "10",
  nov: "11",
  november: "11",
  dec: "12",
  december: "12",
};

const MONTH_PATTERN =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|" +
  "jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|" +
  "nov(?:ember)?|dec(?:ember)?";

function pad2(value: string | number): string {
  return String(value).padStart(2, "0");
}

function monthNumber(value: string | undefined): string | null {
  if (!value) return null;
  return MONTHS[value.toLowerCase()] ?? null;
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 120) || "jee-main-shift"
  );
}

/**
 * Produces the stable cache key, e.g.
 * "JEE Main 2026 - 2nd April Shift 1 (Actual Paper)"
 * → "jee-main-2026-04-02-shift-1".
 */
export function normalizeShiftKey(paperTitle: string): string {
  const text = paperTitle.toLowerCase();
  const year = text.match(/\b(20\d{2})\b/)?.[1];
  const dayMonth = text.match(
    new RegExp(
      `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_PATTERN})\\b`,
      "i",
    ),
  );
  const monthDay = text.match(
    new RegExp(
      `\\b(${MONTH_PATTERN})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`,
      "i",
    ),
  );

  const day = dayMonth?.[1] ?? monthDay?.[2];
  const month = monthNumber(dayMonth?.[2] ?? monthDay?.[1]);
  const shift =
    text.match(/\bshift\s*[- ]?([12])\b/)?.[1] ??
    text.match(/\b([12])(?:st|nd|rd|th)?\s*shift\b/)?.[1];

  if (year && day && month && shift) {
    return `jee-main-${year}-${month}-${pad2(day)}-shift-${shift}`;
  }

  return slugify(paperTitle);
}

function integerOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : null;
}

function isStoredBenchmark(value: unknown): value is Partial<ShiftBenchmark> {
  const row = value as Partial<ShiftBenchmark> | null;
  return Boolean(
    row &&
      typeof row.p99Score === "number" &&
      Number.isFinite(row.p99Score),
  );
}

function readCache(): Record<string, ShiftBenchmark> {
  if (typeof localStorage === "undefined") return {};

  try {
    const raw = localStorage.getItem(P99_CACHE_KEY);
    if (!raw) return {};

    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }

    const cache: Record<string, ShiftBenchmark> = {};
    for (const [key, value] of Object.entries(
      parsed as Record<string, unknown>,
    )) {
      if (!isStoredBenchmark(value)) continue;
      cache[key] = {
        shiftKey: key,
        p99Score: Math.round(value.p99Score as number),
        p95Score: integerOrNull(value.p95Score),
        p90Score: integerOrNull(value.p90Score),
        sourceTitle:
          typeof value.sourceTitle === "string" ? value.sourceTitle : null,
        sourceUrl: typeof value.sourceUrl === "string" ? value.sourceUrl : null,
        isEstimated: Boolean(value.isEstimated),
        cached: true,
      };
    }

    return cache;
  } catch {
    return {};
  }
}

export function getCachedBenchmark(
  shiftKey: string,
): ShiftBenchmark | null {
  return readCache()[shiftKey] ?? null;
}

export function saveCachedBenchmark(benchmark: ShiftBenchmark): void {
  if (typeof localStorage === "undefined") return;

  const cache = readCache();
  cache[benchmark.shiftKey] = { ...benchmark, cached: true };

  try {
    localStorage.setItem(P99_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Private mode / quota: the in-memory chart still has the values.
  }
}

const inFlight = new Map<string, Promise<ShiftBenchmark>>();

export function fetchShiftBenchmark({
  shiftKey,
  paperTitle,
  maxScore,
  forceRefresh = false,
}: FetchP99Input): Promise<ShiftBenchmark> {
  const requestKey = `${shiftKey}:${forceRefresh ? "refresh" : "read"}`;
  const existing = inFlight.get(requestKey);
  if (existing) return existing;

  const promise = (async () => {
    const response = await fetch("/api/fetch-p99", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shiftKey, paperTitle, maxScore, forceRefresh }),
    });

    const payload = (await response
      .json()
      .catch(() => ({}))) as FetchP99Response;

    if (!response.ok) {
      throw new Error(
        payload.error ?? `99%ile lookup failed (HTTP ${response.status}).`,
      );
    }

    const p99Score = integerOrNull(payload.p99Score);
    if (p99Score === null || p99Score <= 0) {
      throw new Error("The benchmark response did not include a valid score.");
    }

    const benchmark: ShiftBenchmark = {
      shiftKey,
      p99Score,
      p95Score: integerOrNull(payload.p95Score),
      p90Score: integerOrNull(payload.p90Score),
      sourceTitle:
        typeof payload.sourceTitle === "string" && payload.sourceTitle.trim()
          ? payload.sourceTitle.trim()
          : null,
      sourceUrl:
        typeof payload.sourceUrl === "string" && payload.sourceUrl.trim()
          ? payload.sourceUrl.trim()
          : null,
      isEstimated: Boolean(payload.isEstimated),
      cached: Boolean(payload.cached),
    };

    saveCachedBenchmark(benchmark);
    return benchmark;
  })();

  inFlight.set(requestKey, promise);
  promise.then(
    () => {
      if (inFlight.get(requestKey) === promise) inFlight.delete(requestKey);
    },
    () => {
      if (inFlight.get(requestKey) === promise) inFlight.delete(requestKey);
    },
  );

  return promise;
}
