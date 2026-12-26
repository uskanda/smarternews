import type { ReactNode } from "react";
import { Link, NavLink } from "react-router";

export const SECTION = "flex flex-col gap-md border-b border-outline px-lg py-xl md:px-2xl";

/** The pages the settings are split into, in the order of their tabs. */
export const SETTINGS_PAGES = [
  { path: "/settings", name: "読む内容" },
  { path: "/settings/device", name: "この端末" },
  { path: "/settings/operations", name: "運用" },
] as const;

export interface SettingsSection {
  id: string;
  name: string;
}

/**
 * The top of every page of the settings: the pages as tabs, and below them links to the sections of the page
 * that is open. The links wrap onto more lines when the width runs out, and scroll away with the page.
 */
export function SettingsHeader({ path, sections, children }: { path: string; sections: readonly SettingsSection[]; children?: ReactNode }) {
  return (
    <header className="flex flex-col gap-md border-b border-outline px-lg pt-md md:px-2xl">
      <h1 className="type-headline-md">設定</h1>
      <nav aria-label="設定のページ">
        <ul className="flex flex-wrap gap-x-lg type-label-md">
          {SETTINGS_PAGES.map((page) => (
            <li key={page.path}>
              <NavLink
                to={page.path}
                end
                className={({ isActive }) =>
                  `tap inline-flex items-center border-b-2 px-xs ${isActive ? "border-primary text-on-surface" : "border-transparent text-on-surface-muted hover:text-on-surface"}`
                }
              >
                {page.name}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      {children}
      <nav aria-label="設定の区画" className="pb-md">
        <ul className="flex flex-wrap gap-x-lg gap-y-xs type-body-md">
          {sections.map((section) => (
            <li key={section.id}>
              <Link to={`${path}#${section.id}`} className="tap text-primary underline underline-offset-4">
                {section.name}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
