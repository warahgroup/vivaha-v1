# Vivaha

AI wedding planner for Thanjavur. Cloudflare free plan: React + Vite PWA, Hono API on Workers, D1 (Drizzle), R2, Cron.

Plan: see the "Vivaha V1 build plan" doc.

## Layout

- `apps/api` Hono Worker: API, cron jobs, D1 schema and migrations
- `apps/web` React PWA (family app + admin at `/admin`), served by the same Worker
- `packages/shared` enums and the memory fact whitelist, shared by API and web

## Commands

```sh
pnpm install
pnpm test                 # all tests (API tests run inside the Workers runtime with a local D1)
pnpm typecheck
pnpm e2e                  # browser tests (mobile, tablet, desktop) against a local Worker in preview mode; see VIVAHA_TEST_REPORT.md
cd apps/api
pnpm db:generate          # new migration after editing src/db/schema.ts
pnpm db:migrate:local     # apply migrations to the local D1
pnpm db:seed-demo:local   # add demo vendors and Learn articles (marked Demo)
```

## Run it on your computer

```sh
cp apps/api/.dev.vars.example apps/api/.dev.vars   # AI_PROVIDER=demo works with no AI key
cd apps/api && pnpm db:migrate:local && pnpm db:seed-demo:local && cd ../..
pnpm build                                          # builds the web app into apps/web/dist
pnpm --filter @vivaha/api dev                       # open http://localhost:8787
```

For live editing of screens, also run `pnpm --filter @vivaha/web dev` and open http://localhost:5173 (set WEB_ORIGIN to it in .dev.vars).

Going live: see [docs/GO-LIVE.md](docs/GO-LIVE.md).

Secrets never go in the repo. Local: `apps/api/.dev.vars`. Production: `wrangler secret put NAME`.
