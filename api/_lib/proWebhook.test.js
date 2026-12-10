import { createHmac, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  decideProEvent,
  normalizeSignatureHeader,
  verifyProSignature,
} from "./proWebhook.js";

const SECRET = "whsec_test_secret_value";
const NOW = 1_700_000_000;
const BODY = JSON.stringify({ id: "evt_1", type: "order_paid" });

function sign(body, secret = SECRET) {
  return createHmac("sha256", secret).update(body, "utf8").digest("hex");
}

function payload(overrides = {}) {
  return {
    id: "evt_1",
    type: "order_paid",
    client_reference_id: randomUUID(),
    status: "paid",
    plan_tier: "pro_plus",
    ...overrides,
  };
}

describe("Task 8.5 — normalizeSignatureHeader", () => {
  it("accepts prefixed and bare 64-char hex signatures", () => {
    const hex = "a".repeat(64);
    expect(normalizeSignatureHeader(`sha256=${hex}`)).toBe(hex);
    expect(normalizeSignatureHeader(`SHA256=${hex}`)).toBe(hex);
    expect(normalizeSignatureHeader(hex)).toBe(hex);
    expect(normalizeSignatureHeader(`sha256=${"A".repeat(64)}`)).toBe(
      "a".repeat(64),
    );
  });

  it("rejects missing, wrong-length and non-hex signatures", () => {
    expect(normalizeSignatureHeader(undefined)).toBeNull();
    expect(normalizeSignatureHeader("")).toBeNull();
    expect(normalizeSignatureHeader("sha256=abc")).toBeNull();
    expect(normalizeSignatureHeader("a".repeat(63))).toBeNull();
    expect(normalizeSignatureHeader("a".repeat(65))).toBeNull();
    expect(normalizeSignatureHeader(`sha256=${"g".repeat(64)}`)).toBeNull();
    expect(normalizeSignatureHeader({})).toBeNull();
  });
});

describe("Task 8.5 — verifyProSignature", () => {
  it("accepts a valid HMAC-SHA256 signature", () => {
    expect(
      verifyProSignature({
        rawBody: BODY,
        signature: `sha256=${sign(BODY)}`,
        secret: SECRET,
        timestamp: String(NOW),
        nowSeconds: NOW,
      }),
    ).toBe(true);
  });

  it("rejects a tampered body", () => {
    expect(
      verifyProSignature({
        rawBody: `${BODY} `,
        signature: sign(BODY),
        secret: SECRET,
        timestamp: String(NOW),
        nowSeconds: NOW,
      }),
    ).toBe(false);
  });

  it("rejects a wrong secret, wrong length and blank inputs", () => {
    expect(
      verifyProSignature({
        rawBody: BODY,
        signature: sign(BODY, "other-secret"),
        secret: SECRET,
        timestamp: String(NOW),
        nowSeconds: NOW,
      }),
    ).toBe(false);
    expect(
      verifyProSignature({
        rawBody: BODY,
        signature: "a".repeat(64),
        secret: SECRET,
        timestamp: String(NOW),
        nowSeconds: NOW,
      }),
    ).toBe(false);
    expect(
      verifyProSignature({
        rawBody: BODY,
        signature: "abc",
        secret: SECRET,
        timestamp: String(NOW),
        nowSeconds: NOW,
      }),
    ).toBe(false);
    expect(
      verifyProSignature({
        rawBody: BODY,
        signature: sign(BODY),
        secret: "",
        timestamp: String(NOW),
        nowSeconds: NOW,
      }),
    ).toBe(false);
    expect(
      verifyProSignature({
        rawBody: "",
        signature: sign(""),
        secret: SECRET,
        timestamp: String(NOW),
        nowSeconds: NOW,
      }),
    ).toBe(false);
  });

  it("enforces the timestamp window and integer timestamps", () => {
    const inWindow = {
      rawBody: BODY,
      signature: sign(BODY),
      secret: SECRET,
      nowSeconds: NOW,
    };
    expect(
      verifyProSignature({ ...inWindow, timestamp: String(NOW - 300) }),
    ).toBe(true);
    expect(
      verifyProSignature({ ...inWindow, timestamp: String(NOW + 300) }),
    ).toBe(true);
    expect(
      verifyProSignature({ ...inWindow, timestamp: String(NOW - 301) }),
    ).toBe(false);
    expect(
      verifyProSignature({ ...inWindow, timestamp: String(NOW + 301) }),
    ).toBe(false);
    expect(
      verifyProSignature({ ...inWindow, timestamp: "1.5" }),
    ).toBe(false);
    expect(
      verifyProSignature({ ...inWindow, timestamp: "now" }),
    ).toBe(false);
    expect(verifyProSignature({ ...inWindow, timestamp: undefined })).toBe(false);
  });

  it("never returns the secret", () => {
    const results = [
      normalizeSignatureHeader(`sha256=${sign(BODY)}`),
      verifyProSignature({
        rawBody: BODY,
        signature: sign(BODY),
        secret: SECRET,
        timestamp: String(NOW),
        nowSeconds: NOW,
      }),
      decideProEvent(payload()),
    ];
    for (const result of results) {
      expect(JSON.stringify(result) ?? "").not.toContain(SECRET);
    }
  });
});

