# Going live on Cloudflare (free plan)

Do these once, in order. Anything marked **secret** is pasted only into Cloudflare or GitHub, never into code or chat.

## 1. Cloudflare account and database
1. Sign up at dash.cloudflare.com (free plan).
2. On your computer, in `apps/api`: `pnpm wrangler login`
3. `pnpm wrangler d1 create vivaha` and copy the `database_id` it prints into `apps/api/wrangler.jsonc` (replace the zeros).
4. `pnpm wrangler r2 bucket create vivaha-images` and `pnpm wrangler r2 bucket create vivaha-backups`
   (R2 needs a card on file even on the free tier; usage stays free at this size.)
5. `pnpm db:migrate:remote` then, for demo data, `pnpm db:seed-demo:remote`.
6. In `wrangler.jsonc` set `APP_ENV` to `production`, and `BETTER_AUTH_URL` and `WEB_ORIGIN` to your address, e.g. `https://vivaha-api.<your-subdomain>.workers.dev`.

## 2. Google login
1. console.cloud.google.com → new project "Vivaha" → APIs & Services → OAuth consent screen (External, app name Vivaha).
2. Credentials → Create OAuth client ID → Web application.
   - Authorised JavaScript origin: your address from step 1.6
   - Authorised redirect URI: `<your address>/api/auth/callback/google`
3. Save the client ID and client secret as secrets (step 4).

## 3. Bot protection (Turnstile)
dash.cloudflare.com → Turnstile → Add site (your address). Put the **site key** in `wrangler.jsonc` vars as `TURNSTILE_SITE_KEY`; the **secret key** goes in step 4.

## 4. Secrets (run each in `apps/api`, paste the value when asked)
```
pnpm wrangler secret put BETTER_AUTH_SECRET      # any long random string: openssl rand -base64 32
pnpm wrangler secret put GOOGLE_CLIENT_ID
pnpm wrangler secret put GOOGLE_CLIENT_SECRET
pnpm wrangler secret put BOOTSTRAP_ADMIN_EMAIL   # the Google email that becomes the first admin
pnpm wrangler secret put TURNSTILE_SECRET
pnpm wrangler secret put GEMINI_API_KEY          # from aistudio.google.com
pnpm wrangler secret put VAPID_PUBLIC_KEY        # push keys: npx web-push generate-vapid-keys
pnpm wrangler secret put VAPID_PRIVATE_KEY
pnpm wrangler secret put VAPID_SUBJECT           # mailto:<your admin email>
pnpm wrangler secret put BACKUP_WEBHOOK_SECRET   # another long random string
```

## 5. Deploy
From the repo root: `pnpm deploy`. Open the address, log in with the admin Google account, and open `/admin`.

## 6. Weekly backup (GitHub Actions)
In the GitHub repo → Settings → Secrets and variables → Actions, add:
`CLOUDFLARE_API_TOKEN` (token with D1 edit + R2 edit), `CLOUDFLARE_ACCOUNT_ID`, `BACKUP_WEBHOOK_SECRET` (same as step 4), `VIVAHA_URL` (your address).
Then Actions → "Weekly database backup" → Run workflow once to check it. If a backup fails or is missing for 8 days, the admin Inbox shows an alert.

## Before real families use it
- Read and approve the privacy policy text (`apps/web/src/pages/Privacy.tsx`).
- The free Gemini key may use chats to improve Google's models. Switch to a paid key before real families chat.
- Add the muhurtham calendar (dates to avoid) so the date warning works.
