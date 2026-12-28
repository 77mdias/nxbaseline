"use client";

import { useState } from "react";
import { newPasswordRequest, PASSWORD_RULE } from "@/contracts/acesso";
import { checkBody } from "@/contracts/fields";
import { signInAgainPath, startPath } from "@/lib/entry";
import { sendAccess } from "@/lib/send-access";
import { ButtonLink } from "../ui/button";
import { EntryForm } from "./entry-form";
import { EntryFrame } from "./entry-frame";
import { NewPasswordField } from "./new-password-field";
import { SignOut } from "./sign-out";

/** "12 de março", as in the arena, whatever the clock of the device says. */
const day = (moment: string) =>
  new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", timeZone: "America/Sao_Paulo" }).format(new Date(moment));

/** The only screen a temporary password opens. */
export function CreatePassword({ arena }: { arena: string }) {
  const [done, setDone] = useState<{ next: string; generatedAt: string | null }>();

  if (done) {
    return (
      <EntryFrame title="Senha criada.">
        {done.generatedAt && (
          <p className="ds-text-lede">{`A arena gerou uma senha provisória para você em ${day(done.generatedAt)}.`}</p>
        )}
        <div>
          <ButtonLink href={done.next}>Continuar</ButtonLink>
        </div>
      </EntryFrame>
    );
  }

  return (
    <EntryFrame title="Crie a sua senha.">
      <EntryForm
        check={(fields) => checkBody(newPasswordRequest, { ...fields, como: "provisoria" }).campos}
        offline="Não salvou. Confira a internet e toque em Salvar de novo."
        send={async (fields) => {
          const { answer, refusal } = await sendAccess("POST /senha/nova", { ...fields, como: "provisoria" });
          if (refusal?.codigo === "sem_sessao") {
            location.assign(signInAgainPath(arena, `/${arena}/criar-senha`));
            return "leaving";
          }
          if (answer?.passo === "pronto") {
            setDone({ next: startPath(answer.vinculos, arena), generatedAt: answer.provisoria_gerada_em });
          }
          return refusal;
        }}
        sending="Salvando"
        submit="Salvar"
      >
        {(errors) => <NewPasswordField error={errors.senha} rule={PASSWORD_RULE.pessoa} />}
      </EntryForm>
      <SignOut to={`/${arena}?aviso=saiu`} />
    </EntryFrame>
  );
}
