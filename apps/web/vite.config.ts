import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In dev, the API runs with `pnpm --filter @vivaha/api dev` on :8787 and Vite proxies /api to it.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { "/api": "http://localhost:8787" } },
  build: { outDir: "dist", sourcemap: false },
});
