// How long an article takes to read, guessed from its text alone. No request is made and nothing is stored.

/** Characters of Japanese or Chinese a minute, and words of other languages a minute, for a reader in no hurry. */
const CJK_PER_MINUTE = 500;
const WORDS_PER_MINUTE = 230;

/** Below this many minutes nothing is said: a short article is read before the guess would help. */
export const MIN_READING_MINUTES = 2;

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;

/** The words of a Markdown text: no images, no addresses of links, no marks. */
function words(markdown: string): string {
  return markdown
    .replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, " ")
    .replace(/\]\([^)\n]*\)/g, "] ")
    .replace(/[#>*_`[\]\\|-]/g, " ");
}

/**
 * The minutes an article of this Markdown takes to read, rounded, or null when it takes less than
 * `MIN_READING_MINUTES`. Japanese and Chinese are counted by the character, anything else by the word.
 */
export function readingMinutes(markdown: string): number | null {
  const text = words(markdown);
  const cjk = text.match(CJK)?.length ?? 0;
  const other = text.replace(CJK, " ").match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
  const minutes = Math.round(cjk / CJK_PER_MINUTE + other / WORDS_PER_MINUTE);
  return minutes >= MIN_READING_MINUTES ? minutes : null;
}

/** What a screen says for it, or null when nothing is said. */
export function readingTimeLabel(markdown: string): string | null {
  const minutes = readingMinutes(markdown);
  return minutes === null ? null : `読む目安 約${minutes}分`;
}
