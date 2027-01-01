// Shapes shared by the server, the web app and the mobile app. This module must stay free of Node imports
// so that browser and React Native bundles can load it.
import { parse as parseCssSelector } from "css-what";
import { z } from "zod";

import { FIELD_ERROR_CODES, FIELD_ERROR_UNITS } from "./errors.ts";
import { MAX_MENTION_NAME_CHARS, mentionKey, mentionSchema } from "./mentions.ts";

// The kinds of refusal of a field, which the apps word in their own language.
export { FIELD_ERROR_CODES, FIELD_ERROR_UNITS, type FieldErrorCode, type FieldErrorUnit } from "./errors.ts";
import { charCount, MAX_QUERY_CHARS } from "./search/text.ts";

// Normalizing and matching search terms: the apps mark matches as the server finds them.
export * from "./search/text.ts";
// The names found in articles, their kinds and how names are compared.
export * from "./mentions.ts";

export const kindSchema = z.enum(["news", "event"]);
export type Kind = z.infer<typeof kindSchema>;

const timeOfDaySchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "must be HH:MM");
const slugSchema = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "must be lowercase letters, digits and hyphens")
  .max(64);
const languageSchema = z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, "must be a language tag such as en or ja");
const regionSchema = z.string().regex(/^[A-Z]{2}$/, "must be a two-letter region such as US or JP");

// The bounds of the values the screens edit. The schemas and the screens both take them from here, so that a
// screen can say the range and check it before it sends.
export const IMPORTANCE_MIN = 1;
export const IMPORTANCE_MAX = 5;
export const FEED_INTERVAL_MINUTES_MIN = 5;
export const FEED_INTERVAL_MINUTES_MAX = 1440;
export const STALE_FEED_DAYS_MAX = 365;
export const READER_INFO_MAX_CHARS = 4000;
/** The most times of day in a category's schedule, and in the schedule of digests. */
export const SCHEDULE_MAX_TIMES = 24;
export const CATEGORY_NAME_MAX_CHARS = 100;
export const MAX_ARTICLES_PER_RUN = 50;
export const WINDOW_HOURS_MAX = 720;
export const WINDOW_DAYS_MAX = 90;
export const TOPIC_TEXT_MAX_CHARS = 2000;
export const TOPIC_FEEDS_MAX = 50;
export const TOPIC_QUERY_MAX_CHARS = 200;
export const TOPIC_QUERIES_MAX = 8;
export const TERM_GROUP_NAME_MAX_CHARS = 100;
export const HIGHLIGHT_TERM_MAX_CHARS = 100;
export const SAVED_SEARCH_NAME_MAX_CHARS = 100;
export const FEED_TITLE_MAX_CHARS = 200;

const importanceSchema = z.number().int().min(IMPORTANCE_MIN).max(IMPORTANCE_MAX);
/** How often a subscribed feed is fetched, in minutes: five minutes to one day. */
const intervalMinutesSchema = z
  .number()
  .int()
  .min(FEED_INTERVAL_MINUTES_MIN, "must be between 5 and 1440 minutes")
  .max(FEED_INTERVAL_MINUTES_MAX, "must be between 5 and 1440 minutes");

export const searchLocaleSchema = z.object({ language: languageSchema, region: regionSchema });
export type SearchLocale = z.infer<typeof searchLocaleSchema>;

// ---- settings ----------------------------------------------------------------------------------

/**
 * The order of the lists whose entry keeps none of its own: newest first, oldest first, or by relevance. The
 * order by star time is for the starred articles alone, so it is no default.
 */
export const defaultSortSchema = z.enum(["newest", "oldest", "relevance"]);
export type DefaultSort = z.infer<typeof defaultSortSchema>;

export const settingsSchema = z.object({
  readerInfo: z.string().max(READER_INFO_MAX_CHARS),
  outputLanguage: languageSchema,
  timeZone: z.string().min(1),
  search: searchLocaleSchema,
  /** The base fetch interval of subscribed feeds. */
  feedIntervalMinutes: intervalMinutesSchema,
  /** Whether a reader opens the next list with unread articles after marking a list as read. */
  advanceAfterMarkAll: z.boolean(),
  /**
   * Whether a feed article that another feed delivered within seven days is hidden from the lists over
   * everything and over categories, as a duplicate of the one stored first.
   */
  removeDuplicates: z.boolean(),
  /** After how many days without a new item an enabled feed counts as stale. */
  staleFeedDays: z
    .number()
    .int("must be a whole number of days")
    .min(1, "must be between 1 and 365 days")
    .max(STALE_FEED_DAYS_MAX, "must be between 1 and 365 days"),
  /** The times of day, in `timeZone`, at which a digest is made. Empty: digests are made by hand only. */
  digestSchedule: z.array(timeOfDaySchema).max(SCHEDULE_MAX_TIMES),
  /** The order of every list whose entry keeps no order of its own. */
  defaultSort: defaultSortSchema,
});
export type Settings = z.infer<typeof settingsSchema>;

export const settingsUpdateSchema = settingsSchema.partial();
export type SettingsUpdate = z.infer<typeof settingsUpdateSchema>;

// ---- categories --------------------------------------------------------------------------------

export const categorySchema = z.object({
  id: z.number().int(),
  slug: slugSchema,
  name: z.string(),
  kind: kindSchema,
  schedule: z.array(timeOfDaySchema),
  minImportance: importanceSchema,
  maxArticlesPerRun: z.number().int(),
  windowHours: z.number().int().nullable(),
  windowDays: z.number().int().nullable(),
  enabled: z.boolean(),
  createdAt: z.string(),
});
export type Category = z.infer<typeof categorySchema>;

const categoryFields = {
  name: z.string().trim().min(1).max(CATEGORY_NAME_MAX_CHARS),
  schedule: z.array(timeOfDaySchema).max(SCHEDULE_MAX_TIMES),
  minImportance: importanceSchema,
  maxArticlesPerRun: z.number().int().min(1).max(MAX_ARTICLES_PER_RUN),
  windowHours: z.number().int().min(1).max(WINDOW_HOURS_MAX),
  windowDays: z.number().int().min(1).max(WINDOW_DAYS_MAX),
  enabled: z.boolean(),
};

export const categoryCreateSchema = z.object({
  name: categoryFields.name,
  slug: slugSchema.optional(),
  // "status" is accepted by the schema so that the server can answer with a specific refusal.
  kind: z.enum(["news", "event", "status"]),
  schedule: categoryFields.schedule.optional(),
  minImportance: categoryFields.minImportance.optional(),
  maxArticlesPerRun: categoryFields.maxArticlesPerRun.optional(),
  windowHours: categoryFields.windowHours.optional(),
  windowDays: categoryFields.windowDays.optional(),
  enabled: categoryFields.enabled.optional(),
});
export type CategoryCreate = z.infer<typeof categoryCreateSchema>;

export const categoryUpdateSchema = z.object(categoryFields).partial();
export type CategoryUpdate = z.infer<typeof categoryUpdateSchema>;

// ---- topics ------------------------------------------------------------------------------------

export const topicSourcesSchema = z.object({
  feeds: z.array(z.url({ protocol: /^https?$/ })).max(TOPIC_FEEDS_MAX),
  newsSearch: z.boolean(),
  llmSearch: z.boolean(),
});
export type TopicSources = z.infer<typeof topicSourcesSchema>;

const queriesSchema = z.array(z.string().trim().min(1).max(TOPIC_QUERY_MAX_CHARS)).max(TOPIC_QUERIES_MAX);

export const topicSchema = z.object({
  id: z.number().int(),
  categoryId: z.number().int(),
  text: z.string(),
  enabled: z.boolean(),
  interpreted: z.boolean(),
  queries: z.array(z.string()),
  criteria: z.string(),
  sources: topicSourcesSchema,
  sourcesSetByUser: z.boolean(),
  search: searchLocaleSchema.nullable(),
  createdAt: z.string(),
  /**
   * How many misses of the topic's articles were marked after its last interpretation, which the next
   * interpretation reads. Every miss counts for a topic interpreted before the time of interpretation was kept.
   */
  missesSinceInterpretation: z.number().int(),
  /**
   * Whether the topic's web search by the model is cut to once a day, because its last three attempts found no
   * new candidate. Always false for a topic without web search by the model.
   */
  llmSearchReduced: z.boolean(),
});
export type Topic = z.infer<typeof topicSchema>;

const topicText = z.string().trim().min(1).max(TOPIC_TEXT_MAX_CHARS);

export const topicCreateSchema = z.object({
  text: topicText,
  enabled: z.boolean().optional(),
  sources: topicSourcesSchema.partial().optional(),
  search: searchLocaleSchema.nullable().optional(),
  interpretation: z.object({ queries: queriesSchema, criteria: z.string().max(4000) }).optional(),
});
export type TopicCreate = z.infer<typeof topicCreateSchema>;

export const topicUpdateSchema = z.object({
  text: topicText.optional(),
  enabled: z.boolean().optional(),
  sources: topicSourcesSchema.partial().optional(),
  search: searchLocaleSchema.nullable().optional(),
  queries: queriesSchema.optional(),
});
export type TopicUpdate = z.infer<typeof topicUpdateSchema>;

/**
 * The misses of a topic that its next interpretation reads, newest first: those marked within the last 90 days, 20
 * at most.
 */
export const topicMissesSchema = z.object({
  items: z.array(
    z.object({
      id: z.number().int(),
      /** The article the miss was marked on. Null once the article was deleted. */
      articleId: z.number().int().nullable(),
      /** The article's title as it was when the miss was marked. */
      title: z.string(),
      markedAt: z.string(),
      /** Whether the miss was marked after the topic's last interpretation, so that the criteria do not know it yet. */
      sinceInterpretation: z.boolean(),
    }),
  ),
});
export type TopicMisses = z.infer<typeof topicMissesSchema>;

/** What made a version of a topic: its creation, an edit, an interpretation, a settings file, or going back to a version. */
export const topicVersionTriggerSchema = z.enum(["created", "edited", "interpreted", "settings-file", "restored"]);
export type TopicVersionTrigger = z.infer<typeof topicVersionTriggerSchema>;

/**
 * The kept values of a topic after a change of one of them: its text, search words, relevance test, sources and
 * search locale. Whether it is enabled is not kept.
 */
export const topicVersionSchema = z.object({
  id: z.number().int(),
  topicId: z.number().int(),
  createdAt: z.string(),
  trigger: topicVersionTriggerSchema,
  /** The version gone back to, when the trigger is "restored"; null otherwise. */
  restoredFrom: z.number().int().nullable(),
  text: z.string(),
  /** Whether the search words and the relevance test came from an interpretation of the text. */
  interpreted: z.boolean(),
  queries: z.array(z.string()),
  criteria: z.string(),
  sources: topicSourcesSchema,
  search: searchLocaleSchema.nullable(),
});
export type TopicVersion = z.infer<typeof topicVersionSchema>;

export const categoryVersionTriggerSchema = z.enum(["created", "edited", "settings-file"]);
export type CategoryVersionTrigger = z.infer<typeof categoryVersionTriggerSchema>;

/** A category's minimum importance and limit of articles per run, after a change of either. */
export const categoryVersionSchema = z.object({
  id: z.number().int(),
  categoryId: z.number().int(),
  createdAt: z.string(),
  trigger: categoryVersionTriggerSchema,
  minImportance: z.number().int(),
  maxArticlesPerRun: z.number().int(),
});
export type CategoryVersion = z.infer<typeof categoryVersionSchema>;

/** A text to try on a topic before it is saved, with the search locale being edited. Null or left out: the settings'. */
export const topicTrialRequestSchema = z.object({
  text: topicText,
  search: searchLocaleSchema.nullable().optional(),
});
export type TopicTrialRequest = z.infer<typeof topicTrialRequestSchema>;

/** The answer to a request for a trial: started, or refused because a limit leaves too few calls. */
export const topicTrialStartSchema = z.object({
  status: z.enum(["started", "limit", "day", "budget"]),
  /** The trial to ask about. Null when it did not start. */
  id: z.string().nullable(),
});
export type TopicTrialStart = z.infer<typeof topicTrialStartSchema>;

const trialVerdictSchema = z.enum(["accepted", "rejected"]);

