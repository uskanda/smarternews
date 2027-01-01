import { describe, expect, it } from "vitest";
import { parseDigestLinks } from "./links.ts";

describe("parseDigestLinks", () => {
  const given = new Set([1, 2]);

  it("takes the marks out and says where the words are", () => {
    expect(parseDigestLinks("A [fix](1) and a [tool](2).", given)).toEqual({
      text: "A fix and a tool.",
      links: [
        { start: 2, end: 5, articleId: 1 },
        { start: 12, end: 16, articleId: 2 },
      ],
    });
  });

  it("keeps the words of a mark for an article that was not given, without a link", () => {
    expect(parseDigestLinks("A [fix](99).", given)).toEqual({ text: "A fix.", links: [] });
  });

  it("counts places in the trimmed text, in UTF-16 code units", () => {
    expect(parseDigestLinks("  𠮷野家が[新店](1)を開いた。 ", given)).toEqual({ text: "𠮷野家が新店を開いた。", links: [{ start: 5, end: 7, articleId: 1 }] });
  });

  it("leaves a text without marks, and brackets that are no mark, as they are", () => {
    expect(parseDigestLinks("Plain [text] (1).\n\nNext.", given)).toEqual({ text: "Plain [text] (1).\n\nNext.", links: [] });
  });
});
