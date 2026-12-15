import { describe, expect, it } from "vitest";
import { memberSummary } from "../../src/app/lib/members";

describe("memberSummary", () => {
  it("is empty for nobody and the name for one person", () => {
    expect(memberSummary([])).toBe("");
    expect(memberSummary(["Ayesha"])).toBe("Ayesha");
  });

  it("joins two names with an ampersand", () => {
    expect(memberSummary(["Ayesha", "Thabo"])).toBe("Ayesha & Thabo");
  });

  it("names the first two and counts the rest", () => {
    expect(memberSummary(["Ayesha", "Thabo", "Lindiwe"])).toBe("Ayesha & Thabo +1");
    expect(memberSummary(["Ayesha", "Thabo", "Lindiwe", "Pieter", "Naledi"])).toBe("Ayesha & Thabo +3");
  });
});
