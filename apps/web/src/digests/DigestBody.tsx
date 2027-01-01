import { digestParagraphs, type DigestSpan } from "@smarternews/client";
import type { Digest } from "@smarternews/core/api";
import { Link } from "react-router";

/** A row of spans: plain text, and the words that speak of an article as a link to it. */
function Spans({ spans, to }: { spans: DigestSpan[]; to: (articleId: number) => string }) {
  return spans.map((span, index) =>
    span.articleId === null ? (
      span.text
    ) : (
      <Link key={index} to={to(span.articleId)} className="text-primary underline underline-offset-4">
        {span.text}
      </Link>
    ),
  );
}

/**
 * What a digest says: the executive summary, a paragraph for each category, and below it the lines on each
 * category. Where the text speaks of an article, the words are a link to it. A source article of a line that
 * its text does not link to is listed below the line by its title. `to` is where an article is opened: the
 * screens differ in the list it is opened from. An article that is stored no more is not linked and not
 * listed. `dense` is for the digest above a list of articles, which is as narrow as the list: the summary and
 * the names of the categories are set a size smaller.
 */
export function DigestBody({ digest, to, dense = false }: { digest: Digest; to: (articleId: number) => string; dense?: boolean }) {
  const titles = new Map(digest.articles.map((article) => [article.id, article.title]));
  const stored = (id: number) => titles.has(id);
  return (
    <>
      <div className={`flex flex-col ${dense ? "gap-sm type-body-md" : "gap-md type-body-lg"}`}>
        {digestParagraphs(digest.executiveSummary, digest.executiveLinks, stored).map((spans, index) => (
          <p key={index}>
            <Spans spans={spans} to={to} />
          </p>
        ))}
      </div>
      {digest.sections.map((section) => (
        <section key={section.categoryId} aria-label={section.categoryName} className="flex flex-col gap-sm">
          <h3 className={dense ? "type-label-md" : "type-headline-md"}>{section.categoryName}</h3>
          <ul className={`flex list-disc flex-col pl-lg type-body-md ${dense ? "gap-sm" : "gap-md"}`}>
            {section.lines.map((line, index) => {
              const spans = digestParagraphs(line.text, line.links, stored).flat();
              const inText = new Set(spans.map((span) => span.articleId));
              const sources = line.articleIds.filter((id) => stored(id) && !inText.has(id));
              return (
                <li key={index}>
                  <p>
                    <Spans spans={spans} to={to} />
                  </p>
                  {sources.length > 0 ? (
                    <ul aria-label="根拠の記事" className="flex flex-col gap-xs pt-xs type-label-sm">
                      {sources.map((id) => (
                        <li key={id}>
                          <Link to={to(id)} className="tap text-primary underline underline-offset-4">
                            {titles.get(id)}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
