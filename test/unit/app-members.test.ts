import { describe, expect, it } from "vitest";
import { memberSummary, personColour } from "../../src/app/lib/members";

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

describe("personColour", () => {
  it("gives each person a colour by their place among everyone's ids", () => {
    const ids = ["01C", "01A", "01B"];
    expect(personColour("01A", ids)).toBe(1);
    expect(personColour("01B", ids)).toBe(2);
    expect(personColour("01C", ids)).toBe(1);
  });

  it("keeps a person's colour when the list is in another order", () => {
    expect(personColour("01B", ["01A", "01B"])).toBe(personColour("01B", ["01B", "01A"]));
  });

  it("falls back to the first colour for an unknown id", () => {
    expect(personColour("01Z", ["01A", "01B"])).toBe(1);
  });
});