describe("Task 8.5 — decideProEvent", () => {
  it("maps upgrade events with paid/active status to a paid tier", () => {
    for (const type of [
      "order_created",
      "order_paid",
      "subscription_created",
      "subscription_updated",
    ]) {
      for (const status of ["paid", "active"]) {
        for (const target of ["pro_plus", "ultra"]) {
          const result = decideProEvent(
            payload({ type, status, plan_tier: target }),
          );
          expect(result).toMatchObject({
            action: "upgrade",
            eventType: type,
            targetTier: target,
          });
          expect(result.userId).toMatch(/^[0-9a-f-]{36}$/);
        }
      }
    }
  });

  it("reads alternative plan fields and normalizes hyphenated names", () => {
    expect(
      decideProEvent(payload({ plan_tier: undefined, plan: "pro-plus" }))
        ?.targetTier,
    ).toBe("pro_plus");
    expect(
      decideProEvent(payload({ plan_tier: undefined, tier: "ULTRA" }))
        ?.targetTier,
    ).toBe("ultra");
    expect(
      decideProEvent(
        payload({
          plan_tier: undefined,
          data: { plan_tier: "ultra" },
        }),
      )?.targetTier,
    ).toBe("ultra");
    expect(
      decideProEvent(
        payload({
          plan_tier: undefined,
          notes: { plan_tier: "pro_plus" },
        }),
      )?.targetTier,
    ).toBe("pro_plus");
  });

  it("rejects upgrades with a missing, unpaid or non-paid plan", () => {
    for (const overrides of [
      { plan_tier: undefined },
      { plan_tier: "pro" },
      { plan_tier: "starter" },
      { plan_tier: "free" },
      { plan_tier: "premium" },
    ]) {
      expect(decideProEvent(payload(overrides))).toBeNull();
    }
  });

  it("validates optional expiry timestamps safely", () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect(decideProEvent(payload({ plan_expires_at: future }))?.planExpiresAt).toBe(
      future,
    );
    expect(
      decideProEvent(payload({ plan_expires_at: "not-a-date" }))?.planExpiresAt,
    ).toBeUndefined();
    expect(
      decideProEvent(payload({ data: { plan_expires_at: "garbage" } }))
        ?.planExpiresAt,
    ).toBeUndefined();
  });

  it("maps every downgrade event to starter with expiry cleared", () => {
    for (const type of [
      "subscription_cancelled",
      "subscription_expired",
      "order_refunded",
    ]) {
      for (const status of ["cancelled", "expired", "paid"]) {
        expect(
          decideProEvent(payload({ type, status, plan_tier: "pro_plus" })),
        ).toMatchObject({
          action: "downgrade",
          eventType: type,
          targetTier: "starter",
          clearExpiry: true,
        });
      }
    }
  });

  it("reads nested event fields", () => {
    const userId = randomUUID();
    expect(
      decideProEvent({
        event_id: "evt_nested",
        event_type: "order_paid",
        data: { status: "paid", user_id: userId, plan_tier: "pro_plus" },
      }),
    ).toMatchObject({
      eventId: "evt_nested",
      action: "upgrade",
      userId,
      eventType: "order_paid",
      targetTier: "pro_plus",
    });
  });

  it("returns null for unknown events, unpaid upgrades and bad UUIDs", () => {
    expect(decideProEvent(payload({ type: "customer_created" }))).toBeNull();
    expect(
      decideProEvent(payload({ type: "order_created", plan_tier: "ultra", status: "pending" })),
    ).toBeNull();
    expect(decideProEvent(payload({ type: "order_created", status: "pending" }))).toBeNull();
    expect(decideProEvent(payload({ client_reference_id: "not-a-uuid" }))).toBeNull();
    expect(decideProEvent(payload({ client_reference_id: null }))).toBeNull();
    expect(decideProEvent({ type: "order_paid", status: "paid" })).toBeNull();
    expect(decideProEvent(null)).toBeNull();
    expect(decideProEvent(undefined)).toBeNull();
  });

  it("accepts uppercase UUIDs and returns the provider event id", () => {
    const userId = randomUUID().toUpperCase();
    expect(decideProEvent(payload({ client_reference_id: userId }))).toMatchObject({
      eventId: "evt_1",
      action: "upgrade",
      userId,
      eventType: "order_paid",
      targetTier: "pro_plus",
    });
  });
});
