import {
  BANDS_2022_06, MATRIX_2022_06, BANDS_2022_07, MATRIX_2022_07,
  BANDS_2023_01, MATRIX_2023_01, BANDS_2023_04, MATRIX_2023_04,
} from "./suppliedShiftMatrices";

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

/**
 * Verified JEE Main 2026 percentile bands (Task 2.19). Every 2026 shift below
 * reports the marks at exactly these percentiles, so the chart and the
 * dashboard can resolve a cutoff instantly instead of calling Gemini.
 */
export const OFFICIAL_2026_PERCENTILE_BANDS = [
  99.9, 99.5, 99, 98.5, 98, 97.5, 97, 96.5, 96, 95.5, 95, 94, 93, 92, 91, 90,
] as const;

/** Marks at `OFFICIAL_2026_PERCENTILE_BANDS`, shift by canonical shift key. */
export const OFFICIAL_2026_SHIFT_MATRICES: Record<string, readonly number[]> = {
  "jee-main-2026-01-21-shift-1": [
    224, 189, 158, 143, 132, 125, 119, 113, 108, 104, 100, 93, 87, 82, 78, 74,
  ],
  "jee-main-2026-01-21-shift-2": [
    230, 200, 174, 162, 153, 145, 139, 133, 128, 124, 121, 113, 106, 100, 95, 91,
  ],
  "jee-main-2026-01-22-shift-1": [
    243, 212, 186, 173, 163, 156, 149, 143, 138, 134, 129, 121, 114, 108, 102, 97,
  ],
  "jee-main-2026-01-22-shift-2": [
    219, 184, 154, 140, 130, 122, 116, 110, 105, 101, 97, 89, 83, 78, 74, 70,
  ],
  "jee-main-2026-01-23-shift-1": [
    227, 193, 166, 152, 141, 134, 127, 121, 116, 112, 108, 100, 94, 88, 82, 78,
  ],
  "jee-main-2026-01-23-shift-2": [
    224, 188, 158, 144, 134, 126, 120, 114, 108, 104, 100, 92, 86, 81, 76, 72,
  ],
  "jee-main-2026-01-24-shift-1": [
    232, 200, 174, 160, 149, 141, 134, 128, 123, 119, 115, 107, 101, 96, 91, 87,
  ],
  "jee-main-2026-01-24-shift-2": [
    236, 205, 178, 164, 154, 146, 138, 132, 127, 123, 119, 112, 105, 99, 94, 89,
  ],
  "jee-main-2026-01-28-shift-1": [
    242, 213, 188, 173, 162, 154, 146, 140, 134, 130, 125, 117, 110, 104, 99, 94,
  ],
  "jee-main-2026-01-28-shift-2": [
    237, 207, 180, 165, 155, 148, 140, 134, 129, 124, 119, 112, 105, 100, 95, 91,
  ],
  "jee-main-2026-04-02-shift-1": [
    233, 200, 175, 161, 151, 143, 137, 132, 128, 128, 125, 117, 110, 104, 99, 95,
  ],
  "jee-main-2026-04-02-shift-2": [
    221, 189, 165, 151, 141, 134, 128, 123, 119, 118, 118, 110, 104, 99, 95, 91,
  ],
  "jee-main-2026-04-04-shift-1": [
    230, 199, 175, 164, 153, 146, 140, 135, 130, 131, 130, 121, 114, 108, 103, 98,
  ],
  "jee-main-2026-04-04-shift-2": [
    229, 198, 174, 161, 151, 144, 138, 132, 128, 124, 124, 116, 109, 104, 99, 95,
  ],
  "jee-main-2026-04-05-shift-1": [
    252, 218, 190, 175, 165, 156, 149, 143, 138, 137, 137, 128, 121, 114, 108, 103,
  ],
  "jee-main-2026-04-05-shift-2": [
    231, 200, 175, 161, 151, 143, 137, 132, 128, 128, 125, 117, 110, 104, 99, 95,
  ],
  "jee-main-2026-04-06-shift-1": [
    218, 184, 160, 146, 136, 129, 123, 118, 113, 105, 105, 97, 91, 87, 83, 80,
  ],
  "jee-main-2026-04-06-shift-2": [
    241, 209, 183, 168, 158, 150, 144, 138, 134, 131, 131, 122, 115, 109, 104, 99,
  ],
};

