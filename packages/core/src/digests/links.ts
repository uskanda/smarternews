// The links of a digest: where its text speaks of an article, the model wraps the words in `[words](id)`. The
// server takes the marks out before it stores the text, and keeps where the words are. Every reader of the
// text, such as a notification, gets plain text; the screens put the links back from the places.
import type { DigestLink } from "../api.ts";

const MARK = /\[([^[\]\n]+)\]\(\s*#?(\d+)\s*\)/g;

/**
 * Takes the marks `[words](id)` out of `raw`. Returns the plain text and, for each mark whose id is in `given`,
 * where its words are in that text, counted in UTF-16 code units as string indices are. The words of a mark
 * with another id stay as plain text: an article the model was not given is never linked.
 */
export function parseDigestLinks(raw: string, given: ReadonlySet<number>): { text: string; links: DigestLink[] } {
  let text = "";
  let last = 0;
  const links: DigestLink[] = [];
  for (const match of raw.matchAll(MARK)) {
    text += raw.slice(last, match.index);
    const words = match[1]!;
    const articleId = Number(match[2]);
    if (given.has(articleId) && words.trim().length > 0) links.push({ start: text.length, end: text.length + words.length, articleId });
    text += words;
    last = match.index + match[0].length;
  }
  text += raw.slice(last);
  // The text is stored trimmed: the places follow what is cut off its start.
  const lead = text.length - text.trimStart().length;
  const trimmed = text.trim();
  return {
    text: trimmed,
    links: links
      .map((link) => ({ ...link, start: Math.max(0, link.start - lead), end: Math.min(trimmed.length, link.end - lead) }))
      .filter((link) => link.end > link.start),
  };
}
