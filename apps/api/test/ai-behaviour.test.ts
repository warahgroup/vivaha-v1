import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../src/db/client";
import { buildSystem, CANNED, SYSTEM_RULES } from "../src/chat/prompt";
import { factWriteQueries } from "../src/memory/store";
import { api, loginAs } from "./helpers";
import { installFakeAi } from "./fake-ai";

const ai = installFakeAi();
beforeEach(() => ai.reset());
const db = getDb(env.DB);

let k = 0;
const cid = () => `beh_${++k}_${Math.random().toString(36).slice(2, 10)}`;
async function family() {
  const u = await loginAs();
  const w = await api("/api/wedding", { cookie: u.cookie, method: "POST" });
  return { ...u, weddingId: w.json.wedding?.id ?? w.json.id };
}
const send = (cookie: string, text: string, chatKey = "assistant") =>
  api(`/api/chats/${chatKey}/messages`, { cookie, method: "POST", body: { clientMsgId: cid(), text } });

const base = { today: "2026-12-07", chatTitle: "Main chat", serviceNames: ["Decoration"], serviceFacts: [], serviceStatuses: [], aiNotes: [], vendors: [], summary: null, requests: [], quotes: [] };

describe("how Vivaha talks", () => {
  it("the rules ask for short, human replies that do not always end in a question", () => {
    expect(SYSTEM_RULES).toContain("Most replies should NOT end with a question");
    expect(SYSTEM_RULES).toContain("Ask ONE question, never a list");
    expect(SYSTEM_RULES).toContain("never ask the city");
    expect(SYSTEM_RULES).toContain("Greet only in your first reply");
    expect(SYSTEM_RULES).toContain("show them straight away");
    expect(SYSTEM_RULES).toContain("You cannot book, confirm, send requests or notify anyone yourself");
    expect(SYSTEM_RULES).toContain("You are an AI assistant, not a person");
    expect(SYSTEM_RULES).toContain("never answer it in English or formal Tamil");
    expect(CANNED.injection.trim().endsWith("?")).toBe(false);
  });

  it("lists only the core details that are still missing", () => {
    const s = buildSystem({ ...base, weddingFacts: [{ key: "budget", value: { band: "5_10l", amountInr: 500000 } }, { key: "wedding_date", value: "2027-02-15" }] });
    expect(s).toContain("NOT KNOWN YET: guest count, venue.");
    const all = buildSystem({ ...base, weddingFacts: ["budget", "wedding_date", "guest_count", "venue"].map((key) => ({ key, value: key === "guest_count" ? 300 : "x" })) });
    expect(all).not.toContain("NOT KNOWN YET");
  });

  it("tells the AI not to greet twice and not to end two replies in a row with a question", () => {
    const first = buildSystem({ ...base, weddingFacts: [], turn: { firstReply: true, lastEndedWithQuestion: false } });
    expect(first).toContain("This is your first reply");
    const later = buildSystem({ ...base, weddingFacts: [], turn: { firstReply: false, lastEndedWithQuestion: true } });
    expect(later).toContain("don't greet again");
    expect(later).toContain("Your last reply ended with a question");
  });

  it("works out the turn hints from the real chat", async () => {
    const systems: string[] = [];
    ai.setReply((req) => {
      systems.push(req.system);
      return systems.length === 1 ? "Vanakkam! When is the wedding?" : "Got it.";
    });
    const u = await family();
    await send(u.cookie, "Hi, we are planning our wedding");
    await send(u.cookie, "February");
    await send(u.cookie, "ok");
    expect(systems[0]).toContain("This is your first reply");
    expect(systems[1]).toContain("don't greet again");
    expect(systems[1]).toContain("Your last reply ended with a question");
    expect(systems[2]).not.toContain("Your last reply ended with a question");
  });

  it("the main chat knows what the family said in a service chat, and only this family's", async () => {
    const a = await family();
    const b = await family();
    const wa = (await env.DB.prepare("SELECT id FROM weddings WHERE owner_user_id = ?").bind(a.id).first<{ id: string }>())!.id;
    const q = factWriteQueries(db, wa, [{ scope: "decoration", key: "style_preferences", value: ["traditional"] }], { type: "ai", id: null });
    await db.batch(q as [(typeof q)[number], ...typeof q]);
    let system = "";
    ai.setReply((req) => {
      system = req.system;
      return "Here you go.";
    });
    await send(a.cookie, "Show me some decoration options");
    expect(system).toContain("Decoration, Style likes: traditional");
    await send(b.cookie, "Show me some decoration options");
    expect(system).not.toContain("traditional");
  });
});

describe("matching the user's writing style", () => {
  it("tells English, Thanglish and Tamil script apart", async () => {
    const { writingStyle } = await import("../src/chat/prompt");
    expect(writingStyle("Show me some decoration options.")).toBe("english");
    expect(writingStyle("Sari draping options")).toBe("english");
    expect(writingStyle("Enaku traditional decoration venum.")).toBe("thanglish");
    expect(writingStyle("Budget 5 lakhs kulla irukanum.")).toBe("thanglish");
    expect(writingStyle("Thanjavur la vendors irukangala?")).toBe("thanglish");
    expect(writingStyle("Innum vera options iruka?")).toBe("thanglish");
    expect(writingStyle("Our wedding is in Feb, but mahal innum book pannala. Enna pannalam?")).toBe("thanglish");
    expect(writingStyle("எங்கள் திருமணத்திற்கு அலங்காரம் வேண்டும்.")).toBe("tamil_script");
  });

  it("names the style in the prompt unless a reply language is saved", () => {
    const t = { firstReply: false, lastEndedWithQuestion: false, userStyle: "thanglish" as const };
    expect(buildSystem({ ...base, weddingFacts: [], turn: t })).toContain("reply in Thanglish");
    expect(buildSystem({ ...base, weddingFacts: [{ key: "reply_language", value: "english" }], turn: t })).not.toContain("reply in Thanglish");
  });

  it("removes a vendor tag written inside brackets", async () => {
    const { takeVendorTags } = await import("../src/chat/vendorCards");
    expect(takeVendorTags("**Test Mahal** ([v1]) is a good fit.", ["id1"])).toEqual({ text: "**Test Mahal** is a good fit.", vendorIds: ["id1"] });
  });
});

describe("small output fixes", () => {
  it("adds a language reminder after a Thanglish message, only for the model", async () => {
    const { languageNote } = await import("../src/chat/prompt");
    expect(languageNote("thanglish", undefined)).toContain("reply in Thanglish");
    expect(languageNote("english", undefined)).toBe("");
    expect(languageNote("english", "tamil_script")).toContain("Tamil script");
    let seen = "";
    ai.setReply((req) => {
      seen = req.messages.at(-1)!.text;
      return "Seri.";
    });
    const u = await family();
    const r = await send(u.cookie, "Enaku decoration venum");
    expect(seen).toContain("reply in Thanglish");
    expect(r.json.message.text).toBe("Enaku decoration venum");
  });

  it("cleans bold tags and invisible characters", async () => {
    const { takeVendorTags, takeSwitchTag } = await import("../src/chat/vendorCards");
    const { scrubReply } = await import("../src/chat/prompt");
    expect(takeVendorTags("- **A** – nice. **[v1]**", ["id1"]).text).toBe("- **A** – nice.");
    expect(takeSwitchTag(scrubReply("Shall we?\n[​switch:decoration]"), ["decoration"])).toBe("Shall we?\n[switch:decoration]");
  });
});
