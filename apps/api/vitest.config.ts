import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
  const demoSeed = await readD1Migrations(path.join(import.meta.dirname, "seed"));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          // An empty extra database, to test migrations step by step on real data.
          d1Databases: { MIGRATION_DB: "migration-test-db" },
          bindings: {
            TEST_MIGRATIONS: migrations,
            TEST_DEMO_SEED: demoSeed,
            // Fake values for tests only. Real ones live in Cloudflare secrets.
            BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-123",
            GOOGLE_CLIENT_ID: "test-google-client-id",
            GOOGLE_CLIENT_SECRET: "test-google-client-secret",
            BOOTSTRAP_ADMIN_EMAIL: "Owner@Example.com",
            BACKUP_WEBHOOK_SECRET: "test-backup-secret",
            // Pin these so a local .dev.vars never changes test behaviour.
            WEB_ORIGIN: "http://localhost:5173",
            BETTER_AUTH_URL: "http://localhost:8787",
            AI_PROVIDER: "gemini",
            DEMO_MODE: "off",
            CLOUDINARY_URL: "",
          },
        },
      }),
    ],
    test: { setupFiles: ["./test/setup.ts"] },
  };
});
