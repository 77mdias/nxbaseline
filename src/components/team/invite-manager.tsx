"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { type Link, newManager } from "@/contracts/acesso";
import { checkBody } from "@/contracts/fields";
import { orWait, sendAccess } from "@/lib/send-access";
import { EntryForm, type Fields } from "../entry/entry-form";
import { TextButton } from "../entry/link";
import { Dialog } from "../ui/dialog";
import { CheckField, TextField } from "../ui/field";
import { PasswordField } from "../ui/password-field";

type Invited = { nome: string; email: string };

const read = (fields: Fields) => checkBody(newManager, { ...fields, acao: "convidar" });

/** The first step. The box and the password come in the second: here they are as if already right. */
const readWho = (fields: Fields) => read({ ...fields, maior_de_18: true, senha: "-" });

const WAITING = "Para convidar, espere a internet voltar.";

type InviteManagerProps = {
  arena: Link["arena"];
  /** The e-mail of who invites, for the password manager to know whose password this is. */
  me: string;
  onInvited: (email: string) => void;
  /** The API no longer takes this person for a manager. */
  onRefused: () => void;
  onClose: () => void;
};

/** Who, and then the question with the password. Nothing goes out before the second one. */
export function InviteManager({ arena, me, onInvited, onRefused, onClose }: InviteManagerProps) {
  const [asked, setAsked] = useState<Invited & { answer: (sent: boolean) => void }>();

  function close(sent: boolean) {
    // Out of the page before the panel under it: with both going at once, the browser could not give the focus back.
    flushSync(() => setAsked(undefined));
    asked?.answer(sent);
  }

  return (
    <Dialog onClose={onClose} place="side" title="Convidar gestor">
      <EntryForm
        actions={<TextButton onClick={onClose}>Cancelar</TextButton>}
        check={(fields) => readWho(fields).campos}
        confirm={(fields) =>
          new Promise((answer) => {
            const { nome, email } = readWho(fields).pedido as Invited;
            setAsked({ nome, email, answer });
          })
        }
        offline=""
        send={async () => void onClose()}
        submit="Continuar"
        waiting={WAITING}
      >
        {(errors) => (
          <>
            <TextField autoComplete="off" error={errors.nome} label="Nome" name="nome" required spellCheck={false} />
            <TextField
              autoCapitalize="none"
              autoComplete="off"
              error={errors.email}
              help="Gestor precisa de um e-mail confirmado."
              inputMode="email"
              label="E-mail"
              name="email"
              required
              spellCheck={false}
              type="email"
            />
          </>
        )}
      </EntryForm>
      {asked && (
        <Confirm
          arena={arena}
          invited={asked}
          me={me}
          onClose={() => close(false)}
          onInvited={() => {
            onInvited(asked.email);
            close(true);
          }}
          onRefused={onRefused}
        />
      )}
    </Dialog>
  );
}

type ConfirmProps = Pick<InviteManagerProps, "arena" | "me" | "onRefused" | "onClose"> & { invited: Invited; onInvited: () => void };

function Confirm({ arena, me, invited: { nome, email }, onInvited, onRefused, onClose }: ConfirmProps) {
  const password = useRef<HTMLInputElement>(null);
  const body = (fields: Fields) => read({ ...fields, nome, email });

  return (
    <Dialog onClose={onClose} title={`Convidar ${nome} para gestor?`}>
      <div className="grid gap-2 wrap-anywhere">
        <p>{`${nome} passa a ver e mudar tudo da ${arena.nome}: contatos, matrículas, mensalidades, caixa, repasses e os dados dos alunos, inclusive menores.`}</p>
        <p>{`Vamos avisar ${nome} e os outros gestores por e-mail.`}</p>
      </div>
      <EntryForm
        actions={<TextButton onClick={onClose}>Cancelar</TextButton>}
        check={(fields) => body(fields).campos}
        offline="Não deu para convidar. Confira a internet e toque em Convidar de novo."
        send={async (fields) => {
          const { refusal } = await sendAccess("POST /:arena/gestor/equipe", body(fields).pedido, { arena: arena.slug });
          // Whatever came back, the password does not stay on the screen.
          if (password.current) password.current.value = "";
          if (!refusal) return void onInvited();
          if (refusal.codigo !== "sem_sessao" && refusal.codigo !== "sem_permissao") return orWait(refusal);
          onRefused();
          return "leaving";
        }}
        sending="Convidando"
        submit="Convidar"
        waiting={WAITING}
      >
        {(errors) => (
          <>
            <CheckField error={errors.maior_de_18} label={`${nome} tem 18 anos ou mais`} name="maior_de_18" required />
            <input autoComplete="username" className="hidden" defaultValue={me} readOnly type="email" />
            <PasswordField autoComplete="current-password" error={errors.senha} label="Sua senha" name="senha" ref={password} required />
          </>
        )}
      </EntryForm>
    </Dialog>
  );
}
