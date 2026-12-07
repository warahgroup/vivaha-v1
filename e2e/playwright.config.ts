import { defineConfig } from "@playwright/test";

/**
 * Browser tests of the whole app, run against a local Worker in preview mode:
 *   cd apps/api && pnpm dev            (with .dev.vars: AI_PROVIDER=demo, DEMO_MODE=on, DEMO_PASSCODE=...)
 *   E2E_PASSCODE=... pnpm e2e
 * Never point these at the live site: they log in as the demo family and send messages.
 */
export default defineConfig({
  testDir: ".",
  timeout: 60_000,
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE ?? "http://localhost:8787",
    launchOptions: process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME, args: ["--no-sandbox"] } : {},
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "mobile", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
