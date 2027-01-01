"use client";

import { useState } from "react";
import { newPasswordRequest, PASSWORD_RULE, type PasswordProfile, recoveryRequest, type SignInAnswer } from "@/contracts/acesso";
import { checkBody } from "@/contracts/fields";
import { orWait, sendAccess } from "@/lib/send-access";
import { SUPPORT_CONTACT } from "@/lib/support";
import { Button } from "../ui/button";
import { TextField } from "../ui/field";
import { CodeField, ResendCode } from "./code";
import { EntryForm, type Fields } from "./entry-form";
import { EntryFrame } from "./entry-frame";
import { TextLink } from "./link";
import { checkNewPassword, NewPasswordField } from "./new-password-field";

/** The same with or without an account behind the address. */
const SENT = "Se este e-mail tiver conta, o código chega em alguns minutos.";

const requestCode = async (email: string) => orWait((await sendAccess("POST /senha/codigo", { email })).refusal);

type RecoverProps = {
  /** Where the sign-in is. */
  signIn: string;
  /** After the password changes, with what comes next. */
  onDone: (answer: SignInAnswer) => void;
  /** `nexa` only at its panel. In the app nobody knows yet who manages an arena: the server says it. */
  profile?: Extract<PasswordProfile, "pessoa" | "nexa">;
};

export function Recover({ signIn, onDone, profile = "pessoa" }: RecoverProps) {
  const [email, setEmail] = useState<string>();
  const [done, setDone] = useState<SignInAnswer>();

  if (done) {
    return (
      <EntryFrame title="Pronto.">
        <p className="ds-text-lede">Senha trocada. Os outros aparelhos saíram da conta.</p>
        <div>
          <Button onClick={() => onDone(done)}>Continuar</Button>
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
            <TextField
              autoComplete="email"
              error={errors.email}
              help={profile === "nexa" ? "Só para contas da Nexa. É gestor, professor ou aluno? Use o link da sua arena." : undefined}
              inputMode="email"
              label="E-mail"
              name="email"
              required
              type="email"
            />
          )}
        </EntryForm>
        {profile === "pessoa" && (
          <div className="grid gap-3 border-t-2 border-border pt-5 text-text-soft">
            <p>
              Entra só com telefone? Peça uma senha provisória na recepção da arena. Tem menos de 18? Peça ao seu responsável.
            </p>
            <p className="wrap-anywhere">
              Não abre mais este e-mail? Fale com a NxBaseline em{" "}
              <a className="font-bold text-brand underline" href={`mailto:${SUPPORT_CONTACT}`}>
                {SUPPORT_CONTACT}
              </a>
              . Conferimos quem você é e trocamos só o e-mail; a senha é sempre você quem cria.
            </p>
          </div>
        )}
      </EntryFrame>
    );
  }

  const read = (fields: Fields) => checkBody(newPasswordRequest, { ...fields, como: "codigo", email });
  return (
    <EntryFrame title="Crie a senha nova.">
      <p>{SENT}</p>
      <EntryForm
        actions={<ResendCode send={() => requestCode(email)} sent={SENT} />}
        check={(fields) => checkNewPassword(fields.senha, profile, read(fields).campos)}
        key="code"
        offline="Não salvou. Confira a internet e toque em Salvar de novo."
        send={async (fields) => {
          const { answer, refusal } = await sendAccess("POST /senha/nova", read(fields).pedido);
          if (answer) setDone(answer);
          return orWait(refusal);
        }}
        sending="Salvando"
        submit="Salvar"
      >
        {(errors) => (
          <>
            {/* For the password manager to know whose password this is. */}
            <input autoComplete="username" className="hidden" defaultValue={email} name="email" readOnly type="email" />
            <CodeField error={errors.codigo} />
            <NewPasswordField error={errors.senha} rule={PASSWORD_RULE[profile]} />
          </>
        )}
      </EntryForm>
      {/* Always here, whatever the API answered: it must not tell whether there is an account. */}
      <p>Não chegou? Confira se digitou o e-mail exato da conta.</p>
      <TextLink href={signIn}>Voltar para Entrar</TextLink>
    </EntryFrame>
  );
}
