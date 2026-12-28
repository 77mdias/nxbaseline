"use client";

import { useState } from "react";
import { forgetAccess } from "@/lib/entry";
import { sendAccess } from "@/lib/send-access";
import { useHydrated } from "../use-hydrated";
import { useOffline } from "../use-offline";
import { Button } from "../ui/button";

/** The only way out of an account: every screen that ends the session uses it. Opens `to`. */
export function useSignOut(to: string, label = "Sair") {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  // Before the script runs, a click would be lost, and the person would leave with the account open.
  const ready = useHydrated();
  const offline = useOffline();

  async function signOut() {
    setBusy(true);
    setProblem(undefined);
    const { refusal } = await sendAccess("POST /sair");
    if (!refusal) {
      forgetAccess();
      return location.assign(to);
    }
    setBusy(false);
    setProblem(refusal.mensagem || `Não deu para sair. Confira a internet e toque em ${label} de novo.`);
  }

  return { signOut, busy, problem, offline, off: offline || !ready };
}

export function SignOut({ to, children = "Sair" }: { to: string; children?: string }) {
  const { signOut, busy, problem, offline, off } = useSignOut(to, children);
  return (
    <div>
      <Button disabled={off} onClick={signOut} sending={busy} sendingLabel="Saindo" variant="outline">
        {children}
      </Button>
      {offline && <p className="mt-2 text-base">Para sair, espere a internet voltar.</p>}
      {problem && (
        <p className="mt-2 font-bold text-late" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