/** A candidate whose verdict the trial turned around. */
export const topicTrialChangeSchema = z.object({
  candidateId: z.number().int(),
  title: z.string(),
  url: z.string(),
  siteName: z.string(),
  publishedAt: z.string().nullable(),
  before: z.object({
    verdict: trialVerdictSchema,
    /** The reason stored with the candidate. */
    reason: z.string(),
    /** True when the program gave that reason after the judge accepted it: the judge's own reason is gone. */
    byProgram: z.boolean(),
  }),
  after: z.object({ verdict: trialVerdictSchema, reason: z.string(), importance: z.number().int() }),
  /** True when the trial accepts it with an importance below the category minimum, so no article would show it. */
  belowMinimum: z.boolean(),
});
export type TopicTrialChange = z.infer<typeof topicTrialChangeSchema>;

export const topicTrialResultSchema = z.object({
  queries: z.array(z.string()),
  criteria: z.string(),
  minImportance: z.number().int(),
  /** The candidates judged again. */
  tried: z.number().int(),
  changes: z.array(topicTrialChangeSchema),
});
export type TopicTrialResult = z.infer<typeof topicTrialResultSchema>;

export const topicTrialSchema = z.object({
  id: z.string(),
  topicId: z.number().int(),
  status: z.enum(["running", "succeeded", "failed", "stopped_by_limit"]),
  /** The allowance a trial stopped by limit ran into. */
  stoppedBy: z.enum(["run", "day", "budget"]).nullable(),
  result: topicTrialResultSchema.nullable(),
  error: z.string().nullable(),
});
export type TopicTrial = z.infer<typeof topicTrialSchema>;

/** The most characters a question about an article may have. */
export const ARTICLE_QUESTION_MAX_CHARS = 500;
/** The most characters of an answer to a question about an article. */
export const ARTICLE_ANSWER_MAX_CHARS = 2000;
/** Of an article's text, this much is given to the model with a question, counted from its start. */
export const ARTICLE_QUESTION_TEXT_CHARS = 20_000;

/** A question a reader asks about one article. */
export const articleQuestionSchema = z.object({
  question: z
    .string()
    .trim()
    .min(1)
    .refine((text) => [...text].length <= ARTICLE_QUESTION_MAX_CHARS, { message: `at most ${ARTICLE_QUESTION_MAX_CHARS} characters`, params: { code: "too_long", maximum: ARTICLE_QUESTION_MAX_CHARS, unit: "characters" } }),
});
export type ArticleQuestion = z.infer<typeof articleQuestionSchema>;

/**
 * The answer to a question about an article: answered, or not asked of the model because an allowance is used
 * up. `answer` is null unless answered. Nothing of it is stored.
 */
export const articleAnswerSchema = z.object({
  status: z.enum(["answered", "limit", "day", "budget"]),
  /** Written by a model from the article alone, in the output language. */
  answer: z.string().nullable(),
  /** False when the article does not say what was asked: the answer then says so and tells nothing else. */
  answerable: z.boolean(),
  /** True when the article was longer than what the model was given, so the answer rests on its start only. */
  truncated: z.boolean(),
});
export type ArticleAnswer = z.infer<typeof articleAnswerSchema>;

/** A new wording of a topic that the model proposes, and what it changed. */
export const topicRewriteProposalSchema = z.object({
  text: z.string(),
  /** In the output language: what changed and why, and how the relevance test is likely to change. */
  explanation: z.string(),
});
export type TopicRewriteProposal = z.infer<typeof topicRewriteProposalSchema>;

/**
 * The answer to a request for proposals: proposed, or not asked of the model because an allowance is used up
 * or the topic is not interpreted. The list is empty unless proposed.
 */
export const topicRewriteResultSchema = z.object({
  status: z.enum(["proposed", "limit", "day", "budget", "uninterpreted"]),
  proposals: z.array(topicRewriteProposalSchema),
});
export type TopicRewriteResult = z.infer<typeof topicRewriteResultSchema>;

// ---- articles ----------------------------------------------------------------------------------

export const articleRefSchema = z.object({
  url: z.string(),
  siteName: z.string(),
  title: z.string(),
  publishedAt: z.string().nullable(),
  /** Why the judgement chose this source, as the model wrote it. Null for feed articles and for older sources. */
  reason: z.string().nullable(),
  /** The importance the judgement gave this source. Null where no judgement was kept. */
  importance: z.number().int().nullable(),
  /**
   * True when a follow-up added the source after the reader last read the article before that follow-up. False in an
   * article never read, for a source stored before the time sources were added was kept, and in a feed article.
   */
  isNew: z.boolean(),
});
export type ArticleRef = z.infer<typeof articleRefSchema>;

export const registrationSchema = z.enum(["required", "not_required", "unknown"]);
export type Registration = z.infer<typeof registrationSchema>;

export const articleEventSchema = z.object({
  startsAt: z.string(),
  endsAt: z.string(),
  venue: z.string().nullable(),
  fee: z.string().nullable(),
  registration: registrationSchema,
});
export type ArticleEvent = z.infer<typeof articleEventSchema>;

/** Where an article comes from: written by the model from candidates, or delivered by a subscribed feed. */
export const originSchema = z.enum(["generated", "feed"]);
export type Origin = z.infer<typeof originSchema>;

export const autoSummarySourceSchema = z.enum(["page", "feed"]);

/**
 * The answer to a reader who asks for the summary of the article they opened: it is on its way, the day has
 * no summaries left, or this article does not get one.
 */
export const summaryRequestResultSchema = z.object({ status: z.enum(["queued", "limit", "none"]) });
export type SummaryRequestResult = z.infer<typeof summaryRequestResultSchema>;
export type AutoSummarySource = z.infer<typeof autoSummarySourceSchema>;

export const translationMethodSchema = z.enum(["google", "llm"]);
export type TranslationMethod = z.infer<typeof translationMethodSchema>;

/** The content of a feed article in the output language, as pairs of translation and original. */
export const articleTranslationSchema = z.object({
  /** Null only between a rewrite of the title by the feed and its next translation. */
  translatedTitle: z.string().nullable(),
  /** The language of the original as the translation API found it. Null when a model translated. */
  sourceLanguage: z.string().nullable(),
  segments: z.array(
    z.object({
      /** Markdown, as in the content. */
      original: z.string(),
      /** Markdown. Null for a segment shown as it is: code, images, and what lies past the translated length. */
      translated: z.string().nullable(),
      originalHtml: z.string(),
      translatedHtml: z.string().nullable(),
    }),
  ),
  method: translationMethodSchema,
  /** True when the end of the content was left untranslated because of its length. */
  truncated: z.boolean(),
  createdAt: z.string(),
});
export type ArticleTranslation = z.infer<typeof articleTranslationSchema>;

/**
 * Why the full content of a feed article could not be had: the article has no page, robots.txt forbids it,
 * the destination is refused, the site answered with an HTTP failure or with something that is not HTML, it
 * did not answer in time, the request failed otherwise, no text could be taken out of the page, or what was
 * taken out was shorter than what the feed delivered. A screen turns the reason into a sentence.
 */
export const fullContentErrorReasonSchema = z.enum(["no-url", "robots", "blocked", "http", "not-html", "timeout", "error", "no-content", "shorter"]);
export type FullContentErrorReason = z.infer<typeof fullContentErrorReasonSchema>;

export const fullContentErrorSchema = z.object({
  reason: fullContentErrorReasonSchema,
  /** The HTTP status for `http`, the media type for `not-html`, the message for `error`; otherwise null. */
  detail: z.string().nullable(),
});
export type FullContentError = z.infer<typeof fullContentErrorSchema>;

/** The text of a feed article's page, rewritten as Markdown by the rules of delivered content. */
export const fullContentSchema = z.object({
  body: z.string(),
  bodyHtml: z.string(),
  fetchedAt: z.string(),
});
export type FullContent = z.infer<typeof fullContentSchema>;

/**
 * Where a feed article stands with its full content: not fetched, waiting to be fetched by its feed's setting,
 * fetched, or failed. A generated article is always `none`.
 */
export const fullContentStatusSchema = z.enum(["none", "waiting", "fetched", "failed"]);
export type FullContentStatus = z.infer<typeof fullContentStatusSchema>;

/** The answer to a request for the full content of one feed article, given once the fetch is over. */
export const fullContentResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("fetched"), fullContent: fullContentSchema }),
  z.object({ status: z.literal("failed"), error: fullContentErrorSchema }),
]);
export type FullContentResult = z.infer<typeof fullContentResultSchema>;

// ---- annotations -------------------------------------------------------------------------------

/** The longest quote and the longest note, in characters. */
export const MAX_ANNOTATION_CHARS = 5000;
/** At most this many characters before and after a quote are kept to tell its occurrences apart. */
export const ANCHOR_CONTEXT_CHARS = 32;

const EMPTY = "is empty";

/** A note: trimmed, and none when nothing is left. */
const noteSchema = z
  .string()
  .max(MAX_ANNOTATION_CHARS, `is too long: at most ${MAX_ANNOTATION_CHARS} characters`)
  .transform((note) => {
    const trimmed = note.trim();
    return trimmed.length === 0 ? null : trimmed;
  });

/**
 * A highlight on the body of an article, as a screen finds it again: the text, the text right before and after
 * it, and where it starts. The text around it and the position are counted without spaces and line breaks.
 */
