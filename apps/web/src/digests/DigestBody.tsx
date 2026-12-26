import type { Digest } from "@smarternews/core/api";
import { Link } from "react-router";

/**
 * What a digest says: the executive summary, and below it the lines on each category with their source
 * articles. `to` is where a source article is opened: the screens differ in the list it is opened from. A
 * source article that is stored no more is not listed. `dense` is for the digest above a list of articles,
 * which is as narrow as the list: the summary and the names of the categories are set a size smaller.
 */
export function DigestBody({ digest, to, dense = false }: { digest: Digest; to: (articleId: number) => string; dense?: boolean }) {
  const titles = new Map(digest.articles.map((article) => [article.id, article.title]));
  return (
    <>
      <p className={`whitespace-pre-line ${dense ? "type-body-md" : "type-body-lg"}`}>{digest.executiveSummary}</p>
      {digest.sections.map((section) => (
        <section key={section.categoryId} aria-label={section.categoryName} className="flex flex-col gap-sm">
          <h3 className={dense ? "type-label-md" : "type-headline-md"}>{section.categoryName}</h3>
          <ul className={`flex list-disc flex-col pl-lg type-body-md ${dense ? "gap-sm" : "gap-md"}`}>
            {section.lines.map((line, index) => {
              const sources = line.articleIds.filter((id) => titles.has(id));
              return (
                <li key={index}>
                  <p>{line.text}</p>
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
