import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { monotonicFactory } from "ulidx";
import { getDb } from "../src/db/client";
import { handleCron, CRON } from "../src/jobs/cron";
import { extractMessage } from "../src/memory/extract";
import { maybeSummarise } from "../src/memory/summary";
import { api, loginAs } from "./helpers";
import { installFakeAi } from "./fake-ai";

const ai = installFakeAi();
beforeEach(() => ai.reset());
const db = getDb(env.DB);
const ulid = monotonicFactory();

let k = 0;
const cid = () => `ex_${++k}_${Math.random().toString(36).slice(2, 10)}`;

async function planner() {
  const u = await loginAs();
  const w = await api("/api/wedding", { cookie: u.cookie, method: "POST" });
  return { ...u, weddingId: w.json.wedding.id as string };
}

/** Save a user message the way the chat route does, without running the background job. */
async function userMessage(weddingId: string, text: string, chatKey = "assistant", opts: { ageMs?: number; idNow?: boolean } = {}) {
  const svc = chatKey.startsWith("service:") ? chatKey.slice(8) : null;
  await env.DB.prepare(
    "INSERT OR IGNORE INTO chats (id, wedding_id, kind, service_id, chat_key) VALUES (?, ?, ?, ?, ?)",
  ).bind(`c_${weddingId}_${chatKey}`, weddingId, svc ? "service" : "assistant", svc ? `svc_${svc}` : null, chatKey).run();
  const chat = await env.DB.prepare("SELECT id FROM chats WHERE wedding_id = ? AND chat_key = ?").bind(weddingId, chatKey).first<{ id: string }>();
  // Real, time-ordered ids, exactly like the app makes.
  const id = ulid(opts.idNow ? Date.now() : Date.now() - (opts.ageMs ?? 0));
  await env.DB.prepare(
    "INSERT INTO messages (id, chat_id, wedding_id, role, text, ai_status, created_at) VALUES (?, ?, ?, 'user', ?, 'ok', ?)",
  ).bind(id, chat!.id, weddingId, text, Date.now() - (opts.ageMs ?? 0)).run();
  return id;
}

const facts = async (weddingId: string) =>
  (
    await env.DB.prepare("SELECT scope, key, value_json, set_by FROM memory_facts WHERE wedding_id = ? ORDER BY scope, key").bind(weddingId).all<{
      scope: string;
      key: string;
      value_json: string;
      set_by: string;
    }>()
  ).results;
const status = async (id: string) =>
  env.DB.prepare("SELECT extract_status, extract_attempts FROM messages WHERE id = ?").bind(id).first();

/** A fake extractor that understands a few phrases, like a real model would. */
function phraseExtractor() {
  ai.setExtract((req) => {
    const text = req.messages[0]!.text.split("NEW MESSAGE:\n")[1] ?? "";
    const out: unknown[] = [];
    const like = /I like (Decoration \d+)/i.exec(text);
    if (like) out.push({ scope: "decoration", key: "liked_samples", op: "add", value: like[1] });
    const unlike = /not (Decoration \d+)/i.exec(text);
    if (unlike) out.push({ scope: "decoration", key: "liked_samples", op: "remove", value: unlike[1] });
    const guests = /(\d+) guests/i.exec(text);
    if (guests) out.push({ scope: "wedding", key: "guest_count", op: "set", value: Number(guests[1]) });
    const date = /date is (\d{4}-\d{2}-\d{2})/i.exec(text);
    if (date) out.push({ scope: "wedding", key: "wedding_date", op: "set", value: date[1] });
    if (/phone/.test(text)) out.push({ scope: "wedding", key: "phone_number", op: "set", value: "9840012345" });
    return JSON.stringify({ facts: out });
  });
}

