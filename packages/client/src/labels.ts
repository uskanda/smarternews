import type { BudgetStatus, DigestList, ProviderStatus, Run, StopLimit, TaskName, TermColor, Usage } from "@smarternews/core/api";

export const STATUS_LABEL: Record<Run["status"], string> = {
  queued: "待機中",
  running: "実行中",
  succeeded: "成功",
  partial: "一部失敗",
  failed: "失敗",
  stopped_by_limit: "上限で停止",
};

export const TRIGGER_LABEL: Record<Run["trigger"], string> = { schedule: "スケジュール", manual: "手動" };

/** Which retry a run is, for a run that is one. */
export function retryLabel(attempt: number): string {
  return `${attempt}回目のやり直し`;
}

/** Why a failed run is not retried. */
export const RETRY_SKIPPED_LABEL: Record<NonNullable<Run["retrySkipped"]>, string> = {
  limit: "やり直しの上限に達しました。次の実行は、次のスケジュールの時刻です。",
  superseded: "次のスケジュールの実行が先に始まったため、やり直しません。",
  disabled: "カテゴリが無効か、有効なトピックがないため、やり直しません。",
  manual: "手動の実行は、自動ではやり直しません。",
};

const STOP_LIMIT_LABEL: Record<StopLimit, string> = {
  run: "1回の実行のLLMの呼び出し回数が上限に達したため、途中で止まりました。",
  day: "その日のLLMの呼び出し回数が上限に達したため、途中で止まりました。",
  budget: "月の予算に達したため、途中で止まりました。",
};

/** Why a run stopped by limit stopped. Runs stopped before the server kept the allowance have none. */
export function stopLimitLabel(stoppedBy: StopLimit | null): string {
  return stoppedBy ? STOP_LIMIT_LABEL[stoppedBy] : "LLMの呼び出し回数が上限に達したため、途中で止まりました。";
}

const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** US dollars to the cent: $12.34. */
export function formatUsd(amount: number): string {
  return USD.format(amount);
}

/** The money of a run, or a dash for a run that called no provider that costs money. */
export function runCostLabel(costUsd: number | null): string {
  return costUsd === null ? "—" : formatUsd(costUsd);
}

/** A day of a budget period, YYYY-MM-DD, as 11月9日. Periods are counted in UTC, so the date is shown as it is. */
export function periodDayLabel(day: string): string {
  const [, month, date] = day.split("-").map(Number);
  return `${month}月${date}日`;
}

