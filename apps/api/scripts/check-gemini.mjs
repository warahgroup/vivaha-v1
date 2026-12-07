// Deploy step: find Gemini models this API key can actually use, so a model that Google
// has closed to new keys never breaks chat. Writes chat=<model> and light=<model> to GITHUB_OUTPUT.
// The key is read from the environment and sent in a header, never printed.
import { appendFileSync } from "node:fs";

const key = process.env.GEMINI_API_KEY;
const out = process.env.GITHUB_OUTPUT;
const uniq = (xs) => [...new Set(xs.filter(Boolean))];
// Flash-Lite first: on the free plan the bigger Flash models run out of quota (429) or stall
// for 45 s+, while Flash-Lite answers in about a second (measured 2026-12-07 with "Diagnose AI").
const chatList = uniq([process.env.WANT_CHAT, "gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.5-flash"]);
const lightList = uniq([process.env.WANT_LIGHT, "gemini-3.5-flash-lite", "gemini-3.6-flash-lite", "gemini-3.5-flash"]);

function write(chat, light) {
  console.log(`Chat model: ${chat}\nBackground model: ${light}`);
  if (out) appendFileSync(out, `chat=${chat}\nlight=${light}\n`);
}

if (!key) {
  console.log("No GEMINI_API_KEY secret yet: chat keeps sample replies in preview mode.");
  write(chatList[0], lightList[0]);
  process.exit(0);
}

async function works(model) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Reply with OK" }] }], generationConfig: { maxOutputTokens: 5 } }),
  });
  const body = await r.text();
  // 429/503 = exists but busy right now.
  if (r.ok || r.status === 429 || r.status === 503) return { ok: true, status: r.status };
  if (r.status === 400 && /API_KEY_INVALID|API key not valid/i.test(body)) {
    console.log("::error::Google says the GEMINI_API_KEY is not valid. Please create a new key and update the GitHub secret.");
    process.exit(1);
  }
  return { ok: false, status: r.status };
}

async function pick(list, what) {
  for (const m of list) {
    const res = await works(m);
    console.log(`${what} ${m}: ${res.ok ? "works" : `not available (${res.status})`}`);
    if (res.ok) return m;
  }
  console.log(`::error::None of these Gemini models work with this key: ${list.join(", ")}. Set the GitHub variable AI_CHAT_MODEL / AI_LIGHT_MODEL to one that does.`);
  process.exit(1);
}

write(await pick(chatList, "chat"), await pick(lightList, "background"));
