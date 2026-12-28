"use client";

import { useState } from "react";
import { flushSync } from "react-dom";
import { type AccessAnswer, inviteAnswer, managerInviteAnswer, PASSWORD_RULE, refusals } from "@/contracts/acesso";
import { checkBody } from "@/contracts/fields";
import { NOTICES, panelPath, ROLE_NAMES } from "@/lib/entry";
import { orWait, type Refusal, sendAccess } from "@/lib/send-access";
import { Button } from "../ui/button";
import { CheckField, RadioField, TextField } from "../ui/field";
import { Icon } from "../ui/icon";
import { useHydrated } from "../use-hydrated";
import { CodeField, ResendCode } from "./code";
import { EntryForm, type Fields } from "./entry-form";
import { EntryFrame } from "./entry-frame";
import { TextButton, TextLink } from "./link";
import { NewPasswordField } from "./new-password-field";
import { Notice } from "./notice";
import { OutOfBounds } from "./out-of-bounds";
import { Recover } from "./recover";
import { SignInForm } from "./sign-in-form";
import { SignOut } from "./sign-out";

export type InviteView = AccessAnswer<"GET /:arena/convites/:token">;

const PHONE_ONLY =
  "Sua conta é só por telefone? Crie um acesso novo aqui. Para usar uma conta só, confirme um e-mail em Minha conta, na outra arena, e volte a este convite.";

const WAYS = [
  { value: "email", label: "E-mail" },
  { value: "telefone", label: "Telefone" },
];

type StepProps = { invite: InviteView; token: string; onGone: () => void };

const Adult = ({ error }: { error?: string }) => (
  <CheckField error={error} label="Tenho 18 anos ou mais" name="maior_de_18" required />
);

/** In another tab, so that nothing typed is lost, and without the address of the invite, which has its token. */
const LegalLink = ({ href, children }: { href: string; children: string }) => (
  <a aria-label={`${children} (abre em outra aba)`} className="font-bold text-brand underline" href={href} rel="noopener noreferrer" target="_blank">
    {children}
  </a>
);

/** The person is in: the arena opens straight away and says so. */
const openArena = ({ vinculo }: AccessAnswer<"POST /:arena/convites/:token">) =>
  location.assign(`${panelPath(vinculo)}?aviso=entrou`);

