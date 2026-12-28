"use client";

import { useState } from "react";
import { sendAccess } from "@/lib/send-access";
import { useOffline } from "../use-offline";
import { Button } from "../ui/button";

/** Leaves the account in this device and opens `to`. */
export function SignOut({ to, children = "Sair" }: { to: string; children?: string }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const offline = useOffline();

  async function signOut() {
    setBusy(true);
    setProblem(undefined);
    const { refusal } = await sendAccess("POST /sair");
    if (!refusal) return location.assign(to);
    setBusy(false);
    setProblem(refusal.mensagem || `Não deu para sair. Confira a internet e toque em ${children} de novo.`);
  }

  return (
    <div>
      <Button disabled={offline} onClick={signOut} sending={busy} sendingLabel="Saindo" variant="outline">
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
