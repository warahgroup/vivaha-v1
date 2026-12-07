# Vivaha test report

Date: 7 December 2026. All runs below were executed on the code in this commit. Nothing was run against the live site, no real messages were sent to anyone, no vendors were contacted and no payments were made.

## How to run

```sh
pnpm test                    # API + shared tests (Workers runtime, local D1)
pnpm -r typecheck
# Browser tests: start a local Worker in preview mode first
#   apps/api/.dev.vars: AI_PROVIDER=demo, DEMO_MODE=on, DEMO_PASSCODE=<any>, WEB_ORIGIN=http://localhost:8787
pnpm build && cd apps/api && pnpm db:migrate:local && pnpm db:seed-demo:local && pnpm dev
E2E_PASSCODE=<same passcode> pnpm e2e
```

## Results

| Suite | Result |
|---|---|
| Shared package tests | 7 / 7 passed |
| API tests (19 files) | 173 / 173 passed |
| Type check (3 packages) | Clean |
| Web build | Clean |
| Browser tests, 5 scenarios × 3 screen sizes | 15 / 15 passed |
| GitHub Actions CI | **Blocked**: the CI run for `7320d15` ended in `startup_failure` with no jobs started, and no run appeared for `1ac415a`. Nothing in the workflow files changed; this points to a GitHub account or Actions setting. Local results above are the evidence until CI runs again. |

## Scenarios

| Brief scenario | Status | How it was tested |
|---|---|---|
| A. Customer wedding planning | **Passed** (preview login instead of Google) | Browser test: landing page → tap "Show catering options." → sign in → chat opens and sends the message → reply shows what Vivaha remembers and vendor cards from the database → "Get a quote" → consent → "Vivaha staff will contact…". No phone numbers in cards. Phones, tablets and desktops. |
| B. Vendor onboarding | **Not applicable** | No vendor login in V1 (warah's decision, 7 Dec 2026). Admin adds vendors and photos; covered by API tests in `vendors.test.ts` and `extras.test.ts`. |
| C. Enquiry and quotation | **Partly passed** | Enquiry (lead), admin alert, staff quote, "shared on WhatsApp", family sees it, AI knows it: API tests. Vendor replying and customer accepting a quote in the app are not built. |
| D. Commission | **Not applicable** | No commission or booking records exist in V1. |
| E. Returning customer | **Passed** | Browser test: log in again, chat history is there, survives a refresh, "My wedding details" shows remembered facts, switching conversations keeps them separate. API tests check memory reaches the AI after many messages and is never mixed between families. |
| F. Admin chat (send text and image) | **Not applicable** | Admin can read full chats (now logged); sending into a chat is not built. |
| G. Security | **Passed** | Browser test: guest gets 401 on chats and admin API; family gets 403 on admin API; `/admin` shows "Admins only". API tests: another family's ids return 404, admin role read from D1 each request, blocked users stopped, uploads admin-only. |
| Audit regressions | **Passed** | `audit-fixes.test.ts`: full memory list, 20 parallel sends (≤ 8 accepted), retry cap (4 AI calls then 429), demo vendors hidden and refused, quotes only for shown vendors, archived wedding refused, cleared field forgotten, budget merge, write limit, audit log scrubbed, quote shared once, chat read logged, AI deadline. |
| Every family screen | **Passed** | Browser test opens 14 screens at 3 sizes: no errors, no error boxes, no sideways scrolling. |

## Not tested (blocked)

| What | Why |
|---|---|
| Real Google login end to end | Needs warah's own Google account on a phone or normal Chrome. The automated browser fails Turnstile (600010). |
| Real AI replies (Groq, Gemini) and Tamil-script replies from the real model | Local tests use the offline demo AI and a fake provider; the keys exist only in Cloudflare secrets. Language rules are covered by `language.test.ts`. |
| Live site after these changes | Deploying to production needs warah's go-ahead (see `VIVAHA_REMAINING_ISSUES.md`). |
| Photos on the landing page | Photos live in Cloudinary; the local Worker has none, so local screenshots show the plain tiles. They will show on the live site. |
| CPU time on the free 10 ms plan | Only measurable on the live Worker (Workers Logs). |

## Screenshots

In `docs/screenshots/` (local preview data, offline demo AI):

- `landing-desktop.png`, `landing-tablet.png`, `landing-mobile.png`: chat-first landing.
- `chat-desktop.png`, `chat-tablet.png`, `chat-mobile.png`: a reply with vendor cards and a requested quote.
- `home-family-mobile.png`: family home with the "Ask Vivaha" box.
- `admin-vendors.png`: admin vendor list in the new theme.
