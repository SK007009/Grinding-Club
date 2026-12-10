import { EventEmitter } from "node:events";
import { createHmac, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  createClient: vi.fn(),
  from: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: db.createClient,
}));

import handler from "./pro-webhook.js";

const SECRET = "whsec_test_secret_value";
const SERVICE_KEY = "service-role-test-key";
const USER_ID = randomUUID();
const BODY = JSON.stringify({
  id: "evt_1",
  type: "order_paid",
  client_reference_id: USER_ID,
  status: "paid",
  plan_tier: "pro_plus",
});

function sign(body) {
  return createHmac("sha256", SECRET).update(body, "utf8").digest("hex");
}

function headers(overrides = {}) {
  return {
    "x-pro-signature": `sha256=${sign(BODY)}`,
    "x-pro-timestamp": String(Math.floor(Date.now() / 1000)),
    ...overrides,
  };
}

function mockRequest({ method = "POST", body = BODY, requestHeaders = headers() } = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.headers = requestHeaders;
  req.destroy = vi.fn();
  process.nextTick(() => {
    if (body) req.emit("data", Buffer.from(body));
    req.emit("end");
  });
  return req;
}

function mockResponse() {
  const res = {
    statusCode: 200,
    body: undefined,
    status: vi.fn(function status(code) {
      res.statusCode = code;
      return res;
    }),
    json: vi.fn(function json(payload) {
      res.body = payload;
      return res;
    }),
    setHeader: vi.fn(),
    end: vi.fn(),
  };
  return res;
}

function insertResult(data, error = null) {
  db.insert.mockReturnValue({ select: vi.fn(async () => ({ data, error })) });
}

function updateResult(data, error = null) {
  const select = vi.fn(async () => ({ data, error }));
  db.update.mockReturnValue({ eq: vi.fn(() => ({ select })) });
}

function deleteResult(error = null) {
  const eq = vi.fn(async () => ({ error }));
  db.remove.mockReturnValue({ eq });
  return eq;
}

beforeEach(() => {
  vi.stubEnv("PRO_WEBHOOK_SECRET", SECRET);
  vi.stubEnv("SUPABASE_URL", "https://db.example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE_KEY);
  vi.stubEnv("PRO_WEBHOOK_TOLERANCE_SECONDS", "300");

  db.createClient.mockReturnValue({ from: db.from });
  db.from.mockImplementation(() => ({
    insert: db.insert,
    update: db.update,
    delete: db.remove,
  }));
  insertResult([{ event_id: "evt_1" }]);
  updateResult([{ id: USER_ID }]);
  deleteResult();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("Task 8.5 — /api/pro-webhook handler", () => {
  it("returns a generic 503 when webhook env is missing", async () => {
    vi.stubEnv("PRO_WEBHOOK_SECRET", "");
    const res = mockResponse();

    await handler(mockRequest(), res);

    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual({ error: "Billing webhook is not configured." });
    expect(db.createClient).not.toHaveBeenCalled();
    expect(JSON.stringify(res.body)).not.toContain(SECRET);
  });

  it("rejects an invalid signature with 401 and no database write", async () => {
    const res = mockResponse();

    await handler(
      mockRequest({ requestHeaders: headers({ "x-pro-signature": "sha256=deadbeef" }) }),
      res,
    );

    expect(res.statusCode).toBe(401);
    expect(db.insert).not.toHaveBeenCalled();
    expect(JSON.stringify(res.body)).not.toContain(SECRET);
  });

  it("returns duplicate without mutating profiles when the event already exists", async () => {
    insertResult([]);
    const res = mockResponse();

    await handler(mockRequest(), res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ received: true, duplicate: true });
    expect(db.update).not.toHaveBeenCalled();
  });

  it("sets only plan_tier for a valid upgrade event", async () => {
    const res = mockResponse();

    await handler(mockRequest(), res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ received: true, plan: "pro_plus" });
    expect(db.update).toHaveBeenCalledTimes(1);
    expect(db.update).toHaveBeenCalledWith({ plan_tier: "pro_plus" });
    expect(JSON.stringify(db.update.mock.calls)).not.toContain("pdf_parses_used");
    expect(JSON.stringify(db.update.mock.calls)).not.toContain("pdf_parse_limit");
    expect(JSON.stringify(db.update.mock.calls)).not.toContain("trial_ends_at");
  });

  it("rolls back the event and returns 503 when the profile update errors", async () => {
    updateResult(null, { message: "update failed" });
    const deleteEq = deleteResult();
    const res = mockResponse();

    await handler(mockRequest(), res);

    expect(res.statusCode).toBe(503);
    expect(deleteEq).toHaveBeenCalledWith("event_id", "evt_1");
    expect(res.body).toEqual({ error: "Billing update failed. Retry later." });
  });

  it("rolls back the event and returns 503 when the update affects zero rows", async () => {
    updateResult([]);
    const deleteEq = deleteResult();
    const res = mockResponse();

    await handler(mockRequest(), res);

    expect(res.statusCode).toBe(503);
    expect(deleteEq).toHaveBeenCalledWith("event_id", "evt_1");
    expect(db.update).toHaveBeenCalledWith({ plan_tier: "pro_plus" });
  });

  it("maps a downgrade event to starter and clears plan expiry", async () => {
    const body = JSON.stringify({
      id: "evt_2",
      type: "subscription_cancelled",
      client_reference_id: USER_ID,
      status: "cancelled",
      plan_tier: "pro_plus",
    });
    insertResult([{ event_id: "evt_2" }]);
    updateResult([{ id: USER_ID }]);
    const res = mockResponse();

    await handler(
      mockRequest({
        body,
        requestHeaders: {
          "x-pro-signature": `sha256=${sign(body)}`,
          "x-pro-timestamp": String(Math.floor(Date.now() / 1000)),
        },
      }),
      res,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ received: true, plan: "starter" });
    expect(db.update).toHaveBeenCalledWith({
      plan_tier: "starter",
      plan_expires_at: null,
    });
  });

  it("sets an Ultra tier with a valid paid expiry", async () => {
    const expiry = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const body = JSON.stringify({
      id: "evt_3",
      type: "subscription_created",
      client_reference_id: USER_ID,
      status: "active",
      plan_tier: "ultra",
      plan_expires_at: expiry,
    });
    insertResult([{ event_id: "evt_3" }]);
    updateResult([{ id: USER_ID }]);
    const res = mockResponse();

    await handler(
      mockRequest({
        body,
        requestHeaders: {
          "x-pro-signature": `sha256=${sign(body)}`,
          "x-pro-timestamp": String(Math.floor(Date.now() / 1000)),
        },
      }),
      res,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ received: true, plan: "ultra" });
    expect(db.update).toHaveBeenCalledWith({
      plan_tier: "ultra",
      plan_expires_at: expiry,
    });
    expect(JSON.stringify(db.update.mock.calls)).not.toContain("trial_ends_at");
  });

  it("rejects an upgrade without a paid plan before any write", async () => {
    const body = JSON.stringify({
      id: "evt_4",
      type: "order_paid",
      client_reference_id: USER_ID,
      status: "paid",
    });
    const res = mockResponse();

    await handler(
      mockRequest({
        body,
        requestHeaders: {
          "x-pro-signature": `sha256=${sign(body)}`,
          "x-pro-timestamp": String(Math.floor(Date.now() / 1000)),
        },
      }),
      res,
    );

    expect(res.statusCode).toBe(400);
    expect(db.insert).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });
});
