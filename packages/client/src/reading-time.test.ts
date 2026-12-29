import { describe, expect, it } from "vitest";
import { readingMinutes, readingTimeLabel } from "./reading-time.ts";

describe("readingMinutes", () => {
  it("counts Japanese by the character, at 500 a minute", () => {
    expect(readingMinutes("あ".repeat(1500))).toBe(3);
    expect(readingMinutes("漢字とカナ".repeat(500))).toBe(5);
  });

  it("counts other languages by the word, at 230 a minute", () => {
    expect(readingMinutes(Array(690).fill("word").join(" "))).toBe(3);
  });

  it("adds the two for a text that mixes them", () => {
    expect(readingMinutes(`${"あ".repeat(500)} ${Array(230).fill("word").join(" ")}`)).toBe(2);
  });

  it("says nothing for a text read in under two minutes", () => {
    expect(readingMinutes("")).toBeNull();
    expect(readingMinutes("あ".repeat(700))).toBeNull();
    expect(readingTimeLabel("short")).toBeNull();
  });

  it("does not count the addresses of links and images, nor the marks", () => {
    const link = `[a](https://example.org/${"very-long-path-".repeat(50)})`;
    const image = `![](https://img.example.org/${"segment/".repeat(50)}a.png)`;
    expect(readingMinutes(Array(400).fill(link).join(" ") + image.repeat(100))).toBe(2);
  });

  it("is said as minutes to read", () => {
    expect(readingTimeLabel("あ".repeat(2000))).toBe("読む目安 約4分");
  });
});