/** A new account: how to sign in and the password, then the code of the e-mail and the terms. */
function NewAccount({ invite, token, onGone, onHaveAccount }: StepProps & { onHaveAccount: () => void }) {
  const { arena, papel, telefone } = invite;
  const names = { arena: arena.slug, token };
  const manager = papel === "gestor";
  const [byPhone, setByPhone] = useState(false);
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<"how" | "code">("how");
  const [passwordRefused, setPasswordRefused] = useState(false);
  const last = byPhone || step === "code";

  const read = (fields: Fields) => checkBody(manager ? managerInviteAnswer : inviteAnswer, fields);

  /** The first step only has the first two fields to be wrong. */
  function check(fields: Fields) {
    const wrong = Object.entries(read(fields).campos ?? {}).filter(([name]) => last || name === "email" || name === "senha");
    return wrong.length > 0 ? Object.fromEntries(wrong) : undefined;
  }

  const requestCode = async (address: string) => orWait((await sendAccess("POST /:arena/convites/:token/codigo", { email: address }, names)).refusal);

  async function send(fields: Fields): Promise<Refusal | "leaving" | undefined> {
    if (!last) {
      const typed = String(fields.email).trim();
      const refusal = await requestCode(typed);
      if (refusal?.codigo === "link_invalido") return void onGone();
      if (refusal) return refusal;
      setEmail(typed);
      setStep("code");
      return;
    }
    const { answer, refusal } = await sendAccess("POST /:arena/convites/:token", read(fields).pedido, names);
    if (answer) {
      openArena(answer);
      return "leaving";
    }
    if (refusal.codigo === "link_invalido") return void onGone();
    // The code is still good: the password comes back to this step, so that only it has to be typed again.
    flushSync(() => {
      if (refusal.campos?.senha) setPasswordRefused(true);
      if (refusal.campos?.email) setStep("how");
    });
    return orWait(refusal);
  }

  return (
    <EntryFrame title={step === "code" ? "Confira o seu e-mail." : "Crie a sua conta."}>
      {step === "code" && (
        <div>
          <p className="wrap-anywhere">
            Abra a mensagem que enviamos para <strong>{email}</strong> e siga o que ela diz. Se vier um código, digite aqui.
          </p>
          <TextButton onClick={() => setStep("how")}>Trocar o e-mail</TextButton>
        </div>
      )}
      <EntryForm
        actions={
          step === "code" ? (
            <ResendCode send={() => requestCode(email)} sent={`Enviamos outra mensagem para ${email}.`} />
          ) : (
            <TextButton onClick={onHaveAccount}>Já tenho conta</TextButton>
          )
        }
        check={check}
        offline={`Não salvou. Confira a internet e toque em ${last ? "Criar minha conta" : "Continuar"} de novo.`}
        send={send}
        submit={last ? "Criar minha conta" : "Continuar"}
      >
        {(errors) => (
          <>
            {/* What the other step asks stays in the form, only out of sight, so that nothing typed or ticked is lost. */}
            <div className={step === "code" ? "hidden" : "grid gap-5"}>
              {telefone ? (
                <RadioField
                  defaultValue="email"
                  label="Como você quer entrar?"
                  name="como"
                  onChange={(event) => setByPhone(event.target.value === "telefone")}
                  options={WAYS}
                />
              ) : (
                <input name="como" type="hidden" value="email" />
              )}
              {byPhone && (
                <div className="grid gap-2">
                  <p className="font-bold">Seu telefone</p>
                  <p className="ds-text-h-card tabular-nums">{telefone}</p>
                  <p>{`Vale só na ${arena.nome}. Se esquecer a senha, a recepção gera outra.`}</p>
                  <p>Não é o seu número? Peça para a recepção corrigir e mandar outro convite.</p>
                </div>
              )}
              <div className={byPhone ? "hidden" : undefined}>
                <TextField
                  autoComplete="email"
                  error={errors.email}
                  help="Serve em todas as suas arenas, e você recupera a senha sozinho."
                  inputMode="email"
                  label="Seu e-mail"
                  name="email"
                  required
                  type="email"
                />
              </div>
            </div>
            {step === "code" && <CodeField error={errors.codigo} />}
            <div className={step === "code" && !passwordRefused ? "hidden" : undefined}>
              <NewPasswordField error={errors.senha} label="Senha" rule={manager ? PASSWORD_RULE.gestor : PASSWORD_RULE.pessoa} />
            </div>
            <div className={last ? "grid gap-1" : "hidden"}>
              {manager && <Adult error={errors.maior_de_18} />}
              <CheckField
                error={errors.termos}
                label={
                  <>
                    Li e aceito os{" "}
                    <LegalLink href="/termos">Termos de Uso</LegalLink>
                    .
                  </>
                }
                name="termos"
                required
              />
              <p className="text-base">
                A <LegalLink href="/privacidade/sistema">Política de Privacidade</LegalLink> explica quais dados usamos e por quê.
              </p>
            </div>
          </>
        )}
      </EntryForm>
    </EntryFrame>
  );
}

type LinkAccountProps = StepProps & { account: string; here: string; onSessionEnded: () => void };

