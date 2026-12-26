import { describe, expect, it } from "vitest";
import { readJsonBody } from "./readJsonBody.js";

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function stream(chunks, headers = {}) {
  return { headers, async *[Symbol.asyncIterator]() { for (const chunk of chunks) yield chunk; } };
}

describe("bounded JSON requests", () => {
  it("accepts parsed and streamed JSON within the byte limit", async () => {
    expect(await readJsonBody({ body: { text: "ok" }, headers: {} }, 100, HttpError)).toEqual({ text: "ok" });
    expect(await readJsonBody(stream(['{"text":', '"ok"}']), 100, HttpError)).toEqual({ text: "ok" });
  });

  it("rejects oversized parsed, streamed and declared bodies", async () => {
    await expect(readJsonBody({ body: { text: "too long" } }, 5, HttpError)).rejects.toMatchObject({ status: 413 });
    await expect(readJsonBody(stream(["123", "456"]), 5, HttpError)).rejects.toMatchObject({ status: 413 });
    await expect(readJsonBody(stream([], { "content-length": "6" }), 5, HttpError)).rejects.toMatchObject({ status: 413 });
  });

  it("counts UTF-8 bytes and rejects malformed JSON", async () => {
    await expect(readJsonBody({ body: '"é"' }, 3, HttpError)).rejects.toMatchObject({ status: 413 });
    await expect(readJsonBody(stream(["{"]), 100, HttpError)).rejects.toMatchObject({ status: 400 });
  });
});
