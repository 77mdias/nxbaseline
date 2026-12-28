"use client";

import { useState } from "react";
import { emailChange, emailCodeRequest, PASSWORD_RULE, type PasswordProfile } from "@/contracts/acesso";
import { checkBody } from "@/contracts/fields";
import { orWait, type Refusal, sendAccess } from "@/lib/send-access";
import { CodeField, ResendCode } from "../entry/code";
import { EntryForm, type Fields } from "../entry/entry-form";
import { TextButton } from "../entry/link";
import { checkNewPassword, NewPasswordField } from "../entry/new-password-field";
import { Dialog } from "../ui/dialog";
import { TextField } from "../ui/field";
import { PasswordField } from "../ui/password-field";

/** For the password manager to know whose password it is. */
const Username = ({ email }: { email: string }) => <input autoComplete="username" className="hidden" defaultValue={email} readOnly type="email" />;

/** When the session has ended, the page is the one that answers: the entrance, with the way back here. */
const ended = (refusal: Refusal | undefined) => {
  if (refusal?.codigo === "sem_sessao") location.reload();
  return refusal?.codigo === "sem_sessao" ? ("leaving" as const) : orWait(refusal);
};

type ChangeEmailProps = {
  /** Null when the person signs in only by phone. */
  current: string | null;
  profile: PasswordProfile;
  onSaved: (email: string) => void;
  onClose: () => void;
};

/** Two steps, and nothing changes before the end of the second. */
export function ChangeEmail({ current, profile, onSaved, onClose }: ChangeEmailProps) {
  // The current password only stays here, in the memory of the screen, to ask for another code.
  const [asked, setAsked] = useState<{ senha_atual: string; email: string }>();
  const [step, setStep] = useState<"who" | "code">("who");

  if (step === "who" || !asked) {
    return (
      <Dialog onClose={onClose} place="side" title={current ? "Trocar e-mail" : "Acrescentar e-mail"}>
        <EntryForm
          actions={<TextButton onClick={onClose}>Cancelar</TextButton>}
          check={(fields) => checkBody(emailCodeRequest, fields).campos}
          key="who"
          offline="Não deu para continuar. Confira a internet e toque em Continuar de novo."
          send={async (fields) => {
            const pedido = checkBody(emailCodeRequest, fields).pedido;
            const { refusal } = await sendAccess("POST /eu/email/codigo", pedido);
            if (refusal) return ended(refusal);
            setAsked(pedido);
            setStep("code");
          }}
          submit="Continuar"
          waiting="Para continuar, espere a internet voltar."
        >
          {(errors) => (
            <>
              {current && <Username email={current} />}
              <PasswordField autoComplete="current-password" error={errors.senha_atual} label="Senha atual" name="senha_atual" required />
              <TextField
                autoCapitalize="none"
                autoComplete="email"
                defaultValue={asked?.email}
                error={errors.email}
                inputMode="email"
                label="E-mail novo"
                name="email"
                required
                spellCheck={false}
                type="email"
              />
            </>
          )}
        </EntryForm>
      </Dialog>
    );
  }

  const read = (fields: Fields) => checkBody(emailChange, { ...fields, email: asked.email });
  return (
    <Dialog onClose={onClose} place="side" title="Confira o seu e-mail.">
      <div>
        <p className="wrap-anywhere">
          Abra a mensagem que enviamos para <strong>{asked.email}</strong> e siga o que ela diz. Se vier um código, digite aqui.
        </p>
        <TextButton onClick={() => setStep("who")}>Corrigir o e-mail</TextButton>
      </div>
      <EntryForm
        actions={
          <ResendCode
            send={async () => {
              const refusal = ended((await sendAccess("POST /eu/email/codigo", asked)).refusal);
              return refusal === "leaving" ? undefined : refusal;
            }}
            sent={`Enviamos outra mensagem para ${asked.email}.`}
          />
        }
        check={(fields) => checkNewPassword(fields.senha, profile, read(fields).campos)}
        key="code"
        offline="Não salvou. Confira a internet e toque em Salvar de novo."
        send={async (fields) => {
          const { refusal } = await sendAccess("PUT /eu/email", read(fields).pedido);
          return refusal ? ended(refusal) : void onSaved(asked.email);
        }}
        sending="Salvando"
        submit="Salvar"
        waiting="Para salvar, espere a internet voltar."
      >
        {(errors) => (
          <>
            <Username email={asked.email} />
            <CodeField error={errors.codigo} />
            <div className="grid gap-2">
              <NewPasswordField error={errors.senha} rule={PASSWORD_RULE[profile]} />
              <p className="text-base">A antiga para de valer, e os outros aparelhos saem da conta.</p>
            </div>
          </>
        )}
      </EntryForm>
    </Dialog>
  );
}