export const highlightSchema = z.object({
  id: z.number().int(),
  articleId: z.number().int(),
  quote: z.string(),
  /** Up to `ANCHOR_CONTEXT_CHARS` characters right before the quote, without spaces. */
  prefix: z.string(),
  /** Up to `ANCHOR_CONTEXT_CHARS` characters right after the quote, without spaces. */
  suffix: z.string(),
  /** Where the quote starts, in characters of the body without spaces. */
  position: z.number().int(),
  note: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Highlight = z.infer<typeof highlightSchema>;

/** The note on a whole article. An article has one at most. */
export const articleNoteSchema = z.object({
  id: z.number().int(),
  articleId: z.number().int(),
  text: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ArticleNote = z.infer<typeof articleNoteSchema>;

/** The annotations of one article: its note, and its highlights oldest first. */
export const articleAnnotationsSchema = z.object({
  note: articleNoteSchema.nullable(),
  highlights: z.array(highlightSchema),
});
export type ArticleAnnotations = z.infer<typeof articleAnnotationsSchema>;

export const highlightCreateSchema = z.object({
  quote: z
    .string()
    .max(MAX_ANNOTATION_CHARS, `is too long: at most ${MAX_ANNOTATION_CHARS} characters`)
    .refine((quote) => quote.trim().length > 0, { message: EMPTY, params: { code: "required" } }),
  prefix: z.string().max(ANCHOR_CONTEXT_CHARS),
  suffix: z.string().max(ANCHOR_CONTEXT_CHARS),
  position: z.number().int().min(0),
  note: noteSchema.nullable().optional().transform((note) => note ?? null),
});
export type HighlightCreate = z.input<typeof highlightCreateSchema>;

/** A change of a highlight's note. Null, or a text of spaces only, removes the note and keeps the highlight. */
export const highlightUpdateSchema = z.object({ note: noteSchema.nullable().transform((note) => note ?? null) });
export type HighlightUpdate = z.input<typeof highlightUpdateSchema>;

/** The note on a whole article, written anew or in place of the one it has. */
export const articleNoteUpdateSchema = z.object({
  text: z
    .string()
    .max(MAX_ANNOTATION_CHARS, `is too long: at most ${MAX_ANNOTATION_CHARS} characters`)
    .trim()
    .min(1, EMPTY),
});
export type ArticleNoteUpdate = z.infer<typeof articleNoteUpdateSchema>;

export const annotationKindSchema = z.enum(["highlight", "note"]);
export type AnnotationKind = z.infer<typeof annotationKindSchema>;

/** One annotation of the list over every article, with the article it belongs to. */
export const annotationListItemSchema = z.object({
  kind: annotationKindSchema,
  id: z.number().int(),
  articleId: z.number().int(),
  origin: originSchema,
  title: z.string(),
  translatedTitle: z.string().nullable(),
  /** Null for a note on the whole article. */
  quote: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
});
export type AnnotationListItem = z.infer<typeof annotationListItemSchema>;

export const annotationListSchema = z.object({
  items: z.array(annotationListItemSchema),
  nextCursor: z.string().nullable(),
});
export type AnnotationList = z.infer<typeof annotationListSchema>;

export const annotationListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().optional(),
});
export type AnnotationListQuery = z.infer<typeof annotationListQuerySchema>;

export const articleSummarySchema = z.object({
  id: z.number().int(),
  /** Null for an article of a feed that belongs to no category. */
  categoryId: z.number().int().nullable(),
  origin: originSchema,
  feedId: z.number().int().nullable(),
  author: z.string().nullable(),
  kind: kindSchema,
  title: z.string(),
  /** The title of a feed article in the output language. Null when there is no translation. */
  translatedTitle: z.string().nullable(),
  summary: z.string(),
  impact: z.string().nullable(),
  /**
   * One or two sentences on what the last rewrite by a follow-up added. Null for an article never rewritten, when
   * the model gave none, and for a feed article.
   */
  updateNote: z.string().nullable(),
  /** Null for a feed article. */
  importance: importanceSchema.nullable(),
  unconfirmed: z.boolean(),
  firstPublishedAt: z.string(),
  updatedAt: z.string(),
  /**
   * What the relevance order sorts by: `updatedAt` moved later by 48 hours times the article's relevance, from 0
   * to 1. A generated article's relevance comes from its importance; a feed article's from how often the reader
   * opens or stars its feed's articles and whether its titles or summary have a highlight term. Not for showing.
   */
  rankAt: z.string(),
  revision: z.number().int(),
  isRead: z.boolean(),
  /** When the article was last marked read. Null for an unread article, and for one read before read times were kept. */
  readAt: z.string().nullable(),
  /**
   * When the article's body was first shown to a reader. Marking it read or unread leaves it as it is. Null for an
   * article never opened, and for one opened before open times were kept.
   */
  openedAt: z.string().nullable(),
  starred: z.boolean(),
  /**
   * When the article was starred. Null for an article without a star. A star given before star times were kept
   * has the article's last update at that time. Starring an article already starred keeps the time.
   */
  starredAt: z.string().nullable(),
  /**
   * True for a generated article whose chain of earlier articles, at most 20, has a starred one: a follow-up of a
   * story the reader starred. False for a feed article.
   */
  followsStarred: z.boolean(),
  /**
   * For a starred generated article, how many of the later articles of its story, followed at most 20 steps, are
   * unread. Zero for any other article.
   */
  unreadFollowUps: z.number().int(),
  primaryUrl: z.string().nullable(),
  refCount: z.number().int(),
  event: articleEventSchema.nullable(),
});
export type ArticleSummary = z.infer<typeof articleSummarySchema>;

export const attachmentKindSchema = z.enum(["image", "audio", "video", "other"]);
export type AttachmentKind = z.infer<typeof attachmentKindSchema>;

/** A file the feed attached to a feed article: an RSS enclosure, a Media RSS content or thumbnail. */
export const articleAttachmentSchema = z.object({
  /** The original address. A screen links to it and never loads it. */
  url: z.string(),
  kind: attachmentKindSchema,
  mimeType: z.string().nullable(),
  /** In bytes, as the feed said. Null when it said nothing usable. */
  size: z.number().int().nullable(),
  title: z.string().nullable(),
  /** For the thumbnail of what the article's page shows, such as a video: that page. Null otherwise. */
  thumbnailOf: z.string().nullable(),
  /** The address a screen loads an image from: the image relay. Null for what is not an image. */
  imageUrl: z.string().nullable(),
});
export type ArticleAttachment = z.infer<typeof articleAttachmentSchema>;

export const articleSchema = articleSummarySchema.extend({
  body: z.string(),
  bodyHtml: z.string(),
  /** The summary a model wrote of a feed article. Null when there is none, and for a generated article. */
  autoSummary: z
    .object({
      text: z.string(),
      /** Written from the article's page, or only from what the feed delivered because the page could not be read. */
      source: autoSummarySourceSchema,
      createdAt: z.string(),
    })
    .nullable(),
  /** True while a feed article waits for its summary. */
  autoSummaryPending: z.boolean(),
  /** True for an article of a feed that translates. Only such an article can be translated. */
  translatable: z.boolean(),
  /** The language of the original as the translation API found it. Null when it is not known. */
  sourceLanguage: z.string().nullable(),
  /** The stored translation of the content. Null until the article is translated. */
  translation: articleTranslationSchema.nullable(),
  /** The full content taken from the feed article's page, apart from what the feed delivered. Null when there is none. */
  fullContent: fullContentSchema.nullable(),
  fullContentStatus: fullContentStatusSchema,
  /** Why the full content could not be had. Null unless the status is `failed`. */
  fullContentError: fullContentErrorSchema.nullable(),
  snippetOnly: z.boolean(),
  /** The article this one follows up, the first of `previousArticles`. Kept for the screens that read only this. */
  previousArticleId: z.number().int().nullable(),
  /**
   * The chain of earlier articles on the story, newest first, at most 20: the article this one follows up, the one
   * that article follows up, and so on. It ends where an article is gone or the chain comes back on itself.
   */
  previousArticles: z.array(z.object({ id: z.number().int(), title: z.string(), firstPublishedAt: z.string() })),
  /**
   * The later articles on the story, newest first, at most 20: the articles that follow this one up, the ones that
   * follow those up, and so on. It ends where the chain comes back on itself. Empty for an article without one.
   */
  laterArticles: z.array(z.object({ id: z.number().int(), title: z.string(), firstPublishedAt: z.string() })),
  /**
   * The other feeds that delivered a feed article, in the order their copies were stored: one entry per
   * copy recorded as a duplicate of this article. Empty for an article without duplicates.
   */
  otherFeeds: z.array(z.object({ articleId: z.number().int(), feedId: z.number().int(), feedTitle: z.string() })),
  /** The generated article a run wrote this feed article into. Null when none did, and for a generated article. */
  summarizedIn: z.object({ id: z.number().int(), title: z.string() }).nullable(),
  /**
   * The feed articles a run wrote into this generated article, in the order they were stored. Articles the filters
   * hide are left out. Empty for a feed article.
   */
  feedArticles: z.array(z.object({ articleId: z.number().int(), feedId: z.number().int(), feedTitle: z.string(), title: z.string() })),
  refs: z.array(articleRefSchema),
  /**
   * What the rewrites since the reader last read the article added, oldest first: each note with the time of its
   * rewrite. Every note after the time the article was read before a rewrite, as with `isNew`; in an article never
   * read, the note of the last rewrite only. A rewrite without a note has no entry. Empty for an article never
   * rewritten and for a feed article. `updateNote` stays the note of the last rewrite.
   */
  updateNotes: z.array(z.object({ note: z.string(), createdAt: z.string() })),
  topics: z.array(z.object({ id: z.number().int(), text: z.string() })),
  /** The reader's highlights and note on the article. A screen finds the highlights in the body it draws. */
  annotations: articleAnnotationsSchema,
  /**
   * The names of people, organizations, products and places found in the article, in the order they were
   * stored. Empty for an article without them, such as one stored before names were kept.
   */
  mentions: z.array(mentionSchema),
  /**
   * The files the feed attached to a feed article, in the order it listed them. Kept apart from the body:
   * highlights, translations, search and filters never see them. Empty for a generated article.
   */
  attachments: z.array(articleAttachmentSchema),
  /** True when the reader marked the generated article as a miss. Always false for a feed article. */
  missed: z.boolean(),
  /**
   * True when the reader stopped the follow-ups of the generated article: a run rejects the stories that follow it up
   * without writing them. Always false for a feed article.
   */
  followUpsStopped: z.boolean(),
});
export type Article = z.infer<typeof articleSchema>;

/**
 * The order of an article list: by the time lists sort by, newest first or oldest first; by relevance, which
 * is by that time moved later by up to 48 hours for the articles nearest the reader's interests (`rankAt`); or,
 * for the starred articles only, by the time they were starred, last starred first.
 */
export const listSortSchema = z.enum(["newest", "oldest", "relevance", "starred"]);
export type ListSort = z.infer<typeof listSortSchema>;

export const articleListQuerySchema = z.object({
  category: z.coerce.number().int().optional(),
  /** Only articles of feeds without a category. */
  uncategorized: z.enum(["true"]).optional(),
  /** Only the feed articles of the feeds that deliver little (`isInfrequentFeed`). */
  infrequent: z.enum(["true"]).optional(),
  origin: originSchema.optional(),
  feed: z.coerce.number().int().optional(),
  kind: kindSchema.optional(),
  unread: z.enum(["true", "false"]).optional(),
  starred: z.enum(["true", "false"]).optional(),
  /** Only the starred articles and those that follow a starred one up (`followsStarred`). */
  starredStory: z.enum(["true"]).optional(),
  includeEnded: z.enum(["true", "false"]).optional(),
  minImportance: z.coerce.number().int().min(1).max(5).optional(),
  /**
   * Only the articles read in the last seven days, last read first, ended events included. Refused together
   * with any other narrowing of the list.
   */
  recentlyRead: z.enum(["true"]).optional(),
  /**
   * Newest first when left out. Refused with `kind=event` and `recentlyRead=true`, whose order is fixed, even
   * as `newest`. `relevance` sorts by `rankAt`, highest first. `starred` is refused without `starred=true`.
   */
  order: listSortSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().optional(),
});
export type ArticleListQuery = z.infer<typeof articleListQuerySchema>;

/** A page of articles and the cursor to the next one. */
export const articlePageSchema = z.object({
  items: z.array(articleSummarySchema),
  nextCursor: z.string().nullable(),
});
export type ArticlePage = z.infer<typeof articlePageSchema>;

export const articleListSchema = articlePageSchema.extend({
  /**
   * When the server read the list. Given as `before` to mark all as read, it covers the articles updated
   * until then, whatever the order and however many pages were loaded.
   */
  asOf: z.string(),
});
export type ArticleList = z.infer<typeof articleListSchema>;

/**
 * A search of the articles. Without narrowing it covers every article, generated and delivered, read or not,
 * ended events included; what filters hide is left out, and so are hidden duplicates unless a feed is named or
 * only starred articles are asked for.
 */
export const articleSearchQuerySchema = z.object({
  /** The terms, separated by spaces. Checked by `parseSearchTerms`: not empty, at most 200 characters. */
  q: z.string(),
  category: z.coerce.number().int().optional(),
  feed: z.coerce.number().int().optional(),
  unread: z.enum(["true"]).optional(),
  /** Only starred articles: those the list of starred articles holds, hidden duplicates included. */
  starred: z.enum(["true"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().optional(),
});
export type ArticleSearchQuery = z.infer<typeof articleSearchQuerySchema>;

export const articleSearchHitSchema = articleSummarySchema.extend({
  /**
   * The text around the first match in the summary, automatic summary, body, impact or venue, on one line and
   * without Markdown; when none of them matches, around the first match in a note of the reader's. Null when
   * only the title or a highlighted text matches.
   */
  excerpt: z.string().nullable(),
  /** True when the excerpt was taken from a note of the reader's. */
  excerptFromNote: z.boolean(),
});
export type ArticleSearchHit = z.infer<typeof articleSearchHitSchema>;

export const articleSearchResultSchema = z.object({
  items: z.array(articleSearchHitSchema),
  nextCursor: z.string().nullable(),
  /** When the server read the result, as in the article list. */
  asOf: z.string(),
  /** The terms as they were matched: normalized, each once. A screen marks them with `matchRanges`. */
  terms: z.array(z.string()),
});
export type ArticleSearchResult = z.infer<typeof articleSearchResultSchema>;

/**
 * The articles of a name: those that have the name among their mentions, as `mentionKey` compares names,
 * generated and delivered, read ones and ended events included, newest first. What filters hide and hidden
 * duplicates are left out, as in a search. The answer has the shape of the article list.
 */
export const mentionArticlesQuerySchema = z.object({
  name: z.string().superRefine((name, context) => {
    if (name.trim().length === 0) context.addIssue({ code: "custom", message: "is empty", params: { code: "required" } });
    else if (charCount(mentionKey(name)) > MAX_MENTION_NAME_CHARS) {
      context.addIssue({ code: "custom", message: `is too long: at most ${MAX_MENTION_NAME_CHARS} characters`, params: { code: "too_big" } });
    }
  }),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().optional(),
});
export type MentionArticlesQuery = z.infer<typeof mentionArticlesQuerySchema>;

export const articleUpdateSchema = z.object({
  isRead: z.boolean().optional(),
  starred: z.boolean().optional(),
  /**
   * Marks a generated article as a miss, which also marks it read, or takes the mark away, which leaves whether it
   * is read as it is. `isRead` in the same request wins, so that an undo puts back how it was. Refused for a feed
   * article.
   */
  missed: z.boolean().optional(),
  /**
   * Stops the follow-ups of a generated article, or lets them come again. Whether it is read stays as it is. Refused
   * for a feed article.
   */
  followUpsStopped: z.boolean().optional(),
});
export type ArticleUpdate = z.infer<typeof articleUpdateSchema>;

export const markReadSchema = z.object({
  categoryId: z.number().int().optional(),
  uncategorized: z.literal(true).optional(),
  /** Only the feed articles of the feeds that deliver little (`isInfrequentFeed`). */
  infrequent: z.literal(true).optional(),
  origin: originSchema.optional(),
  feedId: z.number().int().optional(),
  minImportance: importanceSchema.optional(),
  before: z.iso.datetime({ offset: true }),
  /** Belongs to the other shape: a body with both is refused. */
  articles: z.never().optional(),
});
export type MarkRead = z.infer<typeof markReadSchema>;

/** How many articles one request may name with the versions a screen showed. */
export const MAX_MARK_SEEN = 500;

/** An article as a screen showed it: `updatedAt` is the version on screen, so a later follow-up stays unread. */
export const seenArticleSchema = z.object({ id: z.number().int(), updatedAt: z.iso.datetime({ offset: true }) });
export type SeenArticle = z.infer<typeof seenArticleSchema>;

export const markSeenSchema = z.strictObject({
  articles: z
    .array(seenArticleSchema)
    .min(1, "name at least one article")
    .max(MAX_MARK_SEEN, `too many articles: at most ${MAX_MARK_SEEN}`),
});
export type MarkSeen = z.infer<typeof markSeenSchema>;

/** The body of `POST /articles/mark-read`: a range, or the articles a screen showed. */
export const markReadBodySchema = z.union([markSeenSchema, markReadSchema]);

export const markReadResultSchema = z.object({ updated: z.number().int(), ids: z.array(z.number().int()) });
export type MarkReadResult = z.infer<typeof markReadResultSchema>;

/** The most articles one request puts back to unread. A screen sends more in several requests. */
export const MAX_MARK_UNREAD = 5000;

export const markUnreadSchema = z.object({ ids: z.array(z.number().int()).max(MAX_MARK_UNREAD) });
export type MarkUnread = z.infer<typeof markUnreadSchema>;

export const countsSchema = z.object({
  unread: z.number().int(),
  starred: z.number().int(),
  generatedUnread: z.number().int(),
  uncategorizedUnread: z.number().int(),
  /** Unread feed articles of the feeds that deliver little (`isInfrequentFeed`). */
  infrequentUnread: z.number().int(),
  categories: z.array(
    z.object({
      categoryId: z.number().int(),
      unread: z.number().int(),
      total: z.number().int(),
      generatedUnread: z.number().int(),
      /** Generated articles of the category, read or not: what goes when the category is deleted. */
      generatedTotal: z.number().int(),
    }),
  ),
  feeds: z.array(z.object({ feedId: z.number().int(), unread: z.number().int() })),
  /**
   * Per saved search, how many results it has opened unread only: ended events included, as in a search.
   * Empty from a server without saved searches.
   */
  savedSearches: z.array(z.object({ id: z.number().int(), unread: z.number().int() })).default([]),
});
export type Counts = z.infer<typeof countsSchema>;

// ---- list views --------------------------------------------------------------------------------

/**
 * An entry of the left pane and the drawer that keeps its own list view: a fixed entry, a category, the
 * generated articles of a category, or a subscribed feed. The recently read articles keep none.
 */
export type ListViewTarget =
  | { list: "unread" | "all" | "starred" | "generated" | "feeds" | "uncategorized" }
  | { list: "category" | "category_generated"; categoryId: number }
  | { list: "feed"; feedId: number };

/**
 * The entry a key names, in the form the apps make for a route: `unread`, `all`, `starred`, `generated`,
 * `feeds` (the feed articles of every feed), `uncategorized`, `category-3`, `category-3-generated`, `feed-12`.
 * Null for `recently-read`, which keeps no list view, and for anything else.
 */
export function parseListViewKey(key: string): ListViewTarget | null {
  if (key === "unread" || key === "all" || key === "starred" || key === "generated" || key === "feeds" || key === "uncategorized") return { list: key };
  const category = /^category-(\d{1,15})(-generated)?$/.exec(key);
  if (category) return { list: category[2] === undefined ? "category" : "category_generated", categoryId: Number(category[1]) };
  const feed = /^feed-(\d{1,15})$/.exec(key);
  return feed ? { list: "feed", feedId: Number(feed[1]) } : null;
}

/** The key of an entry, as `parseListViewKey` reads it. */
export function listViewKey(target: ListViewTarget): string {
  if (target.list === "category") return `category-${target.categoryId}`;
  if (target.list === "category_generated") return `category-${target.categoryId}-generated`;
  if (target.list === "feed") return `feed-${target.feedId}`;
  return target.list;
}

/**
 * The format of an article list on the web: `standard`, three lines a row beside the article pane; `compact`,
 * the title alone on one line beside the article pane; `expanded`, each article in full, one after another,
 * without the article pane. The Android app shows every list in its own format and keeps this one as it is.
 */
export const listFormatSchema = z.enum(["standard", "compact", "expanded"]);
export type ListFormat = z.infer<typeof listFormatSchema>;

/**
 * How one entry shows its articles. An entry the server does not answer has every default: the default order
 * of the settings, in the standard format. An entry that keeps a format alone is answered in that order too. Only the entry of starred articles can be in the order by star time. A view stored before
 * there were formats is answered in the standard format.
 */
export const listViewSchema = z.object({ key: z.string(), sort: listSortSchema, format: listFormatSchema.default("standard") });
export type ListView = z.infer<typeof listViewSchema>;

/**
 * The entries whose view differs from the defaults, and the order of every other entry: newest first from a
 * server without the setting.
 */
export const listViewsSchema = z.object({ items: z.array(listViewSchema), defaultSort: defaultSortSchema.default("newest") });
export type ListViews = z.infer<typeof listViewsSchema>;

/** A change to one entry's view. What is left out stays as it is. */
export const listViewUpdateSchema = z.object({ sort: listSortSchema, format: listFormatSchema }).partial();
export type ListViewUpdate = z.infer<typeof listViewUpdateSchema>;

// ---- subscribed feeds --------------------------------------------------------------------------

const feedUrlSchema = z.url({ protocol: /^https?$/ }).max(2000);
const feedTitleSchema = z.string().trim().min(1).max(FEED_TITLE_MAX_CHARS);

/** The longest value one selector of a web feed holds. */
export const MAX_SELECTOR_CHARS = 300;

/** Whether a string reads as a CSS selector. Checked by its syntax, the same way on the server and in the apps. */
export function isCssSelector(value: string): boolean {
  try {
    parseCssSelector(value);
    return true;
  } catch {
    return false;
  }
}

const cssSelectorSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_SELECTOR_CHARS)
  .refine((value) => isCssSelector(value), { message: "not a CSS selector", params: { code: "format" } });

/**
 * How a web feed takes its articles out of its page: `item` finds the elements that repeat once an article;
 * `title`, `link` and `date` find the parts of an article inside one of them. Without `title` the text of the
 * link is the title; without `link` the first link of the item is the link.
 */
export const pageSelectorsSchema = z.object({
  item: cssSelectorSchema,
  title: cssSelectorSchema.optional(),
  link: cssSelectorSchema.optional(),
  date: cssSelectorSchema.optional(),
});
export type PageSelectors = z.infer<typeof pageSelectorsSchema>;

/** A feed: RSS, Atom or RDF. A page: a web page without a feed, whose articles are taken out with selectors. */
export const feedFormatSchema = z.enum(["feed", "page"]);
export type FeedFormat = z.infer<typeof feedFormatSchema>;

export const feedSchema = z.object({
  id: z.number().int(),
  url: z.string(),
  /** Whether the subscription is a feed or a web page; it never changes. */
  format: feedFormatSchema,
  /** The selectors of a web feed. Null for a feed. */
  selectors: pageSelectorsSchema.nullable(),
  title: z.string(),
  siteUrl: z.string().nullable(),
  /**
   * The icon of the feed's site, as a path of the image relay; never its original address. Null when none was
   * found.
   */
  iconUrl: z.string().nullable(),
  categoryId: z.number().int().nullable(),
  /** Null means the base interval of the settings. */
  intervalMinutes: z.number().int().nullable(),
  enabled: z.boolean(),
  /** Whether the articles this feed delivers from now on are summarised by a model. */
  autoSummarize: z.boolean(),
  /** Whether the titles and contents of this feed's articles are translated into the output language. */
  translate: z.boolean(),
  /** Whether the full content of the articles this feed delivers from now on is fetched from their pages. */
  fetchFullContent: z.boolean(),
  /**
   * The element of an article's page that holds its body, for full content and for the summaries that read the
   * page. Null means Readability finds it; so it does on a page where the selector matches nothing.
   */
  contentSelector: z.string().nullable(),
  /**
   * Whether runs of the feed's category offer its articles to the judge as candidates of the category's topics.
   * Only a feed of a category can have it on.
   */
  topicSource: z.boolean(),
  lastFetchedAt: z.string().nullable(),
  lastSucceededAt: z.string().nullable(),
  lastError: z.string().nullable(),
  failureCount: z.number().int(),
  /**
   * When the first of the 410 answers in a row came: the site says the feed is gone for good. Null after any
   * other answer. The feed stays enabled.
   */
  goneAt: z.string().nullable(),
  /**
   * The URL the feed had before permanent redirects replaced it, and when that happened. Null until then, and
   * again once the URL changes another way.
   */
  movedFrom: z.string().nullable(),
  movedAt: z.string().nullable(),
  /** When the feed is fetched next, no earlier than a Retry-After of the last failure asked. Null while it is disabled. */
  nextFetchAt: z.string().nullable(),
  /**
   * When a fetch of every feed was asked for, while this feed still waits for its turn. Null once it was
   * fetched, and for a feed nothing asked for.
   */
  fetchRequestedAt: z.string().nullable(),
  articleCount: z.number().int(),
  starredCount: z.number().int(),
  /** The articles of this feed with an annotation, each counted once: they go with the feed when it is deleted. */
  annotatedCount: z.number().int(),
  createdAt: z.string(),
  /**
   * When a fetch last found an item the feed had never listed, stored as an article or not. Null until one is
   * found; a feed without one is judged from `createdAt`.
   */
  lastNewItemAt: z.string().nullable(),
  /** Whether the feed is enabled and no new item came for more than `staleFeedDays` of the settings. */
  stale: z.boolean(),
  /** The articles of this feed stored within the last 30 days: `received` of its stats. */
  recentArticleCount: z.number().int(),
});
export type Feed = z.infer<typeof feedSchema>;

/** How many days the stats of a feed look back, counted from when its articles were stored. */
export const FEED_STATS_DAYS = 30;

/**
 * The most articles a feed may have stored within the last `FEED_STATS_DAYS` days and still count as one that
 * delivers little: its articles are listed together, so that they are not lost among the feeds that deliver much.
 */
export const INFREQUENT_FEED_MAX = 5;

/** Whether the feed delivers little: at most `INFREQUENT_FEED_MAX` articles stored within the last `FEED_STATS_DAYS` days. */
export function isInfrequentFeed(feed: { recentArticleCount: number }): boolean {
  return feed.recentArticleCount <= INFREQUENT_FEED_MAX;
}

/** What became of the articles a feed delivered within the last `FEED_STATS_DAYS` days. */
export const feedStatsSchema = z.object({
  /** The start of the period: articles stored at or after it are counted. */
  since: z.string(),
  /** Every article stored, hidden ones included. */
  received: z.number().int(),
  /** The ones with an open time. */
  opened: z.number().int(),
  /** The ones with a star now. */
  starred: z.number().int(),
  /** The ones the filters hide now, without the starred and annotated ones. */
  hiddenByFilters: z.number().int(),
  /** The ones recorded as duplicates, while duplicate removal is on; 0 while it is off. */
  hiddenAsDuplicates: z.number().int(),
  lastNewItemAt: z.string().nullable(),
});
export type FeedStats = z.infer<typeof feedStatsSchema>;

const feedFields = z.object({
  url: feedUrlSchema,
  title: feedTitleSchema.optional(),
  categoryId: z.number().int().nullable().optional(),
  intervalMinutes: intervalMinutesSchema.nullable().optional(),
  enabled: z.boolean().optional(),
  autoSummarize: z.boolean().optional(),
  translate: z.boolean().optional(),
  fetchFullContent: z.boolean().optional(),
  /** Null takes it away. A change of it forgets the full content of the feed's unread articles. */
  contentSelector: cssSelectorSchema.nullable().optional(),
  topicSource: z.boolean().optional(),
});

/** A subscription. Without `format` it is a feed; a web feed (`format: "page"`) comes with its selectors. */
export const feedCreateSchema = feedFields
  .extend({ format: feedFormatSchema.optional(), selectors: pageSelectorsSchema.optional() })
  .superRefine((input, context) => {
    if (input.format === "page" && input.selectors === undefined) {
      context.addIssue({ code: "custom", path: ["selectors"], message: "a web feed needs selectors", params: { code: "required" } });
    }
    if (input.format !== "page" && input.selectors !== undefined) {
      context.addIssue({ code: "custom", path: ["selectors"], message: "only a web feed has selectors", params: { code: "not_allowed" } });
    }
  });
export type FeedCreate = z.infer<typeof feedCreateSchema>;

/**
 * A change to a subscription. The format never changes; selectors are taken only by a web feed. A new URL is
 * checked the way a subscription is: it is fetched first, and nothing is stored unless it reads.
 */
export const feedUpdateSchema = feedFields.partial({ url: true }).extend({ selectors: pageSelectorsSchema.optional() });
export type FeedUpdate = z.infer<typeof feedUpdateSchema>;

/** Where a category goes: before another one, or last. */
export const categoryMoveSchema = z.object({ before: z.number().int().nullable() });
export type CategoryMove = z.infer<typeof categoryMoveSchema>;

/** Where a feed goes: into a category or none, before another feed there, or last. */
export const feedMoveSchema = z.object({ categoryId: z.number().int().nullable(), before: z.number().int().nullable() });
export type FeedMove = z.infer<typeof feedMoveSchema>;

export const feedDiscoverSchema = z.object({ url: feedUrlSchema });
export const feedDiscoveryResultSchema = z.object({ feeds: z.array(z.object({ url: z.string(), title: z.string() })) });
export type FeedDiscoveryResult = z.infer<typeof feedDiscoveryResultSchema>;

/** The articles of a page the preview shows at most. */
export const SELECTOR_PREVIEW_ITEMS = 10;

/** What a set of selectors takes out of a page: how many articles, and the first `SELECTOR_PREVIEW_ITEMS` of them. */
export const selectorPreviewSchema = z.object({
  count: z.number().int(),
  items: z.array(z.object({ title: z.string(), url: z.string(), publishedAt: z.string().nullable() })),
});
export type SelectorPreview = z.infer<typeof selectorPreviewSchema>;

export const pageCandidatesRequestSchema = z.object({ url: feedUrlSchema });
export type PageCandidatesRequest = z.infer<typeof pageCandidatesRequestSchema>;

export const pagePreviewRequestSchema = z.object({ url: feedUrlSchema, selectors: pageSelectorsSchema });
export type PagePreviewRequest = z.infer<typeof pagePreviewRequestSchema>;

/**
 * Why the candidates are the server's own guess: the day reached a limit, the model failed or ran out of time,
 * or none of its candidates took an article out of the page.
 */
export const selectorFallbackSchema = z.enum(["limit", "failed", "empty"]);
export type SelectorFallback = z.infer<typeof selectorFallbackSchema>;

/** Candidates for the selectors of a page, each with its preview. Every candidate takes at least one article out. */
export const pageCandidatesSchema = z.object({
  candidates: z.array(z.object({ selectors: pageSelectorsSchema, preview: selectorPreviewSchema })),
  /** True when the candidates are the model's proposal. */
  usedModel: z.boolean(),
  /** Why the model's proposal was not used. Null when it was. */
  fallback: selectorFallbackSchema.nullable(),
});
export type PageCandidates = z.infer<typeof pageCandidatesSchema>;

/** A content selector to try on a feed's newest article, or null for what Readability finds. */
export const contentPreviewRequestSchema = z.object({ contentSelector: cssSelectorSchema.nullable() });
export type ContentPreviewRequest = z.infer<typeof contentPreviewRequestSchema>;

/** The characters of the converted body a content preview shows at most. */
export const CONTENT_PREVIEW_CHARS = 1000;

const contentPreviewArticleSchema = z.object({ id: z.number().int(), title: z.string(), url: z.string() });

/**
 * What a content selector takes out of the page of a feed's newest article with a URL: nothing when the feed
 * has no such article, why when the page could not be read, or the start of the body as full content would
 * store it. `matched` is false when the selector matched no element with text, and the body is Readability's.
 * `chars` counts the whole body; `shorter` is true when it is shorter than what the feed delivered, which full
 * content would refuse.
 */
export const contentPreviewSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("no-article") }),
  z.object({ status: z.literal("failed"), article: contentPreviewArticleSchema, error: fullContentErrorSchema }),
  z.object({
    status: z.literal("ok"),
    article: contentPreviewArticleSchema,
    matched: z.boolean(),
    markdown: z.string(),
    chars: z.number().int(),
    shorter: z.boolean(),
  }),
]);
export type ContentPreview = z.infer<typeof contentPreviewSchema>;

