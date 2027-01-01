"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { INVITE_DAYS, type Link } from "@/contracts/acesso";
import { day } from "@/lib/day";
import { type Refusal, sendAccess } from "@/lib/send-access";
import { listNames, type LostAccess, type TeamAnswer, VOIDS_TEMPORARY_PASSWORDS } from "@/lib/team";
import { Notice } from "../entry/notice";
import { Button } from "../ui/button";
import { useConfirm } from "../ui/confirm";
import { Icon } from "../ui/icon";
import { useHydrated } from "../use-hydrated";
import { useOffline } from "../use-offline";
import { InviteManager } from "./invite-manager";
import { People } from "./people";

type Person = { pessoa_id: string; nome: string };
type Message = { text: string; wrong?: boolean };

/** What was asked for may have been done: only the list tells. */
const lostConnection = ({ codigo }: Refusal) => codigo === "sem_conexao" || codigo === "sem_resposta";
const has = (people: Person[], { pessoa_id }: Person) => people.some((person) => person.pessoa_id === pessoa_id);
const without = <P extends Person>(people: P[], { pessoa_id }: Person) => people.filter((person) => person.pessoa_id !== pessoa_id);

/** The page is the one that answers: the entrance, with the way back here, or that this is not of the person any more. */
const askThePage = () => location.reload();

