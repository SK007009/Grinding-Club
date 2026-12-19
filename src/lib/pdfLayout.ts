import type { OptionId } from "../types";

/** Page-relative coordinates in [top, left, bottom, right] order, scaled to 1000. */
export type PdfBox = [number, number, number, number];
export interface PdfRegion { page: number; box: PdfBox }
export interface PdfVisualRegion extends PdfRegion { kind: "diagram" | "table" }
export interface LayoutMetadata {
  sourceRegions?: PdfRegion[];
  visualRegions?: PdfVisualRegion[];
  optionRegions?: Partial<Record<OptionId, PdfRegion>>;
  continuesPrevious?: boolean;
  continuesOnNextPage?: boolean;
  needsReview?: boolean;
}

export function normalizeRegion(value: unknown): PdfRegion | null {
  if (!value || typeof value !== "object") return null;
  const { page, box } = value as { page?: unknown; box?: unknown };
  if (typeof page !== "number" || !Number.isInteger(page) || page < 1 ||
      !Array.isArray(box) || box.length !== 4 ||
      !box.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1000) ||
      box[0] >= box[2] || box[1] >= box[3]) return null;
  return { page, box: [...box] as PdfBox };
}

export function regionPixels(box: PdfBox, width: number, height: number) {
  const [top, left, bottom, right] = box;
  const x = Math.max(0, Math.floor(left * width / 1000));
  const y = Math.max(0, Math.floor(top * height / 1000));
  return {
    x, y,
    width: Math.max(0, Math.min(width, Math.ceil(right * width / 1000)) - x),
    height: Math.max(0, Math.min(height, Math.ceil(bottom * height / 1000)) - y),
  };
}

export function normalizeLayout(value: Record<string, unknown>): LayoutMetadata {
  const regions = (raw: unknown) => Array.isArray(raw)
    ? raw.map(normalizeRegion).filter((r): r is PdfRegion => r !== null) : [];
  const sourceRegions = regions(value.sourceRegions);
  const visualRegions: PdfVisualRegion[] = [];
  if (Array.isArray(value.visualRegions)) for (const raw of value.visualRegions) {
    const region = normalizeRegion(raw);
    if (region && (raw.kind === "diagram" || raw.kind === "table"))
      visualRegions.push({ ...region, kind: raw.kind });
  }
  const optionRegions: Partial<Record<OptionId, PdfRegion>> = {};
  const rawOptions = value.optionRegions as Record<string, unknown> | undefined;
  for (const id of ["A", "B", "C", "D"] as const) {
    const region = normalizeRegion(rawOptions?.[id]);
    if (region) optionRegions[id] = region;
  }
  return {
    ...(sourceRegions.length ? { sourceRegions } : {}),
    ...(visualRegions.length ? { visualRegions } : {}),
    ...(Object.keys(optionRegions).length ? { optionRegions } : {}),
    ...(value.continuesPrevious === true ? { continuesPrevious: true } : {}),
    ...(value.continuesOnNextPage === true ? { continuesOnNextPage: true } : {}),
    ...(value.needsReview === true ||
      (Array.isArray(value.sourceRegions) && sourceRegions.length !== value.sourceRegions.length)
      ? { needsReview: true } : {}),
  };
}

interface LayoutFragment extends LayoutMetadata {
  qNum: number;
  sourceNumber?: number | null;
  type: "mcq" | "numerical";
  statementLatex: string;
  options: string[];
}

/** Merge only explicit adjacent continuations with compatible printed numbers. */
export function mergeLayoutFragments<T extends LayoutFragment>(items: readonly T[]): Array<T & LayoutMetadata> {
  const result: Array<T & LayoutMetadata> = [];
  for (const item of items) {
    const previous = result[result.length - 1];
    if (item.continuesPrevious) {
      const compatible = previous && previous.continuesOnNextPage &&
        (previous.sourceNumber == null || item.sourceNumber == null ||
          previous.sourceNumber === item.sourceNumber);
      if (compatible) {
        const options = Array.from({ length: Math.max(previous.options.length, item.options.length) },
          (_, index) => [previous.options[index], item.options[index]].filter(Boolean).join("\n"));
        result[result.length - 1] = {
          ...previous,
          type: previous.type === "mcq" || item.type === "mcq" || options.some(Boolean) ? "mcq" : "numerical",
          statementLatex: [previous.statementLatex, item.statementLatex].filter(Boolean).join("\n"),
          options,
          sourceRegions: [...(previous.sourceRegions ?? []), ...(item.sourceRegions ?? [])],
          visualRegions: [...(previous.visualRegions ?? []), ...(item.visualRegions ?? [])],
          optionRegions: { ...previous.optionRegions, ...item.optionRegions },
          continuesPrevious: previous.continuesPrevious,
          continuesOnNextPage: Boolean(item.continuesOnNextPage),
          needsReview: Boolean(previous.needsReview || item.needsReview ||
            previous.options.some((v, i) => v && item.options[i])),
        } as T;
        continue;
      }
      if (previous?.continuesOnNextPage) result[result.length - 1] = { ...previous, needsReview: true };
      result.push({ ...item, needsReview: true });
    } else {
      if (previous?.continuesOnNextPage) result[result.length - 1] = { ...previous, needsReview: true };
      result.push({ ...item });
    }
  }
  return result.map((item, index) => ({
    ...item, qNum: index + 1,
    ...(item.continuesOnNextPage ? { needsReview: true } : {}),
  }));
}