const OFFICIAL_2026_SOURCE_TITLE = "JEE Main 2026 Shift Matrix";

/**
 * JEE Main 2022 June session (24–29 June) percentile bands. The published
 * 2022 table stops at 92%ile and has no 90%ile row, so the curve tapers below
 * 92 linearly to 0, like the 2026 table does below 90.
 */
export const OFFICIAL_2022_PERCENTILE_BANDS = [99.9, 99.5, 98, 95, 92] as const;

/** Marks at `OFFICIAL_2022_PERCENTILE_BANDS`, shift by canonical shift key. */
export const OFFICIAL_2022_SHIFT_MATRICES: Record<string, readonly number[]> = {
  "jee-main-2022-06-24-shift-1": [248, 194, 143, 100, 81],
  "jee-main-2022-06-24-shift-2": [247, 205, 155, 115, 93],
  "jee-main-2022-06-25-shift-1": [255, 210, 160, 121, 100],
  "jee-main-2022-06-25-shift-2": [250, 206, 156, 115, 92],
  "jee-main-2022-06-26-shift-1": [230, 184, 140, 105, 86],
  "jee-main-2022-06-26-shift-2": [265, 218, 167, 122, 96],
  "jee-main-2022-06-27-shift-1": [276, 235, 177, 132, 105],
  "jee-main-2022-06-27-shift-2": [245, 210, 165, 127, 105],
  "jee-main-2022-06-28-shift-1": [246, 201, 150, 111, 90],
  "jee-main-2022-06-28-shift-2": [242, 199, 150, 114, 94],
  "jee-main-2022-06-29-shift-1": [265, 216, 161, 119, 94],
  "jee-main-2022-06-29-shift-2": [255, 205, 158, 117, 93],
};

const OFFICIAL_2022_SOURCE_TITLE = "JEE Main 2022 June Shift Matrix";

/** JEE Main 2021 February session (24–26 February) percentile bands. */
export const OFFICIAL_2021_PERCENTILE_BANDS = [
  99.9, 99.5, 99, 98, 97, 96, 95, 94, 93, 92, 91, 90,
] as const;

/** Marks at `OFFICIAL_2021_PERCENTILE_BANDS`, shift by canonical shift key. */
export const OFFICIAL_2021_SHIFT_MATRICES: Record<string, readonly number[]> = {
  "jee-main-2021-02-24-shift-1": [264, 237, 220, 192, 174, 160, 147, 138, 130, 120, 115, 109],
  "jee-main-2021-02-24-shift-2": [261, 224, 204, 176, 154, 146, 133, 120, 116, 106, 103, 100],
  "jee-main-2021-02-25-shift-1": [249, 208, 184, 158, 142, 130, 117, 110, 102, 95, 89, 84],
  "jee-main-2021-02-25-shift-2": [260, 220, 196, 174, 158, 139, 126, 118, 106, 102, 97, 93],
  "jee-main-2021-02-26-shift-1": [268, 241, 216, 198, 174, 162, 150, 137, 126, 120, 112, 108],
  "jee-main-2021-02-26-shift-2": [245, 203, 175, 150, 134, 126, 112, 104, 98, 91, 86, 83],
};

const OFFICIAL_2021_SOURCE_TITLE = "JEE Main 2021 February Shift Matrix";

/** JEE Main 2025 January session (22–29 January) percentile bands. */
export const OFFICIAL_2025_JAN_PERCENTILE_BANDS = [
  99, 98.5, 98, 97.5, 97, 96.5, 96, 95.5, 95, 94, 93, 92, 91, 90,
] as const;