/** Who manages the arena, and who was invited to. */
export function Team({ arena, team: read }: { arena: Link["arena"]; team: TeamAnswer }) {
  const [team, setTeam] = useState(read);
  const [message, setMessage] = useState<Message>();
  const [lost, setLost] = useState<LostAccess[]>([]);
  const [inviting, setInviting] = useState(false);
  /** Whose line is waiting for an answer. */
  const [busy, setBusy] = useState<string>();
  const [question, ask] = useConfirm();
  const heading = useRef<HTMLHeadingElement>(null);
  const offline = useOffline();
  const off = !useHydrated() || offline;
  const atRisk = lost.length > 0;

  // The list of who lost the access exists nowhere else.
  useEffect(() => {
    if (!atRisk) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [atRisk]);

  /** The list as it is now, or nothing when it did not come. */
  async function reload(): Promise<TeamAnswer | undefined> {
    const { answer, refusal } = await sendAccess("GET /:arena/gestor/equipe", {}, { arena: arena.slug });
    if (answer) setTeam(answer);
    else if (refusal.codigo === "sem_sessao" || refusal.codigo === "sem_permissao") askThePage();
    return answer;
  }

  /** The line, and its button, may be gone: the focus goes to the top, where the message is. */
  async function during(person: Person, work: () => Promise<Message>) {
    setBusy(person.pessoa_id);
    setMessage(undefined);
    const outcome = await work();
    flushSync(() => {
      setBusy(undefined);
      setMessage(outcome);
    });
    heading.current?.focus();
  }

  const erase = (person: Person) => sendAccess("DELETE /:arena/gestor/equipe/:pessoa_id", {}, { arena: arena.slug, pessoa_id: person.pessoa_id });

  async function takeAway(person: Person) {
    const { nome } = person;
    const sure = await ask({
      title: `Tirar ${nome} de gestor?`,
      body: (
        <>
          <p>{`Os convites que ${nome} gerou e os de gestor ainda abertos param de valer. Outro gestor pode gerar de novo.`}</p>
          {VOIDS_TEMPORARY_PASSWORDS && (
            <p>{`As senhas provisórias que ${nome} gerou nos últimos 7 dias também param de valer, mesmo as que já foram trocadas. Quem usou uma delas pode precisar de um novo acesso.`}</p>
          )}
        </>
      ),
      yes: "Tirar",
      no: "Manter",
    });
    if (!sure) return;

    await during(person, async () => {
      const done = `${nome} não é mais gestor.`;
      const { answer, refusal } = await erase(person);
      if (answer) {
        // The API that answers it comes later: without it, nobody lost the access.
        const { sem_acesso = [] } = answer as { sem_acesso?: LostAccess[] };
        // More than one manager may go before the person reads it.
        setLost((before) => [...before.filter((known) => !has(sem_acesso, known)), ...sem_acesso]);
        setTeam(({ gestores }) => ({ gestores: without(gestores, person), convites: [] }));
      }
      const now = await reload();
      if (answer) return { text: done };
      if (!lostConnection(refusal)) return { text: refusal.mensagem, wrong: true };
      if (!now) return { text: `A conexão caiu. ${nome} pode já ter saído. Confira a lista quando a internet voltar.`, wrong: true };
      if (has(now.gestores, person)) return { text: `Não deu para tirar ${nome}. Tente de novo.`, wrong: true };
      if (!VOIDS_TEMPORARY_PASSWORDS) return { text: done };
      return {
        text: `${done} A conexão caiu, e não deu para mostrar quem perdeu o acesso. Quem não conseguir entrar vai procurar a recepção.`,
        wrong: true,
      };
    });
  }

  async function cancelInvite(person: Person) {
    const sure = await ask({
      title: `Cancelar o convite de ${person.nome}?`,
      body: <p>O link para de valer.</p>,
      yes: "Cancelar convite",
      no: "Manter",
    });
    if (!sure) return;

    await during(person, async () => {
      const closed = { text: "Este convite não está mais aberto. Confira a lista.", wrong: true };
      const failed = { text: "Não deu para cancelar. Confira a internet e toque em Cancelar convite de novo.", wrong: true };
      // For who has already accepted, the same route takes a manager away. This page may have been open since before that.
      const before = await reload();
      if (!before) return failed;
      if (!has(before.convites, person)) return closed;

      const { answer, refusal } = await erase(person);
      if (answer) setTeam(({ gestores, convites }) => ({ gestores, convites: without(convites, person) }));
      const now = await reload();
      if (answer) return { text: "Convite cancelado." };
      if (refusal.codigo === "nao_encontrado") return closed;
      if (!lostConnection(refusal)) return { text: refusal.mensagem, wrong: true };
      if (!now || has(now.convites, person)) return failed;
      return has(now.gestores, person) ? closed : { text: "Convite cancelado." };
    });
  }

  const needs = (precisa: LostAccess["precisa"]) => lost.filter((person) => person.precisa === precisa);

  return (
    <div className="grid gap-8">
      <div className="grid gap-5">
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-5">
          <h1 className="ds-text-h-section" id="gestores" ref={heading} tabIndex={-1}>
            Gestores
          </h1>
          <Button
            disabled={off}
            onClick={() => {
              setMessage(undefined);
              setInviting(true);
            }}
          >
            Convidar gestor
          </Button>
        </div>
        <Notice>{message && !message.wrong && message.text}</Notice>
        {message?.wrong && (
          <p className="flex gap-2 rounded-btn bg-late-pale px-4 py-3.5 font-bold text-late wrap-anywhere" role="alert">
            <Icon className="mt-0.5 size-5" name="alert" />
            {message.text}
          </p>
        )}
        {atRisk && (
          <section aria-labelledby="sem-acesso" className="grid justify-items-start gap-3 rounded-card border-2 border-text bg-surface p-5 wrap-anywhere">
            <h2 className="ds-text-h-card" id="sem-acesso">
              Estas pessoas perderam o acesso:
            </h2>
            {needs("provisoria").length > 0 && (
              <p>
                <strong>Precisam de senha provisória nova:</strong> {listNames(needs("provisoria"))}.
              </p>
            )}
            {needs("convite").length > 0 && (
              <p>
                <strong>Precisam de outro convite:</strong> {listNames(needs("convite"))}.
              </p>
            )}
            <p>Esta lista só aparece agora. Anote antes de sair.</p>
            <Button
              onClick={() => {
                flushSync(() => setLost([]));
                heading.current?.focus();
              }}
              variant="brand"
            >
              Entendi
            </Button>
          </section>
        )}
        <p className="max-w-[60ch]">Cada pessoa entra com a própria conta. Assim fica registrado quem deu baixa.</p>
        {offline && <p className="font-bold">Para mudar os gestores, espere a internet voltar.</p>}
      </div>

      <People
        detail="Conta"
        labelledBy="gestores"
        people={team.gestores}
        renderAction={(person) =>
          !person.voce && (
            <Button
              aria-label={`Remover ${person.nome}`}
              disabled={off || Boolean(busy)}
              onClick={() => takeAway(person)}
              sending={busy === person.pessoa_id}
              sendingLabel="Removendo"
              variant="outline"
            >
              Remover
            </Button>
          )
        }
        renderDetail={({ voce }) => voce && <strong>Você</strong>}
      />

      {team.convites.length > 0 && (
        <section className="grid gap-5">
          <h2 className="ds-text-h-card" id="convites">
            Convites em aberto
          </h2>
          <People
            detail="Validade"
            labelledBy="convites"
            people={team.convites}
            renderAction={(person) => (
              <Button
                aria-label={`Cancelar convite de ${person.nome}`}
                disabled={off || Boolean(busy)}
                onClick={() => cancelInvite(person)}
                sending={busy === person.pessoa_id}
                sendingLabel="Cancelando"
                variant="outline"
              >
                Cancelar convite
              </Button>
            )}
            renderDetail={({ expira_em }) => `Vale até ${day(expira_em)}`}
          />
          <p className="text-base">Errou o e-mail? Cancele o convite e convide de novo.</p>
        </section>
      )}

      {inviting && (
        <InviteManager
          arena={arena}
          me={team.gestores.find(({ voce }) => voce)?.email ?? ""}
          onClose={() => setInviting(false)}
          onInvited={(email) => {
            setMessage({ text: `Convite enviado para ${email}. Vale por ${INVITE_DAYS} dias.` });
            void reload();
          }}
          onRefused={askThePage}
        />
      )}
      {question}
    </div>
  );
}
