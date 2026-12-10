/**
 * Provider-agnostic billing webhook helpers.
 *
 * Plain ESM with no dependencies so the same code runs in Vercel, Vite dev,
 * and Vitest. Only the server keeps the HMAC secret.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

const HEX_64 = /^[0-9a-f]{64}$/i;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIGNATURE_PREFIX = /^sha256=/i;

const UPGRADE_EVENTS = new Set([
  "order_created",
  "order_paid",
  "subscription_created",
  "subscription_updated",
]);
const DOWNGRADE_EVENTS = new Set([
  "subscription_cancelled",
  "subscription_expired",
  "order_refunded",
]);
const ACTIVE_STATUSES = new Set(["paid", "active"]);
const PAID_TARGETS = new Set(["pro_plus", "ultra"]);

function planValue(payload, data, notes) {
  for (const source of [payload, data, notes]) {
    for (const key of ["plan_tier", "plan", "tier", "plan_name", "product"]) {
      const value = source?.[key];
      if (typeof value === "string" && value.trim()) return value;
    }
  }
  return null;
}

function paidTarget(value) {
  if (!value) return null;
  const normalized = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const tier =
    normalized === "proplus" || normalized === "plus"
      ? "pro_plus"
      : normalized;
  return PAID_TARGETS.has(tier) ? tier : null;
}

function validExpiry(value) {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}

/** Accepts `sha256=<hex>` (any case) or a bare 64-char hex digest. */
export function normalizeSignatureHeader(header) {
  if (typeof header !== "string") return null;
  let value = header.trim();
  if (SIGNATURE_PREFIX.test(value)) value = value.slice(7);
  value = value.trim().toLowerCase();
  return HEX_64.test(value) ? value : null;
}

/** Verifies HMAC-SHA256 and a ±tolerance timestamp window. */
export function verifyProSignature({
  rawBody,
  signature,
  secret,
  timestamp,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
}) {
  if (typeof secret !== "string" || !secret) return false;
  if (typeof rawBody !== "string" || !rawBody) return false;
  if (typeof timestamp !== "string" || !/^\d+$/.test(timestamp)) return false;

  const stamp = Number(timestamp);
  if (!Number.isSafeInteger(stamp)) return false;
  if (!Number.isFinite(nowSeconds) || !Number.isFinite(toleranceSeconds)) {
    return false;
  }
  if (Math.abs(nowSeconds - stamp) > toleranceSeconds) return false;

  const provided = normalizeSignatureHeader(signature);
  if (!provided) return false;

  const expected = createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex");
  const providedBuffer = Buffer.from(provided, "hex");
  const expectedBuffer = Buffer.from(expected, "hex");
  if (
    providedBuffer.length === 0 ||
    providedBuffer.length !== expectedBuffer.length
  ) {
    return false;
  }
  return timingSafeEqual(providedBuffer, expectedBuffer);
}

function text(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * Maps a provider payload to one plan change. Returns null for anything that
 * is not a recognised, valid event so the handler answers 400 without writes.
 */
export function decideProEvent(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }

  const data =
    payload.data && typeof payload.data === "object" ? payload.data : {};
  const notes =
    payload.notes && typeof payload.notes === "object" ? payload.notes : {};
  const eventId = text(payload.event_id) ?? text(payload.id);
  const eventType = text(payload.event_type) ?? text(payload.type);
  const userId =
    text(payload.client_reference_id) ??
    text(data.client_reference_id) ??
    text(data.user_id) ??
    text(payload.user_id);

  if (!eventId || !eventType || !userId || !UUID.test(userId)) return null;

  if (UPGRADE_EVENTS.has(eventType)) {
    const status = String(
      text(payload.status) ?? text(data.status) ?? "",
    ).toLowerCase();
    if (!ACTIVE_STATUSES.has(status)) return null;

    const targetTier = paidTarget(planValue(payload, data, notes));
    if (!targetTier) return null;

    const expiry =
      validExpiry(payload.plan_expires_at) ??
      validExpiry(data.plan_expires_at) ??
      validExpiry(notes.plan_expires_at);
    return {
      eventId,
      action: "upgrade",
      userId,
      eventType,
      targetTier,
      clearExpiry: false,
      ...(expiry ? { planExpiresAt: expiry } : {}),
    };
  }

  if (DOWNGRADE_EVENTS.has(eventType)) {
    return {
      eventId,
      action: "downgrade",
      userId,
      eventType,
      targetTier: "starter",
      clearExpiry: true,
    };
  }

  return null;
}
