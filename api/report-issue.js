import { createClient } from "@supabase/supabase-js";
import { readJsonBody } from "./_lib/readJsonBody.js";

export const config = { api: { bodyParser: { sizeLimit: "16kb" } } };
const CATEGORIES = new Set(["bug", "question_error", "pdf_parse", "billing", "feature", "other"]);
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

export default async function handler(req, res) {
  try {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      throw new HttpError(405, "Method not allowed.");
    }
    const body = await readJsonBody(req, 16 * 1024, HttpError);
    if (typeof body?.website === "string" && body.website.trim()) return res.status(200).json({ ok: true });
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    const email = typeof body?.email === "string" ? body.email.trim() : "";
    const category = body?.category;
    if (!CATEGORIES.has(category) || message.length < 5 || message.length > 2000 || email.length > 254 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      throw new HttpError(400, "Check the category, message and email address.");
    }
    // Only a relative pathname is retained: never store query strings, hashes,
    // arbitrary URLs, or unknown context fields supplied by a client.
    const pageUrl = typeof body?.pageUrl === "string" && /^\/(?!\/)[^?#\s]{0,499}$/.test(body.pageUrl) ? body.pageUrl : null;
    const raw = body?.context && typeof body.context === "object" && !Array.isArray(body.context) ? body.context : {};
    const context = {};
    if (typeof raw.paperId === "string" && /^[a-zA-Z0-9_-]{1,200}$/.test(raw.paperId)) context.paperId = raw.paperId;
    if (Number.isInteger(raw.questionNumber) && raw.questionNumber > 0 && raw.questionNumber <= 10000) context.questionNumber = raw.questionNumber;
    if (raw.source === "pyq" || raw.source === "custom_pdf") context.source = raw.source;

    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new HttpError(503, "Reporting is temporarily unavailable. Please email support@protests.in.");
    const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const header = req.headers?.authorization || req.headers?.Authorization || "";
    let userId = null;
    let planTier = null;
    if (header) {
      if (!header.startsWith("Bearer ") || !header.slice(7).trim()) throw new HttpError(401, "Your session has expired. Sign in again.");
      const { data, error } = await admin.auth.getUser(header.slice(7).trim());
      if (error || !data?.user) throw new HttpError(401, "Your session has expired. Sign in again.");
      userId = data.user.id;
      const profile = await admin.from("profiles").select("plan_tier").eq("id", userId).maybeSingle();
      if (profile.error) throw new HttpError(503, "Reporting is temporarily unavailable. Please try again.");
      planTier = profile.data?.plan_tier ?? null;
    }
    const { data, error } = await admin.rpc("submit_feedback_report", {
      p_user_id: userId, p_email: email || null, p_category: category, p_message: message,
      p_page_url: pageUrl, p_context: context, p_plan_tier: planTier,
    });
    if (error || !data) throw new HttpError(503, "Reporting is temporarily unavailable. Please email support@protests.in.");
    if (data === "rate_limited") throw new HttpError(429, "Too many reports were submitted. Please try again later.");
    if (data !== "ok") throw new HttpError(503, "Reporting is temporarily unavailable. Please try again.");
    return res.status(200).json({ ok: true });
  } catch (error) {
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    console.error("report-issue failed", error);
    return res.status(500).json({ error: "Could not submit the report. Please try again." });
  }
}
