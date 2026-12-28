"use client";

import { type ReactNode, useEffect, useState } from "react";
import { Button } from "./button";
import { Dialog } from "./dialog";

function ignore(event: MouseEvent) {
  event.preventDefault();
  event.stopPropagation();
}

type Question = { title: string; body: ReactNode; yes: string; no?: string };

/**
 * The question before what cannot be undone. Put the first of the two in the page; the second asks, and is only true for
 * whoever pressed `yes`: Esc and `no` are a no.
 */
export function useConfirm(): [ReactNode, (question: Question) => Promise<boolean>] {
  const [asked, setAsked] = useState<Question & { answer: (yes: boolean) => void }>();
  const [justClosed, setJustClosed] = useState(false);

  const ask = (question: Question) => new Promise<boolean>((answer) => setAsked({ ...question, answer }));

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

  function close(result: string) {
    setAsked(undefined);
    setJustClosed(true);
    asked?.answer(result === "yes");
  }

  const box = asked && (
    <Dialog onClose={close} title={asked.title}>
      {(shut) => (
        <>
          <div className="grid gap-2 wrap-anywhere">{asked.body}</div>
          <div className="flex flex-wrap gap-x-5 gap-y-3 max-sm:flex-col">
            <Button onClick={() => shut("yes")}>{asked.yes}</Button>
            <Button className="min-h-12.5!" onClick={() => shut()} variant="outline">
              {asked.no ?? "Voltar"}
            </Button>
          </div>
        </>
      )}
    </Dialog>
  );
  return [box, ask];
}
