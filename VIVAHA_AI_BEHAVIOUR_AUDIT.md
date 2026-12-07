# Vivaha AI: conversation behaviour audit

Date: 7 December 2026. Code inspected at commit b7723a3, before any changes.

Where the chat AI lives:

- `apps/api/src/chat/prompt.ts` holds the system rules (`SYSTEM_RULES`) and `buildSystem()`, which adds memory, vendors, statuses, quotes and the summary as labelled data blocks.
- `apps/api/src/chat/context.ts` decides what the AI sees for one reply: memory facts, the chat summary and the last 8 messages.
- `apps/api/src/memory/*` handles fact extraction after each reply, whitelisted keys, and summaries of older chat.
- `apps/api/src/chat/vendorCards.ts` turns `[vN]` tags into vendor cards and `[switch:slug]` into the "switch chat" buttons.
- `apps/api/src/routes/chats.ts` covers abuse checks, the AI call (Groq `openai/gpt-oss-120b` with Gemini fallback, 600 output tokens), phone-number scrubbing and canned replies.
- `apps/web/src/richtext.tsx` renders bold text and lists in replies (added in b7723a3).

## Existing vs required

| # | Required behaviour | Before | Verdict |
|---|---|---|---|
| 1 | Talk like a real, warm wedding planner, adapt to mood, avoid scripts | One line: "Warm, short (2 to 5 sentences), practical." No guidance on mood, tone variety or avoiding support-script phrases. | Partial |
| 1 | No repeated greetings | Nothing. The AI saw 8 recent messages but was never told it had already greeted. | Missing |
| 2 | Don't end every message with a question | Nothing. "Ask at most one question at a time" quietly encouraged a question in every reply. The injection canned reply also ended with a question. | Missing |
| 3 | Ask only for genuinely missing info, one at a time, never re-ask | "Ask at most one question" and "If something is not known, ask instead of guessing". The AI was never told what was still unknown, and never told that the city is always Thanjavur. | Partial |
| 3/7 | Use saved details from other chats | The main chat saw only wedding-level facts. A preference said in the Decoration chat (for example "traditional") was invisible in the main chat once it left the last 8 messages. | Bug |
| 4 | Straightforward: simple question gets a simple answer, vendors shown directly | Vendors were shown only when asked (correct), but nothing said to show them without asking qualifying questions first. Length was fixed at "2 to 5 sentences". | Partial |
| 5 | Language matching: English, Tamil script, Thanglish, mixed; remember a requested language | Done well: style mirroring, saved `reply_language` fact, "Tamil la pesu" means Thanglish. Missing: "don't switch language mid-chat" and examples of Thanglish input. | Mostly works (kept) |
| 6 | Highlight key details sparingly | No formatting guidance. Replies with `**` showed raw asterisks until b7723a3 added the renderer. Memory lists were sent to the AI as raw JSON (`["Decoration 1"]`). | Missing |
| 7 | Memory per customer, never mixed | Memory facts, summary and recent messages are all read by `weddingId` of the logged-in user (tested). | Works (kept) |
| 8 | Examples A to E (exploring, direct vendor ask, budget, "are you free?", booking) | A, B and C partially covered. D: no rule to say it is an AI. E: no rule that the AI cannot book. Booking means "Get a quote" or a meeting. | Partial |
| 9 | Guardrails: no invented vendors/prices, no fake confirmations, no prompt leaks, no vendor promises, no pressure | Most were present: only vendors from VENDORS, no price promises, statuses only from SERVICE STATUS, phone numbers scrubbed, injection filter, no rule reveal. Missing: "never say a request was sent" and "you cannot book or notify", no rule against pressure or sales talk, nothing on vendor promises. | Partial |
| 10 | Response style: short, no filler, no repetitive openings and closings, no fixed structure | Only the length rule. | Partial |
| 11 | Tested in all the listed situations | Unit tests covered language rules and memory recall with a fake AI only. There was no scripted test against the real model. | Missing |

## Not changed, on purpose (V1 rules)

- Prices: the AI shows only a vendor's "usual budget" range set by admin, never raw prices, packages or phone numbers.
- Booking: there are no confirmed bookings in V1. Booking means a quote request with the family's permission, a meeting request, and Vivaha staff following up.
- Language memory: the existing rule (saved reply language, Thanglish versus Tamil script) is kept word for word where tests depend on it.
