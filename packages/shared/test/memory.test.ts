import { describe, expect, it } from "vitest";
import { checkFact } from "../src/memory";

describe("checkFact whitelist", () => {
  it("accepts a valid wedding fact and trims text", () => {
    const r = checkFact("wedding", "venue", "  Sri Mahal, Thanjavur ");
    expect(r).toEqual({ ok: true, key: "venue", scope: "wedding", value: "Sri Mahal, Thanjavur" });
  });

  it("drops keys that are not on the whitelist", () => {
    expect(checkFact("wedding", "phone_number", "98400").ok).toBe(false);
    expect(checkFact("wedding", "__proto__", {}).ok).toBe(false);
    expect(checkFact("wedding", "toString", "x").ok).toBe(false);
  });

  it("keeps wedding keys out of service scope and the other way round", () => {
    expect(checkFact("photography", "wedding_date", "2027-02-14").ok).toBe(false);
    expect(checkFact("wedding", "liked_samples", ["Decoration 1"]).ok).toBe(false);
    expect(checkFact("decoration", "liked_samples", ["Decoration 1"]).ok).toBe(true);
  });

  it("limits service-only keys to their service", () => {
    expect(checkFact("photography", "photography_style", "candid").ok).toBe(true);
    expect(checkFact("catering", "photography_style", "candid").ok).toBe(false);
  });

  it("checks types and limits", () => {
    expect(checkFact("wedding", "guest_count", 500).ok).toBe(true);
    expect(checkFact("wedding", "guest_count", "500").ok).toBe(false);
    expect(checkFact("wedding", "guest_count", 0).ok).toBe(false);
    expect(checkFact("wedding", "wedding_date", "2027-02").ok).toBe(true);
    expect(checkFact("wedding", "wedding_date", "14/02/2027").ok).toBe(false);
    expect(checkFact("wedding", "venue", "x".repeat(500)).ok).toBe(false);
    expect(checkFact("decoration", "liked_samples", []).ok).toBe(true);
    expect(checkFact("decoration", "liked_samples", [""]).ok).toBe(false);
    expect(checkFact("decoration", "liked_samples", Array(21).fill("a")).ok).toBe(false);
  });

  it("validates budget objects strictly", () => {
    expect(checkFact("wedding", "budget", { band: "5l_to_10l" }).ok).toBe(true);
    expect(checkFact("wedding", "budget", {}).ok).toBe(false);
    expect(checkFact("wedding", "budget", { band: "5l_to_10l", evil: 1 }).ok).toBe(false);
  });

  it("rejects malformed scopes", () => {
    expect(checkFact("Photography; DROP", "decisions", ["x"]).ok).toBe(false);
  });
});