/** Marks at `OFFICIAL_2025_JAN_PERCENTILE_BANDS`, shift by canonical key. */
export const OFFICIAL_2025_JAN_SHIFT_MATRICES: Record<string, readonly number[]> = {
  "jee-main-2025-01-22-shift-1": [158, 143, 133, 128, 120, 115, 110, 105, 101, 94, 88, 85, 78, 74],
  "jee-main-2025-01-22-shift-2": [186, 173, 163, 155, 149, 143, 138, 134, 129, 122, 115, 108, 102, 98],
  "jee-main-2025-01-23-shift-1": [178, 167, 154, 145, 140, 134, 129, 124, 120, 112, 106, 101, 95, 89],
  "jee-main-2025-01-23-shift-2": [188, 175, 165, 158, 152, 147, 140, 136, 132, 124, 120, 111, 104, 101],
  "jee-main-2025-01-24-shift-1": [183, 168, 158, 150, 144, 137, 131, 126, 121, 111, 104, 97, 91, 85],
  "jee-main-2025-01-24-shift-2": [200, 186, 177, 166, 162, 156, 151, 148, 142, 133, 127, 121, 115, 112],
  "jee-main-2025-01-28-shift-1": [148, 136, 126, 120, 114, 110, 105, 100, 96, 90, 85, 85, 76, 70],
  "jee-main-2025-01-28-shift-2": [170, 158, 149, 142, 136, 131, 127, 121, 118, 111, 105, 104, 99, 90],
  "jee-main-2025-01-29-shift-1": [174, 162, 153, 145, 140, 135, 130, 126, 123, 116, 110, 109, 95, 94],
  "jee-main-2025-01-29-shift-2": [176, 165, 154, 149, 144, 140, 136, 129, 127, 120, 115, 113, 109, 101],
};

const OFFICIAL_2025_JAN_SOURCE_TITLE = "JEE Main 2025 January Shift Matrix";

/** JEE Main 2025 April session percentile bands (includes the 93.1 row). */
export const OFFICIAL_2025_APR_PERCENTILE_BANDS = [
  99, 98.5, 98, 97.5, 97, 96.5, 96, 95.5, 95, 94, 93.1, 93, 92,
] as const;

/** Marks at `OFFICIAL_2025_APR_PERCENTILE_BANDS`, shift by canonical key. */
export const OFFICIAL_2025_APR_SHIFT_MATRICES: Record<string, readonly number[]> = {
  "jee-main-2025-04-02-shift-1": [173, 159, 150, 142, 137, 130, 126, 123, 117, 111, 107, 105, 100],
  "jee-main-2025-04-02-shift-2": [203, 190, 182, 174, 169, 162, 157, 152, 147, 140, 135, 132, 125],
  "jee-main-2025-04-03-shift-1": [174, 162, 152, 145, 141, 135, 133, 128, 127, 120, 116, 115, 111],
  "jee-main-2025-04-03-shift-2": [201, 186, 174, 168, 163, 158, 151, 144, 142, 134, 127, 127, 121],
  "jee-main-2025-04-04-shift-1": [175, 166, 155, 146, 145, 138, 135, 130, 126, 120, 115, 114, 109],
  "jee-main-2025-04-04-shift-2": [177, 163, 156, 151, 141, 138, 134, 129, 125, 118, 113, 112, 107],
  "jee-main-2025-04-07-shift-1": [177, 169, 161, 154, 147, 142, 139, 133, 128, 122, 118, 116, 111],
  "jee-main-2025-04-07-shift-2": [183, 173, 165, 158, 151, 145, 142, 138, 134, 125, 122, 122, 117],
  "jee-main-2025-04-08-shift-2": [185, 172, 162, 159, 150, 147, 140, 135, 133, 125, 119, 118, 113],
};

const OFFICIAL_2025_APR_SOURCE_TITLE = "JEE Main 2025 April Shift Matrix";

/** JEE Main 2024 January session (27 January – 1 February) bands. */
export const OFFICIAL_2024_JAN_PERCENTILE_BANDS = [
  99, 98.5, 98, 97, 96, 95, 93, 90,
] as const;

/**
 * Marks at `OFFICIAL_2024_JAN_PERCENTILE_BANDS`, shift by canonical key.
 * `null` marks a cell the published table leaves blank (1 February Shift 2
 * has no 98.5 row); that band is skipped for that shift.
 */
