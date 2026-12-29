// The server-side configuration file. It lives outside the repository and is read once at start-up.
import { parse } from "yaml";
import { z } from "zod";
import type { TaskName } from "./api.ts";
import { TASK_NAMES } from "./llm/tasks.ts";

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

const claudeCliSchema = z.strictObject({
  adapter: z.literal("claude-cli"),
  model: z.string().min(1),
  command: z.string().min(1).default("claude"),
  extraArgs: z.array(z.string()).default([]),
});

const openAiCompatibleSchema = z.strictObject({
  adapter: z.literal("openai-compatible"),
  baseUrl: z.url({ protocol: /^https?$/ }),
  model: z.string().min(1),
  /** Name of the environment variable that holds the key. The key itself never goes into the file. */
  apiKeyEnv: z.string().min(1).optional(),
  structuredOutput: z.enum(["json_schema", "prompt"]).default("json_schema"),
});

const price = z.number().min(0);

/** US dollars a million tokens, and a web search. Each field set here replaces the shipped price of the model. */
const pricingSchema = z.strictObject({
  inputPerMTok: price.optional(),
  outputPerMTok: price.optional(),
  cacheReadPerMTok: price.optional(),
  cacheWritePerMTok: price.optional(),
  webSearchPerSearch: price.optional(),
});
export type PricingConfig = z.infer<typeof pricingSchema>;

const anthropicSchema = z.strictObject({
  adapter: z.literal("anthropic"),
  model: z.string().min(1),
  /** Where the Messages API is reached, such as a gateway in front of Anthropic. Left out, Anthropic's own address. */
  baseUrl: z.url({ protocol: /^https?$/ }).optional(),
  /** Name of the environment variable that holds the key. The key itself never goes into the file. */
  apiKeyEnv: z.string().min(1).default("ANTHROPIC_API_KEY"),
  /** How much the model thinks. Left out, the model's own default applies. */
  effort: z.enum(["low", "medium", "high"]).optional(),
  /** Web searches one call of the search task may make. */
  maxWebSearches: z.number().int().min(1).max(20).default(5),
  pricing: pricingSchema.optional(),
});

const providerSchema = z.discriminatedUnion("adapter", [claudeCliSchema, openAiCompatibleSchema, anthropicSchema]);
export type ProviderConfig = z.infer<typeof providerSchema>;

const newsEngineSchema = z.enum(["google-news", "bing-news"]);

const tasksSchema = z.strictObject({
  default: z.string(),
  interpret: z.string().optional(),
  search: z.string().optional(),
  judge: z.string().optional(),
  cluster: z.string().optional(),
  write: z.string().optional(),
  summarize: z.string().optional(),
  translate: z.string().optional(),
  proposeSelectors: z.string().optional(),
  digest: z.string().optional(),
  proposeTopicRewrite: z.string().optional(),
  answerQuestion: z.string().optional(),
});

