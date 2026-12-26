import { useQueryClient } from "@tanstack/react-query";
import { useApp } from "../app/context.ts";
import { usePending } from "../lib/pending.ts";
import { useToast } from "../shell/toast.tsx";
import { Button } from "../ui/controls.tsx";

/**
 * The button that marks read the unread articles of the period of a digest, for a reader who has read the
 * digest and wants no more of that period. It is undone as marking all as read is: by the toast, for ten
 * seconds. `after` is called once articles were marked and once that was undone, for a list on screen to be
 * read again; without it, the lists and the counts are fetched again when next shown.
 */
export function MarkPeriodRead({ digestId, after }: { digestId: number; after?: (what: "marked" | "undone") => void }) {
  const { api } = useApp();
  const client = useQueryClient();
  const toast = useToast();
  // A second request before the answer would mark nothing, and its toast would take the place of the undo.
  const [marking, run] = usePending();

  function changed(what: "marked" | "undone") {
    if (after) return after(what);
    void client.invalidateQueries({ queryKey: ["articles"] });
    void client.invalidateQueries({ queryKey: ["counts"] });
  }

  async function undo(ids: number[]) {
    try {
      await api.markUnread(ids);
    } catch {
      toast({ message: "既読を取り消せませんでした", durationMs: 10_000, action: { label: "もう一度試す", run: () => void undo(ids) } });
      return;
    }
    changed("undone");
  }

  async function mark() {
    try {
      const result = await api.markDigestRead(digestId);
      if (result.updated === 0) return void toast({ message: "この期間の未読はありません" });
      changed("marked");
      toast({ message: `${result.updated}件を既読にしました`, durationMs: 10_000, action: { label: "取り消す", run: () => void undo(result.ids) } });
    } catch {
      toast({ message: "既読にできませんでした。もう一度試してください。" });
    }
  }

  return (
    <Button disabled={marking} onClick={() => void run(mark)}>
      この期間の未読を既読にする
    </Button>
  );
}
