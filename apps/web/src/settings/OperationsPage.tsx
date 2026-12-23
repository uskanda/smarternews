import type { ProviderStatus, TaskName, Usage } from "@smarternews/core/api";
import { Link } from "react-router";
import { budgetWarningLabel, formatUsd, periodDayLabel, projectionLabel, TASK_LABEL } from "@smarternews/client";
import { useProviders, useUsage } from "../api/queries.ts";
import { ErrorNotice, Loading } from "../ui/controls.tsx";
import { useScrollToHash } from "../ui/useScrollToHash.ts";
import { SECTION, SettingsHeader } from "./layout.tsx";

/** What the budget period spent, against the monthly budget, with the warning once it passes the warning share. */
function Budget({ status }: { status: ProviderStatus }) {
  const { budget } = status;
  const warning = budgetWarningLabel(budget);
  const billable = status.providers.some((provider) => provider.billable);
  return (
    <div role="group" aria-label="月の予算" className="flex max-w-measure flex-col gap-sm">
      <h3 className="type-label-md">月の予算</h3>
      <p className="type-body-md">
        {periodDayLabel(budget.periodStart)}から{periodDayLabel(budget.periodEnd)}まで（UTC）{" "}
        <span className="tabular-nums type-label-md">
          {formatUsd(budget.spentUsd)} / {formatUsd(budget.monthlyBudgetUsd)}
        </span>
        <span className="pl-md text-on-surface-muted">警告は{Math.round(budget.warnRatio * 100)}%から</span>
      </p>
      {warning ? (
        <p role="status" aria-label="予算の警告" className="rounded-md border border-warning px-lg py-sm type-body-md text-warning">
          {warning}
        </p>
      ) : null}
      {budget.unknownCostCalls > 0 ? (
        <p className="type-label-sm text-on-surface-muted">
          金額のわからない呼び出しが{budget.unknownCostCalls}件あります。時間切れなどで応答が届かなかった呼び出しで、その分だけ、合計は実際より少ないことがあります。
        </p>
      ) : null}
      <p className="type-label-sm text-on-surface-muted">
        {billable
          ? "金額は、APIが返したトークン数とモデルの単価からサーバーが計算した見込みです。請求の額とは一致しないことがあります。"
          : "金額のかかるプロバイダー（アダプターが anthropic のもの）はありません。月の予算には、その呼び出しだけを数えます。"}
      </p>
    </div>
  );
}

