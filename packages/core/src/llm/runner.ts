import { z } from "zod";
import type { BudgetStatus, ProviderFailing, TaskName, Usage } from "../api.ts";
import type { Clock } from "../clock.ts";
import type { Database } from "../db/database.ts";
import { num } from "../db/rows.ts";
import { usageReport } from "../db/usage.ts";
import { budgetPeriod, startOfLocalDay } from "../time.ts";
import { anyProviderFailing, providerFailing } from "./health.ts";
import { LlmCallError, LlmRejectedError, type LlmAdapter, type LlmCompletion, type LlmUsage } from "./adapter.ts";
import { costOf, type ModelPricing } from "./pricing.ts";
import { TASK_NAMES, tasks, type TaskDefinition, type TaskIo } from "./tasks.ts";

export interface Provider {
  name: string;
  adapterKind: string;
  model: string;
  /** The prices of a provider that costs money; null for one that does not, whose calls the budget ignores. */
  pricing: ModelPricing | null;
  adapter: LlmAdapter;
}

export type LimitScope = "run" | "day" | "budget";

const LIMIT_MESSAGE: Record<LimitScope, string> = {
  run: "the run reached its limit of model calls",
  day: "the day reached its limit of model calls",
  budget: "the budget period used up its monthly budget",
};

/** The model was not called because an allowance is used up. */
export class LlmLimitError extends Error {
  readonly scope: LimitScope;

  constructor(scope: LimitScope) {
    super(LIMIT_MESSAGE[scope]);
    this.name = "LlmLimitError";
    this.scope = scope;
  }
}

/** The task produced nothing usable: the provider failed, timed out, or answered outside the schema twice. */
export class TaskFailedError extends Error {
  readonly task: TaskName;

  constructor(task: TaskName, message: string) {
    super(`${task}: ${message}`);
    this.name = "TaskFailedError";
    this.task = task;
  }
}

/** Counts the model calls of one run. */
export interface CallBudget {
  runId: number | null;
  calls: number;
  /** What the calls are for when the task does not say it: "trial" for a topic trial. */
  purpose?: "trial";
}

/** Summaries of feed articles a day, unless the configuration says otherwise. */
const SUMMARIES_PER_DAY = 100;
/** Proposals of selectors a day, unless the configuration says otherwise. */
const SELECTOR_PROPOSALS_PER_DAY = 50;
/** Calls for digests a day, unless the configuration says otherwise. */
const DIGESTS_PER_DAY = 4;
/** Calls for topic trials a day, unless the configuration says otherwise. */
const TOPIC_TRIALS_PER_DAY = 30;
/** Calls that propose a rewrite of a topic a day, unless the configuration says otherwise. */
const TOPIC_REWRITES_PER_DAY = 20;
/** Answers to questions about articles a day, when the options name no number. */
const ARTICLE_QUESTIONS_PER_DAY = 30;

/** The tasks with an allowance of their own: their calls are not counted towards `llmCallsPerDay`. */
const OWN_ALLOWANCE = "task NOT IN ('summarize', 'digest')";

export interface TaskLimits {
  llmCallsPerRun: number;
  /**
   * Calls for runs, proposals of selectors, topic trials and proposals of topic rewrites. Summaries of feed articles
   * are not counted here.
   */
  llmCallsPerDay: number;
  /** Calls that summarise feed articles. The calls of runs are not counted here. */
  summariesPerDay: number;
  /** Calls that propose selectors for a web feed. They count towards `llmCallsPerDay` as well. */
  selectorProposalsPerDay: number;
  /** Calls that make digests. The calls of runs are not counted here, and these not towards `llmCallsPerDay`. */
  digestsPerDay: number;
  /** Calls of topic trials, a second attempt included. They count towards `llmCallsPerDay` as well. */
  topicTrialsPerDay: number;
  /** Calls that propose a rewrite of a topic, a second attempt included. They count towards `llmCallsPerDay` as well. */
  topicRewritesPerDay: number;
  /** Calls that answer a question about an article, a second attempt included. They count towards `llmCallsPerDay` as well. */
  articleQuestionsPerDay: number;
}

/** The money the providers that cost money may use, and when its period starts again. */
export interface BudgetLimits {
  monthlyBudgetUsd: number;
  warnRatio: number;
  /** The day of the month on which a period starts, at midnight UTC. */
  resetDay: number;
}

const DEFAULT_BUDGET: BudgetLimits = { monthlyBudgetUsd: 100, warnRatio: 0.8, resetDay: 1 };

