# Going live (Cloudflare free plan, deployed from GitHub)

Keys are pasted only into GitHub secrets (repo → Settings → Secrets and variables → Actions). Never in code or chat.
After adding or changing a secret, run Actions → **Deploy to Cloudflare** → Run workflow. It is safe to run any number of times.

## Part 1: get the live link (about 10 minutes)
1. Make a free account at dash.cloudflare.com.
2. Open **Workers & Pages** once and accept the free plan, so you get a `<name>.workers.dev` address.
3. Open **R2 Object Storage** once and enable it (free up to 10 GB; Cloudflare may ask for a card, nothing is charged at this size).
4. Copy your **Account ID** (right side of the Workers & Pages page).
5. My Profile → API Tokens → Create Token → template **Edit Cloudflare Workers** → add permission **Account · D1 · Edit** → Create. Copy the token.
6. In GitHub add secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, then run the deploy.
   The live link is `https://vivaha-api.<name>.workers.dev` (shown at the end of the run).
   The workflow creates the database, storage, login secret and push keys itself.

At this point the home page and Learn work. Login needs Part 2.

## Preview mode (check every flow before setting up Google)
Add GitHub secret `DEMO_PASSCODE` (any word you choose) and run the deploy. The login button then asks for that passcode and lets you
enter as an example family or as the admin. Chat gives sample replies until a Gemini key is added.
**Before real launch:** add GitHub variable `DEMO_MODE` = `off` and run the deploy. Demo logins stop working at once.

## Part 2: Google login, bot check and AI
1. **Turnstile** (dash.cloudflare.com → Turnstile → Add widget, hostname = your workers.dev address).
   Site key → GitHub **variable** `TURNSTILE_SITE_KEY`. Secret key → GitHub secret `TURNSTILE_SECRET`.
2. **Google login** (console.cloud.google.com → APIs & Services → OAuth consent screen: External, name Vivaha; then Credentials → OAuth client ID → Web application).
   - Authorised JavaScript origin: your live link
   - Authorised redirect URI: `<live link>/api/auth/callback/google`
   Secrets: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `BOOTSTRAP_ADMIN_EMAIL` (the Google email that becomes admin).
3. **AI**: key from aistudio.google.com → secret `GEMINI_API_KEY`. The deploy tests which Gemini models the key can use and picks working ones (see the "Pick Gemini models" step). To force a model, set the GitHub variable `AI_CHAT_MODEL` or `AI_LIGHT_MODEL`. If Google later closes the chat model, the app falls back to the light model by itself.
4. Run the deploy again. Log in with the admin email and open `/admin`.

## Photos without R2: Cloudinary (free, no card)
1. Sign up at cloudinary.com (free plan).
2. Dashboard → **API Keys** (or Settings → API Keys) → copy the **API environment variable**, which looks like
   `CLOUDINARY_URL=cloudinary://<key>:<secret>@<cloud name>`. Copy only the part after `CLOUDINARY_URL=`.
3. Add it as GitHub secret `CLOUDINARY_URL` and run the deploy. Photo upload in admin switches on.
When R2 is turned on later, new photos go to R2 and old Cloudinary photos keep working.

## Part 3: weekly backup
Add secrets `BACKUP_WEBHOOK_SECRET` (any long random text) and `VIVAHA_URL` (your live link), run the deploy once more, then Actions → Weekly database backup → Run workflow to check it.

## Before real families use it
- Read and approve the privacy policy text (`apps/web/src/pages/Privacy.tsx`).
- The free Gemini key may let Google use chats to improve its models. Use a paid key before real families chat.
- Add the muhurtham calendar (dates to avoid) so the date warning works.
