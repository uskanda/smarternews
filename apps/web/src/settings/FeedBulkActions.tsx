import type { Category, Feed, FeedUpdate } from "@smarternews/core/api";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useApp } from "../app/context.ts";
import { usePending } from "../lib/pending.ts";
import { useToast } from "../shell/toast.tsx";
import { ConfirmDialog } from "../ui/ConfirmDialog.tsx";
import { Button } from "../ui/controls.tsx";
import { CategorySelect, NO_CATEGORY } from "./AddFeedForm.tsx";

const SELECT = "rounded-md border border-outline-strong bg-surface px-sm py-xs type-body-md text-on-surface";

/** What can be done to several feeds at once, in the order of the menu. The words are those of a feed's own form. */
const ACTIONS = [
  { id: "move", label: "カテゴリを移す" },
  { id: "pause", label: "取得を一時停止する", patch: { enabled: false } },
  { id: "resume", label: "取得を再開する", patch: { enabled: true } },
  { id: "summarize-on", label: "自動で要約する", patch: { autoSummarize: true } },
  { id: "summarize-off", label: "自動の要約をやめる", patch: { autoSummarize: false } },
  { id: "translate-on", label: "翻訳する", patch: { translate: true } },
  { id: "translate-off", label: "翻訳をやめる", patch: { translate: false } },
  { id: "full-on", label: "全文を取得する", patch: { fetchFullContent: true } },
  { id: "full-off", label: "全文の取得をやめる", patch: { fetchFullContent: false } },
  { id: "delete", label: "登録を解除する" },
] as const satisfies ReadonlyArray<{ id: string; label: string; patch?: FeedUpdate }>;
type ActionId = (typeof ACTIONS)[number]["id"];

/** What unsubscribing from the feeds takes with them, as the question before it says. */
export function bulkDeletionText(feeds: Array<Pick<Feed, "title" | "articleCount" | "starredCount" | "annotatedCount">>): string {
  const sum = (count: (feed: (typeof feeds)[number]) => number) => feeds.reduce((total, feed) => total + count(feed), 0);
  const starred = sum((feed) => feed.starredCount);
  const annotated = sum((feed) => feed.annotatedCount);
  return [
    `${feeds.map((feed) => feed.title).join("、")}と、その配信記事${sum((feed) => feed.articleCount)}件が消えます。`,
    starred > 0 ? `うち${starred}件にはスターが付いています。` : "",
    annotated > 0 ? `注釈のある${annotated}件も、注釈とともに消えます。` : "",
    "元に戻せません。",
  ].join("");
}

/**
 * The actions on the feeds chosen in the list of the settings: one change, made to each of them in turn with
 * the requests a single feed takes. A feed that could not be changed stays chosen, and the others are let go.
 */
export function FeedBulkActions({ feeds, categories, onDone }: { feeds: Feed[]; categories: Category[]; onDone: (failed: number[]) => void }) {
  const { api } = useApp();
  const client = useQueryClient();
  const toast = useToast();
  const [action, setAction] = useState<ActionId | "">("");
  const [category, setCategory] = useState(NO_CATEGORY);
  const [confirming, setConfirming] = useState(false);
  const [working, run] = usePending();

  async function apply(chosen: ActionId) {
    const entry = ACTIONS.find((candidate) => candidate.id === chosen)!;
    const failed: number[] = [];
    // One after another: the server stores each change at once, and the order of the feeds a category gains is kept.
    for (const feed of feeds) {
      try {
        if (chosen === "delete") await api.deleteFeed(feed.id);
        else await api.updateFeed(feed.id, chosen === "move" ? { categoryId: category === NO_CATEGORY ? null : Number(category) } : "patch" in entry ? entry.patch : {});
      } catch {
        failed.push(feed.id);
      }
    }
    for (const key of ["feeds", "counts", "articles", "filters", "rules", "annotations"]) void client.invalidateQueries({ queryKey: [key] });
    const done = feeds.length - failed.length;
    const what = chosen === "delete" ? "の登録を解除しました" : "を変更しました";
    const could = chosen === "delete" ? "解除できませんでした" : "変更できませんでした";
    toast({
      message:
        failed.length === 0
          ? `${done}件の購読フィード${what}`
          : done === 0
            ? `${failed.length}件の購読フィードを${could}。もう一度試してください。`
            : `${done}件の購読フィード${what}。${failed.length}件は${could}。`,
    });
    setConfirming(false);
    setAction("");
    onDone(failed);
  }

  return (
    <div role="group" aria-label="選んだ購読フィードの操作" className="flex flex-wrap items-center gap-sm rounded-md border border-outline p-sm type-body-md">
      <span className="tabular-nums">{feeds.length}件を選択中</span>
      <select aria-label="まとめて行う操作" value={action} onChange={(event) => setAction(event.target.value as ActionId | "")} className={SELECT}>
        <option value="">操作を選ぶ</option>
        {ACTIONS.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.label}
          </option>
        ))}
      </select>
      {action === "move" ? (
        <div className="w-auto">
          <label htmlFor="feed-bulk-category" className="sr-only">
            移す先のカテゴリ
          </label>
          <CategorySelect id="feed-bulk-category" value={category} onChange={setCategory} categories={categories} />
        </div>
      ) : null}
      <Button
        variant={action === "delete" ? "danger" : "primary"}
        disabled={action === "" || working}
        onClick={() => (action === "delete" ? setConfirming(true) : action !== "" ? void run(() => apply(action)) : undefined)}
      >
        実行する
      </Button>
      <ConfirmDialog
        open={confirming}
        title={`${feeds.length}件の購読フィードの登録を解除しますか`}
        onDismiss={() => setConfirming(false)}
        actions={
          <>
            <Button variant="danger" disabled={working} onClick={() => void run(() => apply("delete"))}>
              登録を解除する
            </Button>
            <Button onClick={() => setConfirming(false)}>やめる</Button>
          </>
        }
      >
        <p>{bulkDeletionText(feeds)}</p>
        <p>これらの購読フィードを範囲とするフィルターとルールも一緒に削除されます。記事を残したまま取得だけを止めるには、「取得を一時停止する」を選んでください。</p>
      </ConfirmDialog>
    </div>
  );
}