describe("memory extraction", () => {
  it("saves facts the user stated and marks the message extracted", async () => {
    phraseExtractor();
    const u = await planner();
    const m = await userMessage(u.weddingId, "We expect 650 guests");
    expect(await extractMessage(env, db, m)).toBe("done");
    expect(await facts(u.weddingId)).toEqual([{ scope: "wedding", key: "guest_count", value_json: "650", set_by: "ai" }]);
    expect(await status(m)).toEqual({ extract_status: "done", extract_attempts: 0 });
    expect(await extractMessage(env, db, m)).toBe("skipped"); // never twice
  });

  it("adds to and removes from lists instead of overwriting them", async () => {
    phraseExtractor();
    const u = await planner();
    await extractMessage(env, db, await userMessage(u.weddingId, "I like Decoration 1", "service:decoration"));
    await extractMessage(env, db, await userMessage(u.weddingId, "I like Decoration 3 also", "service:decoration"));
    expect((await facts(u.weddingId))[0]!.value_json).toBe('["Decoration 1","Decoration 3"]');
    await extractMessage(env, db, await userMessage(u.weddingId, "not Decoration 1 any more", "service:decoration"));
    expect((await facts(u.weddingId))[0]!.value_json).toBe('["Decoration 3"]');
  });

  it("drops keys that are not on the whitelist but keeps the valid ones", async () => {
    phraseExtractor();
    const u = await planner();
    await extractMessage(env, db, await userMessage(u.weddingId, "300 guests, my phone is secret"));
    expect((await facts(u.weddingId)).map((f) => f.key)).toEqual(["guest_count"]);
  });

  it("drops facts for unknown services and wrong value types", async () => {
    ai.setExtract(() =>
      JSON.stringify({
        facts: [
          { scope: "astrology", key: "decisions", op: "add", value: "x" },
          { scope: "wedding", key: "guest_count", op: "set", value: "many" },
          { scope: "catering", key: "food_preferences", op: "set", value: "Pure veg, no onion" },
        ],
      }),
    );
    const u = await planner();
    await extractMessage(env, db, await userMessage(u.weddingId, "pure veg food please", "service:catering"));
    expect(await facts(u.weddingId)).toEqual([{ scope: "catering", key: "food_preferences", value_json: '"Pure veg, no onion"', set_by: "ai" }]);
  });

  it("keeps the dashboard date in step with what the user says in chat", async () => {
    phraseExtractor();
    const u = await planner();
    const date = new Date(Date.now() + 200 * 86_400_000).toISOString().slice(0, 10);
    await extractMessage(env, db, await userMessage(u.weddingId, `Our date is ${date}`));
    const d = await api("/api/dashboard", { cookie: u.cookie });
    expect(d.json.countdown.date).toBe(date);
  });

  it("never touches a fact the admin corrected", async () => {
    phraseExtractor();
    const u = await planner();
    await env.DB.prepare("INSERT INTO memory_facts (id, wedding_id, scope, key, value_json, set_by) VALUES (?, ?, 'wedding', 'guest_count', '450', 'admin')").bind(`a_${u.id}`, u.weddingId).run();
    const m = await userMessage(u.weddingId, "900 guests");
    expect(await extractMessage(env, db, m)).toBe("done");
    expect((await facts(u.weddingId))[0]).toMatchObject({ value_json: "450", set_by: "admin" });
  });

  it("retries when the AI is busy, then gives up after 3 tries with one admin alert", async () => {
    const u = await planner();
    const m = await userMessage(u.weddingId, "we like candid photos");
    ai.setMode("busy");
    expect(await extractMessage(env, db, m)).toBe("retry_later");
    expect(await status(m)).toEqual({ extract_status: "pending", extract_attempts: 1 });
    await extractMessage(env, db, m);
    expect(await extractMessage(env, db, m)).toBe("failed");
    const alerts = await env.DB.prepare("SELECT count(*) AS n FROM admin_alerts WHERE type = 'extract_failure' AND wedding_id = ?").bind(u.weddingId).first<{ n: number }>();
    expect(alerts?.n).toBe(1);
  });

  it("treats broken JSON from the model as a failed try", async () => {
    ai.setExtract(() => "sorry, I cannot");
    const u = await planner();
    const m = await userMessage(u.weddingId, "hello");
    expect(await extractMessage(env, db, m)).toBe("retry_later");
    expect(await status(m)).toEqual({ extract_status: "pending", extract_attempts: 1 });
  });

  it("merges list additions from two devices at the same moment without losing one", async () => {
    phraseExtractor();
    const u = await planner();
    const a = await userMessage(u.weddingId, "I like Decoration 2", "service:decoration");
    const b = await userMessage(u.weddingId, "I like Decoration 5", "service:decoration");
    const c = await userMessage(u.weddingId, "I like Decoration 7", "service:decoration");
    await Promise.all([extractMessage(env, db, a), extractMessage(env, db, b), extractMessage(env, db, c)]);
    const list = JSON.parse((await facts(u.weddingId))[0]!.value_json) as string[];
    expect(list.sort()).toEqual(["Decoration 2", "Decoration 5", "Decoration 7"]);
  });

  it("is retried by the 15-minute job, which records its run", async () => {
    phraseExtractor();
    const u = await planner();
    const m = await userMessage(u.weddingId, "120 guests only", "assistant", { ageMs: 5 * 60_000 });
    await handleCron(CRON.frequent, env);
    expect(await status(m)).toMatchObject({ extract_status: "done" });
    const run = await env.DB.prepare("SELECT status FROM job_runs WHERE job = 'memory_retry' ORDER BY id DESC LIMIT 1").first();
    expect(run).toEqual({ status: "ok" });
  });
});

