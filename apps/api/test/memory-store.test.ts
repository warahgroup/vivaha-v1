import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../src/db/client";
import { factWriteQueries, readFacts, type FactActor, type FactWrite } from "../src/memory/store";
import { makeUser, makeWedding } from "./helpers";

const db = getDb(env.DB);
const write = async (w: string, facts: FactWrite[], actor: FactActor) => {
  const q = factWriteQueries(db, w, facts, actor);
  await db.batch(q as [(typeof q)[number], ...typeof q]);
};
const ai: FactActor = { type: "ai", id: null };
const admin: FactActor = { type: "admin", id: "admin_1" };

async function wedding() {
  return makeWedding(await makeUser());
}
const fact = (w: string, key: string) =>
  env.DB.prepare("SELECT value_json, set_by, status, version FROM memory_facts WHERE wedding_id = ? AND key = ?").bind(w, key).first();

describe("memory fact store", () => {
  it("remembers a liked sample per service and returns it with shared facts", async () => {
    const w = await wedding();
    await write(w, [{ scope: "decoration", key: "liked_samples", value: ["Decoration 1"] }], ai);
    await write(w, [{ scope: "wedding", key: "guest_count", value: 450 }], ai);
    await write(w, [{ scope: "photography", key: "photography_style", value: "candid" }], ai);
    const deco = await readFacts(db, w, "decoration");
    expect(deco).toEqual(
      expect.arrayContaining([
        { scope: "decoration", key: "liked_samples", value: ["Decoration 1"] },
        { scope: "wedding", key: "guest_count", value: 450 },
      ]),
    );
    expect(deco).toHaveLength(2); // the photography fact stays in its own chat
  });

  it("refuses anything off the whitelist", async () => {
    const w = await wedding();
    expect(() => factWriteQueries(db, w, [{ scope: "wedding", key: "phone", value: "9840012345" }], ai)).toThrow(/unknown key/);
  });

  it("never lets the AI overwrite an admin correction", async () => {
    const w = await wedding();
    await write(w, [{ scope: "wedding", key: "venue", value: "Sarabhoji Hall" }], admin);
    await write(w, [{ scope: "wedding", key: "venue", value: "Some other hall" }], ai);
    expect(await fact(w, "venue")).toMatchObject({ value_json: '"Sarabhoji Hall"', set_by: "admin", version: 1 });
    const changes = await env.DB.prepare("SELECT count(*) AS n FROM memory_fact_changes WHERE wedding_id = ?").bind(w).first<{ n: number }>();
    expect(changes?.n).toBe(0);
  });

  it("never lets the AI write over a blocked fact, and hides it from the AI", async () => {
    const w = await wedding();
    await write(w, [{ scope: "wedding", key: "guest_count", value: 300 }], ai);
    await env.DB.prepare("UPDATE memory_facts SET status = 'blocked' WHERE wedding_id = ?").bind(w).run();
    await write(w, [{ scope: "wedding", key: "guest_count", value: 900 }], ai);
    expect(await fact(w, "guest_count")).toMatchObject({ value_json: "300", status: "blocked" });
    expect(await readFacts(db, w)).toEqual([]);
  });

  it("lets the AI update its own facts, bumping the version and keeping history", async () => {
    const w = await wedding();
    await write(w, [{ scope: "wedding", key: "guest_count", value: 300 }], ai);
    await write(w, [{ scope: "wedding", key: "guest_count", value: 500, sourceMsgId: "m_9" }], ai);
    expect(await fact(w, "guest_count")).toMatchObject({ value_json: "500", version: 2 });
    const ch = await env.DB.prepare("SELECT old_value_json, new_value_json, actor_type, source_msg_id FROM memory_fact_changes WHERE wedding_id = ?").bind(w).all();
    expect(ch.results).toEqual([{ old_value_json: "300", new_value_json: "500", actor_type: "ai", source_msg_id: "m_9" }]);
  });

  it("does nothing when the value is unchanged (no extra writes, no history noise)", async () => {
    const w = await wedding();
    await write(w, [{ scope: "wedding", key: "guest_count", value: 300 }], ai);
    await write(w, [{ scope: "wedding", key: "guest_count", value: 300 }], ai);
    expect(await fact(w, "guest_count")).toMatchObject({ version: 1 });
  });

  it("lands both updates when two devices write different facts at once", async () => {
    const w = await wedding();
    await Promise.all([
      write(w, [{ scope: "wedding", key: "guest_count", value: 500 }], ai),
      write(w, [{ scope: "wedding", key: "venue", value: "Ponni Mandapam" }], ai),
      write(w, [{ scope: "decoration", key: "liked_samples", value: ["Decoration 1"] }], ai),
    ]);
    expect((await readFacts(db, w, "decoration")).length).toBe(3);
  });

  it("clears a 'this is wrong' flag when the user restates the fact", async () => {
    const w = await wedding();
    await write(w, [{ scope: "wedding", key: "venue", value: "Hall A" }], ai);
    await env.DB.prepare("UPDATE memory_facts SET status = 'flagged' WHERE wedding_id = ?").bind(w).run();
    await write(w, [{ scope: "wedding", key: "venue", value: "Hall B" }], { type: "user", id: "u" });
    expect(await fact(w, "venue")).toMatchObject({ value_json: '"Hall B"', status: "active", set_by: "user" });
  });
});
