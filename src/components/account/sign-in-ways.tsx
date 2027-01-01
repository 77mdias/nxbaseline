"use client";

import { useState } from "react";
import type { AccessAnswer, PasswordProfile } from "@/contracts/acesso";
import { Notice } from "../entry/notice";
import { Button } from "../ui/button";
import { StatusTag } from "../ui/tag";
import { useHydrated } from "../use-hydrated";
import { useOffline } from "../use-offline";
import { ChangeEmail } from "./change-email";

type SignInWaysProps = {
  me: AccessAnswer<"GET /eu">;
  /** `gestor` for who manages any arena, not only this one. */
  profile: PasswordProfile;
};

/** How the person signs in. The e-mail may change, and never go away; the phone only the arena changes. */
export function SignInWays({ me, profile }: SignInWaysProps) {
  const [email, setEmail] = useState(me.email);
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const ready = useHydrated();
  const offline = useOffline();

  return (
    <>
      <section className="grid justify-items-start gap-4 border-t-2 border-border pt-6">
        <h2 className="ds-text-h-card">E-mail</h2>
        <Notice>{saved && "E-mail salvo. Os outros aparelhos saíram da conta."}</Notice>
        {email ? (
          <p className="flex flex-wrap items-center gap-x-4 gap-y-2 wrap-anywhere">
            {email} <StatusTag status="paid">Confirmado</StatusTag>
          </p>
        ) : (
          <p>Com um e-mail, você recupera a senha sozinho e usa a mesma conta em outras arenas.</p>
        )}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Button
            disabled={!ready || offline}
            onClick={() => {
              setSaved(false);
              setOpen(true);
            }}
            variant="brand"
          >
            {email ? "Trocar e-mail" : "Acrescentar e-mail"}
          </Button>
          {email && <p className="text-base">Dá para trocar por outro, mas não ficar sem.</p>}
        </div>
        {offline && <p className="text-base">Para mudar o e-mail, espere a internet voltar.</p>}
      </section>

      {me.telefones.length > 0 && (
        <section className="grid gap-4 border-t-2 border-border pt-6">
          <h2 className="ds-text-h-card">Telefone</h2>
          {me.telefones.map(({ arena, telefone }) => (
            <div className="grid gap-1" key={arena.slug}>
              <p className="font-bold tabular-nums">{telefone}</p>
              <p>{`Vale só na ${arena.nome}. Este número não muda por aqui.`}</p>
            </div>
          ))}
        </section>
      )}

      {open && (
        <ChangeEmail
          current={email}
          onClose={() => setOpen(false)}
          onSaved={(address) => {
            setEmail(address);
            setSaved(true);
            setOpen(false);
          }}
          profile={profile}
        />
      )}
    </>
  );
}
