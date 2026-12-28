"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "./button";

function ignore(event: MouseEvent) {
  event.preventDefault();
  event.stopPropagation();
}

type Question = { title: string; body: ReactNode; yes: string };

/**
 * The question before what cannot be undone. Put the first of the two in the page; the second asks, and is only true for
 * whoever pressed `yes`: Esc and "Voltar" are a no. The whole screen in a phone, and a box from there on.
 */
export function useConfirm(): [ReactNode, (question: Question) => Promise<boolean>] {
  const [question, setQuestion] = useState<Question>();
  const [justClosed, setJustClosed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const answer = useRef<(yes: boolean) => void>(undefined);
  const id = useId();

  const ask = (next: Question) =>
    new Promise<boolean>((resolve) => {
      answer.current = resolve;
      flushSync(() => setQuestion(next));
      // The browser keeps the answer of the last time, and Esc does not change it.
      if (dialog.current) dialog.current.returnValue = "";
      dialog.current?.showModal();
      heading.current?.focus();
    });

  // With the box gone, the second tap of a double one would land on what was under it, and could change a field.
  useEffect(() => {
    if (!justClosed) return;
    addEventListener("click", ignore, true);
    const timer = setTimeout(() => setJustClosed(false), 500);
    return () => {
      removeEventListener("click", ignore, true);
      clearTimeout(timer);
    };
  }, [justClosed]);

  function close(result?: "yes") {
    dialog.current?.close(result);
    setJustClosed(true);
  }

  const box = (
    <dialog
      aria-labelledby={id}
      className="size-full max-h-none max-w-none bg-bg p-(--layout-edge) text-text backdrop:bg-night/70 sm:m-auto sm:h-fit sm:max-h-full sm:w-[480px] sm:rounded-panel sm:p-7"
      onClose={(event) => answer.current?.(event.currentTarget.returnValue === "yes")}
      ref={dialog}
    >
      {question && (
        <div className="grid min-h-full content-center gap-6">
          <h2 className="ds-text-score-app wrap-anywhere" id={id} ref={heading} tabIndex={-1}>
            {question.title}
          </h2>
          <div className="grid gap-2 wrap-anywhere">{question.body}</div>
          <div className="flex flex-wrap gap-x-5 gap-y-3 max-sm:flex-col">
            <Button onClick={() => close("yes")}>{question.yes}</Button>
            <Button className="min-h-12.5!" onClick={() => close()} variant="outline">
              Voltar
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
  return [box, ask];
}
