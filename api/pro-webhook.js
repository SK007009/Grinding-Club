/**
 * POST /api/pro-webhook
 *
 * Receives signed billing events and moves a profile between free and pro.
 * Idempotency lives in `public.billing_events` (event_id primary key).
 *
 * Headers
 *   X-Pro-Signature: sha256=<hmac-sha256 hex of the raw body>
 *   X-Pro-Timestamp: <unix seconds>
 *
 * Required server env (never VITE_*):
 *   PRO_WEBHOOK_SECRET
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 * Optional: PRO_WEBHOOK_TOLERANCE_SECONDS (default 300)
 */
import { createHash, createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import {
  decideProEvent,
  verifyProSignature,
} from "./_lib/proWebhook.js";

export const config = {
  api: { bodyParser: false },
};

const MAX_BODY_BYTES = 32 * 1024;
const UNAVAILABLE = "Billing webhook is not configured.";
const GENERIC_FAILURE = "Billing update failed. Retry later.";

function sendJson(res, status, payload) {
  res.statusCode = status;
  if (typeof res.status === "function") res.status(status);
  if (typeof res.setHeader === "function") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
  }
  if (typeof res.json === "function") {
    res.json(payload);
    return;
  }
  res.end(JSON.stringify(payload));
}

function readRawBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    const chunks = [];

    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    req.on("data", (chunk) => {
      if (settled) return;
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > limit) {
        fail(Object.assign(new Error("Payload too large."), { code: "TOO_LARGE" }));
        if (typeof req.destroy === "function") req.destroy();
        return;
      }
      chunks.push(buffer);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", fail);
  });
}

function toleranceSeconds() {
  const parsed = Number(process.env.PRO_WEBHOOK_TOLERANCE_SECONDS);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 300;
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "Method not allowed." });
    return;
  }

  const secret = process.env.PRO_WEBHOOK_SECRET;
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || !supabaseUrl || !serviceKey) {
    sendJson(res, 503, { error: UNAVAILABLE });
    return;
  }

  let rawBody;
  try {
    rawBody = await readRawBody(req, MAX_BODY_BYTES);
  } catch (error) {
    sendJson(res, error?.code === "TOO_LARGE" ? 413 : 400, {
      error: "Invalid request body.",
    });
    return;
  }

  const timestamp = req.headers["x-pro-timestamp"];
  const signature = req.headers["x-pro-signature"];
  if (
    !verifyProSignature({
      rawBody,
      signature,
      secret,
      timestamp,
      toleranceSeconds: toleranceSeconds(),
    })
  ) {
    sendJson(res, 401, { error: "Invalid signature." });
    return;
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    sendJson(res, 400, { error: "Invalid event payload." });
    return;
  }

  const decision = decideProEvent(payload);
  if (!decision) {
    sendJson(res, 400, { error: "Unsupported billing event." });
    return;
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const tier = decision.targetTier;
  const profileUpdate = { plan_tier: tier };
  if (decision.action === "upgrade" && decision.planExpiresAt) {
    profileUpdate.plan_expires_at = decision.planExpiresAt;
  }
  if (decision.clearExpiry) {
    profileUpdate.plan_expires_at = null;
  }
  let storedEventId = null;

  try {
    const { data: inserted, error: insertError } = await admin
      .from("billing_events")
      .insert(
        {
          event_id: decision.eventId,
          provider: "generic",
          event_type: decision.eventType,
          payload_hash: createHash("sha256").update(rawBody, "utf8").digest("hex"),
        },
        { ignoreDuplicates: true },
      )
      .select("event_id");

    if (insertError) {
      if (insertError.code === "23505") {
        sendJson(res, 200, { received: true, duplicate: true });
        return;
      }
      sendJson(res, 503, { error: GENERIC_FAILURE });
      return;
    }

    if (!Array.isArray(inserted) || inserted.length === 0) {
      sendJson(res, 200, { received: true, duplicate: true });
      return;
    }
    storedEventId = decision.eventId;

    const { data: updated, error: updateError } = await admin
      .from("profiles")
      .update(profileUpdate)
      .eq("id", decision.userId)
      .select("id");

    if (updateError || !Array.isArray(updated) || updated.length === 0) {
      try {
        await admin
          .from("billing_events")
          .delete()
          .eq("event_id", storedEventId);
      } catch {
        // The 503 still tells the provider to retry; a stale row is caught by
        // the update failing again rather than silently marking success.
      }
      storedEventId = null;
      sendJson(res, 503, { error: GENERIC_FAILURE });
      return;
    }

    storedEventId = null;
    sendJson(res, 200, { received: true, plan: tier });
  } catch {
    if (storedEventId) {
      try {
        await admin.from("billing_events").delete().eq("event_id", storedEventId);
      } catch {
        // Best-effort compensation only.
      }
    }
    sendJson(res, 503, { error: GENERIC_FAILURE });
  }
}
