/** Enforce the same body limit for pre-parsed and streamed server requests. */
export async function readJsonBody(req, maxBytes, HttpError) {
  const tooLarge = () => new HttpError(413, "Request body is too large.");
  const declared = Number(req.headers?.["content-length"]);
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge();

  if (req.body !== undefined && req.body !== null && req.body !== "") {
    if (typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
      let serialized;
      try { serialized = JSON.stringify(req.body); } catch { throw new HttpError(400, "Request body must be valid JSON."); }
      if (typeof serialized !== "string") throw new HttpError(400, "Request body must be valid JSON.");
      if (Buffer.byteLength(serialized, "utf8") > maxBytes) throw tooLarge();
      return req.body;
    }
    const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : String(req.body);
    if (Buffer.byteLength(raw, "utf8") > maxBytes) throw tooLarge();
    try { return JSON.parse(raw || "{}"); } catch { throw new HttpError(400, "Request body must be valid JSON."); }
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) throw tooLarge();
    chunks.push(buffer);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw new HttpError(400, "Request body must be valid JSON."); }
}
