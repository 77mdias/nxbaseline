"use client";

import { usePathname } from "next/navigation";
import { Fragment, type ReactNode } from "react";
import type { MenuItem } from "../menu";
import { Icon } from "../ui/icon";

export const TAB =
  "flex min-h-15 flex-col items-center justify-center gap-1 text-label aria-[current]:text-brand lg:min-h-11 lg:flex-row lg:justify-start lg:gap-3 lg:rounded-btn lg:px-3 lg:text-base lg:font-bold";
export const SIDE_TAB = "lg:hover:bg-night-2 lg:aria-[current]:bg-accent lg:aria-[current]:text-night";

/**
 * The screens of a panel: under the arena in the side bar or in the top bar, and at the bottom of a phone, where one
 * screen alone needs no bar. Common links: each screen opens from the server, which checks the access again.
 * `children` is what comes after the screens, as one more `li`.
 */
export function Tabs({ base, items, side, children }: { base: string; items: MenuItem[]; side: boolean; children?: ReactNode }) {
  const path = usePathname();
  /** `true` is for a screen inside this one. The first of a panel has every other under its address, and none inside. */
  const current = (href: string, segment: string) => (path === href ? "page" : segment && path.startsWith(`${href}/`) ? "true" : undefined);
  return (
    <nav
      aria-label="Telas"
      className={`${items.length > 1 ? "max-lg:fixed" : "max-lg:hidden"} inset-x-0 bottom-0 z-5 border-border max-lg:border-t-2 max-lg:bg-surface max-lg:pb-[env(safe-area-inset-bottom)] max-lg:text-text max-lg:on-light`}
    >
      <ul className={`flex ${side ? "lg:flex-col lg:gap-1" : "lg:gap-2"}`}>
        {items.map(({ label, segment, icon, group }, index) => {
          const href = segment ? `${base}/${segment}` : base;
          return (
            <Fragment key={segment}>
              {group && group !== items[index - 1]?.group && <li className="mt-5 px-3 pb-1 text-label text-night-text max-lg:hidden">{group}</li>}
              <li className="max-lg:flex-1">
                <a
                  aria-current={current(href, segment)}
                  className={`${TAB} ${side ? SIDE_TAB : "lg:hover:text-brand lg:aria-[current]:bg-text lg:aria-[current]:text-bg"}`}
                  href={href}
                >
                  {icon && <Icon className="size-6 lg:size-5" name={icon} />}
                  {label}
                </a>
              </li>
            </Fragment>
          );
        })}
        {children}
      </ul>
    </nav>
  );
}