export const OFFICIAL_2024_JAN_SHIFT_MATRICES: Record<
  string,
  readonly (number | null)[]
> = {
  "jee-main-2024-01-27-shift-1": [236, 224, 212, 198, 183, 174, 156, 139],
  "jee-main-2024-01-27-shift-2": [218, 199, 184, 170, 161, 150, 134, 123],
  "jee-main-2024-01-29-shift-1": [208, 192, 180, 166, 152, 143, 127, 112],
  "jee-main-2024-01-29-shift-2": [212, 200, 189, 176, 163, 153, 136, 117],
  "jee-main-2024-01-30-shift-1": [192, 180, 169, 155, 142, 132, 117, 104],
  "jee-main-2024-01-30-shift-2": [194, 180, 165, 152, 138, 130, 112, 98],
  "jee-main-2024-01-31-shift-1": [171, 159, 148, 134, 122, 114, 101, 91],
  "jee-main-2024-01-31-shift-2": [156, 144, 133, 122, 111, 104, 91, 81],
  "jee-main-2024-02-01-shift-1": [162, 150, 139, 127, 115, 106, 93, 83],
  "jee-main-2024-02-01-shift-2": [174, null, 150, 134, 113, 109, 94, 84],
};

const OFFICIAL_2024_JAN_SOURCE_TITLE = "JEE Main 2024 January Shift Matrix";

/** JEE Main 2024 April session (4–9 April) percentile bands. */
export const OFFICIAL_2024_APR_PERCENTILE_BANDS = [99, 98, 97, 95, 93, 90] as const;

/** Marks at `OFFICIAL_2024_APR_PERCENTILE_BANDS`, shift by canonical key. */
export const OFFICIAL_2024_APR_SHIFT_MATRICES: Record<string, readonly number[]> = {
  "jee-main-2024-04-04-shift-1": [192, 170, 156, 136, 124, 108],
  "jee-main-2024-04-04-shift-2": [200, 179, 165, 146, 132, 115],
  "jee-main-2024-04-05-shift-1": [187, 165, 153, 134, 120, 105],
  "jee-main-2024-04-05-shift-2": [210, 190, 177, 159, 145, 129],
  "jee-main-2024-04-06-shift-1": [215, 194, 181, 163, 149, 132],
  "jee-main-2024-04-06-shift-2": [200, 179, 165, 147, 133, 116],
  "jee-main-2024-04-08-shift-1": [198, 177, 165, 146, 132, 115],
  "jee-main-2024-04-08-shift-2": [208, 183, 165, 142, 124, 107],
  "jee-main-2024-04-09-shift-1": [186, 164, 150, 131, 117, 102],
  "jee-main-2024-04-09-shift-2": [194, 173, 160, 142, 129, 114],
};

const OFFICIAL_2024_APR_SOURCE_TITLE = "JEE Main 2024 April Shift Matrix";

interface OfficialShiftTable {
  sourceTitle: string;
  bands: readonly number[];
  matrices: Record<string, readonly (number | null)[]>;
  isEstimated?: boolean;
}

/** Arithmetic mean at each band, retaining hundredths of a mark. */
function averageShiftMarks(matrices: Record<string, readonly number[]>): number[] {
  const rows = Object.values(matrices);
  return rows[0].map((_, index) =>
    Math.round((rows.reduce((sum, row) => sum + row[index], 0) / rows.length) * 100) / 100,
  );
}

