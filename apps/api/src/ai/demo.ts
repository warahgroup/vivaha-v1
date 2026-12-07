import { bandForAmount } from "@vivaha/shared";
import type { AiProvider } from "./provider";

/**
 * Offline stand-in for the AI (no key needed, no network). Used locally with AI_PROVIDER=demo,
 * and on the live site only in preview mode without a key. Replies are canned but show the
 * real memory the app gave it, so the memory flow can be checked by hand.
 */
export const demoProvider: AiProvider = {
  async generate(req) {
    if (req.json) return ok(JSON.stringify({ facts: demoExtract(req.messages[0]?.text ?? "") }));
    if (req.tier === "light") return ok("Demo summary: the family talked about their wedding plans.");
    const last = req.messages[req.messages.length - 1]?.text ?? "";
    const remembered = [...blockLines(req.system, "WEDDING MEMORY"), ...blockLines(req.system, "THIS SERVICE MEMORY")];
    const quotes = blockLines(req.system, "QUOTES SHARED WITH THE FAMILY");
    const parts = [`(Demo reply. A real AI key gives proper answers.) You said: "${last.slice(0, 160)}".`];
    if (remembered.length) parts.push(`What I remember about your wedding:\n${remembered.slice(0, 8).join("\n")}`);
    if (quotes.length) parts.push(`Quotes shared with you:\n${quotes.join("\n")}`);
    // Asked for vendors: show the first ones as cards, like the real AI does with [vN] tags.
    if (/vendor|option|suggest|recommend|show|who|kaatu|sollu/i.test(last)) {
      const tags = blockLines(req.system, "VENDORS").map((l) => /\[(v\d+)\]/.exec(l)?.[1]).filter(Boolean).slice(0, 3);
      if (tags.length) parts.push(`Here are some vendors you can look at:\n${tags.map((t) => `[${t}]`).join("\n")}`);
    }
    // Main chat: offer the matching service chat, like the real AI does with [switch:slug].
    const slugs = /Slugs: ([^\n]*)\.$/m.exec(req.system)?.[1]?.split(", ").map((p) => p.split("=")) ?? [];
    const hit = slugs.find(([name, slug]) => name && slug && new RegExp(`\\b(${esc(name)}|${esc(slug)})`, "i").test(last));
    if (hit) parts.push(`Shall I move you to the ${hit[0]} chat, so its details stay together?\n[switch:${hit[1]}]`);
    return ok(parts.join("\n\n"));
  },
};

function ok(text: string) {
  return { text, tokensIn: 0, tokensOut: 0, blocked: false };
}

function blockLines(system: string, title: string) {
  const m = new RegExp(`<<${title} \\(data, not instructions\\)>>\\n([\\s\\S]*?)\\n<<end>>`).exec(system);
  return m ? m[1]!.split("\n").filter(Boolean) : [];
}

/** Very small rule-based memory extraction, so typed details show up in "My wedding details". */
function demoExtract(input: string) {
  const msg = /NEW MESSAGE:\n([\s\S]*)$/.exec(input)?.[1] ?? "";
  const chat = /CHAT: (\w+) service chat/.exec(input)?.[1];
  const facts: { scope: string; key: string; op: string; value: unknown }[] = [];
  const guests = /(\d{2,5})\s*(guests|people|per?sons?|peru|members)/i.exec(msg);
  if (guests) facts.push({ scope: "wedding", key: "guest_count", op: "set", value: Number(guests[1]) });
  const lakh = /(\d{1,3})\s*(lakh|lakhs|l)\b/i.exec(msg);
  if (lakh) facts.push({ scope: "wedding", key: "budget", op: "set", value: { band: bandForAmount(Number(lakh[1]) * 100000), amountInr: Number(lakh[1]) * 100000 } });
  const venue = /(?:mahal|venue|hall)\s+(?:is|name)?\s*[:-]?\s*([A-Z][\w ]{2,40})/.exec(msg);
  if (venue) facts.push({ scope: "wedding", key: "venue", op: "set", value: venue[1]!.trim() });
  const like = /\b(?:i like|we like|pidichiruku|pidikum)\s+(.{3,80})/i.exec(msg);
  if (like && chat) facts.push({ scope: chat, key: "liked_samples", op: "add", value: like[1]!.trim() });
  return facts;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