/** Whoever already has an account: a code sent now and a new password, so that nobody who knew the old one gets in. */
function LinkAccount({ invite, token, account, here, onGone, onSessionEnded }: LinkAccountProps) {
  const { arena, papel } = invite;
  const names = { arena: arena.slug, token };
  const manager = papel === "gestor";
  const ready = useHydrated();
  const [sentTo, setSentTo] = useState<string>();
  const [stranger, setStranger] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  /** With a session, the code goes to the e-mail of the account: nothing is typed here. */
  async function requestCode(): Promise<Refusal | undefined> {
    const { answer, refusal } = await sendAccess("POST /:arena/convites/:token/codigo", {}, names);
    if (answer) setSentTo(answer.enviado_para);
    else if (refusal.codigo === "link_invalido") onGone();
    // Without a session, the route misses the e-mail.
    else if (refusal.codigo === "sem_sessao" || refusal.codigo === "validacao") onSessionEnded();
    return orWait(refusal);
  }

  async function accept() {
    setBusy(true);
    setProblem(undefined);
    const refusal = await requestCode();
    setBusy(false);
    if (refusal) setProblem(refusal.mensagem || "Não deu para enviar. Confira a internet e toque em Aceitar de novo.");
  }

  if (stranger) {
    // Nothing is sent: an invite nobody uses expires by itself.
    return (
      <EntryFrame title="Tudo bem.">
        <p className="ds-text-lede">Nada foi ligado à sua conta.</p>
        <div>
          <TextLink href="/entrar">Ir para o início</TextLink>
        </div>
      </EntryFrame>
    );
  }

  if (!sentTo) {
    return (
      <EntryFrame title={`A ${arena.nome} quer ligar o cadastro dela à sua conta.`}>
        <div className="grid gap-3">
          <p className="wrap-anywhere">{`Você está na conta ${account}.`}</p>
          <SignOut to={here}>Usar outra conta</SignOut>
        </div>
        {problem && (
          <p className="flex gap-2 rounded-btn bg-late-pale px-4 py-3.5 font-bold text-late" role="alert">
            <Icon className="mt-0.5 size-5" name="alert" />
            {problem}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Button disabled={!ready} onClick={accept} sending={busy}>
            Aceitar
          </Button>
          <TextButton onClick={() => setStranger(true)}>Não conheço esta arena</TextButton>
        </div>
      </EntryFrame>
    );
  }

  const read = (fields: Fields) => checkBody(manager ? managerInviteAnswer : inviteAnswer, { ...fields, como: "conta" });
  return (
    <EntryFrame title="Confirme que é você.">
      <EntryForm
        actions={<ResendCode send={requestCode} sent={`Enviamos outro código para ${sentTo}.`} />}
        check={(fields) => read(fields).campos}
        offline="Não salvou. Confira a internet e toque em Confirmar e entrar de novo."
        send={async (fields) => {
          const { answer, refusal } = await sendAccess("POST /:arena/convites/:token", read(fields).pedido, names);
          if (answer) {
            openArena(answer);
            return "leaving";
          }
          if (refusal.codigo === "link_invalido") return void onGone();
          if (refusal.codigo === "sem_sessao") return void onSessionEnded();
          return orWait(refusal);
        }}
        submit="Confirmar e entrar"
      >
        {(errors) => (
          <>
            <CodeField error={errors.codigo} label={`Código enviado para ${sentTo}`} />
            <div className="grid gap-2">
              <NewPasswordField error={errors.senha} rule={manager ? PASSWORD_RULE.gestor : PASSWORD_RULE.pessoa} />
              <p className="text-base">A antiga para de valer em todos os seus acessos, e os outros aparelhos saem da conta.</p>
            </div>
            {manager && <Adult error={errors.maior_de_18} />}
          </>
        )}
      </EntryForm>
      <p className="border-t-2 border-border pt-5 text-text-soft">
        Não usa mais o e-mail? Troque o e-mail em Minha conta e abra o convite de novo.
      </p>
    </EntryFrame>
  );
}

/**
 * Every step happens in this address, which has the token: it never goes into another one, nor into the storage of the
 * browser. Signing in and out opens the same page again, and the server says whose account it is.
 */
export function Invite({ invite, token, account }: { invite: InviteView; token: string; account: string | null }) {
  const [step, setStep] = useState<"start" | "new" | "sign-in" | "recover" | "gone">("start");
  const [ended, setEnded] = useState(false);
  const ready = useHydrated();
  const here = `/${invite.arena.slug}/convite/${encodeURIComponent(token)}`;
  const reopen = () => location.assign(here);
  const onGone = () => setStep("gone");

  if (step === "gone") return <OutOfBounds reason={refusals.convite.mensagem} start={`/${invite.arena.slug}`} />;
  if (step === "recover") return <Recover onDone={reopen} signIn={here} />;
  if (step === "new") return <NewAccount invite={invite} onGone={onGone} onHaveAccount={() => setStep("sign-in")} token={token} />;

  if (step === "sign-in") {
    return (
      <EntryFrame title="Entre na sua arena.">
        {ended && <Notice icon="clock">{NOTICES.sessao}</Notice>}
        {/* Never with the arena: an account without any access there would be refused before it could accept. */}
        <SignInForm forgot={<TextButton onClick={() => setStep("recover")}>Esqueci a senha</TextButton>} help={PHONE_ONLY} onSignedIn={reopen} />
        <TextButton onClick={() => setStep("new")}>Criar um acesso novo</TextButton>
      </EntryFrame>
    );
  }

  if (account !== null) {
    return (
      <LinkAccount
        account={account}
        here={here}
        invite={invite}
        onGone={onGone}
        onSessionEnded={() => {
          setEnded(true);
          setStep("sign-in");
        }}
        token={token}
      />
    );
  }

  return (
    <EntryFrame title={`A ${invite.arena.nome} abriu um acesso para você.`}>
      <p className="ds-text-lede">{`Você entra como ${ROLE_NAMES[invite.papel]}.`}</p>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button disabled={!ready} onClick={() => setStep("new")}>Criar minha conta</Button>
        <Button className="min-h-12.5!" disabled={!ready} onClick={() => setStep("sign-in")} variant="outline">
          Já tenho conta
        </Button>
      </div>
    </EntryFrame>
  );
}