const configSchema = z.strictObject({
  listen: z
    .string()
    .regex(/^[^:\s]+:\d{1,5}$|^\[[0-9a-fA-F:]+\]:\d{1,5}$/, "must be host:port")
    .default("127.0.0.1:8787"),
  providers: z.record(z.string().regex(/^[A-Za-z0-9_-]+$/), providerSchema).optional(),
  tasks: tasksSchema.optional(),
  limits: z
    .strictObject({
      llmCallsPerRun: z.number().int().min(1).default(40),
      /**
       * Every call but the summaries and digests: the calls of runs, the proposals of selectors, topic trials and
       * the proposals of topic rewrites.
       */
      llmCallsPerDay: z.number().int().min(1).default(380),
      /** Summaries of feed articles, counted apart from the calls of runs. */
      summariesPerDay: z.number().int().min(1).default(100),
      /** Proposals of selectors for web feeds, counted in `llmCallsPerDay` as well. 0 leaves them to the program. */
      selectorProposalsPerDay: z.number().int().min(0).default(50),
      /** Calls for digests, counted apart from the calls of runs. 0 makes no digest. */
      digestsPerDay: z.number().int().min(0).default(4),
      /** Calls for topic trials, a second attempt included, counted in `llmCallsPerDay` as well. 0 switches them off. */
      topicTrialsPerDay: z.number().int().min(0).default(30),
      /** Calls that propose a rewrite of a topic, a second attempt included, counted in `llmCallsPerDay` as well. 0 switches them off. */
      topicRewritesPerDay: z.number().int().min(0).default(20),
      /** Calls that answer a question about an article, a second attempt included, counted in `llmCallsPerDay` as well. 0 switches them off. */
      articleQuestionsPerDay: z.number().int().min(0).default(30),
      judgeBatchSize: z.number().int().min(1).max(100).default(30),
      pagesPerRun: z.number().int().min(0).default(20),
      /**
       * Feed articles a run takes, newest first, from the feeds of its category that are topic sources. Two batches
       * of the judge by default. 0 takes none.
       */
      subscriptionCandidatesPerRun: z.number().int().min(0).default(60),
      /** How often a scheduled run that failed is tried again. 0 switches retries off. */
      runRetries: z.number().int().min(0).max(3).default(2),
      /** US dollars the providers that cost money may use in one budget period. */
      monthlyBudgetUsd: z.number().min(0).default(100),
      /** The share of the budget at which the screens warn. */
      budgetWarnRatio: z.number().gt(0).max(1).default(0.8),
      /** The day of the month on which a budget period starts, at midnight UTC. */
      budgetResetDay: z.number().int().min(1).max(31).default(1),
    })
    .prefault({}),
  llm: z
    .strictObject({
      timeoutMs: z.number().int().min(1000).default(180_000),
      searchTimeoutMs: z.number().int().min(1000).default(300_000),
    })
    .prefault({}),
  fetch: z
    .strictObject({
      userAgent: z.string().min(1).nullable().default(null),
      hostIntervalMs: z.number().int().min(0).default(1000),
      timeoutMs: z.number().int().min(100).default(15_000),
      maxBytes: z.number().int().min(1024).default(2_000_000),
      /** The size limit of feeds, apart from the one of pages: a feed that lists every episode grows large. */
      feedMaxBytes: z.number().int().min(1024).default(10_000_000),
      allowPrivateHosts: z.array(z.string().min(1)).default([]),
    })
    .prefault({}),
  translation: z
    .strictObject({
      /** Google's Cloud Translation API. Left out, a model translates. */
      google: z
        .strictObject({
          /** Name of the environment variable that holds the key. The key itself never goes into the file. */
          apiKeyEnv: z.string().min(1),
        })
        .optional(),
      /** No more characters than this are sent to the translation API in one month. */
      monthlyChars: z.number().int().min(0).default(450_000),
      /** Of one article's content, this much is translated, counted from its start. */
      maxCharsPerArticle: z.number().int().min(1).max(100_000).default(20_000),
    })
    .prefault({}),
  /** The images the server relays to the screens, and how long and how much of them it keeps on disk. */
  images: z
    .strictObject({
      cacheDays: z.number().int().min(1).default(7),
      cacheMaxBytes: z.number().int().min(1).default(1_000_000_000),
    })
    .prefault({}),
  /**
   * Where the feed articles go that a rule asks to send. Only this file names the address: it cannot be set
   * through the API. Left out, nothing is sent.
   */
  webhook: z
    .strictObject({
      url: z
        .url({ protocol: /^https?$/ })
        .refine((url) => URL.canParse(url) && new URL(url).username === "" && new URL(url).password === "", "must not hold a user name or a password"),
      /** Name of the environment variable that holds the secret the requests are signed with. The secret itself never goes into the file. */
      secretEnv: z.string().min(1).optional(),
      timeoutMs: z.number().int().min(100).max(60_000).default(10_000),
    })
    .optional(),
  newsSearch: z
    .strictObject({
      /** The older way to name a single engine. Read as a list of one; nothing else reads it. */
      engine: newsEngineSchema.optional(),
      engines: z
        .array(newsEngineSchema)
        .min(1)
        .refine((engines) => new Set(engines).size === engines.length, "name each engine once")
        .optional(),
      maxResultsPerQuery: z.number().int().min(1).max(100).default(10),
    })
    .refine((search) => search.engine === undefined || search.engines === undefined, "write either engine or engines, not both")
    .transform(({ engine, engines, maxResultsPerQuery }) => ({
      engines: engines ?? [engine ?? ("google-news" as const)],
      maxResultsPerQuery,
    }))
    .prefault({}),
});

type ParsedConfig = z.infer<typeof configSchema>;
export interface Config extends Omit<ParsedConfig, "providers" | "tasks"> {
  providers: Record<string, ProviderConfig>;
  tasks: z.infer<typeof tasksSchema>;
}