/** What one fetch of a feed did, and the feed as it is afterwards. */
export const feedFetchResultSchema = z.object({
  status: z.enum(["updated", "not_modified", "failed"]),
  created: z.number().int(),
  error: z.string().optional(),
  feed: feedSchema,
});
export type FeedFetchResult = z.infer<typeof feedFetchResultSchema>;

/**
 * What a request to fetch every feed asked for. It answers before anything is fetched: `fetchRequestedAt` of the
 * feeds says which still wait.
 */
export const feedFetchAllResultSchema = z.object({
  /** The enabled feeds that are fetched now. */
  requested: z.number().int(),
  /** The enabled feeds left out because they wait for the time a Retry-After gave. */
  skipped: z.number().int(),
  requestedAt: z.string(),
});
export type FeedFetchAllResult = z.infer<typeof feedFetchAllResultSchema>;

export const opmlImportResultSchema = z.object({
  feedsCreated: z.number().int(),
  feedsSkipped: z.number().int(),
  categoriesCreated: z.number().int(),
});
export type OpmlImportResult = z.infer<typeof opmlImportResultSchema>;

// ---- filters -----------------------------------------------------------------------------------

/** A hide filter hides the feed articles that meet it; a keep filter hides those of its scope that meet none. */
export const filterActionSchema = z.enum(["hide", "keep"]);
export type FilterAction = z.infer<typeof filterActionSchema>;

