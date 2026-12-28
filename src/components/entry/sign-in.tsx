"use client";

import type { Link } from "@/contracts/acesso";
import { internalPath, NOTICES, startPath } from "@/lib/entry";
import { EntryFrame } from "./entry-frame";
import { TextLink } from "./link";
import { Notice } from "./notice";
import { SignInForm } from "./sign-in-form";

type SignInProps = {
  arena?: Link["arena"];
  notice?: keyof typeof NOTICES;
  /** Where the person was, as it came in the address: only checked when it is about to open. */
  back?: string;
};

export function SignIn({ arena, notice, back }: SignInProps) {
  const base = arena ? `/${arena.slug}` : "/entrar";
  return (
    <EntryFrame title={arena ? `Entre na ${arena.nome}.` : "Entre na sua arena."}>
      {notice && <Notice icon={notice === "sessao" ? "clock" : "check"}>{NOTICES[notice]}</Notice>}
      <SignInForm
        arena={arena?.slug}
        forgot={<TextLink href={`${base}/recuperar`}>Esqueci a senha</TextLink>}
        help={arena ? undefined : "Entra com telefone? Use o link da sua arena."}
        onSignedIn={(links) => location.assign((links.length > 0 && internalPath(back)) || startPath(links, arena?.slug))}
        onTemporaryPassword={arena && (() => location.assign(`${base}/criar-senha`))}
      />
    </EntryFrame>
  );
}
