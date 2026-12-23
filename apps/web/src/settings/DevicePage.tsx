import { THEME_CHOICES, THEME_LABEL } from "@smarternews/client";
import { useId, useState } from "react";
import { useApp } from "../app/context.ts";
import { chooseHideRead, useHideRead } from "../lib/hide-read.ts";
import { chooseScrollRead, useScrollRead } from "../lib/scroll-read.ts";
import { chooseTheme, useThemeChoice } from "../lib/theme.ts";
import { ConfirmDialog } from "../ui/ConfirmDialog.tsx";
import { Button, Checkbox } from "../ui/controls.tsx";
import { useScrollToHash } from "../ui/useScrollToHash.ts";
import { ConnectCode } from "./ConnectCode.tsx";
import { SECTION, SettingsHeader } from "./layout.tsx";

/**
 * What this browser keeps for itself: the colour scheme, whether the list marks read what is scrolled past, and
 * whether the left pane hides the entries without unread articles. A change takes effect at once: none of them
 * is part of the settings on the server.
 */
function DeviceSettings() {
  const choice = useThemeChoice();
  const scrollRead = useScrollRead();
  const hideRead = useHideRead();
  const id = useId();
  return (
    <section id="device" aria-labelledby={`${id}-title`} className={SECTION}>
      <h2 id={`${id}-title`} tabIndex={-1} className="type-headline-md">
        この端末の設定
      </h2>
      <p id={`${id}-hint`} className="max-w-measure type-body-md text-on-surface-muted">
        この区画の設定は、このブラウザーだけに保存し、サーバーには送りません。
      </p>
      <div className="flex flex-col gap-xs">
        <span id={`${id}-theme`} className="type-label-md">
          配色
        </span>
        <div
          role="radiogroup"
          aria-labelledby={`${id}-theme`}
          aria-describedby={`${id}-theme-hint ${id}-hint`}
          className="flex flex-wrap gap-x-lg gap-y-xs type-body-md"
        >
          {THEME_CHOICES.map((value) => (
            <label key={value} className="inline-flex cursor-pointer items-center gap-xs">
              <input type="radio" name="theme" className="accent-primary" checked={choice === value} onChange={() => chooseTheme(value)} />
              {THEME_LABEL[value]}
            </label>
          ))}
        </div>
        <p id={`${id}-theme-hint`} className="max-w-measure type-label-sm text-on-surface-muted">
          「端末に従う」は、端末が暗い配色のとき「ダークブルー」で表示します。
        </p>
      </div>
      <div className="flex flex-col gap-xs">
        <Checkbox
          label="スクロールした記事を既読にする"
          checked={scrollRead}
          aria-describedby={`${id}-scroll-hint`}
          onChange={(event) => chooseScrollRead(event.target.checked)}
        />
        <p id={`${id}-scroll-hint`} className="max-w-measure type-label-sm text-on-surface-muted">
          記事の一覧を送ったとき、一覧の上端を越えた記事を既読にします。最近読んだ記事、検索の結果、イベントの一覧は対象にしません。
        </p>
      </div>
      <div className="flex flex-col gap-xs">
        <Checkbox
          label="未読のない項目を左のペインで隠す"
          checked={hideRead}
          aria-describedby={`${id}-hide-read-hint`}
          onChange={(event) => chooseHideRead(event.target.checked)}
        />
        <p id={`${id}-hide-read-hint`} className="max-w-measure type-label-sm text-on-surface-muted">
          未読が0のカテゴリと購読フィードを、左のペインに出しません。開いている項目と、取得に問題のある購読フィードは出します。Shift+JとShift+Kも、隠した項目を通りません。
        </p>
      </div>
    </section>
  );
}

const SECTIONS = [
  { id: "device", name: "この端末の設定" },
  { id: "connect", name: "アプリの接続" },
  { id: "tokens", name: "トークン" },
] as const;

/** What belongs to this browser and to the devices that connect: nothing here changes what is collected. */
export function DevicePage() {
  const { clearToken } = useApp();
  useScrollToHash(true);
  const [clearing, setClearing] = useState(false);
  return (
    <div className="h-full overflow-y-auto bg-surface">
      <SettingsHeader path="/settings/device" sections={SECTIONS} />
      <DeviceSettings />
      <section id="connect" aria-label="アプリの接続" className={SECTION}>
        <h2 className="type-headline-md">アプリの接続</h2>
        <ConnectCode />
      </section>
      <section id="tokens" aria-label="トークン" className={SECTION}>
        <h2 tabIndex={-1} className="type-headline-md">トークン</h2>
        <p className="max-w-measure type-body-md text-on-surface-muted">
          このブラウザーに保存したAPIのトークンを消します。次に開くとき、もう一度入力が必要になります。
        </p>
        <div>
          <Button onClick={() => setClearing(true)}>このブラウザーからトークンを消す</Button>
        </div>
        <ConfirmDialog
          open={clearing}
          title="トークンを消しますか"
          onDismiss={() => setClearing(false)}
          actions={
            <>
              <Button variant="danger" onClick={clearToken}>
                消す
              </Button>
              <Button onClick={() => setClearing(false)}>やめる</Button>
            </>
          }
        >
          <p>このブラウザーに保存したトークンを消します。次に開くとき、サーバーで表示したトークンをもう一度入力する必要があります。</p>
        </ConfirmDialog>
      </section>
    </div>
  );
}