describe("chat summaries", () => {
  it("fold older messages into the summary and keep them out of the recent window", async () => {
    const u = await planner();
    for (let i = 1; i <= 25; i++) await userMessage(u.weddingId, `old message ${i}`, "assistant", { ageMs: 3_600_000 });
    const chat = await env.DB.prepare("SELECT id FROM chats WHERE wedding_id = ? AND chat_key = 'assistant'").bind(u.weddingId).first<{ id: string }>();
    ai.setSummary(() => "Family wants a 500-guest wedding; likes Decoration 1.");
    expect(await maybeSummarise(env, db, chat!.id)).toBe("updated");
    const row = await env.DB.prepare("SELECT summary_text FROM chats WHERE id = ?").bind(chat!.id).first();
    expect(row).toEqual({ summary_text: "Family wants a 500-guest wedding; likes Decoration 1." });
    expect(await maybeSummarise(env, db, chat!.id)).toBe("skipped"); // nothing new to fold
  });
});

describe("recall across a long chat", () => {
  it("remembers 'I like Decoration 1' from message 5 at message 100", async () => {
    phraseExtractor();
    const u = await planner();
    const send = (text: string) =>
      api("/api/chats/service:decoration/messages", { cookie: u.cookie, method: "POST", body: { clientMsgId: cid(), text } });

    // Messages 1 to 5, the last one says what they like.
    for (const t of ["Hi", "We need stage decoration", "Marigold theme maybe", "Show me samples"]) await send(t);
    await send("I like Decoration 1");
    // Background extraction ran in waitUntil; run the retry job too in case it had not finished.
    await handleCron(CRON.frequent, env);

    // Messages 6 to 99: a long, unrelated conversation (inserted directly to skip rate limits).
    // Ids must sort after message 5, as they would in real life.
    for (let i = 6; i <= 99; i++) await userMessage(u.weddingId, `Question ${i} about lighting and flowers`, "service:decoration", { ageMs: 2 * 3_600_000, idNow: true }) // old enough to stay under the hourly limit;
    const chat = await env.DB.prepare("SELECT id FROM chats WHERE wedding_id = ? AND chat_key = 'service:decoration'").bind(u.weddingId).first<{ id: string }>();
    await maybeSummarise(env, db, chat!.id);

    // Message 100.
    ai.reset();
    const r = await send("Which decoration did I like?");
    expect(r.status).toBe(200);
    const req = ai.calls.at(-1)!;
    expect(req.system).toContain('Samples you liked: ["Decoration 1"]');
    // The model got memory + summary + a few recent messages, not 100 messages.
    expect(req.messages.length).toBeLessThanOrEqual(9);
    expect(req.messages.some((m) => m.text === "I like Decoration 1")).toBe(false);
    expect(req.messages.some((m) => m.text === "Question 99 about lighting and flowers")).toBe(true);
    expect(req.system).toContain("EARLIER IN THIS CHAT (summary)");
  });
});
