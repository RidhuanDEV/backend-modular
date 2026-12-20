import { fileURLToPath } from "node:url";
import vue from "@vitejs/plugin-vue";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "BACKEND_");
  const target = env["BACKEND_URL"] ?? "http://127.0.0.1:8080";
  // One origin for the page and the API, as in production. No CORS is needed
  // and the refresh cookie stays first-party.
  const proxy = { "/api": { target } };

  return {
    plugins: [vue()],
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    server: { port: 5173, strictPort: true, proxy },
    preview: { port: 4173, strictPort: true, proxy },
    test: { environment: "jsdom", setupFiles: "./src/core/test/setup.ts" },
  };
});
