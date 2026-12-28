"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { type EMAIL_CHANGE_REASONS, lostEmailChange } from "@/contracts/acesso";
import { checkBody } from "@/contracts/fields";
import { orWait, sendAccess } from "@/lib/send-access";
import { CodeField } from "../entry/code";
import { EntryForm, type Fields } from "../entry/entry-form";
import { Notice } from "../entry/notice";
import { useConfirm } from "../ui/confirm";
import { CheckField, RadioField, TextField } from "../ui/field";
import { SESSION_ENDED } from "./arena-fields";

const REASONS: { value: (typeof EMAIL_CHANGE_REASONS)[number]; label: string }[] = [
  { value: "perdeu_acesso", label: "Perdeu o acesso ao e-mail" },
  { value: "troca_nao_reconhecida", label: "Não reconhece uma troca" },
];

/** What the API only finds out after a right code, which is then spent all the same: no account, or an e-mail already used. */
const SPENDS_CODE: ReadonlySet<string> = new Set(["nao_encontrado", "conflito"]);

/** The box is a promise of who is here to themselves: the contract takes it out, and the API never hears of it. */
function check(fields: Fields) {
  const { campos } = checkBody(lostEmailChange, fields);
  return fields.conferi ? campos : { ...campos, conferi: "Confira quem é a pessoa antes de trocar." };
}

/** Says nothing about the account, not even its name, and never sets a password. */
export function ChangeEmail() {
  const [changes, setChanges] = useState(0);
  const [question, ask] = useConfirm();
  const heading = useRef<HTMLHeadingElement>(null);
  const code = useRef<HTMLInputElement>(null);

  async function send(fields: Fields) {
    const { refusal } = await sendAccess("POST /nexa/contas/trocar-email", checkBody(lostEmailChange, fields).pedido);
    if (refusal) {
      const spent = SPENDS_CODE.has(refusal.codigo);
      if ((spent || refusal.campos?.codigo) && code.current) code.current.value = "";
      if (spent) return { ...refusal, campos: { codigo: "Este código já foi usado. Digite o próximo." } };
      if (refusal.codigo !== "muitas_tentativas") return refusal;
      return { ...refusal, mensagem: `${orWait(refusal).mensagem} A entrada desta conta no painel também fica fechada nesse tempo.` };
    }
    // Another form, empty: neither address stays on the screen.
    flushSync(() => setChanges(changes + 1));
    scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }

  return (
    <div className="grid max-w-[560px] gap-7">
      <h1 className="ds-text-h-section" ref={heading} tabIndex={-1}>
        Trocar e-mail perdido
      </h1>
      <Notice>
        {changes > 0 && "E-mail trocado. A senha antiga não vale mais. Peça para a pessoa tocar em Esqueci a senha, com o e-mail novo."}
      </Notice>
      <p className="ds-text-lede">Troque só depois de conferir quem é a pessoa.</p>
      <EntryForm
        check={check}
        confirm={() =>
          ask({
            title: "Trocar o e-mail desta conta?",
            body: <p>A senha atual para de valer, e a pessoa sai de todos os aparelhos. Avisamos o e-mail antigo.</p>,
            yes: "Trocar e-mail",
          })
        }
        key={changes}
        offline="Não salvou. Confira a internet e toque em Trocar e-mail de novo."
        send={send}
        sending="Trocando"
        signIn={SESSION_ENDED}
        submit="Trocar e-mail"
        waiting="Para trocar, espere a internet voltar."
      >
        {(errors) => (
          <>
            <TextField
              autoCapitalize="none"
              autoComplete="off"
              error={errors.email_atual}
              inputMode="email"
              label="E-mail atual da conta"
              name="email_atual"
              required
              type="email"
            />
            <TextField
              autoCapitalize="none"
              autoComplete="off"
              error={errors.email_novo}
              inputMode="email"
              label="E-mail novo"
              name="email_novo"
              required
              type="email"
            />
            <RadioField error={errors.motivo} label="Motivo" name="motivo" options={REASONS} required />
            <CheckField error={errors.conferi} label="Conferi a identidade desta pessoa." name="conferi" required />
            <CodeField
              error={errors.codigo}
              help="Se você acabou de usar um código, espere o próximo."
              label="Código do seu aplicativo de autenticação"
              ref={code}
            />
          </>
        )}
      </EntryForm>
      {question}
    </div>
  );
}