const SHIPPED_PROVIDERS: Record<string, ProviderConfig> = {
  fast: { adapter: "claude-cli", model: "haiku", command: "claude", extraArgs: [] },
  smart: { adapter: "claude-cli", model: "sonnet", command: "claude", extraArgs: [] },
};

/** Parses the text of config.yaml. `null` means the file does not exist: every default applies. */
export function parseConfig(text: string | null): Config {
  let raw: unknown = {};
  if (text !== null) {
    try {
      raw = parse(text) ?? {};
    } catch (error) {
      throw new ConfigError(`config.yaml is not valid YAML: ${(error as Error).message}`);
    }
  }
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    // Only paths and messages are reported: the offending value could be a secret.
    const details = parsed.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`);
    throw new ConfigError(`config.yaml is invalid:\n  ${details.join("\n  ")}`);
  }
  const { providers, tasks, ...rest } = parsed.data;
  if (providers === undefined) {
    return { ...rest, providers: SHIPPED_PROVIDERS, tasks: tasks ?? { default: "smart", judge: "fast", cluster: "fast" } };
  }
  const names = Object.keys(providers);
  if (names.length === 0) throw new ConfigError("config.yaml is invalid:\n  providers: list at least one provider");
  if (tasks === undefined && names.length > 1) {
    throw new ConfigError("config.yaml is invalid:\n  tasks: name the default provider when several are configured");
  }
  return { ...rest, providers, tasks: tasks ?? { default: names[0]! } };
}

/** The key of the translation API from the environment, or null when none is configured or the variable is empty. */
export function translationApiKey(config: Config, env: Record<string, string | undefined>): string | null {
  const name = config.translation.google?.apiKeyEnv;
  const key = name === undefined ? "" : (env[name] ?? "").trim();
  return key.length > 0 ? key : null;
}

/**
 * Where the webhook sends, with the secret from the environment. Null without `webhook.url`. A named variable
 * that is not set is an error: requests the operator meant to sign are never sent unsigned.
 */
export function webhookDestination(config: Config, env: Record<string, string | undefined>): { url: string; secret: string | null; timeoutMs: number } | null {
  if (config.webhook === undefined) return null;
  const { url, secretEnv, timeoutMs } = config.webhook;
  if (secretEnv === undefined) return { url, secret: null, timeoutMs };
  const secret = (env[secretEnv] ?? "").trim();
  if (secret.length === 0) throw new ConfigError(`webhook.secretEnv names the environment variable ${secretEnv}, which is not set`);
  return { url, secret, timeoutMs };
}

/**
 * Summaries and translations are many and simple, and an answer about one article is read while the reader waits. Left unassigned they go to the provider of this name, when
 * there is one, rather than to the default, which is usually the expensive one.
 */
const CHEAP_PROVIDER = "fast";
const CHEAP_TASKS: readonly TaskName[] = ["summarize", "translate", "answerQuestion"];

/**
 * A proposal of selectors reads a long page once, a digest weighs many articles at once, and a proposal of a topic
 * rewrite weighs what the reader read against what the topic says; all are asked for seldom. They go to this
 * provider when there is one.
 */
const CAPABLE_PROVIDER = "smart";
const CAPABLE_TASKS: readonly TaskName[] = ["proposeSelectors", "digest", "proposeTopicRewrite"];

/** The provider of a task without an assignment. */
function fallbackFor(task: TaskName, config: Config): string {
  if (CHEAP_TASKS.includes(task) && CHEAP_PROVIDER in config.providers) return CHEAP_PROVIDER;
  if (CAPABLE_TASKS.includes(task) && CAPABLE_PROVIDER in config.providers) return CAPABLE_PROVIDER;
  return config.tasks.default;
}

/** Which provider runs each task. Throws when an assignment names a provider that is not configured. */
export function resolveAssignment(config: Config): Record<TaskName, string> {
  const assignment = {} as Record<TaskName, string>;
  const problems: string[] = [];
  if (!(config.tasks.default in config.providers)) {
    problems.push(`tasks.default names the provider "${config.tasks.default}", which is not configured`);
  }
  for (const task of TASK_NAMES) {
    const name = config.tasks[task] ?? fallbackFor(task, config);
    if (config.tasks[task] !== undefined && !(name in config.providers)) {
      problems.push(`the task "${task}" is assigned to the provider "${name}", which is not configured`);
    }
    assignment[task] = name;
  }
  if (problems.length > 0) throw new ConfigError(`config.yaml is invalid:\n  ${problems.join("\n  ")}`);
  return assignment;
}
