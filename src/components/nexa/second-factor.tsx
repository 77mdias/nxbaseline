"use client";

import { useEffect, useState } from "react";
import { secondFactor } from "@/contracts/acesso";
import { checkBody } from "@/contracts/fields";
import { orWait, type Refusal, sendAccess } from "@/lib/send-access";
import { CodeField } from "../entry/code";
import { EntryForm, type Fields } from "../entry/entry-form";
import { EntryFrame } from "../entry/entry-frame";
import { TextButton, TextLink } from "../entry/link";
import { CheckField, TextField } from "../ui/field";
import { PasswordField } from "../ui/password-field";
import { CopyButton } from "./copy-button";
import { QrCode } from "./qr-code";

type Action = "ligar" | "confirmar" | "usar_reserva";
type StepProps = {
  /** The password is good for ten minutes. */
  onLate: () => void;
  onDone: () => void;
};

const check = (acao: Action) => (fields: Fields) => checkBody(secondFactor, { ...fields, acao }).campos;

const send = (acao: Action, fields: Fields) => sendAccess("POST /2fa", checkBody(secondFactor, { ...fields, acao }).pedido);

const late = (refusal?: Refusal) => refusal?.codigo === "sem_sessao";

const StartOver = () => (
  <div>
    <TextLink href="/nexa/entrar">Voltar para Entrar</TextLink>
  </div>
);

type Stage = { at: "password" } | { at: "scan"; uri: string; codes: string[] } | { at: "codes"; codes: string[] };

/**
 * The first time. The key and the codes only live in this component: another stage, another page or a reload ends them,
 * and before the confirmation the person starts over, with another key.
 */
export function TurnOnSecondFactor({ onLate, onDone }: StepProps) {
  const [stage, setStage] = useState<Stage>({ at: "password" });
  const [kept, setKept] = useState(false);
  const atRisk = stage.at === "codes" && !kept;

  useEffect(() => {
    if (!atRisk) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [atRisk]);

  if (stage.at === "password") {
    return (
      <EntryFrame title="Ligue o segundo fator.">
        <p className="ds-text-lede">Você vai precisar dele toda vez que entrar.</p>
        <EntryForm
          check={check("ligar")}
          key="password"
          offline="Não deu para continuar. Confira a internet e toque em Continuar de novo."
          send={async (fields) => {
            const { answer, refusal } = await send("ligar", fields);
            if (late(refusal)) return void onLate();
            if (answer?.passo === "escanear") setStage({ at: "scan", uri: answer.uri, codes: answer.codigos_reserva });
            return refusal;
          }}
          submit="Continuar"
        >
          {(errors) => <PasswordField autoComplete="current-password" error={errors.senha} label="Senha" name="senha" required />}
        </EntryForm>
        <StartOver />
      </EntryFrame>
    );
  }

  if (stage.at === "scan") {
    const { uri, codes } = stage;
    const key = new URL(uri).searchParams.get("secret") ?? "";
    return (
      <EntryFrame title="Leia o código com o seu aplicativo de autenticação.">
        <QrCode label="Código QR para ligar o aplicativo de autenticação. Para digitar, abra Digitar a chave." text={uri} />
        <details>
          <summary className="flex min-h-11 w-fit cursor-pointer items-center font-bold text-brand underline">Digitar a chave</summary>
          <div className="grid gap-3 pt-2">
            <code className="font-mono text-h-card wrap-anywhere">{key.match(/.{1,4}/g)?.join(" ")}</code>
            <CopyButton text={key}>Copiar</CopyButton>
          </div>
        </details>
        <h2 className="ds-text-h-card border-t-2 border-border pt-5">Digite os 6 números do aplicativo.</h2>
        <EntryForm
          check={check("confirmar")}
          key="code"
          offline="Não deu para confirmar. Confira a internet e toque em Confirmar de novo."
          send={async (fields) => {
            const { answer, refusal } = await send("confirmar", fields);
            if (late(refusal)) return void onLate();
            if (answer) setStage({ at: "codes", codes });
            return orWait(refusal);
          }}
          sending="Confirmando"
          submit="Confirmar"
        >
          {(errors) => <CodeField error={errors.codigo} help="" />}
        </EntryForm>
        <StartOver />
      </EntryFrame>
    );
  }

  return (
    <EntryFrame title="Guarde os códigos de reserva.">
      <p className="ds-text-lede">Cada um entra uma vez, se você perder o celular. Mostramos só agora.</p>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-2 border-y-2 border-border py-4 font-mono text-body">
        {stage.codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <CopyButton text={stage.codes.join("\n")}>Copiar todos</CopyButton>
      <EntryForm
        check={({ guardei }) => (guardei ? undefined : { guardei: "Guarde os códigos antes de entrar. Eles não aparecem de novo." })}
        key="codes"
        offline=""
        send={async () => {
          onDone();
          return "leaving";
        }}
        sending="Entrando"
        submit="Entrar no painel"
        waiting="Para entrar, espere a internet voltar."
      >
        {(errors) => (
          <CheckField error={errors.guardei} label="Guardei os códigos" name="guardei" onChange={(event) => setKept(event.target.checked)} required />
        )}
      </EntryForm>
    </EntryFrame>
  );
}

/** Every other time. */
export function AskSecondFactor({ onLate, onDone }: StepProps) {
  const [reserve, setReserve] = useState(false);
  const acao = reserve ? "usar_reserva" : "confirmar";
  return (
    <EntryFrame title={reserve ? "Use um código de reserva." : "Digite os 6 números do aplicativo."}>
      <EntryForm
        actions={<TextButton onClick={() => setReserve(!reserve)}>{reserve ? "Usar o aplicativo" : "Usar um código de reserva"}</TextButton>}
        check={check(acao)}
        key={acao}
        offline="Não deu para entrar. Confira a internet e toque em Entrar de novo."
        send={async (fields) => {
          const { refusal } = await send(acao, fields);
          if (late(refusal)) return void onLate();
          if (refusal) return orWait(refusal);
          onDone();
          return "leaving";
        }}
        sending="Entrando"
        submit="Entrar"
      >
        {(errors) =>
          reserve ? (
            <TextField
              autoCapitalize="none"
              autoComplete="off"
              error={errors.codigo_reserva}
              help="Escreva como está, com maiúsculas e minúsculas."
              label="Código de reserva"
              name="codigo_reserva"
              required
              spellCheck={false}
            />
          ) : (
            <CodeField error={errors.codigo} help="" />
          )
        }
      </EntryForm>
      {reserve && (
        <p className="border-t-2 border-border pt-5 text-text-soft">
          Perdeu o celular e os códigos? Fale com quem cuida do sistema. Por aqui não dá para desligar.
        </p>
      )}
      <StartOver />
    </EntryFrame>
  );
}
