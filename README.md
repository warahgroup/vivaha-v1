# Vivaha

AI wedding planner for Thanjavur. Cloudflare free plan: React + Vite PWA, Hono API on Workers, D1 (Drizzle), R2, Cron.

Plan: see the "Vivaha V1 build plan" doc.

## Layout

- `apps/api` Hono Worker: API, cron jobs, D1 schema and migrations
- `apps/web` React PWA (later step)
- `packages/shared` enums and the memory fact whitelist, shared by API and web

## Commands

```sh
pnpm install
pnpm test                 # all tests (API tests run inside the Workers runtime with a local D1)
pnpm typecheck
cd apps/api
pnpm db:generate          # new migration after editing src/db/schema.ts
pnpm db:migrate:local     # apply migrations to the local D1
pnpm db:seed-demo:local   # add demo vendors and Learn articles (marked Demo)
```

Secrets never go in the repo. Local: `apps/api/.dev.vars`. Production: `wrangler secret put NAME`.
