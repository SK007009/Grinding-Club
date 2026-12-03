import type { Paper, PaperManifestEntry } from "../types";
import samplePyq from "../data/samplePyq.json";

/**
 * PYQ banks are static JSON chunks on a CDN (Cloudflare R2 + custom domain).
 * They are never served from Supabase: the DB only holds auth, quotas and
 * Pro-synced attempts, so read egress stays near zero however much traffic the
 * question bank gets.
 *
 * Layout on the bucket:
 *   /manifest.json
 *   /jee-main/2024/s1/physics.json
 *   /jee-main/2024/s1/chemistry.json
 *   /jee-main/2024/s1/mathematics.json
 */
const CDN_BASE = (import.meta.env.VITE_PYQ_CDN_BASE ?? "").replace(/\/$/, "");

export const SAMPLE_PAPER = samplePyq as unknown as Paper;

export function resolveChunkUrl(chunk: string): string {
  if (/^https?:\/\//.test(chunk)) return chunk;
  return `${CDN_BASE}/${chunk.replace(/^\//, "")}`;
}

export async function loadManifest(signal?: AbortSignal): Promise<PaperManifestEntry[]> {
  const response = await fetch(resolveChunkUrl("manifest.json"), {
    signal,
    cache: "force-cache",
  });
  if (!response.ok) {
    throw new Error(`PYQ manifest failed: ${response.status}`);
  }
  return (await response.json()) as PaperManifestEntry[];
}

export async function loadPaperChunk(
  chunk: string,
  signal?: AbortSignal,
): Promise<Paper> {
  const response = await fetch(resolveChunkUrl(chunk), {
    signal,
    // Immutable chunk: long-lived CDN cache, cheap re-visits.
    cache: "force-cache",
  });
  if (!response.ok) {
    throw new Error(`PYQ chunk failed: ${response.status}`);
  }
  return (await response.json()) as Paper;
}
