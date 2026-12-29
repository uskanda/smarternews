import { ApiError, eventTime, formatDay, formatFull, fullContentErrorLabel, readingTimeLabel, registrationLabel, type TermMatcher } from "@smarternews/client";
import type { Article, ArticleTranslation } from "@smarternews/core/api";
import { memo, useEffect, useRef } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useArticle, useArticleTranslation, useCategories, useFeeds, useSummaryRequest, useTermMatcher, useTimeZone } from "../api/queries";
import { openSource } from "../lib/links";
import { useTheme } from "../theme/theme";
import { Button, ErrorNotice, Loading } from "../ui/controls";
import { Txt } from "../ui/Txt";
import { Badge, StarMark } from "./ArticleRow";
import { AnnotatedBody, ArticleNote } from "./annotations";
import { Highlighted, highlight } from "./highlight";
import { Markdown, type AnnotationMarks } from "./Markdown";
import { Attachments } from "./Attachments";
import { Mentions } from "./Mentions";

function EventDetails({ article, timeZone }: { article: Article; timeZone: string }) {
  const theme = useTheme();
  const event = article.event!;
  const day = formatDay(event.startsAt, timeZone);
  const rows: Array<[string, string | null]> = [
    ["日時", `${day.date} ${day.weekday} ${eventTime(event, timeZone)}`],
    ["会場", event.venue],
    ["料金", event.fee],
    ["申込", registrationLabel(event.registration)],
  ];
  return (
    <View style={{ gap: theme.spacing.xs }}>
      {rows.map(([name, value]) =>
        value ? (
          <View key={name} accessible accessibilityLabel={`${name} ${value}`} style={{ flexDirection: "row", gap: theme.spacing.lg }}>
            <Txt variant="body-md" color="on-surface-muted">
              {name}
            </Txt>
            <Txt variant="body-md" style={{ flex: 1 }}>
              {value}
            </Txt>
          </View>
        ) : null,
      )}
    </View>
  );
}

/**
 * The content of a translated feed article: segment by segment, the translation as the text to read and the
 * original right under it, smaller and quieter. The pairs come from the server as they are shown. A segment
 * without a translation, and one whose translation is the same text, is shown once as content.
 */
function TranslatedBody({
  translation,
  terms,
  groups,
  marksFor,
}: {
  translation: ArticleTranslation;
  terms?: readonly string[];
  groups: TermMatcher;
  /** The reader's highlights of each original. Translations have none. */
  marksFor: (index: number) => AnnotationMarks | undefined;
}) {
  const theme = useTheme();
  const lastTranslated = translation.segments.findLastIndex((segment) => segment.translated !== null);
  return (
    <View style={{ gap: theme.spacing.lg }}>
      {translation.segments.map((segment, index) => (
        <View key={index} style={{ gap: theme.spacing.lg }}>
          {segment.translated !== null && segment.translated.trim() !== segment.original.trim() ? (
            <View style={{ gap: theme.spacing.xs }}>
              <Markdown text={segment.translated} images highlight={terms} groups={groups} />
              <Markdown text={segment.original} images quiet highlight={terms} groups={groups} annotations={marksFor(index)} />
            </View>
          ) : (
            <Markdown text={segment.original} images highlight={terms} groups={groups} annotations={marksFor(index)} />
          )}
          {translation.truncated && index === lastTranslated ? (
            <Txt variant="label-sm" color="on-surface-muted">
              長い記事のため、ここから先は翻訳していません。
            </Txt>
          ) : null}
        </View>
      ))}
    </View>
  );
}

export interface ArticlePageProps {
  id: number;
  /** True for the page the user is looking at. Only that page marks its article as read and asks for its translation. */
  active: boolean;
  width: number;
  /** The name of the article's category or feed when the list knows it; the page looks it up itself otherwise. */
  sourceName: string;
  onRead: (article: Article) => void;
  onOpenArticle: (id: number) => void;
  /**
   * Opens an article of a feed with that feed's list behind it: the copy another feed delivered, or an article a
   * generated article was written from.
   */
  onOpenCopy: (copy: Article["otherFeeds"][number]) => void;
  /** Opens the list of the articles of a name found in the article. */
  onOpenMention: (name: string) => void;
  /** The full content of this article is being fetched. */
  fullContentFetching: boolean;
  /** The last request for the full content of this article got no answer. */
  fullContentRequestFailed: boolean;
  /** The reader switched from the full content to what the feed delivered. */
  deliveredShown: boolean;
  /** The words of the search the article was opened from, marked in its headline and text. */
  terms?: readonly string[];
}