export const filterFieldSchema = z.enum(["title", "content", "author", "url"]);
export type FilterField = z.infer<typeof filterFieldSchema>;

export const filterMatchSchema = z.enum(["contains", "regex"]);
export type FilterMatch = z.infer<typeof filterMatchSchema>;

/** The most conditions one filter holds, and the longest value a condition holds. */
export const MAX_FILTER_CONDITIONS = 10;
export const MAX_FILTER_VALUE_CHARS = 200;

/** An article meets a condition when any of the chosen fields matches the value. */
export const filterConditionSchema = z.object({
  fields: z
    .array(filterFieldSchema)
    .min(1, "choose at least one field")
    .refine((fields) => new Set(fields).size === fields.length, "a field is chosen twice"),
  match: filterMatchSchema,
  value: z.string().trim().min(1).max(MAX_FILTER_VALUE_CHARS),
});
export type FilterCondition = z.infer<typeof filterConditionSchema>;

export const filterScopeSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("all") }),
  z.object({ type: z.literal("category"), categoryId: z.number().int() }),
  z.object({ type: z.literal("feed"), feedId: z.number().int() }),
]);
export type FilterScope = z.infer<typeof filterScopeSchema>;

export const filterSchema = z.object({
  id: z.number().int(),
  action: filterActionSchema,
  scope: filterScopeSchema,
  conditions: z.array(filterConditionSchema),
  enabled: z.boolean(),
  /** Feed articles without a star this filter hides now. An article several filters hide counts for each. 0 while disabled. */
  hiddenCount: z.number().int(),
  createdAt: z.string(),
});
export type Filter = z.infer<typeof filterSchema>;

const KEEP_EVERYWHERE = "a keep filter cannot apply to everything";

const filterFields = {
  action: filterActionSchema,
  scope: filterScopeSchema,
  conditions: z.array(filterConditionSchema).min(1, "a filter needs at least one condition").max(MAX_FILTER_CONDITIONS),
  enabled: z.boolean(),
};

export const filterCreateSchema = z
  .object({ ...filterFields, enabled: filterFields.enabled.optional() })
  .refine((filter) => !(filter.action === "keep" && filter.scope.type === "all"), { message: KEEP_EVERYWHERE, path: ["scope"], params: { code: "not_allowed" } });
export type FilterCreate = z.infer<typeof filterCreateSchema>;

/** A change to a filter. A keep filter over everything is refused once the change is applied. */
export const filterUpdateSchema = z
  .object(filterFields)
  .partial()
  .refine((filter) => !(filter.action === "keep" && filter.scope?.type === "all"), { message: KEEP_EVERYWHERE, path: ["scope"], params: { code: "not_allowed" } });
export type FilterUpdate = z.infer<typeof filterUpdateSchema>;

/** A changed filter, and how many feed articles came back to the lists with the change. */
export const filterUpdateResultSchema = filterSchema.extend({ restored: z.number().int() });
export type FilterUpdateResult = z.infer<typeof filterUpdateResultSchema>;

export const filterDeleteResultSchema = z.object({ restored: z.number().int() });
export type FilterDeleteResult = z.infer<typeof filterDeleteResultSchema>;

/** A filter to try without saving it. With `id`, the stored filter of that id is left out of the count. */
export const filterPreviewSchema = z
  .object({ ...filterFields, enabled: filterFields.enabled.optional(), id: z.number().int().optional() })
  .refine((filter) => !(filter.action === "keep" && filter.scope.type === "all"), { message: KEEP_EVERYWHERE, path: ["scope"], params: { code: "not_allowed" } });
export type FilterPreview = z.infer<typeof filterPreviewSchema>;

export const filterPreviewResultSchema = z.object({ hiddenCount: z.number().int() });
export type FilterPreviewResult = z.infer<typeof filterPreviewResultSchema>;

/** A page of the feed articles a filter hides. The answer has the shape of the article list. */
export const filterArticlesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().optional(),
});
export type FilterArticlesQuery = z.infer<typeof filterArticlesQuerySchema>;

// ---- rules -------------------------------------------------------------------------------------

/** What a rule does to a feed article when it is first stored. */
export const ruleActionSchema = z.enum(["star", "read", "notify", "summarize", "webhook"]);
export type RuleAction = z.infer<typeof ruleActionSchema>;
export const RULE_ACTIONS = ruleActionSchema.options;

/** The conditions and scope have the form of a filter's. */
export const ruleSchema = z.object({
  id: z.number().int(),
  scope: filterScopeSchema,
  conditions: z.array(filterConditionSchema),
  /** In the order of `RULE_ACTIONS`. */
  actions: z.array(ruleActionSchema),
  enabled: z.boolean(),
  createdAt: z.string(),
});
export type Rule = z.infer<typeof ruleSchema>;

const ruleFields = {
  scope: filterScopeSchema,
  conditions: filterFields.conditions,
  actions: z
    .array(ruleActionSchema)
    .min(1, "a rule needs at least one action")
    .refine((actions) => new Set(actions).size === actions.length, "an action is chosen twice"),
  enabled: z.boolean(),
};

/** How often the sending of one article to the webhook is tried before it is given up. */
export const WEBHOOK_MAX_ATTEMPTS = 4;

/** What became of sending one article to the webhook. */
export const webhookDeliverySchema = z.object({
  articleId: z.number().int(),
  title: z.string(),
  requestedAt: z.string(),
  attempts: z.number().int(),
  /** `waiting` until it is delivered or given up after `WEBHOOK_MAX_ATTEMPTS` attempts. */
  state: z.enum(["waiting", "delivered", "failed"]),
  deliveredAt: z.string().nullable(),
  /** Why the last attempt failed: a status or a kind of failure. Null when none failed. */
  lastError: z.string().nullable(),
});
export type WebhookDelivery = z.infer<typeof webhookDeliverySchema>;

