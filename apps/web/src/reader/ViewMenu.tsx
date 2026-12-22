import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "../ui/controls.tsx";

// Looks like the menu of an entry in the left pane (DESIGN.md): surface, outline-strong, rounded md, no shadow.
// It opens to the left, from the right edge of the button: the button is at the right edge of the list's header.
const MENU = "absolute right-0 top-full z-50 mt-xs flex min-w-48 flex-col gap-xs rounded-md border border-outline-strong bg-surface p-xs type-body-md text-on-surface";
const MENU_ITEM =
  "tap flex w-full cursor-default items-center gap-sm whitespace-nowrap rounded-sm px-md py-xs text-left outline-none hover:bg-selected focus:bg-selected focus:outline-2 focus:-outline-offset-2 focus:outline-primary";
const GROUP_NAME = "px-md pt-xs type-label-sm text-on-surface-muted";

const NAME = "表示";

/** One setting chosen from a few values: the order of the list, or its format. */
export interface ViewChoice<T extends string> {
  /** What the setting is called, as the menu names its group. */
  name: string;
  value: T;
  options: readonly T[];
  labels: Record<T, string>;
  onChange: (value: T) => void;
}

/** One switch on which articles the list shows. */
export interface ViewSwitch {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** What the button says on hover and to a screen reader: every setting with the value in use. */
function summaryOf(choices: readonly ViewChoice<string>[], switches: readonly ViewSwitch[]): string {
  return [...choices.map((choice) => `${choice.name}：${choice.labels[choice.value]}`), ...switches.filter((entry) => entry.checked).map((entry) => entry.label)].join("、");
}

/**
 * How the list is shown, behind one button of its header: the order, the format, and the switches on which
 * articles are listed, each in a group of the menu. The keyboard opens it with Enter, Space or the down arrow on
 * the button, moves with the arrows through every group, chooses with Enter or Space, and leaves with Escape.
 * Nothing is drawn for a list that has none of the settings.
 */
export function ViewMenu({ choices, switches }: { choices: readonly ViewChoice<string>[]; switches: readonly ViewSwitch[] }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    (menu.current?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]') ?? menu.current?.querySelector<HTMLElement>("[role^=menuitem]"))?.focus();
    const away = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node) && !button.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  if (choices.length === 0 && switches.length === 0) return null;

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>("[role^=menuitem]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step !== 0) {
      event.preventDefault();
      items[(at + step + items.length) % items.length]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      items[event.key === "Home" ? 0 : items.length - 1]?.focus();
    } else if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      close();
    }
    // Keys the menu answers are not the reader's shortcuts.
    event.stopPropagation();
  };
  const check = (on: boolean) => (
    <span aria-hidden="true" className="inline-block w-lg">
      {on ? "✓" : ""}
    </span>
  );

  return (
    <span className="relative inline-flex">
      <Button
        ref={button}
        title={summaryOf(choices, switches) || undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown") return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        {NAME}
      </Button>
      {open ? (
        <div ref={menu} id={menuId} role="menu" aria-label={NAME} className={MENU} onKeyDown={onMenuKey}>
          {choices.map((choice) => (
            <div key={choice.name} role="group" aria-label={choice.name}>
              <div aria-hidden="true" className={GROUP_NAME}>
                {choice.name}
              </div>
              {choice.options.map((option) => (
                <button
                  key={option}
                  type="button"
                  role="menuitemradio"
                  aria-checked={option === choice.value}
                  tabIndex={-1}
                  className={MENU_ITEM}
                  onClick={() => {
                    close();
                    if (option !== choice.value) choice.onChange(option);
                  }}
                >
                  {check(option === choice.value)}
                  {choice.labels[option]}
                </button>
              ))}
            </div>
          ))}
          {switches.length > 0 ? (
            <div role="group" aria-label="表示する記事">
              <div aria-hidden="true" className={GROUP_NAME}>
                表示する記事
              </div>
              {switches.map((entry) => (
                <button
                  key={entry.label}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={entry.checked}
                  tabIndex={-1}
                  className={MENU_ITEM}
                  onClick={() => {
                    close();
                    entry.onChange(!entry.checked);
                  }}
                >
                  {check(entry.checked)}
                  {entry.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </span>
  );
}
