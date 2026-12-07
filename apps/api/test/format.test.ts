import { describe, expect, it } from "vitest";
import { bandForAmount, formatBudget, formatInr } from "@vivaha/shared";

describe("budget in plain words", () => {
  it("formats rupees the Indian way", () => {
    expect(formatInr(800000)).toBe("₹8 lakh");
    expect(formatInr(850000)).toBe("₹8.5 lakh");
    expect(formatInr(15000000)).toBe("₹1.5 crore");
    expect(formatInr(45000)).toBe("₹45,000");
  });
  it("formats a budget fact, and leaves other objects alone", () => {
    expect(formatBudget({ band: "5l_to_10l", amountInr: 800000 })).toBe("₹8 lakh");
    expect(formatBudget({ band: "5l_to_10l" })).toBe("₹5 to 10 lakh");
    expect(formatBudget({ amountInr: 800000, note: "flexible" })).toBe("₹8 lakh (flexible)");
    expect(formatBudget({ something: 1 })).toBeNull();
    expect(formatBudget("8 lakh")).toBeNull();
  });
  it("puts an exact amount in the right band", () => {
    expect(bandForAmount(250000)).toBe("under_3l");
    expect(bandForAmount(800000)).toBe("5l_to_10l");
    expect(bandForAmount(2500000)).toBe("above_20l");
  });
});