/** The webhook of the configuration file as the screens see it: never its whole address, and never its secret. */
export const webhookStatusSchema = z.object({
  /** False while `webhook.url` is not in config.yaml: nothing is sent then. */
  configured: z.boolean(),
  /** The host of the address, for telling where articles go. Null while not configured. */
  host: z.string().nullable(),
  /** Whether the requests are signed. */
  signed: z.boolean(),
  waiting: z.number().int(),
  /** Given up within the last seven days. */
  failed: z.number().int(),
  /** The latest requests, newest first. */
  recent: z.array(webhookDeliverySchema),
});
export type WebhookStatus = z.infer<typeof webhookStatusSchema>;

export const ruleCreateSchema = z.object({ ...ruleFields, enabled: ruleFields.enabled.optional() });
export type RuleCreate = z.infer<typeof ruleCreateSchema>;

export const ruleUpdateSchema = z.object(ruleFields).partial();
export type RuleUpdate = z.infer<typeof ruleUpdateSchema>;

/** A rule to count against the stored feed articles, without saving it. */
export const rulePreviewSchema = z.object({ scope: ruleFields.scope, conditions: ruleFields.conditions });
export type RulePreview = z.infer<typeof rulePreviewSchema>;

export const rulePreviewResultSchema = z.object({ matchCount: z.number().int() });
export type RulePreviewResult = z.infer<typeof rulePreviewResultSchema>;

/** The feed articles a rule made ones to notify, after a time, newest first. */
export const ruleNotificationsQuerySchema = z.object({
  after: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
export type RuleNotificationsQuery = z.infer<typeof ruleNotificationsQuerySchema>;

export const ruleNotificationSchema = z.object({
  /** When a rule made the article one to notify. */
  notifiedAt: z.string(),
  feedTitle: z.string(),
  article: articleSummarySchema,
});
export type RuleNotification = z.infer<typeof ruleNotificationSchema>;

export const ruleNotificationListSchema = z.object({ items: z.array(ruleNotificationSchema) });
export type RuleNotificationList = z.infer<typeof ruleNotificationListSchema>;

// ---- term highlights ---------------------------------------------------------------------------

/** The colours a term group can take. Their values are in DESIGN.md, one for each colour scheme. */
export const termColorSchema = z.enum(["green", "purple", "pink", "orange"]);
export type TermColor = z.infer<typeof termColorSchema>;
export const TERM_COLORS = termColorSchema.options;

const termGroupNameSchema = z.string().trim().min(1, "a name is required").max(TERM_GROUP_NAME_MAX_CHARS);
const highlightTermTextSchema = z.string().trim().min(1, "a term is required").max(HIGHLIGHT_TERM_MAX_CHARS);

/** A word marked in lists and article texts wherever it occurs, as stop words were matched. */
export const highlightTermSchema = z.object({ id: z.number().int(), text: z.string() });
export type HighlightTerm = z.infer<typeof highlightTermSchema>;

/** Terms under one name and one colour. Groups are kept in an order: where two match one place, the upper one colours it. */
export const termGroupSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  color: termColorSchema,
  terms: z.array(highlightTermSchema),
});
export type TermGroup = z.infer<typeof termGroupSchema>;

export const termGroupCreateSchema = z.object({ name: termGroupNameSchema, color: termColorSchema.optional() });
export type TermGroupCreate = z.infer<typeof termGroupCreateSchema>;

export const termGroupUpdateSchema = z.object({ name: termGroupNameSchema, color: termColorSchema }).partial();
export type TermGroupUpdate = z.infer<typeof termGroupUpdateSchema>;

/** Where a term group goes: before another one, or last. */
export const termGroupMoveSchema = z.object({ before: z.number().int().nullable() });
export type TermGroupMove = z.infer<typeof termGroupMoveSchema>;

export const highlightTermCreateSchema = z.object({ text: highlightTermTextSchema });
export type HighlightTermCreate = z.infer<typeof highlightTermCreateSchema>;

// ---- saved searches ----------------------------------------------------------------------------

const savedSearchNameSchema = z.string().trim().min(1, "a name is required").max(SAVED_SEARCH_NAME_MAX_CHARS);
/** The words of a saved search, as a search takes them: not empty, at most 200 characters. */
const savedSearchQuerySchema = z.string().superRefine((query, context) => {
  if (query.trim().length === 0) context.addIssue({ code: "custom", message: "is empty", params: { code: "required" } });
  else if (charCount(query.trim()) > MAX_QUERY_CHARS) {
    context.addIssue({ code: "custom", message: `is too long: at most ${MAX_QUERY_CHARS} characters`, params: { code: "too_big" } });
  }
});

/**
 * The words of a search with at most one narrowing, under a name, in the order of the left pane. Whether only
 * unread articles count is not part of it: the list opens unread only.
 */
export const savedSearchSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  query: z.string(),
  categoryId: z.number().int().nullable(),
  feedId: z.number().int().nullable(),
});
export type SavedSearch = z.infer<typeof savedSearchSchema>;

export const savedSearchCreateSchema = z
  .object({
    name: savedSearchNameSchema,
    query: savedSearchQuerySchema,
    categoryId: z.number().int().optional(),
    feedId: z.number().int().optional(),
  })
  .refine((input) => input.categoryId === undefined || input.feedId === undefined, {
    message: "narrow to a category or to a feed, not both",
    path: ["feedId"],
    params: { code: "not_allowed" },
  });
export type SavedSearchCreate = z.infer<typeof savedSearchCreateSchema>;

/** Only the name changes: a search with other words or another narrowing is saved anew. */
export const savedSearchUpdateSchema = z.object({ name: savedSearchNameSchema });
export type SavedSearchUpdate = z.infer<typeof savedSearchUpdateSchema>;

/** Where a saved search goes: before another one, or last. */
export const savedSearchMoveSchema = z.object({ before: z.number().int().nullable() });
export type SavedSearchMove = z.infer<typeof savedSearchMoveSchema>;

// ---- runs --------------------------------------------------------------------------------------

export const runStatusSchema = z.enum(["queued", "running", "succeeded", "partial", "failed", "stopped_by_limit"]);
export type RunStatus = z.infer<typeof runStatusSchema>;

export const runFailureSchema = z.object({
  stage: z.string(),
  target: z.string().nullable(),
  message: z.string(),
});
export type RunFailure = z.infer<typeof runFailureSchema>;

/** Why a failed run is not retried: the retries are used up, a later scheduled run came first, the category
 * is disabled or has no enabled topic, or the run was started by hand. */
export const retrySkippedSchema = z.enum(["limit", "superseded", "disabled", "manual"]);
export type RetrySkipped = z.infer<typeof retrySkippedSchema>;

/** The allowance that stopped a run: calls in one run, calls in one day, or the monthly budget. */
export const stopLimitSchema = z.enum(["run", "day", "budget"]);
export type StopLimit = z.infer<typeof stopLimitSchema>;

export const taskNameSchema = z.enum([
  "interpret",
  "search",
  "judge",
  "cluster",
  "write",
  "summarize",
  "translate",
  "proposeSelectors",
  "digest",
  "proposeTopicRewrite",
  "answerQuestion",
]);
export type TaskName = z.infer<typeof taskNameSchema>;

/**
 * Model calls and what they cost. `calls` counts every call, those to providers that cost nothing included; `costUsd`
 * adds up the known costs of the calls to providers that cost money, and is null when none of the calls was one.
 */
export const taskCallsSchema = z.object({ calls: z.number().int(), costUsd: z.number().nullable() });
export type TaskCalls = z.infer<typeof taskCallsSchema>;

export const runSchema = z.object({
  id: z.number().int(),
  categoryId: z.number().int(),
  trigger: z.enum(["schedule", "manual"]),
  slot: z.string().nullable(),
  status: runStatusSchema,
  queuedAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  collected: z.number().int(),
  rejected: z.number().int(),
  articlesCreated: z.number().int(),
  articlesUpdated: z.number().int(),
  llmCalls: z.number().int(),
  failures: z.array(runFailureSchema),
  /** Which retry this run is. 0 for a run that is not a retry. */
  attempt: z.number().int(),
  /** The scheduled run this one retries. Null for a run that is not a retry, and once that run was deleted. */
  retryOf: z.number().int().nullable(),
  /** When the retry of this failed run is due. Null when none is planned, and once the retry was queued. */
  retryAt: z.string().nullable(),
  retrySkipped: retrySkippedSchema.nullable(),
  /** The allowance a run stopped by limit ran into. Null for every other run, and for runs stopped before it was kept. */
  stoppedBy: stopLimitSchema.nullable(),
  /**
   * US dollars the run's calls to providers that cost money used, as far as it is known. Null for a run that made no
   * such call.
   */
  costUsd: z.number().nullable(),
  /** The run's calls to providers that cost money whose cost is not known; `costUsd` leaves them out. */
  unknownCostCalls: z.number().int(),
  /** The run's model calls and their money, by task. Only the tasks the run called are present. */
  callsByTask: z.partialRecord(taskNameSchema, taskCallsSchema),
});
export type Run = z.infer<typeof runSchema>;

/** Where a candidate came from. `subscription`: an article a subscribed feed delivered, offered as a topic source. */
export const sourceKindSchema = z.enum(["feed", "news-search", "llm-search", "subscription"]);
export type SourceKind = z.infer<typeof sourceKindSchema>;

export const candidateSchema = z.object({
  id: z.number().int(),
  runId: z.number().int().nullable(),
  url: z.string(),
  title: z.string(),
  siteName: z.string(),
  publishedAt: z.string().nullable(),
  sourceKind: sourceKindSchema,
  status: z.enum(["rejected", "pending", "accepted"]),
  reason: z.string(),
  importance: z.number().int().nullable(),
  topics: z.array(z.object({ id: z.number().int(), text: z.string() })),
});
export type Candidate = z.infer<typeof candidateSchema>;

// ---- attention ---------------------------------------------------------------------------------

/**
 * What an attention item points out: a category whose latest scheduled run failed with no retry left or stopped
 * at a limit, a topic a run could not interpret, a search that found nothing three times in a row, a topic
 * without an article for 14 days, Google News redirect links that three runs in a row could not resolve, and a
 * topic with three misses or more that its criteria have not taken in yet.
 */
export const attentionKindSchema = z.enum(["run-failed", "uninterpreted", "empty-search", "no-adoption", "google-unresolved", "misses"]);
export type AttentionKind = z.infer<typeof attentionKindSchema>;

/** One thing the runs went through that the user should look at. The fields that do not fit its kind are null. */
export const attentionItemSchema = z.object({
  kind: attentionKindSchema,
  /** Names the kind, the target and what set the item off. Dismissing it hides the item until that changes. */
  key: z.string(),
  categoryId: z.number().int().nullable(),
  categoryName: z.string().nullable(),
  topicId: z.number().int().nullable(),
  topicText: z.string().nullable(),
  /** The run that failed, or that could not interpret the topic. */
  runId: z.number().int().nullable(),
  runStatus: runStatusSchema.nullable(),
  /** The source of a search that found nothing. */
  source: z.enum(["news-search", "llm-search"]).nullable(),
  engine: z.string().nullable(),
  query: z.string().nullable(),
  /**
   * When the state began: the end of the failed run, the first search that found nothing, the last time an
   * article of the topic was written (null when none ever was), the first run that resolved no link, the third
   * miss marked after the topic's last interpretation.
   */
  since: z.string().nullable(),
  /** How many misses of the topic were marked after its last interpretation, for the kind "misses". */
  misses: z.number().int().nullable(),
});
export type AttentionItem = z.infer<typeof attentionItemSchema>;

export const attentionListSchema = z.object({
  /** The items that were not dismissed. */
  items: z.array(attentionItemSchema),
  count: z.number().int(),
});
export type AttentionList = z.infer<typeof attentionListSchema>;

export const attentionDismissalSchema = z.object({ key: z.string().trim().min(1).max(1000) });
export type AttentionDismissal = z.infer<typeof attentionDismissalSchema>;

// ---- topic stats -------------------------------------------------------------------------------

/** How many days the stats of a topic look back, counted from when its candidates and articles were made. */
export const TOPIC_STATS_DAYS = 30;
/** How many sites the stats of a topic name among those whose candidates were rejected most. */
export const TOPIC_STATS_TOP_SITES = 3;

