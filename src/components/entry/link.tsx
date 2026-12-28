import type { ComponentProps } from "react";

/** A link or a button of text, with the target of a finger. */
const LOOKS = "inline-flex min-h-11 cursor-pointer items-center text-left font-bold text-brand underline aria-disabled:cursor-default aria-disabled:text-text-soft aria-disabled:no-underline";

export const TextLink = ({ children, ...link }: Omit<ComponentProps<"a">, "className">) => (
  <a {...link} className={LOOKS}>
    {children}
  </a>
);

export const TextButton = (button: Omit<ComponentProps<"button">, "className" | "type">) => (
  <button {...button} className={LOOKS} type="button" />
);
