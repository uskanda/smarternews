import type { DigestLink } from "@smarternews/core/api";

/** A run of a digest's text: plain, or words that speak of one article and open it. */
export interface DigestSpan {
  text: string;
  articleId: number | null;
}

/**
 * The text of a digest as the screens show it: its paragraphs, each a row of spans. A paragraph ends at a line
 * break, and empty paragraphs are left out. `linked` says which articles can still be opened: the words of a
 * link to any other are plain text. A link that reaches outside the text, or into the link before it, is not
 * made: a text never loses words for a link that is wrong.
 */
export function digestParagraphs(text: string, links: readonly DigestLink[], linked: (articleId: number) => boolean = () => true): DigestSpan[][] {
  const spans: DigestSpan[] = [];
  let at = 0;
  for (const link of [...links].sort((a, b) => a.start - b.start)) {
    if (link.start < at || link.end <= link.start || link.end > text.length || !linked(link.articleId)) continue;
    if (link.start > at) spans.push({ text: text.slice(at, link.start), articleId: null });
    spans.push({ text: text.slice(link.start, link.end), articleId: link.articleId });
    at = link.end;
  }
  if (at < text.length) spans.push({ text: text.slice(at), articleId: null });

  const paragraphs: DigestSpan[][] = [[]];
  for (const span of spans) {
    span.text.split(/\n+/).forEach((part, index) => {
      if (index > 0) paragraphs.push([]);
      if (part.length > 0) paragraphs.at(-1)!.push({ text: part, articleId: span.articleId });
    });
  }
  return paragraphs.filter((paragraph) => paragraph.some((span) => span.text.trim().length > 0));
}
