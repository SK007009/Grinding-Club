import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// Server-only keys the dev process needs (e.g. api/parse-pdf.js). Vite only
// exposes VITE_* to the client, so mirror these from .env into process.env.
const SERVER_ENV_KEYS = [
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "VISION_PROVIDER",
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "GROQ_API_KEY",
  "GROQ_VISION_MODEL",
] as const;

function bridgeServerEnv(mode: string) {
  const env = loadEnv(mode, process.cwd(), "");
  for (const key of SERVER_ENV_KEYS) {
    if (env[key] !== undefined && process.env[key] === undefined) {
      process.env[key] = env[key];
    }
  }
  // Keep the dev process on the same default as api/parse-pdf.js.
  process.env.GEMINI_MODEL =
    process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
}

// Static client only: PYQ banks are fetched as JSON chunks from a CDN (R2),
// and Supabase is reached directly from the browser with the public anon key.
export default defineConfig(({ mode }) => {
  bridgeServerEnv(mode);

  return {
    plugins: [react()],
    server: {
      host: "127.0.0.1",
      port: 5173,
    },
    build: {
      outDir: "dist",
      sourcemap: false,
    },
  };
});