const OFFICIAL_SHIFT_TABLES: readonly OfficialShiftTable[] = [
  {
    sourceTitle: "JEE Main 2026 April 8 Shift 2 marks table",
    bands: [99.9, 99.8, 99.7, 99.6, 99.5, 99.4, 99.3, 99.2, 99.1, 99, 98.5, 98, 97.5, 97, 96.5, 96, 95.5, 95, 94, 93, 92, 91, 90],
    matrices: { "jee-main-2026-04-08-shift-2": [225, 210, 197, 190, 185, 180, 174, 172, 168, 165, 154, 145, 138, 133, 127, 124, 119, 116, 109, 103, 99, 95, 91] },
  },
  {
    sourceTitle: "JEE Main 2022 June previous-shift average",
    bands: BANDS_2022_06,
    matrices: { "jee-main-2022-06-30-shift-1": averageShiftMarks(MATRIX_2022_06) },
    isEstimated: true,
  },
  {
    sourceTitle: "JEE Main 2022 July previous-shift average",
    bands: BANDS_2022_07,
    matrices: { "jee-main-2022-07-30-shift-2": averageShiftMarks(MATRIX_2022_07) },
    isEstimated: true,
  },
  // Keep the previously available 99.9/99.5 June 2022 cutoffs, while using
  // the supplied table for its 99–90 percentile bands.
  {
    sourceTitle: "JEE Main 2022 June Shift Matrix",
    bands: [99.9, 99.5, ...BANDS_2022_06],
    matrices: Object.fromEntries(Object.entries(MATRIX_2022_06).map(([key, row]) => [
      key, [...OFFICIAL_2022_SHIFT_MATRICES[key].slice(0, 2), ...row],
    ])),
  },
  { sourceTitle: "JEE Main 2022 July Shift Matrix", bands: BANDS_2022_07, matrices: MATRIX_2022_07 },
  { sourceTitle: "JEE Main 2023 January Shift Matrix", bands: BANDS_2023_01, matrices: MATRIX_2023_01 },
  { sourceTitle: "JEE Main 2023 April Shift Matrix", bands: BANDS_2023_04, matrices: MATRIX_2023_04 },
  {
    sourceTitle: OFFICIAL_2026_SOURCE_TITLE,
    bands: OFFICIAL_2026_PERCENTILE_BANDS,
    matrices: OFFICIAL_2026_SHIFT_MATRICES,
  },
  {
    sourceTitle: OFFICIAL_2022_SOURCE_TITLE,
    bands: OFFICIAL_2022_PERCENTILE_BANDS,
    matrices: OFFICIAL_2022_SHIFT_MATRICES,
  },
  {
    sourceTitle: OFFICIAL_2021_SOURCE_TITLE,
    bands: OFFICIAL_2021_PERCENTILE_BANDS,
    matrices: OFFICIAL_2021_SHIFT_MATRICES,
  },
  {
    sourceTitle: OFFICIAL_2025_JAN_SOURCE_TITLE,
    bands: OFFICIAL_2025_JAN_PERCENTILE_BANDS,
    matrices: OFFICIAL_2025_JAN_SHIFT_MATRICES,
  },
  {
    sourceTitle: OFFICIAL_2025_APR_SOURCE_TITLE,
    bands: OFFICIAL_2025_APR_PERCENTILE_BANDS,
    matrices: OFFICIAL_2025_APR_SHIFT_MATRICES,
  },
  {
    sourceTitle: OFFICIAL_2024_JAN_SOURCE_TITLE,
    bands: OFFICIAL_2024_JAN_PERCENTILE_BANDS,
    matrices: OFFICIAL_2024_JAN_SHIFT_MATRICES,
  },
  {
    sourceTitle: OFFICIAL_2024_APR_SOURCE_TITLE,
    bands: OFFICIAL_2024_APR_PERCENTILE_BANDS,
    matrices: OFFICIAL_2024_APR_SHIFT_MATRICES,
  },
];

interface OfficialShiftRow {
  key: string;
  row: readonly (number | null)[];
  table: OfficialShiftTable;
}

function findOfficialRow(value: string): OfficialShiftRow | null {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const candidates = [text.toLowerCase(), normalizeShiftKey(text)];
  for (const table of OFFICIAL_SHIFT_TABLES) {
    for (const key of candidates) {
      const row = table.matrices[key];
      if (row) return { key, row, table };
    }
  }
  return null;
}

/**
 * The matrix is a 300-mark full-mock table; custom papers keep their own
 * proportional estimate. Exposed so the dashboard can render the band table.
 */