export interface TaskRunnerOptions {
  db: Database;
  clock: Clock;
  providers: Map<string, Provider>;
  assignment: Record<TaskName, string>;
  limits: Omit<TaskLimits, "summariesPerDay" | "selectorProposalsPerDay" | "digestsPerDay" | "topicTrialsPerDay" | "topicRewritesPerDay" | "articleQuestionsPerDay"> & {
    summariesPerDay?: number;
    selectorProposalsPerDay?: number;
    digestsPerDay?: number;
    topicTrialsPerDay?: number;
    topicRewritesPerDay?: number;
    articleQuestionsPerDay?: number;
  };
  timeouts: { defaultMs: number; searchMs: number };
  timeZone: () => string;
  budget?: BudgetLimits;
}

export class TaskRunner {
  readonly #options: TaskRunnerOptions;

  constructor(options: TaskRunnerOptions) {
    this.#options = options;
  }

  get limits(): TaskLimits {
    return {
      summariesPerDay: SUMMARIES_PER_DAY,
      selectorProposalsPerDay: SELECTOR_PROPOSALS_PER_DAY,
      digestsPerDay: DIGESTS_PER_DAY,
      topicTrialsPerDay: TOPIC_TRIALS_PER_DAY,
      topicRewritesPerDay: TOPIC_REWRITES_PER_DAY,
      articleQuestionsPerDay: ARTICLE_QUESTIONS_PER_DAY,
      ...this.#options.limits,
    };
  }

  providerFor(task: TaskName): Provider {
    return this.#options.providers.get(this.#options.assignment[task])!;
  }

  /** Providers and assignments for display. Holds no credentials. */
  describe(): {
    providers: Array<{ name: string; adapter: string; model: string; webSearch: boolean; billable: boolean; failing: ProviderFailing | null }>;
    tasks: Record<TaskName, string>;
  } {
    return {
      providers: [...this.#options.providers.values()].map((provider) => ({
        name: provider.name,
        adapter: provider.adapterKind,
        model: provider.model,
        webSearch: provider.adapter.capabilities.webSearch,
        billable: provider.pricing !== null,
        failing: providerFailing(this.#options.db, provider.name),
      })),
      tasks: { ...this.#options.assignment },
    };
  }

