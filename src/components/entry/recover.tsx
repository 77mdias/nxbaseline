"use client";

import { useState } from "react";
import { ATTEMPTS_WINDOW_MINUTES, type Link, newPasswordRequest, PASSWORD_RULE, recoveryRequest } from "@/contracts/acesso";
import { checkBody } from "@/contracts/fields";
import { type Refusal, sendAccess } from "@/lib/send-access";
import { Button } from "../ui/button";
import { TextField } from "../ui/field";
import { CodeField, ResendCode } from "./code";
import { EntryForm, type Fields } from "./entry-form";
import { EntryFrame } from "./entry-frame";
import { TextLink } from "./link";
import { NewPasswordField } from "./new-password-field";
import { SUPPORT_CONTACT } from "./support";

/** The same with or without an account behind the address. */
const SENT = "Se este e-mail tiver conta, o código chega em alguns minutos.";

/** The text of the contract ends with "ou recupere a senha", which is what the person is doing here. */
const here = (refusal?: Refusal): Refusal | undefined =>
  refusal?.codigo === "muitas_tentativas"
    ? { ...refusal, mensagem: `Muitas tentativas. Espere ${ATTEMPTS_WINDOW_MINUTES} minutos e tente de novo.` }
    : refusal;

const requestCode = async (email: string) => here((await sendAccess("POST /senha/codigo", { email })).refusal);

type RecoverProps = {
  /** Where the sign-in is. */
  signIn: string;
  /** After the password changes, with what the account opens. */
  onDone: (links: Link[]) => void;
};

export function Recover({ signIn, onDone }: RecoverProps) {
  const [email, setEmail] = useState<string>();
  const [links, setLinks] = useState<Link[]>();

  if (links) {
    return (
      <EntryFrame title="Pronto.">
        <p className="ds-text-lede">Senha trocada. Os outros aparelhos saíram da conta.</p>
        <div>
          <Button onClick={() => onDone(links)}>Continuar</Button>
        </div>
      </EntryFrame>
    );
  }

  if (email === undefined) {
    return (
      <EntryFrame title="Recupere a senha.">
        <EntryForm
          actions={<TextLink href={signIn}>Voltar para Entrar</TextLink>}
          check={(fields) => checkBody(recoveryRequest, fields).campos}
          key="email"
          offline="Não deu para enviar. Confira a internet e toque em Enviar o código de novo."
          send={async (fields) => {
            const typed = checkBody(recoveryRequest, fields).pedido?.email ?? "";
            const refusal = await requestCode(typed);
            if (!refusal) setEmail(typed);
            return refusal;
          }}
          submit="Enviar o código"
        >
          {(errors) => (
            <TextField autoComplete="email" error={errors.email} inputMode="email" label="E-mail" name="email" required type="email" />
          )}
        </EntryForm>
        <div className="grid gap-3 border-t-2 border-border pt-5 text-text-soft">
          <p>
            Entra só com telefone? Peça uma senha provisória na recepção da arena. Tem menos de 18? Peça ao seu responsável.
          </p>
          <p>
            {`Não abre mais este e-mail? Fale com a NxBaseline em ${SUPPORT_CONTACT}. Conferimos quem você é e trocamos só o e-mail; a senha é sempre você quem cria.`}
          </p>
        </div>
      </EntryFrame>
    );
  }

  const read = (fields: Fields) => checkBody(newPasswordRequest, { ...fields, como: "codigo", email });
  return (
    <EntryFrame title="Crie a senha nova.">
      <p>{SENT}</p>
      <EntryForm
        actions={<ResendCode send={() => requestCode(email)} sent={SENT} />}
        check={(fields) => read(fields).campos}
        key="code"
        offline="Não salvou. Confira a internet e toque em Salvar de novo."
        send={async (fields) => {
          const { answer, refusal } = await sendAccess("POST /senha/nova", read(fields).pedido);
          if (answer) setLinks(answer.passo === "pronto" ? answer.vinculos : []);
          return here(refusal);
        }}
        sending="Salvando"
        submit="Salvar"
      >
        {(errors) => (
          <>
            {/* For the password manager to know whose password this is. */}
            <input autoComplete="username" className="hidden" defaultValue={email} name="email" readOnly type="email" />
            <CodeField error={errors.codigo} />
            <NewPasswordField error={errors.senha} rule={PASSWORD_RULE.pessoa} />
          </>
        )}
      </EntryForm>
      <TextLink href={signIn}>Voltar para Entrar</TextLink>
    </EntryFrame>
  );
}
