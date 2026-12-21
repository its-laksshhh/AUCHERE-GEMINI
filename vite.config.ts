import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import { componentTagger } from "lovable-tagger";

/**
 * Ensures local .env values for VITE_SUPABASE_* take precedence over stale
 * container-level environment variables without hardcoding any credentials.
 */
function applyLocalSupabaseEnvOverrides(): Record<string, string> {
  const envPath = path.resolve(__dirname, ".env");
  const define: Record<string, string> = {};
  if (!fs.existsSync(envPath)) return define;

  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
    if (key.startsWith("VITE_SUPABASE_") && val) {
      process.env[key] = val;
      define[`import.meta.env.${key}`] = JSON.stringify(val);
    }
  }
  return define;
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const supabaseDefine = applyLocalSupabaseEnvOverrides();

  return {
    define: supabaseDefine,
    server: {
      host: "0.0.0.0",
      port: 3000,
      allowedHosts: true,
      hmr: {
        overlay: false,
      },
    },
    plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
  };
});
