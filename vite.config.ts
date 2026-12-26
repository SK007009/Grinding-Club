import { defineConfig, loadEnv, type Plugin } from "vite";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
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
  "PRO_WEBHOOK_SECRET",
  "PRO_WEBHOOK_TOLERANCE_SECONDS",
] as const;

const API_ROUTES: Record<string, string> = {
  "/api/parse-pdf": "parse-pdf.js",
  "/api/fetch-p99": "fetch-p99.js",
  "/api/audit-difficulty": "audit-difficulty.js",
  "/api/pro-webhook": "pro-webhook.js",
  "/api/report-issue": "report-issue.js",
};

/**
 * Vite serves the same API handlers in development that Vercel serves in
 * production, so `npm run dev` and a deployed build share one contract.
 */
function apiDevMiddleware(): Plugin {
  return {
    name: "local-api-handlers",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? "").split("?")[0];
        const file = API_ROUTES[pathname];
        if (!file) {
          next();
          return;
        }

        // Vercel augments Node's response with status()/json(); Vite does not.
        // Add the same tiny adapter so both runtimes execute one handler.
        const apiRes = res as typeof res & {
          status?: (code: number) => typeof res;
          json?: (body: unknown) => typeof res;
        };
        if (typeof apiRes.status !== "function") {
          apiRes.status = (code) => {
            res.statusCode = code;
            return apiRes;
          };
        }
        if (typeof apiRes.json !== "function") {
          apiRes.json = (body) => {
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify(body));
            return apiRes;
          };
        }

        void (async () => {
          try {
            const module = await import(
              /* @vite-ignore */ pathToFileURL(
                resolve(process.cwd(), "api", file),
              ).href
            );
            await module.default(req, apiRes);
          } catch (error) {
            console.error(`[api] ${pathname} failed:`, error);
            if (!res.writableEnded) {
              res.statusCode = 500;
              res.setHeader("Content-Type", "application/json; charset=utf-8");
              res.end(JSON.stringify({ error: "Unexpected API error." }));
            }
          }
        })();
      });
    },
  };
}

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
    plugins: [react(), apiDevMiddleware()],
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
