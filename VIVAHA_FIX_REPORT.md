# Vivaha fix report

Date: 7 December 2026. Commits on `main`: `7320d15` (backend fixes), `1ac415a` (redesign and browser tests), then this report.

No database migration was needed: every fix uses existing tables (`rate_counters` already existed). No production data was changed.

## Backend fixes

| # | Problem | Root cause | Fix | Files |
|---|---|---|---|---|
| H1 | Memory jammed when a list was full | Adding an 11th/21st item failed the whitelist check inside `applyFacts`, which threw outside `recordFailure`, so the message stayed `pending` and the cron retried it every 5 minutes forever | A full list now drops its oldest item; any write error is counted by `recordFailure` (gives up after 3 tries and alerts staff) | `apps/api/src/memory/extract.ts`, `packages/shared/src/memory.ts` (`LIST_MAX_ITEMS`) |
| H2 | Parallel sends beat 8/minute | The limit read a count and then inserted, so simultaneous requests all saw the old count | Atomic counter: one D1 upsert that only counts while under the limit (`takeToken`) | `apps/api/src/lib/ratelimit.ts`, `apps/api/src/routes/chats.ts` |
| H3 | Retries skipped abuse checks | A resend with the same `clientMsgId` jumped straight to the AI | At most 3 AI retries per message per hour, and each retry uses the per-minute budget | `apps/api/src/routes/chats.ts`, `apps/api/src/abuse/rules.ts` |
| H4 | Demo vendors live | Chat context, vendor cards and `POST /api/leads` checked only `active` | Sample (`is_demo`) vendors are left out of chat and refused for quotes unless preview mode is on. Database rows untouched. | `apps/api/src/chat/context.ts`, `apps/api/src/chat/vendorCards.ts`, `apps/api/src/routes/services.ts` |
| M1 | Archived weddings still active | No `archivedAt` check | Chat, quote requests and meetings refuse an archived wedding | `chats.ts`, `services.ts` |
| M2 | Cleared field stayed in memory | Only non-empty fields were written to memory | Clearing a field deletes its memory fact (unless staff set it) | `apps/api/src/routes/wedding.ts` |
| M3 | Band wiped chat budget | Profile wrote `{band}` over the whole budget fact | Band is merged into the existing value | `wedding.ts` |
| M4 | No write limit outside chat | Only chat had limits | Middleware: 60 writes/minute per person (staff 300) on every API write | `apps/api/src/index.ts`, `ratelimit.ts` |
| M5 | Audit log kept personal text | Delete removed rows that cascade, but `audit_log` has no wedding link | On final delete, before/after text is cleared from audit rows tied to that person's wedding, facts, notes, leads, meetings and quotes (ids kept) | `apps/api/src/jobs/cron.ts` |
| L1 | No headers on web pages | Static files bypass the Worker | `_headers` file: CSP, `frame-ancestors 'none'`, X-Frame-Options, nosniff, Referrer-Policy, HSTS | `apps/web/public/_headers` |
| L2 | Quotes for any vendor id | Only `active` was checked | The vendor must have appeared as a card in that family's chat | `services.ts` |
| L3 | Push to any URL | Only `https://` was checked | Known push services only, at most 5 devices per person | `apps/api/src/routes/notifications.ts` |
| L4 | Duplicate quote notification | No "already shared" check | Second "shared" is a no-op | `apps/api/src/routes/admin/vendors.ts` |
| L6 | ~55 s before "busy" | Each fallback had its own timeout | One 25 s budget across all providers (`deadline`, `timeLeft`) | `apps/api/src/ai/provider.ts`, `groq.ts`, `gemini.ts`, `chats.ts` |
| L7 | Chat reads not logged | No audit row | Opening a customer's chat writes `chat_read` to the change log | `apps/api/src/routes/admin/customers.ts` |
| – | Rate counters would grow | New counters | Nightly job deletes windows older than a day | `cron.ts` |

## UI and chat fixes

| Problem | Fix | Files |
|---|---|---|
| Chat not the first thing on the landing page; login asked before typing | New landing: headline, the chat box with Vivaha's greeting, the six suggested prompts and a send button above the fold on phones. The typed message is kept on the device (30 min) through Google login and sent automatically when chat opens. | `apps/web/src/pages/Home.tsx`, `apps/web/src/composer.tsx` |
| Old light theme | Night theme from four warm blacks in warah's swatch (Carbon Black, Licorice, Midnight Black, Smoke Black), no blue anywhere, gold only for brand and main actions; themed focus rings, selection, scrollbars, date pickers | `apps/web/src/styles.css`, `index.html`, `manifest.webmanifest`, `icon.svg` |
| System fonts | Self-hosted Fraunces (headings), Manrope (text), Noto Sans Tamil (Tamil script) | `apps/web/src/main.tsx`, `apps/web/package.json` |
| Emoji as icons | One drawn icon set and a Vivaha mark | `apps/web/src/icons.tsx`, pages |
| Chat screen | Conversation list beside the chat on desktop, Vivaha avatar replies, animated typing dots, suggested prompts in an empty chat, auto-growing message box, "Ask again" for a message the AI never answered (survives refresh, no duplicate), single pause notice | `apps/web/src/pages/Chats.tsx`, `apps/api/src/routes/chats.ts` (`clientMsgId` in the user's own messages) |
| Vendor cards | Photo strip, area with a pin, about text, gold budget, "Sample" badge for preview data | `Chats.tsx` |
| Family home | "What should we plan next?" chat box at the top, sends straight into chat | `Home.tsx` |
| Landing imagery | Guides list returns one cover photo with its free-licence credit; used for the hero and service tiles | `apps/api/src/routes/learn.ts` |
| Mobile bottom bar | Chat tab stands out; desktop gets a top menu instead | `apps/web/src/layout.tsx` |
| Loading states | Spinner with text instead of plain "Loading…" | `apps/web/src/ui.tsx` |

## Verification

- API and shared tests: 180 of 180 pass (`pnpm test`), including the new `apps/api/test/audit-fixes.test.ts` (13 tests, one per bug above).
- Type check clean (`pnpm -r typecheck`), web build clean.
- Browser tests: 15 of 15 pass on mobile (390×844), tablet (820×1180) and desktop (1440×900) against a local Worker in preview mode (`pnpm e2e`).
- See `VIVAHA_TEST_REPORT.md` for each scenario.
