import type { Category, Feed, Rule } from "@smarternews/core/api";
import { useRef, useState } from "react";
import { Link } from "react-router";
import { WEBHOOK_MAX_ATTEMPTS, type WebhookDelivery } from "@smarternews/core/api";
import { formatClock, formatDay } from "@smarternews/client";
import { useCategories, useFeeds, useRules, useTimeZone, useWebhookStatus } from "../api/queries.ts";
import { useApp } from "../app/context.ts";
import { useToast } from "../shell/toast.tsx";
import { ConfirmDialog } from "../ui/ConfirmDialog.tsx";
import { Button, ErrorNotice, Loading, messageFor } from "../ui/controls.tsx";
import { conditionsLabel, scopeLabel } from "./FilterForm.tsx";
import { useInlineEditFocus } from "./inline-edit-focus.ts";
import { actionsLabel, RuleForm, useRuleRefresh } from "./RuleForm.tsx";
import { UnsavedGuard } from "../ui/unsaved.tsx";

const SECTION = "flex flex-col gap-md border-b border-outline px-lg py-xl md:px-2xl";

function RuleRow({
  rule,
  categories,
  feeds,
  afterRemoval,
}: {
  rule: Rule;
  categories: Category[];
  feeds: Feed[];
  /** Where the focus goes once the row is gone. */
  afterRemoval: () => HTMLElement | null;
}) {
  const { api } = useApp();
  const refresh = useRuleRefresh();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const removed = useRef(false);
  const focus = useInlineEditFocus(editing);
  const summary = `ルール（${scopeLabel(rule.scope, categories, feeds)}）`;

  async function toggle() {
    try {
      const changed = await api.updateRule(rule.id, { enabled: !rule.enabled });
      refresh();
      toast({ message: changed.enabled ? "ルールを有効にしました。新しく届く記事に働きます。" : "ルールを無効にしました。" });
    } catch (error) {
      toast({ message: messageFor(error) });
    }
  }

  async function remove() {
    try {
      await api.deleteRule(rule.id);
      removed.current = true;
      setConfirming(false);
      refresh();
      toast({ message: "ルールを削除しました。" });
    } catch {
      setConfirming(false);
      toast({ message: "削除できませんでした。もう一度試してください。" });
    }
  }

  return (
    <li className="flex flex-col gap-xs border-b border-outline py-md type-body-md">
      <div className="flex flex-wrap items-baseline gap-x-lg gap-y-xs">
        <span className="type-label-md">{summary}</span>
        {rule.enabled ? null : <span className="rounded-sm border border-current px-xs type-label-sm text-on-surface-muted">無効</span>}
      </div>
      <p className="break-all">{conditionsLabel(rule)}</p>
      <p className="text-on-surface-muted">操作：{actionsLabel(rule)}</p>
      {editing ? (
        <div ref={focus.region}>
          <RuleForm rule={rule} onDone={() => setEditing(false)} />
        </div>
      ) : (
        <div className="flex flex-wrap gap-sm pt-xs">
          <Button ref={focus.opener} aria-label={`${summary}を編集`} onClick={() => setEditing(true)}>
            編集
          </Button>
          <Button aria-label={`${summary}を${rule.enabled ? "無効にする" : "有効にする"}`} onClick={() => void toggle()}>
            {rule.enabled ? "無効にする" : "有効にする"}
          </Button>
          <Button aria-label={`${summary}を削除`} onClick={() => setConfirming(true)}>
            削除
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        title="ルールを削除しますか"
        onDismiss={() => setConfirming(false)}
        returnFocus={() => (removed.current ? afterRemoval() : null)}
        actions={
          <>
            <Button variant="danger" onClick={() => void remove()}>
              削除する
            </Button>
            <Button onClick={() => setConfirming(false)}>やめる</Button>
          </>
        }
      >
        <p>{summary}</p>
        <p className="break-all">{conditionsLabel(rule)}</p>
        <p>ルールが付けたスターや既読は、そのまま残ります。削除せずに無効にもできます。</p>
      </ConfirmDialog>
    </li>
  );
}

const DELIVERY_STATE: Record<WebhookDelivery["state"], string> = { waiting: "送信待ち", delivered: "送信済み", failed: "送れませんでした" };

/** Why a sending failed, in the app's words. The server says a status or a kind of failure, never what the receiver answered. */
function deliveryReason(error: string): string {
  if (error === "not configured") return "送り先が決まっていません";
  if (error === "timed out") return "時間内に応答がありませんでした";
  if (error === "could not connect") return "送り先につながりませんでした";
  if (error === "too old to send") return "1日以上送れなかったので、取りやめました";
  const redirect = /^redirect \(HTTP status (\d{3})\) not followed$/.exec(error);
  if (redirect) return `送り先が転送を返しました（${redirect[1]}）。転送先へは送りません`;
  const status = /^HTTP status (\d{3})$/.exec(error);
  return status ? `送り先が ${status[1]} を返しました` : "送れませんでした";
}

/**
 * The webhook as the server has it, and what became of the latest articles rules sent. Shown once a rule sends
 * to the webhook or something was sent, so that a server that never uses it shows nothing.
 */
function WebhookSection({ used }: { used: boolean }) {
  const status = useWebhookStatus().data;
  const timeZone = useTimeZone();
  if (!status || (!used && status.recent.length === 0)) return null;
  return (
    <section aria-label="Webhook" className={SECTION}>
      <h2 className="type-headline-md">Webhook</h2>
      <p className="max-w-measure-article type-body-md">
        {status.configured
          ? `送り先は ${status.host} です。${status.signed ? "リクエストに署名を付けています。" : "リクエストに署名を付けていません。"}`
          : "送り先が決まっていません。サーバーの config.yaml の webhook.url に送り先を書いて、サーバーを起動し直すと送ります。"}
        送り先はサーバーの設定ファイルでだけ変えられます。
      </p>
      <p className="type-body-md text-on-surface-muted">
        送信待ち {status.waiting}件、送れなかったもの {status.failed}件（直近7日）。送れないときは、1分後、5分後、30分後にやり直し、{WEBHOOK_MAX_ATTEMPTS}回で取りやめます。
      </p>
      {status.recent.length > 0 ? (
        <ul aria-label="最近の送信" className="flex flex-col type-body-md">
          {status.recent.map((delivery) => (
            <li key={delivery.articleId} className="flex flex-wrap items-baseline gap-x-md gap-y-xs border-b border-outline py-xs">
              <Link to={`/all/${delivery.articleId}`} className="tap text-primary underline underline-offset-4">
                {delivery.title}
              </Link>
              <span className="tabular-nums text-on-surface-muted">
                {formatDay(delivery.requestedAt, timeZone).date} {formatClock(delivery.requestedAt, timeZone)}
              </span>
              <span className={delivery.state === "failed" ? "text-error" : "text-on-surface-muted"}>
                {DELIVERY_STATE[delivery.state]}
                {delivery.lastError ? `（${deliveryReason(delivery.lastError)}）` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** Rules that star, mark read, notify, ask for the summary of new feed articles, or send them to the webhook. */
export function RulesPage() {
  return (
    <UnsavedGuard>
      <Rules />
    </UnsavedGuard>
  );
}

function Rules() {
  const rules = useRules();
  const categories = useCategories().data ?? [];
  const feeds = useFeeds().data ?? [];
  const listHeading = useRef<HTMLHeadingElement>(null);
  return (
    <div className="h-full overflow-y-auto bg-surface">
      <header className="flex flex-col gap-xs border-b border-outline px-lg py-md md:px-2xl">
        <Link to="/settings" className="tap type-body-md text-primary underline underline-offset-4">
          設定へ戻る
        </Link>
        <h1 className="type-headline-md">ルール</h1>
      </header>
      <section aria-label="ルールの追加" className={SECTION}>
        <h2 className="type-headline-md">追加</h2>
        <ul aria-label="ルールが働く記事" className="flex max-w-measure-article list-disc flex-col gap-xs pl-lg type-label-sm text-on-surface-muted">
          <li>新しく届いた配信記事にだけ働きます。保存済みの記事と、内容が書き換わった記事には働きません。AI生成の記事にも働きません。</li>
          <li>フィルターで隠れた記事と、重複として隠した記事には働きません。</li>
          <li>1つの記事が複数のルールに合うときは、すべての操作を行います。</li>
        </ul>
        <RuleForm />
      </section>
      <section aria-label="ルールの一覧" className={SECTION}>
        <h2 ref={listHeading} tabIndex={-1} className="type-headline-md">
          一覧
        </h2>
        {rules.isError ? <ErrorNotice error={rules.error} onRetry={() => void rules.refetch()} /> : null}
        {rules.isPending && !rules.isError ? <Loading /> : null}
        {rules.data?.length === 0 ? <p className="type-body-md text-on-surface-muted">ルールはまだありません。</p> : null}
        <ul className="max-w-measure-article">
          {rules.data?.map((rule) => (
            <RuleRow key={rule.id} rule={rule} categories={categories} feeds={feeds} afterRemoval={() => listHeading.current} />
          ))}
        </ul>
      </section>
      <WebhookSection used={rules.data?.some((rule) => rule.actions.includes("webhook")) ?? false} />
    </div>
  );
}
