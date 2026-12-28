"use client";

import { type ReactNode, useEffect, useId, useRef } from "react";

const PLACES = {
  /** A question: the whole screen in a phone, and a box from there on. */
  box: "sm:m-auto sm:h-fit sm:max-h-full sm:w-[480px] sm:rounded-panel sm:p-7",
  /** A form over what it changes: the whole screen, and a panel at the side in a computer. */
  side: "lg:mr-0 lg:w-[480px] lg:p-7",
};

type DialogProps = {
  title: string;
  place?: keyof typeof PLACES;
  /** With what `close` was called with, and nothing after Esc. Take the dialog out of the page here. */
  onClose: (result: string) => void;
  children: (close: (result?: string) => void) => ReactNode;
};

/**
 * Open while it is in the page. The title takes the focus, also when it changes with the step, and the browser gives it
 * back to the button that opened this.
 */
export function Dialog({ title, place = "box", onClose, children }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();

  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => heading.current?.focus(), [title]);

  return (
    <dialog
      aria-labelledby={id}
      className={`size-full max-h-none max-w-none bg-bg p-(--layout-edge) text-text backdrop:bg-night/70 ${PLACES[place]}`}
      onClose={(event) => onClose(event.currentTarget.returnValue)}
      ref={dialog}
    >
      <div className={`grid gap-6 ${place === "box" ? "min-h-full content-center" : "max-w-[560px]"}`}>
        <h2 className="ds-text-score-app wrap-anywhere" id={id} ref={heading} tabIndex={-1}>
          {title}
        </h2>
        {children((result) => dialog.current?.close(result))}
      </div>
    </dialog>
  );
}