  /** True while the latest calls of any provider all ended without an answer. */
  anyProviderFailing(): boolean {
    return anyProviderFailing(this.#options.db, this.#options.providers.keys());
  }

  get budget(): BudgetLimits {
    return this.#options.budget ?? DEFAULT_BUDGET;
  }

  #period() {
    return budgetPeriod(this.#options.clock(), this.budget.resetDay);
  }

  /** US dollars the providers that cost money used in the current budget period. */
  spentThisPeriod(): number {
    const { start, end } = this.#period();
    return num(
      this.#options.db
        .prepare("SELECT coalesce(sum(cost_usd), 0) AS n FROM llm_calls WHERE billable = 1 AND created_at >= ? AND created_at < ?")
        .get(start.toISOString(), end.toISOString())!.n,
    );
  }

  budgetStatus(): BudgetStatus {
    const { db } = this.#options;
    const { start, end, firstDay, lastDay } = this.#period();
    const range = [start.toISOString(), end.toISOString()];
    const byTask = Object.fromEntries(TASK_NAMES.map((task) => [task, 0])) as Record<TaskName, number>;
    const byProvider = Object.fromEntries([...this.#options.providers.keys()].map((name) => [name, 0]));
    const rows = db
      .prepare(
        `SELECT task, provider, sum(cost_usd) AS cost FROM llm_calls
          WHERE billable = 1 AND cost_usd IS NOT NULL AND created_at >= ? AND created_at < ? GROUP BY task, provider`,
      )
      .all(...range);
    let spentUsd = 0;
    for (const row of rows) {
      const cost = Number(row.cost);
      spentUsd += cost;
      byTask[String(row.task) as TaskName] = (byTask[String(row.task) as TaskName] ?? 0) + cost;
      byProvider[String(row.provider)] = (byProvider[String(row.provider)] ?? 0) + cost;
    }
    const unknown = db
      .prepare("SELECT count(*) AS n FROM llm_calls WHERE billable = 1 AND cost_usd IS NULL AND created_at >= ? AND created_at < ?")
      .get(...range)!.n;
    const { monthlyBudgetUsd, warnRatio } = this.budget;
    return { periodStart: firstDay, periodEnd: lastDay, spentUsd, monthlyBudgetUsd, warnRatio, unknownCostCalls: num(unknown), byTask, byProvider };
  }

  /** The model calls of the current budget period by category, outside runs and by UTC day, with the projection. */
  usageStatus(): Usage {
    const { db, clock, providers } = this.#options;
    const now = clock();
    const { start, end, firstDay, lastDay } = budgetPeriod(now, this.budget.resetDay);
    const billable = [...providers.values()].some((provider) => provider.pricing !== null);
    return {
      periodStart: firstDay,
      periodEnd: lastDay,
      ...usageReport(db, { start, end, now, monthlyBudgetUsd: this.budget.monthlyBudgetUsd, billable }),
    };
  }

  canSearch(): boolean {
    return this.providerFor("search").adapter.capabilities.webSearch;
  }

  /**
   * Model calls made for runs and proposals of selectors since the start of the current day in the configured
   * time zone. Summaries of feed articles and digests have allowances of their own, so that none uses up another's.
   */
  callsToday(): number {
    return this.#countToday(OWN_ALLOWANCE);
  }

  /**
   * Calls for a digest since the start of the current day, a second attempt included. A call the provider refused
   * before the model ran is left out: it used nothing, and a key that is not accepted must not use up the day.
   */
  digestsToday(): number {
    return this.#countToday("task = 'digest' AND rejected = 0");
  }

  /**
   * Why a digest cannot be made now: the day used its allowance of digests, or the provider of digests costs
   * money and the budget period used up its budget. Null when one can.
   */
  digestBlocked(): "limit" | "budget" | null {
    if (this.digestsToday() >= this.limits.digestsPerDay) return "limit";
    if (this.providerFor("digest").pricing && this.spentThisPeriod() >= this.budget.monthlyBudgetUsd) return "budget";
    return null;
  }

  /** Calls that summarised a feed article since the start of the current day. */
  summariesToday(): number {
    return this.#countToday("task = 'summarize'");
  }

  /** False once the day has used its allowance of summaries. */
  canSummarize(): boolean {
    return this.summariesToday() < this.limits.summariesPerDay;
  }

  /** Calls that proposed selectors since the start of the current day, a second attempt included. */
  selectorProposalsToday(): number {
    return this.#countToday("task = 'proposeSelectors'");
  }

  /** False once the day has used its allowance of proposals, or its allowance of calls. */
  canProposeSelectors(): boolean {
    const limits = this.limits;
    return this.selectorProposalsToday() < limits.selectorProposalsPerDay && this.callsToday() < limits.llmCallsPerDay;
  }

  /** Calls made for topic trials since the start of the current day, a second attempt included. */
  topicTrialsToday(): number {
    return this.#countToday("purpose = 'trial'");
  }

  /**
   * Why a topic trial that needs `calls` model calls cannot start now: the trials of the day have fewer calls left,
   * the calls of the day have fewer left, or a provider of the trial costs money and the budget is used up.
   * Null when it can start. A second attempt after an invalid answer can still stop it on the way.
   */
  trialBlocked(calls: number): "limit" | "day" | "budget" | null {
    const limits = this.limits;
    if (limits.topicTrialsPerDay - this.topicTrialsToday() < calls) return "limit";
    if (limits.llmCallsPerDay - this.callsToday() < calls) return "day";
    const billable = this.providerFor("interpret").pricing !== null || this.providerFor("judge").pricing !== null;
    if (billable && this.spentThisPeriod() >= this.budget.monthlyBudgetUsd) return "budget";
    return null;
  }

  /** Calls that proposed a rewrite of a topic since the start of the current day, a second attempt included. */
  topicRewritesToday(): number {
    return this.#countToday("task = 'proposeTopicRewrite'");
  }

  /**
   * Why a rewrite of a topic cannot be proposed now: the day used its allowance of proposals, or its allowance of
   * calls, or the provider of the task costs money and the budget period used up its budget. Null when it can.
   */
  rewriteBlocked(): "limit" | "day" | "budget" | null {
    const limits = this.limits;
    if (this.topicRewritesToday() >= limits.topicRewritesPerDay) return "limit";
    if (this.callsToday() >= limits.llmCallsPerDay) return "day";
    if (this.providerFor("proposeTopicRewrite").pricing && this.spentThisPeriod() >= this.budget.monthlyBudgetUsd) return "budget";
    return null;
  }

  /** Calls that answered a question about an article since the start of the current day, a second attempt included. */
  articleQuestionsToday(): number {
    return this.#countToday("task = 'answerQuestion'");
  }

  /**
   * Why a question about an article cannot be answered now: the day used its allowance of questions, or its
   * allowance of calls, or the provider of the task costs money and the budget period used up its budget. Null
   * when it can.
   */
  questionBlocked(): "limit" | "day" | "budget" | null {
    const limits = this.limits;
    if (this.articleQuestionsToday() >= limits.articleQuestionsPerDay) return "limit";
    if (this.callsToday() >= limits.llmCallsPerDay) return "day";
    if (this.providerFor("answerQuestion").pricing && this.spentThisPeriod() >= this.budget.monthlyBudgetUsd) return "budget";
    return null;
  }

  #countToday(condition: string): number {
    const { db, clock, timeZone } = this.#options;
    const since = startOfLocalDay(clock(), timeZone()).toISOString();
    return num(db.prepare(`SELECT count(*) AS n FROM llm_calls WHERE ${condition} AND created_at >= ?`).get(since)!.n);
  }

  async run<N extends TaskName>(name: N, input: TaskIo[N]["input"], budget: CallBudget): Promise<TaskIo[N]["output"]> {
    const definition = tasks[name] as unknown as TaskDefinition<TaskIo[N]["input"], TaskIo[N]["output"]>;
    const provider = this.providerFor(name);
    const { system, prompt } = definition.build(input);
    // The dialect marker is dropped: the claude command refuses a schema that carries it.
    const { $schema: _dialect, ...outputSchema } = z.toJSONSchema(definition.wire ?? definition.output) as Record<string, unknown>;
    const timeoutMs = name === "search" ? this.#options.timeouts.searchMs : this.#options.timeouts.defaultMs;

    let problem = "";
    for (let attempt = 0; attempt < 2; attempt += 1) {
      this.#spend(name, budget, provider);
      const started = Date.now();
      let completion: LlmCompletion;
      try {
        completion = await this.#call(provider, { system, prompt, outputSchema, webSearch: name === "search", timeoutMs });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const usage = error instanceof LlmCallError ? error.usage : null;
        this.#record(budget, name, provider, Date.now() - started, message, usage, error instanceof LlmRejectedError);
        throw new TaskFailedError(name, message);
      }
      const parsed = definition.output.safeParse(completion.answer);
      problem = parsed.success
        ? (definition.check?.(input, parsed.data) ?? "")
        : parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
      this.#record(budget, name, provider, Date.now() - started, problem.length > 0 ? `invalid output: ${problem}` : null, completion.usage);
      if (parsed.success && problem.length === 0) return parsed.data;
    }
    throw new TaskFailedError(name, `the output did not match the schema twice (${problem})`);
  }

  #spend(task: TaskName, budget: CallBudget, provider: Provider): void {
    if (task === "summarize") {
      if (!this.canSummarize()) throw new LlmLimitError("day");
    } else if (task === "digest") {
      if (this.digestsToday() >= this.limits.digestsPerDay) throw new LlmLimitError("day");
    } else {
      if (task === "proposeSelectors" && this.selectorProposalsToday() >= this.limits.selectorProposalsPerDay) throw new LlmLimitError("day");
      if (budget.purpose === "trial" && this.topicTrialsToday() >= this.limits.topicTrialsPerDay) throw new LlmLimitError("day");
      if (task === "proposeTopicRewrite" && this.topicRewritesToday() >= this.limits.topicRewritesPerDay) throw new LlmLimitError("day");
      if (task === "answerQuestion" && this.articleQuestionsToday() >= this.limits.articleQuestionsPerDay) throw new LlmLimitError("day");
      if (budget.calls >= this.#options.limits.llmCallsPerRun) throw new LlmLimitError("run");
      if (this.callsToday() >= this.#options.limits.llmCallsPerDay) throw new LlmLimitError("day");
    }
    // Judged on what was spent before the call: one call can take the period a little past its budget.
    if (provider.pricing && this.spentThisPeriod() >= this.budget.monthlyBudgetUsd) throw new LlmLimitError("budget");
    budget.calls += 1;
  }

  async #call(
    provider: Provider,
    request: { system: string; prompt: string; outputSchema: Record<string, unknown>; webSearch: boolean; timeoutMs: number },
  ): Promise<LlmCompletion> {
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        // Reject before aborting: the adapter rejects as soon as it sees the abort, and the timeout must win.
        reject(new Error(`timed out after ${request.timeoutMs} ms`));
        controller.abort();
      }, request.timeoutMs);
    });
    try {
      return await Promise.race([provider.adapter.complete({ ...request, signal: controller.signal }), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  #record(budget: CallBudget, task: TaskName, provider: Provider, durationMs: number, error: string | null, usage: LlmUsage | null, rejected = false): void {
    const cost = provider.pricing && usage ? costOf(provider.pricing, usage) : null;
    this.#options.db
      .prepare(
        `INSERT INTO llm_calls (run_id, task, provider, duration_ms, ok, error, created_at,
                                input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, web_searches, cost_usd, billable,
                                purpose, rejected)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        budget.runId,
        task,
        provider.name,
        durationMs,
        error === null ? 1 : 0,
        error,
        this.#options.clock().toISOString(),
        usage?.inputTokens ?? null,
        usage?.outputTokens ?? null,
        usage?.cacheReadTokens ?? null,
        usage?.cacheWriteTokens ?? null,
        usage?.webSearches ?? null,
        cost,
        provider.pricing ? 1 : 0,
        budget.purpose ?? null,
        rejected ? 1 : 0,
      );
  }
}
