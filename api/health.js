/**
 * GET /api/health
 *
 * Diagnostic endpoint for deployment checks. It reports only booleans, never
 * secret values, so it is safe to call from the browser or a Vercel health check.
 */
export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    res.setHeader("Allow", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    return res.status(204).end();
  }

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET, OPTIONS");
    return res.status(405).json({
      ok: false,
      error: "Method not allowed. Use GET.",
    });
  }

  const supabaseUrl =
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";

  return res.status(200).json({
    ok: true,
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    env: {
      supabaseUrl: Boolean(supabaseUrl),
      supabaseServiceRole: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
      geminiApiKey: Boolean(process.env.GEMINI_API_KEY),
      groqApiKey: Boolean(process.env.GROQ_API_KEY),
    },
  });
}
