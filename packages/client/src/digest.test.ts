import { describe, expect, it } from "vitest";
import { digestParagraphs } from "./digest.ts";

describe("digestParagraphs", () => {
  it("splits the text at line breaks and puts the links where they are", () => {
    const text = "A fix was released today.\n\nThe build tool got faster.";
    const links = [
      { start: 31, end: 41, articleId: 2 },
      { start: 2, end: 5, articleId: 1 },
    ];
    expect(digestParagraphs(text, links)).toEqual([
      [
        { text: "A ", articleId: null },
        { text: "fix", articleId: 1 },
        { text: " was released today.", articleId: null },
      ],
      [
        { text: "The ", articleId: null },
        { text: "build tool", articleId: 2 },
        { text: " got faster.", articleId: null },
      ],
    ]);
  });

  it("shows a text without links as its paragraphs", () => {
    expect(digestParagraphs("One.\nTwo.", [])).toEqual([[{ text: "One.", articleId: null }], [{ text: "Two.", articleId: null }]]);
  });

  it("keeps the words of a link to an article that cannot be opened, as plain text", () => {
    expect(digestParagraphs("A fix.", [{ start: 2, end: 5, articleId: 1 }], () => false)).toEqual([[{ text: "A fix.", articleId: null }]]);
  });

  it("makes no link that reaches outside the text or into the link before it", () => {
    const links = [
      { start: 0, end: 3, articleId: 1 },
      { start: 2, end: 5, articleId: 2 },
      { start: 4, end: 99, articleId: 3 },
    ];
    expect(digestParagraphs("abcdef", links)).toEqual([
      [
        { text: "abc", articleId: 1 },
        { text: "def", articleId: null },
      ],
    ]);
  });
});
