# Vivaha project audit

Date: 7 December 2026. Code audited: `main` at `ebffaec` (before fixes), then re-checked after the fix and redesign commits.

## 1. Architecture

Vivaha is one Cloudflare Worker that serves both the API and the web app (same origin, so no CORS and one deploy).

| Layer | Technology | Where |
|---|---|---|
| Web app (PWA) | React 19, React Router 8, Vite 8 | `apps/web` |
| API | Hono on Cloudflare Workers | `apps/api/src` |
| Database | Cloudflare D1 (SQLite) through Drizzle ORM, 30 tables, 7 migrations | `apps/api/src/db/schema.ts`, `apps/api/migrations` |
| Login | Better Auth with Google only, Cloudflare Turnstile bot check | `apps/api/src/auth` |
| AI | Provider-neutral layer: Groq `openai/gpt-oss-120b` for chat with Gemini fallback; Gemini first for background jobs | `apps/api/src/ai` |
| Memory | 3 layers: raw messages, structured facts (whitelisted keys), rolling chat summaries | `apps/api/src/memory`, `packages/shared/src/memory.ts` |
| Photos | Cloudinary while R2 is off (signed server uploads); R2 when enabled | `apps/api/src/lib/imagestore.ts` |
| Jobs | Cron every 5 min (memory retries, push) and nightly (summaries, deletions, health, rate counter cleanup) | `apps/api/src/jobs/cron.ts` |
| Shared rules | Enums and the memory fact whitelist used by API and web | `packages/shared` |
| CI / deploy | GitHub Actions: `ci.yml` (typecheck, build, tests), `deploy.yml` (manual), `backup.yml` (weekly D1 export), `diagnose-ai.yml` | `.github/workflows` |

There is no Supabase and no row-level security (RLS). Data isolation is enforced in the API: every family route looks up the wedding by the logged-in user's id, and every admin route checks the admin role read fresh from D1 on that request.

### Roles

| Role | How it is set | What it can do |
|---|---|---|
| Guest | Not logged in | Landing page, Learn guides, privacy policy |
| Family (user) | Google login, then the privacy tick box | One wedding per account: chats, memory, plan, quote requests, meetings, contacts, profile, delete my data |
| Admin | Bootstrap email secret, or promoted by another admin | Everything in `/admin`: customers, full chats, memory corrections, vendors, leads, quotes, meetings, Learn, images, change log |
| Vendor | Does not exist (by design for V1) | Vendors have no login; admin manages vendor records |

### Data flow for one chat message

1. Browser sends `POST /api/chats/:chatKey/messages` with its own `clientMsgId`.
2. Checks: login, consent, wedding exists and is not archived, chat not paused, atomic per-family rate counter, spam and prompt-injection rules.
3. The user's message is saved first.
4. The AI gets memory facts, the chat summary and the last 8 messages (never the full history) plus the admin's vendor list for that service.
5. The reply is saved; vendor tags like `[v2]` become vendor cards from the database (never invented).
6. In the background, the extractor turns the message into whitelisted memory facts; the cron job retries failures.

## 2. Pages and routes

### Family app (`apps/web/src/pages`)

| Route | Screen | Login |
|---|---|---|
| `/` | Landing page with the chat box (guest) or family home with "Ask Vivaha" box, countdown, progress, tasks, services | No / Yes |
| `/start` | Privacy tick box, creates the wedding | Yes |
| `/chats` | All conversations (main assistant plus one per service) | Yes |
| `/chats/:chatKey` | A conversation; desktop shows the conversation list beside it | Yes |
| `/services`, `/services/:slug` | Service status, guide, quote requests, shared quotes, book a meeting | Yes |
| `/plan` | Wedding checklist from the date, add own tasks, rituals | Yes |
| `/learn`, `/learn/:slug` | Guides with free-licence photos and credits | No |
| `/notifications` | Updates from staff, push on/off | Yes |
| `/contacts` | Emergency contacts with WhatsApp links | Yes |
| `/my-details` | What Vivaha remembers, with "This is wrong" | Yes |
| `/profile` | Wedding details, phone, delete my data | Yes |
| `/expert` | Ask a Vivaha person to call | Yes |
| `/more`, `/privacy` | Menu, privacy policy | No |
| `/family/:token` | Read-only page shared with relatives | Share link |
| `/admin/*` | Inbox, Customers, Leads, Meetings, Vendors, Learn, Images, Change log | Admin |

