"use client";

import type { ReactNode } from "react";
import { useHydrated } from "../use-hydrated";
import { Icon, type IconName } from "../ui/icon";

/**
 * What happened before this page opened. Screen readers only announce what changes, so the text comes again with the script.
 * Where it may come later, leave it in the page without any: a region that arrives with its text is often not read.
 */
export function Notice({ icon = "check", children }: { icon?: IconName; children?: ReactNode }) {
  const ready = useHydrated();
  return (
    <output className={children ? "flex gap-2 rounded-btn border-2 border-border bg-surface px-4 py-3 font-bold wrap-anywhere" : "sr-only"}>
      {children && <Icon className="mt-0.5 size-5" name={icon} />}
      <span key={String(ready)}>{children}</span>
    </output>
  );
}