/** What one topic brought within a period. Generated articles only. */
export const topicStatsCountsSchema = z.object({
  /** The candidates collected for the topic, and how many each kind of source found. */
  collected: z.object({
    total: z.number().int(),
    bySource: z.record(sourceKindSchema, z.number().int()),
  }),
  /** Rejected by the judge: the rejections without a reason of the program's. */
  rejectedByJudge: z.number().int(),
  /** Rejected because the importance of their story was below the category's minimum. */
  belowMinimum: z.number().int(),
  /** Rejected because the run had written as many articles as the category allows. */
  overLimit: z.number().int(),
  /** Rejected for a date: no publication time, or an event outside the window or without a date. */
  rejectedByDate: z.number().int(),
  /** Rejected before writing as a follow-up to an article marked as a miss or with its follow-ups stopped. */
  rejectedByMark: z.number().int(),
  /** Rejected before the judge because their site is blocked in the category. */
  blockedSite: z.number().int(),
  /** Generated articles of the topic made within the period. */
  created: z.number().int(),
  /** Generated articles of the topic rewritten at least once, the last time within the period. */
  updated: z.number().int(),
  /** Of the articles in `created`: the ones with an open time. */
  opened: z.number().int(),
  /** Of the articles in `created`: the ones with a star now. */
  starred: z.number().int(),
  /** Of the articles in `created`: the ones marked as a miss for this topic, whenever it was marked. */
  missed: z.number().int(),
  /**
   * The sites with the most rejected candidates, by host, most first, `TOPIC_STATS_TOP_SITES` at most. Candidates
   * without a known host and those rejected because their site is blocked are left out.
   */
  topRejectedSites: z.array(z.object({ host: z.string(), count: z.number().int() })),
});
export type TopicStatsCounts = z.infer<typeof topicStatsCountsSchema>;

/**
 * What one topic of a category brought within the last `TOPIC_STATS_DAYS` days. When a version of the topic was made
 * within them, after the first one and after its first interpretation, the last such version splits the period:
 * `before` counts from the start of the period up to it and `after` from it on. Candidates go by when they were
 * collected and articles by when they were made. The three are left out without such a version.
 */
export const topicStatsEntrySchema = topicStatsCountsSchema.extend({
  topicId: z.number().int(),
  text: z.string(),
  boundary: z.object({ at: z.string(), trigger: topicVersionTriggerSchema }).optional(),
  before: topicStatsCountsSchema.optional(),
  after: topicStatsCountsSchema.optional(),
});
export type TopicStatsEntry = z.infer<typeof topicStatsEntrySchema>;

export const topicStatsSchema = z.object({
  /** The start of the period: candidates and articles made at or after it are counted. */
  since: z.string(),
  /** Every topic of the category, enabled or not, in the order of their ids. */
  topics: z.array(topicStatsEntrySchema),
});
export type TopicStats = z.infer<typeof topicStatsSchema>;

/** The candidates of the topic that no article came from, rejected at any step. */
export function topicRejected(entry: TopicStatsEntry): number {
  return entry.rejectedByJudge + entry.belowMinimum + entry.overLimit + entry.rejectedByDate + entry.rejectedByMark + entry.blockedSite;
}

/** The share of the topic's articles marked as misses; 0 without articles. */
export function topicMissRate(entry: TopicStatsEntry): number {
  return entry.created === 0 ? 0 : entry.missed / entry.created;
}

/** The share of the topic's candidates that no article came from; 0 without candidates. */
export function topicRejectRate(entry: TopicStatsEntry): number {
  return entry.collected.total === 0 ? 0 : topicRejected(entry) / entry.collected.total;
}

/**
 * The topics with problems first: those that collected nothing, then by the share of misses among their articles,
 * then by the share of their candidates no article came from, the highest first; the id breaks ties.
 */
export function rankTopicStats(entries: TopicStatsEntry[]): TopicStatsEntry[] {
  const empty = (entry: TopicStatsEntry) => (entry.collected.total === 0 ? 0 : 1);
  return [...entries].sort(
    (a, b) =>
      empty(a) - empty(b) ||
      topicMissRate(b) - topicMissRate(a) ||
      topicRejectRate(b) - topicRejectRate(a) ||
      a.topicId - b.topicId,
  );
}

// ---- site stats --------------------------------------------------------------------------------

/** A site blocked in a category: its candidates are rejected right after collecting, before the judge. */
export const blockedSiteSchema = z.object({
  /** Lowercased, without a leading `www.`. */
  host: z.string(),
  blockedAt: z.string(),
});
export type BlockedSite = z.infer<typeof blockedSiteSchema>;

/** What the candidates of one site brought to a category within the last `TOPIC_STATS_DAYS` days. */
export const siteStatsEntrySchema = z.object({
  /** The host of the candidates. Empty for the candidates whose site is not known. */
  host: z.string(),
  candidates: z.number().int(),
  accepted: z.number().int(),
  rejected: z.number().int(),
  /** The articles written from the site's candidates. */
  articles: z.number().int(),
  /** Of the articles: the ones with an open time, with a star now, and with a miss mark. */
  opened: z.number().int(),
  starred: z.number().int(),
  missed: z.number().int(),
  /** Whether the site is blocked in the category now. */
  blocked: z.boolean(),
});
export type SiteStatsEntry = z.infer<typeof siteStatsEntrySchema>;

export const siteStatsSchema = z.object({
  /** The start of the period: candidates collected at or after it are counted. */
  since: z.string(),
  /** The sites with candidates in the period, the most candidates first, then by host. */
  sites: z.array(siteStatsEntrySchema),
  /** The sites blocked in the category, by host, whether they had candidates in the period or not. */
  blocked: z.array(blockedSiteSchema),
});
export type SiteStats = z.infer<typeof siteStatsSchema>;

// ---- providers ---------------------------------------------------------------------------------

/** What the providers that cost money used in the current budget period, in US dollars. */
export const budgetStatusSchema = z.object({
  /** The first and the last day of the period, as YYYY-MM-DD. Periods start at midnight UTC. */
  periodStart: z.string(),
  periodEnd: z.string(),
  spentUsd: z.number(),
  monthlyBudgetUsd: z.number(),
  /** The share of the budget at which the screens warn. */
  warnRatio: z.number(),
  /** Calls that ended without an answer: what they cost is not known, and the total leaves them out. */
  unknownCostCalls: z.number().int(),
  byTask: z.record(taskNameSchema, z.number()),
  byProvider: z.record(z.string(), z.number()),
});
export type BudgetStatus = z.infer<typeof budgetStatusSchema>;

/** A provider whose latest calls, three or more, all ended without an answer. */
export const providerFailingSchema = z.object({
  /** How many calls in a row ended without an answer. */
  calls: z.number().int(),
  /** When the first and the last of those calls were made. */
  since: z.string(),
  lastAt: z.string(),
  /** What the last of them failed with, as the adapter said it, for example an HTTP status. */
  message: z.string(),
});
export type ProviderFailing = z.infer<typeof providerFailingSchema>;

export const providerStatusSchema = z.object({
  providers: z.array(
    z.object({
      name: z.string(),
      adapter: z.string(),
      model: z.string(),
      webSearch: z.boolean(),
      /** True for a provider that costs money: its calls count towards the monthly budget. */
      billable: z.boolean(),
      /** Set while the provider's latest calls all failed; null once it answers again. */
      failing: providerFailingSchema.nullable(),
    }),
  ),
  tasks: z.record(taskNameSchema, z.string()),
  /** Calls made today for runs. Summaries of feed articles are counted apart. */
  llmCallsToday: z.number().int(),
  summariesToday: z.number().int(),
  /** Calls made today for digests, counted apart from the calls of runs. */
  digestsToday: z.number().int(),
  limits: z.object({
    llmCallsPerRun: z.number().int(),
    llmCallsPerDay: z.number().int(),
    summariesPerDay: z.number().int(),
    digestsPerDay: z.number().int(),
  }),
  budget: budgetStatusSchema,
});
export type ProviderStatus = z.infer<typeof providerStatusSchema>;

/** Calls, money and calls of unknown cost. Money counts as the budget does; calls count every call. */
const usageAmountsSchema = z.object({
  calls: z.number().int(),
  costUsd: z.number(),
  unknownCostCalls: z.number().int(),
});

/** The model calls of the current budget period, from its first day to now, split several ways. */
export const usageSchema = z.object({
  /** The first and the last day of the period, as YYYY-MM-DD. Periods start at midnight UTC. */
  periodStart: z.string(),
  periodEnd: z.string(),
  /** The share of the period that has passed, from 0 to 1. */
  elapsedRatio: z.number(),
  /** False when no provider costs money: then every amount is 0 and the calls tell the usage. */
  billable: z.boolean(),
  monthlyBudgetUsd: z.number(),
  /** The same total as the budget's. */
  spentUsd: z.number(),
  unknownCostCalls: z.number().int(),
  /** Every category, in the order of the list, with the calls of its runs and the generated articles made in the period. */
  byCategory: z.array(
    usageAmountsSchema.extend({
      categoryId: z.number().int(),
      name: z.string(),
      /** Generated articles of the category made in the period. */
      articlesCreated: z.number().int(),
      /** Those of them the reader has opened. */
      articlesOpened: z.number().int(),
      /** `costUsd` divided by `articlesOpened`. Null when no article was opened. */
      costPerOpenedUsd: z.number().nullable(),
    }),
  ),
  /** The calls that belong to no run: summaries, translations, proposals, digests, and calls whose run was deleted. */
  outsideRuns: usageAmountsSchema,
  /** Every UTC day from the first day of the period to today, days without calls included. */
  byDay: z.array(z.object({ day: z.string(), calls: z.number().int(), costUsd: z.number() })),
  /** The money at the end of the period if it goes on at its average pace so far. */
  projection: z.object({ projectedUsd: z.number(), exceedsBudget: z.boolean() }),
});
export type Usage = z.infer<typeof usageSchema>;

// ---- digests -----------------------------------------------------------------------------------

/**
 * What made a digest: a time of the schedule, a time missed while the server was down, the reader asking for
 * one now, or the reader asking for one of a list of articles.
 */
export const digestTriggerSchema = z.enum(["schedule", "catch-up", "manual", "list"]);
export type DigestTrigger = z.infer<typeof digestTriggerSchema>;

/**
 * The list a digest is asked for: the articles of a name, a search with its narrowing as the search screen
 * has it, or the starred articles. What the reader sends; the server looks the articles up itself.
 */
export const digestTargetRequestSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("mention"), name: mentionArticlesQuerySchema.shape.name }),
  z.object({
    type: z.literal("search"),
    q: z.string(),
    category: z.number().int().optional(),
    feed: z.number().int().optional(),
    unread: z.literal(true).optional(),
  }),
  z.object({ type: z.literal("starred") }),
]);
export type DigestTargetRequest = z.infer<typeof digestTargetRequestSchema>;

/** The list a digest was made of, with the label the screens show in place of the period. */
export const digestTargetSchema = z.object({
  type: z.enum(["mention", "search", "starred"]),
  /** For example 名前：OpenAI, 検索：半導体（カテゴリ：Tech、未読だけ）, スター. */
  label: z.string(),
});
export type DigestTarget = z.infer<typeof digestTargetSchema>;

/**
 * Words of a digest's text that speak of one article: from `start` up to `end`, not including it, counted in
 * UTF-16 code units as the indices of a JavaScript string are. The links of one text do not overlap.
 */
export const digestLinkSchema = z.object({ start: z.number().int().min(0), end: z.number().int().min(0), articleId: z.number().int() });
export type DigestLink = z.infer<typeof digestLinkSchema>;

/**
 * One line of a category section, with the ids of the articles it is drawn from, and where its text speaks of
 * them. A line made before links were kept, or by a server that keeps none, has no links.
 */
export const digestLineSchema = z.object({
  text: z.string(),
  articleIds: z.array(z.number().int()),
  links: z.array(digestLinkSchema).default([]),
});
export type DigestLine = z.infer<typeof digestLineSchema>;

/** The lines on one category. The name is the category's when the digest was made. */
export const digestSectionSchema = z.object({
  categoryId: z.number().int(),
  categoryName: z.string(),
  lines: z.array(digestLineSchema),
});
export type DigestSection = z.infer<typeof digestSectionSchema>;
/** A section as it may be handed over to be stored: its lines may leave their links out. */
export type DigestSectionInput = z.input<typeof digestSectionSchema>;

