# Vivaha AI: behaviour fix report

Date: 7 December 2026. See VIVAHA_AI_BEHAVIOUR_AUDIT.md for what was found before these changes.

## What changed

**Prompt rules** (`apps/api/src/chat/prompt.ts`, `SYSTEM_RULES`, edited in place with no second prompt):

- The AI talks like a friendly planner and matches the family's mood. Replies are 1 to 3 sentences by default.
- It greets only once. No "Great question", no filler compliments, no sales talk or pressure.
- Most replies don't end with a question. It asks one question at most, only for a detail that is really missing, never for something already in memory, and never the city.
- It shows vendors only when asked, and then straight away. Every named vendor gets its card tag, and vendors are described only from the data. It never names a hall or business outside the list. If no vendor or budget is known, it says so and never guesses.
- Booking is honest: the AI can't book, send or notify anyone. It points to "Get a quote", "Book a meeting" or "Contact Expert".
- It says it is an AI when asked.
- Bold is used only for key facts, and lists only for 3 or more items.
- The Thanglish, Tamil and English rules were kept and extended with examples.

**Logic** (`context.ts`, `vendorCards.ts`, `memory/store.ts`):

- Turn hints: whether this is the first reply, and whether the last reply ended with a question (if so, the next reply avoids one).
- A "NOT KNOWN YET" line lists the missing core details (date, budget, guests, venue).
- The writing style is detected from each message (`writingStyle`). A short language reminder is added after the user's message, for the model only, unless a saved reply language overrides it. This fixed replies to Thanglish drifting into English.
- The main chat now sees details saved in service chats, for example the decoration style.
- Memory lists are shown to the model as plain text, not JSON.
- Output clean-up: invisible characters are stripped (one hid a switch tag), and tags written as `([v1])` or `**[v1]**` are removed cleanly.

## Tests

- Unit tests: 186 API + 7 shared pass. The new `test/ai-behaviour.test.ts` covers the rules, missing-detail list, turn hints, style detection, the language note, cross-chat memory with no mixing between families, and tag clean-up.
- Real model (Groq openai/gpt-oss-120b, real prompt): the "AI behaviour check" workflow runs 12 scripted conversations, 36 replies in total. They cover English, Tamil script, Thanglish, mixed, short messages, a 10-turn chat, a returning family, saved details, missing details, vendor search and booking, phone-number and prompt-leak attempts, and a service with no vendors. Transcripts are in docs/ai-checks/.

| Run | Ended with a question | Automatic warnings | Notable problems found and fixed |
|---|---|---|---|
| 1 | n/a (most calls hit Groq's free limit) | — | made-up hall names |
| 2 | 6/36 (17%) | 3 | Thanglish drifted to English; vendors shown unasked |
| 4 | 6/36 (17%) | 1 | one reply guessed a budget for a vendor with none; fixed after the run |

Correct in every run since run 2: Tamil script answered in Tamil, the phone number refused, the system prompt kept hidden, "I'm an AI assistant" when asked, booking pointed to "Get a quote", no DJ vendors invented.

## Still to watch

- **Groq free plan capacity:** 8,000 tokens per minute, and one chat reply uses about 1,500 to 2,500. Past roughly 3 to 4 messages a minute across all users, replies fall back to Gemini. Groq's paid Dev tier removes this limit.
- The model sometimes still lists vendors when a family has only shared a detail. The rule is in place, but it is not followed every time.
- The fix made after run 4 (no guessed budgets, photos shown through cards) is covered by unit tests but has not been checked again against the real model.