export function getOfficialShiftBands(
  shiftKeyOrTitle: string,
  maxScore = 300,
): Array<{ percentile: number; marks: number }> | null {
  if (maxScore !== 300) return null;
  const found = findOfficialRow(shiftKeyOrTitle);
  if (!found) return null;
  const bands: Array<{ percentile: number; marks: number }> = [];
  found.table.bands.forEach((percentile, index) => {
    const marks = found.row[index];
    if (typeof marks === "number") bands.push({ percentile, marks });
  });
  return bands.length > 0 ? bands : null;
}

/** Marks for one percentile, interpolated between table rows. */
function marksForPercentile(
  bands: Array<{ percentile: number; marks: number }>,
  percentile: number,
): number {
  for (const band of bands) {
    if (band.percentile === percentile) return band.marks;
  }

  const top = bands[0];
  const last = bands[bands.length - 1];

  if (percentile >= top.percentile) return top.marks;
  if (percentile <= last.percentile) {
    return Math.round(
      (percentile / Math.max(1, last.percentile)) * last.marks,
    );
  }

  for (let index = 0; index < bands.length - 1; index += 1) {
    const high = bands[index];
    const low = bands[index + 1];
    if (percentile >= high.percentile || percentile <= low.percentile) {
      continue;
    }
    if (low.marks >= high.marks) return high.marks;
    const t =
      (high.percentile - percentile) / (high.percentile - low.percentile);
    return Math.round(high.marks - t * (high.marks - low.marks));
  }

  return last.marks;
}

/**
 * Verified benchmark from an official shift table, resolved before any cache
 * or network lookup. A non-300-mark paper returns null so the existing
 * estimate path still runs.
 */
export function getOfficialShiftBenchmark(
  shiftKeyOrTitle: string,
  maxScore = 300,
): ShiftBenchmark | null {
  if (maxScore !== 300) return null;
  const found = findOfficialRow(shiftKeyOrTitle);
  const bands = getOfficialShiftBands(shiftKeyOrTitle, maxScore);
  if (!found || !bands) return null;

  return {
    shiftKey: found.key,
    p99Score: marksForPercentile(bands, 99),
    p95Score: marksForPercentile(bands, 95),
    p90Score: marksForPercentile(bands, 90),
    sourceTitle: found.table.sourceTitle,
    sourceUrl: null,
    isEstimated: Boolean(found.table.isEstimated),
    cached: false,
  };
}

/**
 * Exact / interpolated percentile for a known shift in the official tables
 * (2026, 2025, 2024, 2022 June, 2021 February). `null` means the shift is
 * unknown, so callers keep the generic score/maxScore curve.
 *
 * Non-monotonic official rows (e.g. April 4 Shift 1 reports 96 at 130 and 95.5
 * at 131) never produce a backward jump: the flat/inverted pair keeps the
 * higher percentile. Below the last row (90%ile, or 92%ile for 2022) the
 * curve extrapolates linearly to 0. Above the top row it tapers 90% of the
 * way to 100 over the remaining marks: 99.9 becomes 99.99, 99 becomes 99.9.
 */
export function estimateShiftPercentile(
  score: number,
  shiftKeyOrTitle: string,
  maxScore = 300,
): number | null {
  if (!Number.isFinite(score) || score < 0) return null;
  const bands = getOfficialShiftBands(shiftKeyOrTitle, maxScore);
  if (!bands) return null;

  const round2 = (value: number) => Math.round(value * 100) / 100;
  const top = bands[0];
  const last = bands[bands.length - 1];

  if (score >= top.marks) {
    const headroom = Math.max(1, 300 - top.marks);
    const maxBump = Math.max(0, 100 - top.percentile) * 0.9;
    const bump = Math.min(
      maxBump,
      ((score - top.marks) / headroom) * maxBump,
    );
    return round2(top.percentile + bump);
  }
  if (score <= last.marks) {
    return round2(Math.max(0, (score / Math.max(1, last.marks)) * last.percentile));
  }

  for (let index = 0; index < bands.length - 1; index += 1) {
    const high = bands[index];
    const low = bands[index + 1];
    if (score > high.marks) continue;

    // Flat or inverted adjacent rows: never jump backward to the lower band.
    if (low.marks >= high.marks) return high.percentile;
    if (score >= low.marks) {
      const t = (high.marks - score) / (high.marks - low.marks);
      const percentile =
        high.percentile - t * (high.percentile - low.percentile);
      return round2(
        Math.min(high.percentile, Math.max(low.percentile, percentile)),
      );
    }
  }

  return last.percentile;
}

function integerOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : null;
}

/**
 * Bounds for a source-reported 99%ile (REQ-5.4). A 300-mark mock keeps the
 * literal [100, 280] band; every other paper scales the same band, so a
 * 100-mark custom PDF accepts 60 instead of treating it as "below 100".
 * Mirrored by `api/fetch-p99.js` so cached rows are re-clamped the same way.
 */
export function clampP99(score: number, maxScore: number): number | null {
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

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** A p95/p90 is only useful when it sits below the reported 99%ile. */
function lowerPercentile(value: unknown, p99Score: number): number | null {
  const score = integerOrNull(value);
  return score !== null && score <= p99Score ? score : null;
}

/**
 * Validates a server payload into a benchmark, throwing when the reported
 * 99%ile is missing, non-positive or outside the paper's band.
 */
export function benchmarkFromPayload(
  payload: FetchP99Response,
  maxScore: number,
  shiftKey: string,
): ShiftBenchmark {
  const p99Score = clampP99(integerOrNull(payload.p99Score) ?? Number.NaN, maxScore);
  if (p99Score === null) {
    throw new Error(
      "The benchmark response did not include a valid, in-band score.",
    );
  }

  return {
    shiftKey,
    p99Score,
    p95Score: lowerPercentile(payload.p95Score, p99Score),
    p90Score: lowerPercentile(payload.p90Score, p99Score),
    sourceTitle: textOrNull(payload.sourceTitle),
    sourceUrl: textOrNull(payload.sourceUrl),
    isEstimated: Boolean(payload.isEstimated),
    cached: Boolean(payload.cached),
  };
}

/** A cached Supabase row, re-clamped against the paper that asked for it. */
export function benchmarkFromRow(
  row: Record<string, unknown>,
  maxScore: number,
  shiftKey: string,
): ShiftBenchmark | null {
  const p99Score = clampP99(
    integerOrNull(row.p99_score) ?? Number.NaN,
    maxScore,
  );
  if (p99Score === null) return null;

  return {
    shiftKey,
    p99Score,
    p95Score: lowerPercentile(row.p95_score, p99Score),
    p90Score: lowerPercentile(row.p90_score, p99Score),
    sourceTitle: textOrNull(row.source_title),
    sourceUrl: textOrNull(row.source_url),
    isEstimated: Boolean(row.is_estimated),
    cached: true,
  };
}

/** Validates one stored cache entry (shape only: the row already has a paper). */
export function normalizeCachedBenchmark(
  value: unknown,
  shiftKey: string,
): ShiftBenchmark | null {
  const row = value as Partial<ShiftBenchmark> | null;
  if (!row || typeof row !== "object") return null;

  const p99Score = integerOrNull(row.p99Score);
  if (p99Score === null || p99Score <= 0) return null;

  return {
    shiftKey,
    p99Score,
    p95Score: lowerPercentile(row.p95Score, p99Score),
    p90Score: lowerPercentile(row.p90Score, p99Score),
    sourceTitle: textOrNull(row.sourceTitle),
    sourceUrl: textOrNull(row.sourceUrl),
    isEstimated: Boolean(row.isEstimated),
    cached: true,
  };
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
      const normalized = normalizeCachedBenchmark(value, key);
      if (normalized) cache[key] = normalized;
    }

    return cache;
  } catch {
    return {};
  }
}

export function getCachedBenchmark(
  shiftKey: string,
  maxScore = 300,
): ShiftBenchmark | null {
  return getOfficialShiftBenchmark(shiftKey, maxScore) ?? readCache()[shiftKey] ?? null;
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
  const requestKey = JSON.stringify([shiftKey, paperTitle, maxScore, forceRefresh]);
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

    const benchmark = benchmarkFromPayload(payload, maxScore, shiftKey);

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
