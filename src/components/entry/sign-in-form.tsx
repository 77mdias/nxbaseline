"use client";

import type { ReactNode } from "react";
import { type Link, refusals, signIn } from "@/contracts/acesso";
import { checkBody } from "@/contracts/fields";
import { sendAccess } from "@/lib/send-access";
import { TextField } from "../ui/field";
import { PasswordField } from "../ui/password-field";
import { EntryForm, type Fields } from "./entry-form";

type SignInFormProps = {
  /** The arena of the address. Without it, only an e-mail gets in, and the request goes without arena. */
  arena?: string;
  help?: string;
  /** "Esqueci a senha". */
  forgot: ReactNode;
  onSignedIn: (links: Link[]) => void;
  onTemporaryPassword?: () => void;
  /** Only at the panel of Nexa, with whether the account already has one. */
  onSecondFactor?: (configured: boolean) => void;
};

export function SignInForm({ arena, help, forgot, onSignedIn, onTemporaryPassword, onSecondFactor }: SignInFormProps) {
  async function send(fields: Fields) {
    const { answer, refusal } = await sendAccess("POST /entrar", arena ? { ...fields, arena } : fields);
    if (refusal) return refusal;
    if (answer.passo === "pronto") onSignedIn(answer.vinculos);
    else if (answer.passo === "trocar_senha" && onTemporaryPassword) onTemporaryPassword();
    else if (answer.passo === "segundo_fator" && onSecondFactor) onSecondFactor(answer.configurado);
    // A Nexa account signs in at its own address: here it gets the answer of a wrong password, like any other.
    else return arena ? refusals.credencial_na_arena : refusals.credencial;
    return "leaving" as const;
  }

  return (
    <EntryForm
      actions={forgot}
      check={(fields) => checkBody(signIn, fields).campos}
      offline="Não deu para entrar. Confira a internet e toque em Entrar de novo."
      send={send}
      sending="Entrando"
      submit="Entrar"
    >
      {(errors) => (
        <>
          <TextField
            autoCapitalize="none"
            autoComplete="username"
            error={errors.login}
            help={help}
            inputMode={arena ? undefined : "email"}
            label={arena ? "E-mail ou telefone" : "E-mail"}
            name="login"
            required
            spellCheck={false}
          />
          <PasswordField autoComplete="current-password" error={errors.senha} label="Senha" name="senha" required />
        </>
      )}
    </EntryForm>
  );
}
