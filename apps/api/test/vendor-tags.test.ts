import { describe, expect, it } from "vitest";
import { takeVendorTags } from "../src/chat/vendorCards";

describe("vendor tags in AI replies", () => {
  const refs = ["a", "b", "c", "d", "e"];
  it("maps tags to ids in order, removes them, and ignores unknown or repeated ones", () => {
    expect(takeVendorTags("Two picks:\n- [v2]\n- [v1]\n[v2] [v9]", refs)).toEqual({ text: "Two picks:", vendorIds: ["b", "a"] });
  });
  it("keeps at most 4 cards", () => {
    expect(takeVendorTags("[v1][v2][v3][v4][v5]", refs).vendorIds).toEqual(["a", "b", "c", "d"]);
  });
  it("leaves replies without tags alone, and gives tag-only replies a short line", () => {
    expect(takeVendorTags("Hello!\n\nHow can I help?", refs)).toEqual({ text: "Hello!\n\nHow can I help?", vendorIds: [] });
    expect(takeVendorTags("[V3]", refs)).toEqual({ text: "Here are some options:", vendorIds: ["c"] });
  });
});