export const digestSummarySchema = z.object({
  id: z.number().int(),
  createdAt: z.string(),
  periodStart: z.string(),
  periodEnd: z.string(),
  trigger: digestTriggerSchema,
  /** How many articles the model was given. */
  articleCount: z.number().int(),
  /** Plain text, one paragraph for each category, with a blank line between paragraphs. */
  executiveSummary: z.string(),
  /**
   * The list a digest of the trigger `list` was made of; null for a digest of a period. The period of a list
   * digest runs from its oldest article to its newest.
   */
  target: digestTargetSchema.nullable(),
  /** When a reader first opened the digest on a screen; null until then, and from a server that does not record it. */
  openedAt: z.string().nullable().default(null),
});
export type DigestSummary = z.infer<typeof digestSummarySchema>;

export const digestSchema = digestSummarySchema.extend({
  /** Where the executive summary speaks of an article. Empty for a digest made before links were kept. */
  executiveLinks: z.array(digestLinkSchema).default([]),
  sections: z.array(digestSectionSchema),
  /**
   * The source articles that are still stored: those of the lines and those the executive summary links to. An
   * id that is missing here belongs to a deleted article.
   */
  articles: z.array(z.object({ id: z.number().int(), title: z.string(), origin: originSchema })),
});
export type Digest = z.infer<typeof digestSchema>;

/**
 * What the delivery of the latest digest answers: the newest digest of a period as one digest is answered, with
 * the latest attempt that failed with no digest made since, or null.
 */
export const latestDigestSchema = digestSchema.extend({
  lastFailure: z.object({ at: z.string(), message: z.string() }).nullable(),
});
export type LatestDigest = z.infer<typeof latestDigestSchema>;

export const digestListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  /** `period`: only the digests of a period, leaving out those made of a list. Every digest when left out. */
  kind: z.enum(["period"]).optional(),
});
export type DigestListQuery = z.infer<typeof digestListQuerySchema>;

export const digestListSchema = z.object({
  items: z.array(digestSummarySchema),
  /** True while a digest is being made. */
  building: z.boolean(),
  /** The latest attempt that failed with no digest made since: when, and what it failed with. Null otherwise. */
  lastFailure: z.object({ at: z.string(), message: z.string() }).nullable(),
});

/** What the health check answers. It needs no token, so it says that something is wrong and not what. */
export const healthSchema = z.object({
  status: z.literal("ok"),
  version: z.string(),
  /** When the last run that got through ended, over every category; null when none did yet. */
  lastSuccessfulRunAt: z.string().nullable(),
  /** "failing" while the latest calls of any provider all ended without an answer. */
  providers: z.enum(["ok", "failing"]),
});
export type Health = z.infer<typeof healthSchema>;
export type DigestList = z.infer<typeof digestListSchema>;

/**
 * What asking for a digest now did: one is being made; or none is, because the day reached its limit, the
 * budget period used up its budget, or the period holds no article.
 */
export const digestRequestResultSchema = z.object({ status: z.enum(["queued", "limit", "budget", "empty"]) });
export type DigestRequestResult = z.infer<typeof digestRequestResultSchema>;

/**
 * The body of asking for a digest now. Without a target, the digest of the period that ends now; with one, the
 * digest of that list, made of its newest articles, at most 200.
 */
export const digestRequestSchema = z.object({ target: digestTargetRequestSchema.optional() });
export type DigestRequest = z.infer<typeof digestRequestSchema>;

// ---- translation -------------------------------------------------------------------------------

/** How much the translation API was used this month. Holds no key. */
export const translationStatusSchema = z.object({
  /** The current month in the configured time zone, as YYYY-MM. */
  month: z.string(),
  /** Characters sent to the translation API in that month. */
  chars: z.number().int(),
  monthlyChars: z.number().int(),
  /** False when no key is set: a model translates then, and only what is opened. */
  apiKeyConfigured: z.boolean(),
});
export type TranslationStatus = z.infer<typeof translationStatusSchema>;

// ---- settings file -----------------------------------------------------------------------------

const settingsFileTopicSchema = z.object({
  text: topicText,
  enabled: z.boolean().optional(),
  sources: topicSourcesSchema.partial().optional(),
  search: searchLocaleSchema.optional(),
  interpretation: z.object({ queries: queriesSchema, criteria: z.string().max(4000) }).optional(),
});

const settingsFileSubscriptionSchema = z.object({
  url: feedUrlSchema,
  title: feedTitleSchema.optional(),
  intervalMinutes: intervalMinutesSchema.optional(),
  enabled: z.boolean().optional(),
  /** Left out, a new feed has no summaries and a known one keeps what it has. */
  autoSummarize: z.boolean().optional(),
  /** Left out, a new feed is not translated and a known one keeps what it has. */
  translate: z.boolean().optional(),
  /** Left out, a new feed does not fetch full content and a known one keeps what it has. */
  fetchFullContent: z.boolean().optional(),
  /** Left out, a new feed has none and a known one keeps what it has. */
  contentSelector: cssSelectorSchema.optional(),
  /** Left out, a new feed is no topic source and a known one keeps what it has. */
  topicSource: z.boolean().optional(),
  /** The selectors of a web feed. Written for a web feed only: a subscription without them is a feed. */
  selectors: pageSelectorsSchema.optional(),
});
export type SettingsFileSubscription = z.infer<typeof settingsFileSubscriptionSchema>;

const settingsFileCategorySchema = z.object({
  slug: slugSchema,
  name: categoryFields.name,
  kind: kindSchema,
  schedule: categoryFields.schedule.optional(),
  minImportance: categoryFields.minImportance.optional(),
  maxArticlesPerRun: categoryFields.maxArticlesPerRun.optional(),
  windowHours: categoryFields.windowHours.optional(),
  windowDays: categoryFields.windowDays.optional(),
  enabled: categoryFields.enabled.optional(),
  topics: z.array(settingsFileTopicSchema).default([]),
  subscriptions: z.array(settingsFileSubscriptionSchema).default([]),
});

/** A filter's scope in the file: a category by its slug, a feed by its URL. */
const settingsFileFilterScopeSchema = z.union([
  z.literal("all"),
  z.object({ category: slugSchema }).strict(),
  z.object({ feed: feedUrlSchema }).strict(),
]);
export type SettingsFileFilterScope = z.infer<typeof settingsFileFilterScopeSchema>;

const settingsFileFilterSchema = z
  .object({
    action: filterActionSchema,
    scope: settingsFileFilterScopeSchema,
    /** Left out when the filter is enabled. */
    enabled: z.boolean().optional(),
    conditions: filterFields.conditions,
  })
  .refine((filter) => !(filter.action === "keep" && filter.scope === "all"), { message: KEEP_EVERYWHERE, path: ["scope"], params: { code: "not_allowed" } });
export type SettingsFileFilter = z.infer<typeof settingsFileFilterSchema>;

/** A rule in the file. Its scope is named as a filter's. */
const settingsFileRuleSchema = z.object({
  scope: settingsFileFilterScopeSchema,
  /** Left out when the rule is enabled. */
  enabled: z.boolean().optional(),
  conditions: filterFields.conditions,
  actions: ruleFields.actions,
});
export type SettingsFileRule = z.infer<typeof settingsFileRuleSchema>;

/** The format before filters: a word that hid the feed articles containing it in the title, or in the title or content. */
const settingsFileStopWordSchema = z.object({
  text: z.string().trim().min(1).max(100),
  scope: z.enum(["title", "title_and_content"]).optional(),
});

/** A term group in the file, matched by its name. */
const settingsFileTermGroupSchema = z.object({
  name: termGroupNameSchema,
  color: termColorSchema,
  terms: z.array(highlightTermTextSchema).default([]),
});
export type SettingsFileTermGroup = z.infer<typeof settingsFileTermGroupSchema>;

/**
 * The entry of a list view in the file: a fixed entry by its name, a category by its slug, the generated
 * articles of a category with `generatedOnly`, a feed by its URL.
 */
const settingsFileListViewTargetSchema = z.union([
  z.enum(["unread", "all", "starred", "generated", "feeds", "uncategorized"]),
  z.object({ category: slugSchema, generatedOnly: z.boolean().optional() }).strict(),
  z.object({ feed: feedUrlSchema }).strict(),
]);
export type SettingsFileListViewTarget = z.infer<typeof settingsFileListViewTargetSchema>;

/**
 * A list view in the file. A setting left out keeps the stored value; the defaults are left out when written,
 * and so is the order of an entry that follows the default order of the settings.
 */
const settingsFileListViewSchema = z.object({
  list: settingsFileListViewTargetSchema,
  sort: listSortSchema.optional(),
  format: listFormatSchema.optional(),
});
export type SettingsFileListView = z.infer<typeof settingsFileListViewSchema>;

/**
 * A saved search in the file: its narrowing, a category by its slug or a feed by its URL, as a filter's scope
 * names them, and left out for a search over every article.
 */
const settingsFileSavedSearchSchema = z.object({
  name: savedSearchNameSchema,
  query: savedSearchQuerySchema,
  scope: z.union([z.object({ category: slugSchema }).strict(), z.object({ feed: feedUrlSchema }).strict()]).optional(),
});
export type SettingsFileSavedSearch = z.infer<typeof settingsFileSavedSearchSchema>;

export const settingsFileSchema = z.object({
  version: z.literal(1),
  settings: settingsSchema.partial().optional(),
  categories: z.array(settingsFileCategorySchema).default([]),
  /** Subscribed feeds that belong to no category. */
  subscriptions: z.array(settingsFileSubscriptionSchema).default([]),
  filters: z.array(settingsFileFilterSchema).default([]),
  /** Left out when there are none. */
  rules: z.array(settingsFileRuleSchema).default([]),
  /** Read for files written before filters, and turned into hide filters over everything. Never written. */
  stopWords: z.array(settingsFileStopWordSchema).default([]),
  /** In the order of the groups. Left out when there are none. */
  termGroups: z.array(settingsFileTermGroupSchema).default([]),
  /** The entries whose list view differs from the defaults. Left out when there are none. */
  listViews: z.array(settingsFileListViewSchema).default([]),
  /** In the order of the left pane. Left out when there are none. */
  savedSearches: z.array(settingsFileSavedSearchSchema).default([]),
});
export type SettingsFile = z.infer<typeof settingsFileSchema>;
/** The file as it is written: lists that are empty may be left out. */
export type SettingsFileInput = z.input<typeof settingsFileSchema>;

export const importResultSchema = z.object({
  categoriesCreated: z.number().int(),
  categoriesUpdated: z.number().int(),
  topicsCreated: z.number().int(),
  topicsUpdated: z.number().int(),
  feedsCreated: z.number().int(),
  feedsUpdated: z.number().int(),
  filtersCreated: z.number().int(),
  rulesCreated: z.number().int(),
  termGroupsCreated: z.number().int(),
  highlightTermsCreated: z.number().int(),
  /** The entries of `listViews` that were applied. */
  listViewsUpdated: z.number().int(),
  /** Absent from a server without saved searches. */
  savedSearchesCreated: z.number().int().default(0),
});
export type ImportResult = z.infer<typeof importResultSchema>;

// ---- errors ------------------------------------------------------------------------------------

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.enum(["unauthorized", "invalid_input", "not_found", "conflict", "unavailable", "internal"]),
    message: z.string(),
    fields: z
      .array(
        z.object({
          path: z.string(),
          /** In English, for the CLI and the logs. The apps word the refusal from `code` and the bounds. */
          message: z.string(),
          code: z.enum(FIELD_ERROR_CODES).optional(),
          /** The bound of `too_small` and `too_big`, and what it counts. */
          minimum: z.number().optional(),
          maximum: z.number().optional(),
          unit: z.enum(FIELD_ERROR_UNITS).optional(),
        }),
      )
      .optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

// ---- relayed images ----------------------------------------------------------------------------

/**
 * Where the server relays images: `<this path><signature>/<original URL in base64url>`. The API gives image
 * URLs in this form, as paths without an origin; a screen loads an image only when its URL is one of them.
 */
export const IMAGE_PROXY_PATH = "/api/v1/image-proxy/";

/** Whether an image URL is a path of the server's relay, the only kind of image a screen loads. */
export function isImageProxyPath(url: string): boolean {
  return url.startsWith(IMAGE_PROXY_PATH);
}
