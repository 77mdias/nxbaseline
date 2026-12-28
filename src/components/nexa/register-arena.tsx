"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { newArena, PLANS } from "@/contracts/acesso";
import { checkBody } from "@/contracts/fields";
import { type NexaArena, PLAN_NAMES, suggestSlug, toBody } from "@/lib/nexa";
import { orWait, sendAccess } from "@/lib/send-access";
import { EntryForm, type Fields } from "../entry/entry-form";
import { useConfirm } from "../ui/confirm";
import { RadioField, SelectField, TextField } from "../ui/field";
import { invited, ManagerFields, Part, PrivacyFields, SESSION_ENDED } from "./arena-fields";
import { ArenaRecord } from "./arena-record";

const KINDS = [
  { value: "nova", label: "Nova" },
  { value: "existente", label: "Já existe" },
];
const PLAN_OPTIONS = PLANS.map((value) => ({ value, label: PLAN_NAMES[value] }));

function check(fields: Fields) {
  const { campos } = checkBody(newArena, toBody(fields));
  // Nobody types an id: the only thing wrong with it is that none was chosen.
  return campos?.["organizacao.id"] ? { ...campos, "organizacao.id": "Escolha a organização." } : campos;
}

type RegisterArenaProps = {
  /** Host of the app. */
  host: string;
  organizations: Pick<NexaArena["organizacao"], "id" | "nome" | "plano">[];
};

export function RegisterArena({ host, organizations }: RegisterArenaProps) {
  const [name, setName] = useState("");
  /** Since the person writes one, or sends the form, it does not follow the name any more. */
  const [chosen, setChosen] = useState<string>();
  const [registered, setRegistered] = useState<{ arena: NexaArena; email: string }>();
  const [question, ask] = useConfirm();
  const nameField = useRef<HTMLInputElement>(null);
  const slug = chosen ?? suggestSlug(name);

  // It may have been typed before the script ran.
  useEffect(() => setName(nameField.current?.value ?? ""), []);

  if (registered) {
    const { arena, email } = registered;
    return <ArenaRecord arena={arena} host={host} notice={`${arena.nome} cadastrada. ${invited(email)}`} />;
  }

  async function send(fields: Fields) {
    setChosen(slug);
    const pedido = checkBody(newArena, toBody(fields)).pedido;
    const { answer, refusal } = await sendAccess("POST /nexa/arenas", pedido);
    if (!answer) return orWait(refusal);
    // The arena opens here, with its own address, because the e-mail of the message must not go in one.
    history.replaceState(history.state, "", `/nexa/arenas/${answer.arena.id}`);
    flushSync(() => setRegistered({ arena: answer.arena, email: pedido?.gestor.email ?? "" }));
    scrollTo(0, 0);
    document.querySelector("h1")?.focus({ preventScroll: true });
  }

  return (
    <div className="grid max-w-[560px] gap-8">
      <h1 className="ds-text-h-section">Cadastrar arena</h1>
      <EntryForm
        check={check}
        confirm={(fields) => {
          const pedido = checkBody(newArena, toBody(fields)).pedido;
          return ask({
            title: `Cadastrar ${pedido?.nome}?`,
            body: (
              <>
                <p>{`Endereço: ${host}/${pedido?.slug}. Não muda depois.`}</p>
                <p>{`Convite de gestor para ${pedido?.gestor.email}.`}</p>
              </>
            ),
            yes: "Cadastrar e convidar",
          });
        }}
        offline="Não salvou. Confira a internet e toque em Cadastrar e convidar de novo."
        send={send}
        sending="Cadastrando"
        signIn={SESSION_ENDED}
        submit="Cadastrar e convidar"
        waiting="Para cadastrar, espere a internet voltar."
      >
        {(errors) => (
          <div className="grid gap-9">
            <Part title="Organização">
              {organizations.length > 0 ? (
                <RadioField
                  defaultValue="nova"
                  label="A organização é"
                  name="organizacao.tipo"
                  options={KINDS}
                />
              ) : (
                <input name="organizacao.tipo" type="hidden" value="nova" />
              )}
              {/* By style, so that a choice made before the script runs counts. What was typed in the other one stays in the form. */}
              <div className="grid gap-5 group-has-[[value=existente]:checked]/part:hidden">
                <TextField autoComplete="off" error={errors["organizacao.nome"]} label="Nome da organização" name="organizacao.nome" required />
                <RadioField error={errors["organizacao.plano"]} label="Plano" name="organizacao.plano" options={PLAN_OPTIONS} required />
              </div>
              <div className="hidden group-has-[[value=existente]:checked]/part:block">
                <SelectField defaultValue="" error={errors["organizacao.id"]} label="Qual organização?" name="organizacao.id" required>
                  <option value="">Escolha</option>
                  {organizations.map(({ id, nome, plano }) => (
                    <option key={id} value={id}>
                      {`${nome} (${PLAN_NAMES[plano]})`}
                    </option>
                  ))}
                </SelectField>
              </div>
            </Part>
            <Part title="Arena">
              <TextField
                autoComplete="off"
                error={errors.nome}
                label="Nome da arena"
                name="nome"
                onChange={(event) => setName(event.target.value)}
                ref={nameField}
                required
              />
              <TextField
                autoCapitalize="none"
                autoComplete="off"
                error={errors.slug}
                help={`${host}/${slug || "arena-exemplo"}. Não muda depois.`}
                label="Endereço no app"
                name="slug"
                onChange={(event) => setChosen(event.target.value)}
                required
                spellCheck={false}
                value={slug}
              />
              <PrivacyFields errors={errors} help="Pode ficar para depois." />
            </Part>
            <Part title="Primeiro gestor">
              <ManagerFields errors={errors} />
            </Part>
          </div>
        )}
      </EntryForm>
      {question}
    </div>
  );
}
