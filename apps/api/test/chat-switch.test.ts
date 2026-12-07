import { beforeEach, describe, expect, it } from "vitest";
import { splitSwitchTag, takeSwitchTag } from "../src/chat/vendorCards";
import { api, loginAs } from "./helpers";
import { installFakeAi } from "./fake-ai";

const ai = installFakeAi();
beforeEach(() => ai.reset());

let k = 0;
const cid = () => `sw_${++k}_${Math.random().toString(36).slice(2, 10)}`;
async function planner() {
  const u = await loginAs();
  await api("/api/wedding", { cookie: u.cookie, method: "POST" });
  return u;
}
const send = (cookie: string, text: string, chatKey = "assistant") =>
  api(`/api/chats/${chatKey}/messages`, { cookie, method: "POST", body: { clientMsgId: cid(), text } });

describe("switching from the main chat to a service chat", () => {
  it("keeps only known services and moves the tag to the end", () => {
    expect(takeSwitchTag("Nice idea! [switch:decoration] Want to continue there?", ["decoration"])).toBe("Nice idea!  Want to continue there?\n[switch:decoration]");
    expect(takeSwitchTag("Hi [switch:astrology]", ["decoration"])).toBe("Hi");
    expect(splitSwitchTag("Shall we?\n[switch:dj]")).toEqual({ text: "Shall we?", switchTo: "dj" });
    expect(splitSwitchTag("No tag")).toEqual({ text: "No tag", switchTo: null });
  });

  it("the main chat is told it can offer a switch; the reply carries it, also after a reload", async () => {
    let system = "";
    ai.setReply((req) => {
      system = req.system;
      return "Marigold and banana-leaf themes are popular. Shall I move you to the Decoration chat?\n[switch:decoration]";
    });
    const u = await planner();
    const r = await send(u.cookie, "What decoration ideas do you have?");
    expect(system).toContain("SWITCHING:");
    expect(system).toContain("Decoration=decoration");
    expect(r.json.reply.text).toBe("Marigold and banana-leaf themes are popular. Shall I move you to the Decoration chat?");
    expect(r.json.reply.switchTo).toBe("decoration");
    const list = await api("/api/chats/assistant/messages", { cookie: u.cookie });
    expect(list.json.messages.at(-1).switchTo).toBe("decoration");
    expect(JSON.stringify(list.json)).not.toContain("[switch:");
  });

  it("service chats never offer a switch", async () => {
    let system = "";
    ai.setReply((req) => {
      system = req.system;
      return "Sure.\n[switch:dj]";
    });
    const u = await planner();
    const r = await send(u.cookie, "flowers?", "service:decoration");
    expect(system).not.toContain("SWITCHING:");
    expect(r.json.reply.text).toBe("Sure.");
    expect(r.json.reply.switchTo).toBeUndefined();
  });
});