function Providers() {
  const providers = useProviders();
  const status = providers.data;
  return (
    <section id="providers" aria-label="プロバイダー" className={SECTION}>
      <h2 tabIndex={-1} className="type-headline-md">プロバイダー</h2>
      {providers.isError ? <ErrorNotice error={providers.error} onRetry={() => void providers.refetch()} /> : null}
      {status ? (
        <>
          <p className="type-body-md">
            今日のLLMの呼び出し{" "}
            <span className="tabular-nums type-label-md">
              {status.llmCallsToday} / {status.limits.llmCallsPerDay}
            </span>
            <span className="pl-md text-on-surface-muted">1回の実行の上限 {status.limits.llmCallsPerRun}</span>
          </p>
          <Budget status={status} />
          <div className="max-w-measure overflow-x-auto">
            <table aria-label="プロバイダーの一覧" className="w-full text-left type-body-md">
              <thead className="type-label-sm text-on-surface-muted">
                <tr>
                  <th className="py-xs pr-lg font-normal">名前</th>
                  <th className="py-xs pr-lg font-normal">アダプター</th>
                  <th className="py-xs pr-lg font-normal">モデル</th>
                  <th className="py-xs pr-lg font-normal">Webの検索</th>
                  <th className="py-xs text-right font-normal">期間の金額</th>
                </tr>
              </thead>
              <tbody>
                {status.providers.map((provider) => (
                  <tr key={provider.name} className="border-t border-outline">
                    <td className="py-xs pr-lg">{provider.name}</td>
                    <td className="py-xs pr-lg">{provider.adapter}</td>
                    <td className="py-xs pr-lg">{provider.model}</td>
                    <td className="py-xs pr-lg">{provider.webSearch ? "できる" : "できない"}</td>
                    <td className="py-xs text-right tabular-nums">
                      {provider.billable ? formatUsd(status.budget.byProvider[provider.name] ?? 0) : "かからない"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="max-w-measure overflow-x-auto">
            <table aria-label="タスクの割り当てと金額" className="w-full text-left type-body-md">
              <thead className="type-label-sm text-on-surface-muted">
                <tr>
                  <th className="py-xs pr-lg font-normal">タスク</th>
                  <th className="py-xs pr-lg font-normal">プロバイダー</th>
                  <th className="py-xs text-right font-normal">期間の金額</th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(TASK_LABEL) as TaskName[]).map((task) => (
                  <tr key={task} className="border-t border-outline">
                    <th scope="row" className="py-xs pr-lg text-left font-normal text-on-surface-muted">
                      {TASK_LABEL[task]}
                    </th>
                    <td className="py-xs pr-lg">{status.tasks[task]}</td>
                    <td className="py-xs text-right tabular-nums">{formatUsd(status.budget.byTask[task] ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="max-w-measure type-label-sm text-on-surface-muted">
            プロバイダー、割り当て、月の予算は、サーバーの <code>config.yaml</code> で変更します。この画面からは変更できません。
          </p>
        </>
      ) : null}
    </section>
  );
}

/** Money in a cell of the usage tables, or that it costs nothing when no provider does. */
function usageCost(usage: Usage, costUsd: number): string {
  return usage.billable ? formatUsd(costUsd) : "かからない";
}

const CELL = "py-xs pr-lg text-right tabular-nums";
const HEAD = "py-xs pr-lg text-right font-normal whitespace-nowrap";

/** The money and calls of each category, with what its articles were worth to the reader, and the calls outside runs last. */
function UsageByCategory({ usage }: { usage: Usage }) {
  const { outsideRuns } = usage;
  return (
    <div className="max-w-measure overflow-x-auto">
      <table aria-label="カテゴリごとの利用量" className="w-full text-left type-body-md">
        <thead className="type-label-sm text-on-surface-muted">
          <tr>
            <th className="py-xs pr-lg font-normal">カテゴリ</th>
            <th className={HEAD}>回数</th>
            <th className={HEAD}>金額</th>
            <th className={HEAD}>作った記事</th>
            <th className={HEAD}>開いた記事</th>
            <th className="py-xs text-right font-normal whitespace-nowrap">1件あたり</th>
          </tr>
        </thead>
        <tbody>
          {usage.byCategory.map((row) => (
            <tr key={row.categoryId} className="border-t border-outline">
              <th scope="row" className="py-xs pr-lg text-left font-normal">
                {row.name}
              </th>
              <td className={CELL}>{row.calls}</td>
              <td className={CELL}>{usageCost(usage, row.costUsd)}</td>
              <td className={CELL}>{row.articlesCreated}</td>
              <td className={CELL}>{row.articlesOpened}</td>
              <td className="py-xs text-right tabular-nums">
                {usage.billable ? (row.costPerOpenedUsd === null ? "—" : formatUsd(row.costPerOpenedUsd)) : "かからない"}
              </td>
            </tr>
          ))}
          <tr className="border-t border-outline">
            <th scope="row" className="py-xs pr-lg text-left font-normal text-on-surface-muted">
              実行に属さない呼び出し
            </th>
            <td className={CELL}>{outsideRuns.calls}</td>
            <td className={CELL}>{usageCost(usage, outsideRuns.costUsd)}</td>
            <td className={CELL} />
            <td className={CELL} />
            <td className="py-xs" />
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/** The money and calls of each UTC day of the period, with a bar that lets the busy days stand out. */
function UsageByDay({ usage }: { usage: Usage }) {
  // Without a provider that costs money, the bars follow the calls.
  const measure = (day: Usage["byDay"][number]) => (usage.billable ? day.costUsd : day.calls);
  const most = Math.max(0, ...usage.byDay.map(measure));
  return (
    <div className="max-w-measure overflow-x-auto">
      <table aria-label="日ごとの利用量" className="w-full text-left type-body-md">
        <thead className="type-label-sm text-on-surface-muted">
          <tr>
            <th className="py-xs pr-lg font-normal whitespace-nowrap">日（UTC）</th>
            <th colSpan={2} className="py-xs pr-lg font-normal">
              金額
            </th>
            <th className="py-xs text-right font-normal whitespace-nowrap">回数</th>
          </tr>
        </thead>
        <tbody>
          {usage.byDay.map((day) => (
            <tr key={day.day} className="border-t border-outline">
              <th scope="row" className="py-xs pr-lg text-left font-normal whitespace-nowrap tabular-nums">
                {periodDayLabel(day.day)}
              </th>
              <td className="py-xs pr-sm text-right whitespace-nowrap tabular-nums">{usageCost(usage, day.costUsd)}</td>
              <td className="w-full py-xs pr-lg align-middle">
                <div
                  aria-hidden="true"
                  className="h-sm rounded-sm bg-outline-strong"
                  style={{ width: `${most > 0 ? Math.round((measure(day) / most) * 100) : 0}%` }}
                />
              </td>
              <td className="py-xs text-right tabular-nums">{day.calls}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The model calls of the budget period by category and by day, and where the money is heading. */
function UsageSection() {
  const usage = useUsage();
  const data = usage.data;
  return (
    <section id="usage" aria-label="利用量" className={SECTION}>
      <h2 tabIndex={-1} className="type-headline-md">利用量</h2>
      {usage.isError ? <ErrorNotice error={usage.error} onRetry={() => void usage.refetch()} /> : null}
      {data ? (
        <>
          <p className="max-w-measure type-body-md">
            予算の期間の{periodDayLabel(data.periodStart)}から今日まで（UTC）のLLMの呼び出しです。
            {data.billable ? null : "金額のかかるプロバイダーはないので、回数で示します。"}
          </p>
          {data.billable ? (
            <p className="max-w-measure type-body-md">
              {projectionLabel(data)}
              <span className="text-on-surface-muted">見込みの額で、請求の額とは一致しないことがあります。</span>
            </p>
          ) : null}
          <h3 className="type-label-md">カテゴリごと</h3>
          <UsageByCategory usage={data} />
          <p className="max-w-measure type-label-sm text-on-surface-muted">
            作った記事と開いた記事は、期間の中で作った生成記事の数です。1件あたりは、開いた記事1件あたりの金額です。実行に属さない呼び出しは、要約、翻訳、セレクターの提案、ダイジェストと、実行の記録が30日を過ぎて消えた呼び出しです。
          </p>
          <h3 className="type-label-md">日ごと</h3>
          <UsageByDay usage={data} />
        </>
      ) : usage.isPending ? (
        <Loading />
      ) : null}
    </section>
  );
}

const SECTIONS = [
  { id: "providers", name: "プロバイダー" },
  { id: "usage", name: "利用量" },
] as const;

/** How the server is doing rather than what it is set to: the providers with the budget, and the usage. */
export function OperationsPage() {
  const providers = useProviders();
  const usage = useUsage();
  // The sections grow when their answers are in, so the page scrolls to the one the address names after both.
  useScrollToHash(!providers.isPending && !usage.isPending);
  return (
    <div className="h-full overflow-y-auto bg-surface">
      <SettingsHeader path="/settings/operations" sections={SECTIONS}>
        <p className="max-w-measure type-body-md text-on-surface-muted">
          実行の結果と注意の項目は、
          <Link to="/runs" className="text-primary underline underline-offset-4">
            実行履歴
          </Link>
          にあります。
        </p>
      </SettingsHeader>
      <Providers />
      <UsageSection />
    </div>
  );
}
