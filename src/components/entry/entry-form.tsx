"use client";

import { type ChangeEvent, type ReactNode, type SubmitEvent, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { NOTICES } from "@/lib/entry";
import type { Refusal } from "@/lib/send-access";
import { useHydrated } from "../use-hydrated";
import { useOffline } from "../use-offline";
import { Button } from "../ui/button";
import { Icon } from "../ui/icon";

export type Fields = Record<string, unknown>;
type Errors = Record<string, string | undefined>;

type EntryFormProps = {
  /** The contract of the request: one message for each wrong field, or nothing. */
  check: (fields: Fields) => Record<string, string> | undefined;
  /** What was refused; `leaving` when another page is opening, and nothing when the screen moved on by itself. */
  send: (fields: Fields) => Promise<Refusal | "leaving" | undefined>;
  submit: string;
  sending?: string;
  /** Shown when the request did not get out. */
  offline: string;
  /** Asked after the fields are right and before anything goes out. */
  confirm?: (fields: Fields) => Promise<boolean>;
  /** In a panel, which says when there is no internet: why the button is then off. */
  waiting?: string;
  /** Where to sign in, in another tab, when the session ended: opening it here would lose what was typed. */
  signIn?: string;
  children: (errors: Errors) => ReactNode;
  /** Other actions, beside the main one. */
  actions?: ReactNode;
};

/** The fields keep their own values, so no error or answer can erase what was typed. */
function read(form: HTMLFormElement): Fields {
  const boxes = Array.from(form.elements).filter((field) => field instanceof HTMLInputElement && field.type === "checkbox");
  return {
    ...Object.fromEntries(new FormData(form)),
    ...Object.fromEntries((boxes as HTMLInputElement[]).map((box) => [box.name, box.checked])),
  };
}

export function EntryForm({ check, send, submit, sending, offline, confirm, waiting, signIn, children, actions }: EntryFormProps) {
  // Off until the script runs. A native submit would reach nothing, and `post` keeps the password out of the address.
  const ready = useHydrated();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string>();
  const [ended, setEnded] = useState(false);
  const held = useOffline() && waiting;
  const form = useRef<HTMLFormElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    /** The browser may bring back the page as it was left, still sending. */
    const reopen = ({ persisted }: PageTransitionEvent) => persisted && setBusy(false);
    addEventListener("pageshow", reopen);
    return () => removeEventListener("pageshow", reopen);
  }, []);

  function show({ campos, codigo, mensagem }: Pick<Refusal, "campos" | "mensagem"> & Partial<Refusal>) {
    const find = () => Array.from(form.current?.elements ?? []).find((field) => (field.getAttribute("name") ?? "") in (campos ?? {}));
    // Focus after the message is in the page, so that a screen reader reads both.
    flushSync(() => {
      setBusy(false);
      setErrors(campos ?? {});
      // A refusal that is not only about the fields says what it is too.
      if (codigo !== "validacao" || !find()) setProblem(codigo === "sem_conexao" ? offline : mensagem);
      if (signIn && codigo === "sem_sessao") {
        setProblem(NOTICES.sessao);
        setEnded(true);
      }
    });
    // Looked up again: the refusal of a field may have just brought it back to the screen.
    ((find() as HTMLElement | undefined) ?? button.current)?.focus();
  }

  async function submitForm(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = read(event.currentTarget);
    setProblem(undefined);
    setEnded(false);
    const campos = check(fields);
    if (campos) return show({ campos, mensagem: "" });

    setErrors({});
    if (confirm && !(await confirm(fields))) return button.current?.focus();
    setBusy(true);
    const outcome = await send(fields);
    if (outcome === "leaving") return;
    if (outcome) return show(outcome);
    setBusy(false);
  }

  /** A message goes away, or changes, as soon as its field does. */
  function recheck(event: ChangeEvent<HTMLFormElement>) {
    const { name } = event.target as unknown as HTMLInputElement;
    if (!errors[name]) return;
    const message = check(read(event.currentTarget))?.[name];
    setErrors((others) => ({ ...others, [name]: message }));
  }

  return (
    <form className="grid gap-5" method="post" noValidate onChange={recheck} onSubmit={submitForm} ref={form}>
      {children(errors)}
      {problem && (
        <p className="flex gap-2 rounded-btn bg-late-pale px-4 py-3.5 font-bold text-late" role="alert">
          <Icon className="mt-0.5 size-5" name="alert" />
          <span>
            {problem}
            {ended && (
              <>
                {" "}
                <a className="underline" href={signIn} rel="noreferrer" target="_blank">
                  Entrar em outra aba
                </a>
              </>
            )}
          </span>
        </p>
      )}
      <noscript>
        <p>Esta tela precisa do JavaScript ligado no navegador.</p>
      </noscript>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 max-sm:flex-col max-sm:items-stretch">
        <Button disabled={!ready || Boolean(held)} ref={button} sending={busy} sendingLabel={sending} type="submit">
          {submit}
        </Button>
        {actions}
      </div>
      {held && <p className="text-base">{held}</p>}
    </form>
  );
}