/**
 * The line before the content of a feed article: which content is shown, the fetch under way, or why the full
 * content could not be had. The button on top of the screen fetches and switches.
 */
function fullContentNote(article: Article, fetching: boolean, requestFailed: boolean, deliveredShown: boolean): string | null {
  if (article.fullContent !== null) return deliveredShown ? "配信された内容を表示しています。" : "元のページから取得した全文を表示しています。";
  if (fetching) return "全文を取得しています。";
  if (requestFailed) return "全文を取得できませんでした。通信に失敗しました。";
  if (article.fullContentError) return `全文を取得できませんでした。${fullContentErrorLabel(article.fullContentError)}`;
  return null;
}

/** One article: what the story is, what it means for the reader, the text, and where it came from. */
/** What stands in the place of the summary while there is none yet. */
const SUMMARY_NOTES = {
  waiting: "AIによる要約を作っています。",
  limit: "今日の要約の上限に達しました。この記事の要約は、明日以降に作ります。",
  late: "要約に時間がかかっています。あとでこの記事を開き直してください。",
} as const;

export const ArticlePage = memo(function ArticlePage({
  id,
  active,
  width,
  sourceName,
  onRead,
  onOpenArticle,
  onOpenCopy,
  onOpenMention,
  fullContentFetching,
  fullContentRequestFailed,
  deliveredShown,
  terms,
}: ArticlePageProps) {
  const theme = useTheme();
  const timeZone = useTimeZone();
  const categories = useCategories();
  const feeds = useFeeds();
  const groups = useTermMatcher();
  const query = useArticle(id);
  const article = query.data;
  const previous = useArticle(article?.previousArticleId ?? null).data;
  // The pager draws the neighbours of the page in view too: an article is translated once the user is on it.
  const translating = useArticleTranslation(article, active);
  const summaryState = useSummaryRequest(article, active);

  // Looking at an unread article marks it as read, once: putting it back to unread must hold while it is open.
  const marked = useRef(false);
  useEffect(() => {
    if (!active || !article || marked.current) return;
    marked.current = true;
    if (!article.isRead) onRead(article);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the page becomes the one in view or its article arrives
  }, [active, article?.id]);

  if (query.isError) {
    const missing = query.error instanceof ApiError && query.error.kind === "not_found";
    return (
      <View style={{ width }}>
        {missing ? (
          <Txt variant="body-md" style={{ padding: theme.spacing.lg }}>
            この記事はありません。保存期間を過ぎて削除された可能性があります。
          </Txt>
        ) : (
          <ErrorNotice error={query.error} onRetry={() => void query.refetch()} />
        )}
      </View>
    );
  }
  if (!article) {
    return (
      <View style={{ width }}>
        <Loading />
      </View>
    );
  }

  // A feed article is what another site delivered: no importance, no sources; the way to its page instead.
  const delivered = article.origin === "feed";
  // The full content stands in the place of what the feed delivered, unless the reader switched back to that.
  const fullShown = article.fullContent !== null && !deliveredShown;
  const translated = article.translation !== null && (fullShown || article.fullContent === null);
  // The originals the body is drawn from, in which highlights are found.
  const parts = translated ? article.translation!.segments.map((segment) => segment.original) : [fullShown ? article.fullContent!.body : article.body];
  const note = delivered ? fullContentNote(article, fullContentFetching, fullContentRequestFailed, deliveredShown) : null;
  // Guessed from the text shown: the full content once it is there, else what the feed delivered or the model wrote.
  const readingTime = readingTimeLabel(fullShown ? article.fullContent!.body : article.body);
  const meta = (
    delivered
      ? [
          sourceName || (feeds.data?.find((entry) => entry.id === article.feedId)?.title ?? ""),
          article.author,
          `${formatFull(article.updatedAt, timeZone)} に公開`,
          readingTime,
        ]
      : [
          sourceName || (categories.data?.find((entry) => entry.id === article.categoryId)?.name ?? ""),
          `${formatFull(article.updatedAt, timeZone)} に更新`,
          `重要度 ${article.importance}`,
          article.revision > 0 ? `更新 ${article.revision}回` : null,
          readingTime,
        ]
  ).filter((part): part is string => Boolean(part));

  return (
    <ScrollView accessibilityLabel="記事" style={{ width }} contentContainerStyle={{ gap: theme.spacing.lg, paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.xl }}>
      {/* One stop for a screen reader, not one per fact. */}
      <View accessible accessibilityLabel={[...meta, ...(article.starred ? ["スター"] : [])].join("、")} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: theme.spacing.md, rowGap: theme.spacing.xs }}>
        {meta.map((part) => (
          <Txt key={part} variant="label-sm" color="on-surface-muted">
            {part}
          </Txt>
        ))}
        {article.starred ? <StarMark /> : null}
      </View>
      <View style={{ gap: theme.spacing.xs }}>
        <Txt variant="headline-lg" heading>
          {highlight(article.translatedTitle ?? article.title, terms, groups)}
        </Txt>
        {article.translatedTitle !== null && article.translatedTitle !== article.title ? (
          // The title as the site wrote it, read out in its own language where the system can.
          <Txt testID="original-title" variant="body-md" color="on-surface-muted" accessibilityLanguage={article.sourceLanguage ?? undefined}>
            {highlight(article.title, terms, groups)}
          </Txt>
        ) : null}
      </View>
      {article.unconfirmed ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
          <Badge tone="warning">未確認</Badge>
          <Txt variant="body-md" style={{ flex: 1 }}>
            噂や非公式の情報に基づいています。
          </Txt>
        </View>
      ) : null}
      {article.impact ? (
        <View testID="impact" style={{ gap: theme.spacing.xs, paddingLeft: theme.spacing.md, borderLeftWidth: theme.spacing.xs, borderLeftColor: theme.colors.mark }}>
          <Txt variant="label-sm" color="on-surface-muted">
            読み手への影響
          </Txt>
          <Txt variant="body-md">{terms ? <Highlighted text={article.impact} terms={terms} /> : article.impact}</Txt>
        </View>
      ) : null}
      {article.event ? <EventDetails article={article} timeZone={timeZone} /> : null}
      {delivered && article.primaryUrl ? (
        <Pressable
          accessibilityRole="link"
          onPress={() => void openSource(article.primaryUrl!)}
          style={{ minHeight: theme.spacing["touch-android"], justifyContent: "center", alignSelf: "flex-start" }}
        >
          <Txt variant="body-md" color="primary" style={{ textDecorationLine: "underline" }}>
            元のページを開く
          </Txt>
        </Pressable>
      ) : null}
      {article.otherFeeds.length > 0 ? (
        // The same story as other feeds delivered it; each name opens that copy.
        <View testID="other-feeds" style={{ gap: theme.spacing.xs }}>
          <Txt variant="label-sm" color="on-surface-muted" heading>
            ほかに配信した購読フィード
          </Txt>
          {article.otherFeeds.map((copy) => (
            <Pressable
              key={copy.articleId}
              accessibilityRole="link"
              accessibilityLabel={copy.feedTitle}
              onPress={() => onOpenCopy(copy)}
              style={{ minHeight: theme.spacing["touch-android"], justifyContent: "center", alignSelf: "flex-start" }}
            >
              <Txt variant="body-md" color="primary" style={{ textDecorationLine: "underline" }}>
                {copy.feedTitle}
              </Txt>
            </Pressable>
          ))}
        </View>
      ) : null}
      {article.summarizedIn ? (
        // The generated article a run wrote this feed article into: the same story, gathered from more pages.
        <View testID="summarized-in" style={{ gap: theme.spacing.xs }}>
          <Txt variant="label-sm" color="on-surface-muted" heading>
            この記事をまとめた生成記事
          </Txt>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={article.summarizedIn.title}
            onPress={() => onOpenArticle(article.summarizedIn!.id)}
            style={{ minHeight: theme.spacing["touch-android"], justifyContent: "center", alignSelf: "flex-start" }}
          >
            <Txt variant="body-md" color="primary" style={{ textDecorationLine: "underline" }}>
              {article.summarizedIn.title}
            </Txt>
          </Pressable>
        </View>
      ) : null}
      {article.autoSummary ? (
        // Text a model wrote: shown as plain words, never as markup, and marked as the model's by its heading.
        <View
          testID="auto-summary"
          style={{ gap: theme.spacing.xs, paddingLeft: theme.spacing.md, borderLeftWidth: theme.spacing.xs, borderLeftColor: theme.colors["outline-strong"] }}
        >
          <Txt variant="label-sm" color="on-surface-muted" heading>
            AIによる要約
          </Txt>
          <Txt variant="body-md">{highlight(article.autoSummary.text, terms, groups)}</Txt>
          {article.autoSummary.source === "feed" ? (
            <Txt variant="label-sm" color="on-surface-muted">
              元のページを読めなかったため、配信された内容だけをもとにしています。
            </Txt>
          ) : null}
        </View>
      ) : summaryState !== "none" ? (
        <Txt variant="label-sm" color="on-surface-muted" accessibilityLiveRegion="polite">
          {SUMMARY_NOTES[summaryState]}
        </Txt>
      ) : null}
      {translating.isFetching ? (
        <Txt variant="label-sm" color="on-surface-muted" accessibilityLiveRegion="polite">
          翻訳しています。
        </Txt>
      ) : translating.isError ? (
        <View style={{ gap: theme.spacing.sm, alignItems: "flex-start" }}>
          <Txt variant="body-md" accessibilityLiveRegion="polite">
            翻訳できませんでした。原文を表示しています。
          </Txt>
          <Button label="翻訳をやり直す" onPress={() => void translating.refetch()} />
        </View>
      ) : null}
      {note ? (
        <Txt variant="label-sm" color="on-surface-muted" accessibilityLiveRegion="polite">
          {note}
        </Txt>
      ) : null}
      <ArticleNote article={article} />
      {/* Highlights are on the full content when there is one: while what the feed delivered is shown instead, none is. */}
      <AnnotatedBody
        article={article}
        parts={parts}
        enabled={article.fullContent === null || fullShown}
        render={(marksFor) =>
          translated ? (
            // The translation is of the full content when there is one: what the feed delivered is then shown without one.
            <TranslatedBody translation={article.translation!} terms={terms} groups={groups} marksFor={marksFor} />
          ) : (
            <Markdown text={parts[0]!} images={delivered} highlight={terms} groups={groups} annotations={marksFor(0)} />
          )
        }
      />
      {/* Below the content, whichever content is shown: the full content, what the feed delivered, or the translation. */}
      <Attachments attachments={article.attachments} />
      <Mentions mentions={article.mentions} onOpen={onOpenMention} />
      {previous ? (
        <View style={{ gap: theme.spacing.xs }}>
          <Txt variant="label-sm" color="on-surface-muted">
            この話題の前の記事
          </Txt>
          <Pressable accessibilityRole="link" onPress={() => onOpenArticle(previous.id)} style={{ minHeight: theme.spacing["touch-android"], justifyContent: "center" }}>
            <Txt variant="body-md" color="primary" style={{ textDecorationLine: "underline" }}>
              {previous.title}
            </Txt>
          </Pressable>
        </View>
      ) : null}
      {delivered ? null : (
      <View style={{ gap: theme.spacing.xs }}>
        <Txt variant="label-sm" color="on-surface-muted">
          出典
        </Txt>
        {article.snippetOnly ? (
          <Txt variant="label-sm" color="on-surface-muted">
            出典のページを読めなかったため、抜粋から書いています。
          </Txt>
        ) : null}
        {article.refs.map((ref) => (
          <Pressable
            key={ref.url}
            accessibilityRole="link"
            accessibilityLabel={[ref.title || ref.url, ref.siteName].filter(Boolean).join("、")}
            onPress={() => void openSource(ref.url)}
            style={{ minHeight: theme.spacing["touch-android"], justifyContent: "center" }}
          >
            <Txt variant="body-md" color="primary" style={{ textDecorationLine: "underline" }}>
              {ref.title || ref.url}
            </Txt>
            {ref.siteName ? (
              <Txt variant="label-sm" color="on-surface-muted">
                {ref.siteName}
              </Txt>
            ) : null}
          </Pressable>
        ))}
      </View>
      )}
      {article.feedArticles.length > 0 ? (
        // The articles of subscribed feeds this article was written from; each opens with its feed's list behind it.
        <View testID="feed-articles" style={{ gap: theme.spacing.xs }}>
          <Txt variant="label-sm" color="on-surface-muted" heading>
            まとめた配信記事
          </Txt>
          {article.feedArticles.map((delivered) => (
            <Pressable
              key={delivered.articleId}
              accessibilityRole="link"
              accessibilityLabel={`${delivered.title}、${delivered.feedTitle}`}
              onPress={() => onOpenCopy(delivered)}
              style={{ minHeight: theme.spacing["touch-android"], justifyContent: "center" }}
            >
              <Txt variant="body-md" color="primary" style={{ textDecorationLine: "underline" }}>
                {delivered.title}
              </Txt>
              <Txt variant="label-sm" color="on-surface-muted">
                {delivered.feedTitle}
              </Txt>
            </Pressable>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
});
