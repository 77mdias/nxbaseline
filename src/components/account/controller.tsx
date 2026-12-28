"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { AccessAnswer, Link } from "@/contracts/acesso";
import { signInAgainPath } from "@/lib/entry";
import { showCnpj } from "@/lib/nexa";
import { sendAccess } from "@/lib/send-access";
import { SUPPORT_CONTACT } from "@/lib/support";
import { TextLink } from "../entry/link";
import { Button, ButtonLink } from "../ui/button";
import { useHydrated } from "../use-hydrated";

/** `sem_sessao` is for who only manages the arena, and signed in more than 7 days ago. */
export type ControllerRead = { data?: AccessAnswer<"GET /:arena/privacidade">; failed?: "sem_sessao" | "falha" };

/** Why to ask someone else, when the arena did not give Nexa one of the two, or both. */
function reasonToAsk({ cnpj, contato_privacidade }: NonNullable<ControllerRead["data"]>): string | undefined {
  if (!cnpj && !contato_privacidade) return "Para saber o CNPJ da arena ou falar sobre os seus dados";
  if (!cnpj) return "Para saber o CNPJ da arena";
  return contato_privacidade ? undefined : "Para falar sobre os seus dados";
}

/** The arena decides about the data of the person. Whatever happens to this read stays here: the rest of the page goes on. */
export function Controller({ arena, read }: { arena: Link["arena"]; read: ControllerRead }) {
  const [{ data, failed }, setRead] = useState(read);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const ready = useHydrated();
  const reason = data && reasonToAsk(data);

  async function again() {
    setBusy(true);
    const { answer, refusal } = await sendAccess("GET /:arena/privacidade", {}, { arena: arena.slug });
    flushSync(() => {
      setBusy(false);
      setRead({ data: answer, failed: refusal && (refusal.codigo === "sem_sessao" ? "sem_sessao" : "falha") });
    });
    heading.current?.focus();
  }

  return (
    <section className="grid justify-items-start gap-4 border-t-2 border-border pt-6 wrap-anywhere">
      <h2 className="ds-text-h-card" ref={heading} tabIndex={-1}>
        Quem cuida dos seus dados
      </h2>
      <p>{`Na ${arena.nome}, quem decide sobre os seus dados é a arena.`}</p>
      {data && (
        <dl className="grid gap-3 *:grid *:gap-1 [&_dt]:text-base [&_dt]:font-bold">
          <div>
            <dt>Nome</dt>
            <dd>{data.arena.nome}</dd>
          </div>
          {data.cnpj && (
            <div>
              <dt>CNPJ</dt>
              <dd className="tabular-nums">{showCnpj(data.cnpj)}</dd>
            </div>
          )}
          {data.contato_privacidade && (
            <div>
              <dt>Contato de privacidade</dt>
              <dd>{data.contato_privacidade}</dd>
            </div>
          )}
        </dl>
      )}
      {reason && (
        <p>
          {reason}, procure a recepção ou escreva para{" "}
          <a className="font-bold text-brand underline" href={`mailto:${SUPPORT_CONTACT}`}>
            {SUPPORT_CONTACT}
          </a>
          .
        </p>
      )}
      {failed === "sem_sessao" && (
        <>
          <p>Para ver os dados da arena, entre de novo.</p>
          <ButtonLink href={signInAgainPath(arena.slug, `/${arena.slug}/conta`)} variant="brand">
            Entrar de novo
          </ButtonLink>
        </>
      )}
      {failed === "falha" && (
        <>
          <p role="alert">Não deu para carregar os dados da arena.</p>
          <Button disabled={!ready} onClick={again} sending={busy} sendingLabel="Carregando" variant="brand">
            Tentar de novo
          </Button>
        </>
      )}
      <p className="flex flex-wrap gap-x-6">
        <TextLink href="/privacidade/sistema">Política de Privacidade</TextLink>
        <TextLink href="/termos">Termos de Uso</TextLink>
      </p>
    </section>
  );
}
