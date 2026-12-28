"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { arenaCorrection } from "@/contracts/acesso";
import { checkBody } from "@/contracts/fields";
import { lacksPrivacyData, type NexaArena, PLAN_NAMES, PRIVACY_DATA, showCnpj, toBody, trial } from "@/lib/nexa";
import { orWait, sendAccess } from "@/lib/send-access";
import { EntryForm, type Fields } from "../entry/entry-form";
import { TextButton } from "../entry/link";
import { Notice } from "../entry/notice";
import { Button } from "../ui/button";
import { useHydrated } from "../use-hydrated";
import { invited, ManagerFields, PrivacyFields, SESSION_ENDED } from "./arena-fields";
import { ArenaStatus } from "./arena-list";

type Row = [name: string, value: ReactNode];

const Rows = ({ rows }: { rows: Row[] }) => (
  <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
    {rows.map(([name, value]) => (
      <div className="contents" key={name}>
        <dt className="text-base font-bold max-sm:-mb-3">{name}</dt>
        <dd className="wrap-anywhere">{value}</dd>
      </div>
    ))}
  </dl>
);

const Absent = () => <span className="font-bold">Falta</span>;

type ArenaRecordProps = {
  arena: NexaArena;
  /** Host of the app. */
  host: string;
  /** What has just happened to it. */
  notice?: string;
};

/** One arena: what it is, the data that may still change, and the first manager until there is one. */
export function ArenaRecord({ arena: read, host, notice }: ArenaRecordProps) {
  const [arena, setArena] = useState(read);
  const [message, setMessage] = useState(notice);
  const [open, setOpen] = useState<"data" | "invite">();
  const openers = { data: useRef<HTMLButtonElement>(null), invite: useRef<HTMLButtonElement>(null) };
  const ready = useHydrated();

  // Also after the registration, which shows this inside its own page.
  useEffect(() => {
    document.title = `${arena.nome} · Nexa`;
  }, [arena.nome]);

  function start(form: "data" | "invite") {
    setMessage(undefined);
    setOpen(form);
  }

  /** The form is gone, so the focus goes to the button that opened it. */
  function close(form: "data" | "invite", saved?: { arena: NexaArena; message: string }) {
    flushSync(() => {
      setOpen(undefined);
      if (saved) setArena(saved.arena);
      setMessage(saved?.message);
    });
    openers[form].current?.focus();
  }

  const save = (body: object) => sendAccess("PATCH /nexa/arenas/:id", { ...body }, { id: arena.id });

  function checkData(fields: Fields) {
    const { campos } = checkBody(arenaCorrection, toBody(fields));
    const emptied = PRIVACY_DATA.filter((name) => arena[name] && !String(fields[name]).trim());
    if (emptied.length === 0) return campos;
    return { ...campos, ...Object.fromEntries(emptied.map((name) => [name, "Para tirar este dado, escreva o novo no lugar."])) };
  }

  async function sendData(fields: Fields) {
    const typed = checkBody(arenaCorrection, toBody(fields)).pedido;
    const changed = PRIVACY_DATA.flatMap((name) => (typed?.[name] && typed[name] !== arena[name] ? [[name, typed[name]]] : []));
    if (changed.length === 0) return void close("data");
    const { answer, refusal } = await save(Object.fromEntries(changed));
    if (answer) close("data", { arena: answer.arena, message: "Dados salvos." });
    return refusal;
  }

  async function sendInvite(fields: Fields) {
    const gestor = checkBody(arenaCorrection, toBody(fields)).pedido?.gestor;
    const { answer, refusal } = await save({ gestor });
    if (answer) close("invite", { arena: answer.arena, message: invited(gestor?.email ?? "") });
    return orWait(refusal);
  }

  const { organizacao } = arena;
  return (
    <div className="grid max-w-[720px] gap-9">
      <div className="grid gap-5">
        <h1 className="ds-text-h-section wrap-anywhere" tabIndex={-1}>
          {arena.nome}
        </h1>
        <Notice>{message}</Notice>
      </div>
      <Rows
        rows={[
          ["Endereço no app", `${host}/${arena.slug}`],
          ["Organização", `${organizacao.nome}, ${PLAN_NAMES[organizacao.plano]}`],
          ["Teste", trial(organizacao)],
          ["Situação", <ArenaStatus key="tag" situacao={arena.situacao} />],
        ]}
      />

      <section className="grid gap-5 border-t-2 border-border pt-6">
        <h2 className="ds-text-h-card">Dados para a autorização</h2>
        {lacksPrivacyData(arena) && <p>Sem eles, nenhuma autorização de menor sai.</p>}
        {open === "data" ? (
          <EntryForm
            actions={<TextButton onClick={() => close("data")}>Voltar</TextButton>}
            check={checkData}
            offline="Não salvou. Confira a internet e toque em Salvar de novo."
            send={sendData}
            sending="Salvando"
            signIn={SESSION_ENDED}
            submit="Salvar"
            waiting="Para salvar, espere a internet voltar."
          >
            {(errors) => <PrivacyFields arena={arena} errors={errors} />}
          </EntryForm>
        ) : (
          <>
            <Rows
              rows={[
                ["CNPJ", arena.cnpj ? showCnpj(arena.cnpj) : <Absent key="cnpj" />],
                ["Endereço", arena.endereco ?? <Absent key="endereco" />],
                ["Contato de privacidade", arena.contato_privacidade ?? <Absent key="contato" />],
              ]}
            />
            <div>
              <Button disabled={!ready} onClick={() => start("data")} ref={openers.data} variant="brand">
                Corrigir dados
              </Button>
            </div>
          </>
        )}
      </section>

      {!arena.teve_gestor && (
        <section className="grid gap-5 border-t-2 border-border pt-6">
          <h2 className="ds-text-h-card">Primeiro gestor</h2>
          <p>Ninguém aceitou o convite de gestor ainda.</p>
          {open === "invite" ? (
            <>
              <p className="font-bold">O convite anterior para de valer.</p>
              <EntryForm
                actions={<TextButton onClick={() => close("invite")}>Voltar</TextButton>}
                check={(fields) => checkBody(arenaCorrection, toBody(fields)).campos}
                offline="Não deu para convidar. Confira a internet e toque em Convidar de novo."
                send={sendInvite}
                signIn={SESSION_ENDED}
                submit="Convidar de novo"
                waiting="Para convidar, espere a internet voltar."
              >
                {(errors) => <ManagerFields errors={errors} />}
              </EntryForm>
            </>
          ) : (
            <div>
              <Button disabled={!ready} onClick={() => start("invite")} ref={openers.invite} variant="brand">
                Convidar de novo
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