### API (`apps/api/src/routes`)

`/api/me`, `/api/wedding`, `/api/dashboard`, `/api/chats`, `/api/memory`, `/api/plan`, `/api/learn`, `/api/contacts`, `/api/notifications`, `/api/share`, `/api/images`, `/api/services/:slug`, `/api/leads`, `/api/meetings`, `/api/admin/*`, `/api/internal/backup`, `/api/demo/*` (preview mode only), `/api/config`, `/api/health`, `/api/auth/*` (Better Auth).

## 3. Existing features (verified)

- Google login, session on every device, privacy consent, delete-my-data with a 7-day grace period.
- Main assistant chat plus 11 service chats, each with its own memory and one shared wedding memory.
- Replies in English, Thanglish or Tamil script, and a remembered reply language.
- Memory: whitelisted facts, admin corrections the AI cannot overwrite, "This is wrong" flags, change history, nightly summaries.
- Vendor cards in chat from the admin's list only: name, area, usual budget, sample photos, "Get a quote" with explicit consent. Families never see phone numbers.
- Concierge quote flow: lead with lead score, staff alert, quote summary, "shared on WhatsApp", meeting requests.
- Wedding plan checklist, rituals, emergency contacts, family share link, push notifications.
- Admin: inbox, customers with full chats, memory editing, AI notes, block/unblock, archive, vendors with partner status, Learn editor, image library, audit log.
- Abuse protection: per-minute and per-hour limits, repeated text, prompt-injection patterns, pauses with admin alerts, Turnstile on login.

## 4. Missing features (from the brief)

warah chose "only fixes and redesign" on 7 Dec 2026, so these stay out for now. They were outside the V1 rules already.

| Brief item | State |
|---|---|
| Vendor registration, approval, dashboard, packages, availability, portfolio uploads by vendors | Not built (no vendor login in V1). Admin manages vendors and images. |
| Customer accepts/rejects a quotation in the app, bookings, cancellations, booking history | Not built. Quotes are summarised by staff and shared on WhatsApp; status is set by admin (Not started → Completed). |
| Commission settings, calculation and dashboard; payments | Not built. |
| Admin sending text and images into a customer's chat | Not built. Admin can read every chat and add notes for the AI. |
| Password login and forgot password | Not applicable: Google login only, by design. |
| Image attachment in chat, streaming replies, new free-form conversations | Not built: chat is text-only in V1, replies arrive whole, conversations are fixed (one main plus one per service). |
| Reviews | Planned as post-wedding vendor ratings (table exists, no screens yet). |

## 5. Problems found

Backend audit (full detail in the Claude Doc "Vivaha backend audit"):

| # | Priority | Problem |
|---|---|---|
| C1 | Critical | GitHub repo is public; the weekly backup would publish the whole database as a downloadable artifact |
| H1 | High | Memory extraction jammed forever when a list fact was full |
| H2 | High | Parallel messages beat the 8-per-minute chat limit |
| H3 | High | Retrying a "busy" message skipped every abuse check |
| H4 | High | Six "(Demo)" vendors were live and accepted real quote requests |
| M1 | Medium | Archived weddings could still chat, ask for quotes and book meetings |
| M2 | Medium | Clearing a profile field left the old value in AI memory |
| M3 | Medium | Saving a budget band wiped the amount said in chat |
| M4 | Medium | No write limit outside chat (one script could use up D1's free writes) |
| M5 | Medium | Delete-my-data left personal text in the audit log |
| M6 | Medium | Backup report secrets probably missing |
| L1–L7 | Low | No security headers on web pages; quotes for any vendor id; push to any URL; duplicate quote notification; global preview lockout; ~55 s worst-case AI wait; admin chat reads not logged |

UI audit:

- The old light ivory/maroon look did not match warah's new direction (warm blacks and subtle gold; later: no blue or purple at all).
- The landing page asked visitors to log in before they could type anything; the chat was not the first thing on screen.
- Emoji were used as icons in navigation and buttons; system fonts only.
- The chat screen had no conversation list on desktop, a plain "typing…" line, and no way to retry an unanswered message after a refresh.
- No browser tests existed.