/** The first day of the period after the one that ends on this day. */
export function nextPeriodStart(periodEnd: string): string {
  const next = new Date(`${periodEnd}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/** How much of the budget the period used, in whole percent, whether to warn, and whether the budget is used up. */
export function budgetShare(budget: Pick<BudgetStatus, "spentUsd" | "monthlyBudgetUsd" | "warnRatio">): {
  percent: number;
  warn: boolean;
  reached: boolean;
} {
  const { spentUsd, monthlyBudgetUsd, warnRatio } = budget;
  const reached = spentUsd >= monthlyBudgetUsd;
  return {
    percent: monthlyBudgetUsd > 0 ? Math.min(100, Math.floor((spentUsd / monthlyBudgetUsd) * 100 + 1e-9)) : 0,
    warn: reached || spentUsd >= monthlyBudgetUsd * warnRatio,
    reached,
  };
}

/** The warning the screens show once the period used the warning share of the budget, or null below it. */
export function budgetWarningLabel(budget: Pick<BudgetStatus, "spentUsd" | "monthlyBudgetUsd" | "warnRatio" | "periodEnd">): string | null {
  const share = budgetShare(budget);
  const amounts = `${formatUsd(budget.spentUsd)} / ${formatUsd(budget.monthlyBudgetUsd)}`;
  if (share.reached) {
    return `月の予算に達しました（${amounts}）。${periodDayLabel(nextPeriodStart(budget.periodEnd))}まで、金額のかかるプロバイダーを呼び出しません。`;
  }
  if (!share.warn) return null;
  return `月の予算の${share.percent}%を使いました（${amounts}）。期間は${periodDayLabel(budget.periodEnd)}までです。`;
}

/** How much of what a provider failed with the screens show: an adapter can pass on a long answer. */
const FAILURE_MESSAGE_MAX = 120;

function shortFailure(message: string): string {
  const line = message.replace(/\s+/g, " ").trim();
  return line.length > FAILURE_MESSAGE_MAX ? `${line.slice(0, FAILURE_MESSAGE_MAX)}…` : line;
}

/**
 * The warning the screens show while the latest calls of a provider all failed, or null while every provider
 * answers. It names the providers and gives what the first of them failed with, as the adapter said it.
 */
export function providerFailureLabel(providers: ProviderStatus["providers"]): string | null {
  const failing = providers.filter((provider) => provider.failing !== null);
  if (failing.length === 0) return null;
  const names = failing.map((provider) => `「${provider.name}」`).join("、");
  const { calls, message } = failing[0]!.failing!;
  const reason = shortFailure(message);
  return `LLMのプロバイダー${names}の呼び出しが${calls}回続けて失敗しています${reason.length > 0 ? `（${reason}）` : ""}。応答が戻るまで、記事の生成、要約、ダイジェストは止まります。`;
}

/** What the screens say about the latest digest that could not be made. `at` is its time, already formatted. */
export function digestFailureLabel(at: string, failure: NonNullable<DigestList["lastFailure"]>): string {
  const reason = shortFailure(failure.message);
  return `${at} のダイジェストは作れませんでした${reason.length > 0 ? `（${reason}）` : ""}。`;
}

/** What the budget period will have spent at its end at its average pace so far, against the monthly budget. */
export function projectionLabel(usage: Pick<Usage, "periodEnd" | "monthlyBudgetUsd" | "projection">): string {
  const { projectedUsd, exceedsBudget } = usage.projection;
  const end = `期末の${periodDayLabel(usage.periodEnd)}までに${formatUsd(projectedUsd)}になる見込み`;
  const over = exceedsBudget ? `で、月の予算の${formatUsd(usage.monthlyBudgetUsd)}を超えます。` : "です。";
  return `このままの速さで使うと、${end}${over}期間の初日から今までの1日あたりの平均で計算しました。`;
}

/** The tasks of the model, by the names the screens use. */
export const TASK_LABEL: Record<TaskName, string> = {
  interpret: "解釈",
  search: "検索",
  judge: "判定",
  cluster: "集約",
  write: "本文の生成",
  summarize: "要約",
  translate: "翻訳",
  proposeSelectors: "セレクターの提案",
  digest: "ダイジェスト",
  proposeTopicRewrite: "書き直しの案",
  answerQuestion: "記事への質問",
};

const STAGE_LABEL: Record<string, string> = {
  interpret: "解釈",
  feed: "フィード",
  "news-search": "ニュース検索",
  "llm-search": "LLM検索",
  judge: "判定",
  cluster: "集約",
  write: "本文の生成",
  run: "実行全体",
};

/**
 * What a refused change ran into, in the app's language. The server says it in English; the kinds it
 * produces for feeds and filters are known, and anything else is shown as the server said it.
 */
export function conflictLabel(message: string): string {
  const subscribed = /already subscribed: (\S+)/.exec(message)?.[1];
  if (subscribed) return `このフィードはすでに購読しています（${subscribed}）。`;
  if (/the same filter is already registered/.test(message)) return "同じフィルターがすでにあります。";
  return `ほかの内容とぶつかるため、実行できませんでした（${message}）。`;
}

/**
 * Why a fetch of a subscribed feed failed, in the app's language. The server records the reason in English;
 * the kinds it produces are known, and anything else is shown as it is.
 */
export function feedErrorLabel(error: string): string {
  const status = /HTTP status (\d{3})/.exec(error)?.[1];
  if (status === "429") return "アクセスが多すぎると返されました（HTTP 429）";
  if (status === "410") return "配信を終えたと返しています（HTTP 410）";
  if (status) return `サイトがエラーを返しました（HTTP ${status}）`;
  if (/timed out/.test(error)) return "時間内に応答がありませんでした";
  if (/not a feed/.test(error)) return "フィードとして読めない内容が返りました";
  if (/no element matches the item selector/.test(error)) return "ページに記事が見つかりませんでした。ページの作りが変わった可能性があります";
  if (/robots\.txt forbids/.test(error)) return "サイトのrobots.txtが取得を禁じています";
  if (/not a web page/.test(error)) return "Webページとして読めない内容が返りました";
  if (/destination not allowed/.test(error)) return "取得先の制限に当たるため、取得していません";
  if (/larger than/.test(error)) return "応答が大きすぎました";
  if (/redirect/.test(error)) return "転送が繰り返されました";
  if (/request failed/.test(error)) return "サイトに接続できませんでした";
  return error;
}

export function stageLabel(stage: string): string {
  return STAGE_LABEL[stage] ?? stage;
}

/** The colours of term groups, by the names the screens use. */
export const TERM_COLOR_LABEL: Record<TermColor, string> = { green: "緑", purple: "紫", pink: "桃色", orange: "橙色" };
