import { describe, expect, it } from "vitest";
import { checkFact } from "@vivaha/shared";
import { SYSTEM_RULES } from "../src/chat/prompt";

describe("reply language", () => {
  it("is a wedding fact with three choices", () => {
    expect(checkFact("wedding", "reply_language", "thanglish").ok).toBe(true);
    expect(checkFact("wedding", "reply_language", "tamil_script").ok).toBe(true);
    expect(checkFact("wedding", "reply_language", "hindi").ok).toBe(false);
    expect(checkFact("photography", "reply_language", "english").ok).toBe(false);
  });

  it("the rules say a remembered language wins and 'Tamil la pesu' means Thanglish", () => {
    expect(SYSTEM_RULES).toContain("If WEDDING MEMORY has a Reply language, always use it");
    expect(SYSTEM_RULES).toContain('"Tamil la pesu" means Thanglish');
  });
});
