"use client";

import type { ComponentProps } from "react";
import { useHydrated } from "../use-hydrated";

/** A link or a button of text, with the target of a finger. */
const LOOKS = "inline-flex min-h-11 cursor-pointer items-center text-left font-bold text-brand underline aria-disabled:cursor-default aria-disabled:text-text-soft aria-disabled:no-underline";

export const TextLink = ({ children, ...link }: Omit<ComponentProps<"a">, "className">) => (
  <a {...link} className={LOOKS}>
    {children}
  </a>
);

/** Off until the script runs, like every button that does nothing without it. */
export const TextButton = (button: Omit<ComponentProps<"button">, "className" | "type">) => (
  <button disabled={!useHydrated()} {...button} className={LOOKS} type="button" />
);
