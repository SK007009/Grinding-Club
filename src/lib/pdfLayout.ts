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

export interface PixelRect { x: number; y: number; width: number; height: number }

/**
 * Expand a model-provided visual region with a small margin. If ink reaches
 * the new border, extend that side in bounded steps and request human review.
 * Pixel coordinates are relative to the full rendered source page.
 */
export function expandVisualCrop(
  original: PixelRect,
  pageWidth: number,
  pageHeight: number,
  hasInk: (rect: PixelRect) => boolean,
): { rect: PixelRect; needsReview: boolean } {
  const padding = Math.max(2, Math.round(Math.min(pageWidth, pageHeight) * 0.008));
  const step = Math.max(2, Math.round(Math.min(pageWidth, pageHeight) * 0.006));
  const limit = Math.max(padding, Math.round(Math.min(pageWidth, pageHeight) * 0.045));
  const minX = Math.max(0, original.x - limit);
  const minY = Math.max(0, original.y - limit);
  const maxX = Math.min(pageWidth, original.x + original.width + limit);
  const maxY = Math.min(pageHeight, original.y + original.height + limit);
  let left = Math.max(0, original.x - padding);
  let top = Math.max(0, original.y - padding);
  let right = Math.min(pageWidth, original.x + original.width + padding);
  let bottom = Math.min(pageHeight, original.y + original.height + padding);
  let needsReview = false;
  const band = 2;

  for (let i = 0; i < Math.ceil(limit / step) + 1; i += 1) {
    const edges = {
      left: hasInk({ x: left, y: top, width: Math.min(band, right - left), height: bottom - top }),
      right: hasInk({ x: Math.max(left, right - band), y: top, width: Math.min(band, right - left), height: bottom - top }),
      top: hasInk({ x: left, y: top, width: right - left, height: Math.min(band, bottom - top) }),
      bottom: hasInk({ x: left, y: Math.max(top, bottom - band), width: right - left, height: Math.min(band, bottom - top) }),
    };
    if (!Object.values(edges).some(Boolean)) break;
    needsReview = true;
    const nextLeft = edges.left ? Math.max(minX, left - step) : left;
    const nextTop = edges.top ? Math.max(minY, top - step) : top;
    const nextRight = edges.right ? Math.min(maxX, right + step) : right;
    const nextBottom = edges.bottom ? Math.min(maxY, bottom + step) : bottom;
    if (nextLeft === left && nextTop === top && nextRight === right && nextBottom === bottom) break;
    [left, top, right, bottom] = [nextLeft, nextTop, nextRight, nextBottom];
  }
  if (left === 0 || top === 0 || right === pageWidth || bottom === pageHeight) needsReview = true;
  return { rect: { x: left, y: top, width: right - left, height: bottom - top }, needsReview };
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
