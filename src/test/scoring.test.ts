import { describe, expect, it } from "vitest";
import { clampBand, countWords, overallBand } from "@/lib/scoring";

describe("overallBand (IELTS rounding)", () => {
  it("rounds an average ending in .25 up to the half band", () => {
    expect(overallBand([6, 6, 6.5, 6.5])).toBe(6.5); // 6.25
  });
  it("rounds an average ending in .75 up to the next whole band", () => {
    expect(overallBand([6.5, 7, 7, 7])).toBe(7); // 6.875
    expect(overallBand([6.5, 6.5, 7, 7])).toBe(7); // 6.75
  });
  it("rounds an average ending in .125 down", () => {
    expect(overallBand([6, 6, 6, 6.5])).toBe(6); // 6.125
  });
  it("keeps exact half bands", () => {
    expect(overallBand([7.5, 7.5, 7.5, 7.5])).toBe(7.5);
  });
});

describe("clampBand", () => {
  it("snaps to half bands within 0–9", () => {
    expect(clampBand(6.3)).toBe(6.5);
    expect(clampBand(10)).toBe(9);
    expect(clampBand(-1)).toBe(0);
  });
});

describe("countWords", () => {
  it("counts hyphenated words and contractions once", () => {
    expect(countWords("Well-known cities don't always grow.")).toBe(5);
  });
  it("ignores numbers' punctuation and extra spaces", () => {
    expect(countWords("  In 2020,   rates rose to 45%. ")).toBe(6);
  });
  it("returns 0 for empty text", () => {
    expect(countWords("   ")).toBe(0);
  });
});
