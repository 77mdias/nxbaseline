"use client";

import { type Ref, useEffect, useState } from "react";
import { CODE_MINUTES, CODE_RESEND_SECONDS } from "@/contracts/acesso";
import type { Refusal } from "@/lib/send-access";
import { TextField } from "../ui/field";
import { TextButton } from "./link";

type CodeFieldProps = { label?: string; help?: string; error?: string; ref?: Ref<HTMLInputElement> };

/** One field for the six numbers. No limit of characters: whoever pastes "123 456" would lose the last one. */
export const CodeField = ({ label = "Código de 6 números", help = `Vale por ${CODE_MINUTES} minutos.`, ...field }: CodeFieldProps) => (
  <TextField {...field} autoComplete="one-time-code" help={help} inputMode="numeric" label={label} name="codigo" required />
);

const wait = () => Date.now() + CODE_RESEND_SECONDS * 1000;

/** Mount it when a code has just been sent: it opens after the wait, and starts over at each new code. */
export function ResendCode({ send, sent }: { send: () => Promise<Refusal | undefined>; sent: string }) {
  const [opensAt, setOpensAt] = useState(wait);
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ wrong: boolean; text: string }>();
  const left = Math.max(0, Math.ceil((opensAt - now) / 1000));

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  async function resend() {
    if (left > 0 || busy) return;
    setBusy(true);
    setResult(undefined);
    const refusal = await send();
    setBusy(false);
    if (!refusal) {
      setOpensAt(wait());
      setNow(Date.now());
    }
    const offline = "Não deu para enviar. Confira a internet e toque em Enviar outro código de novo.";
    setResult({ wrong: Boolean(refusal), text: refusal ? refusal.mensagem || offline : sent });
  }

  return (
    <div>
      {/* Not natively disabled, which would drop the focus of whoever has just used it. */}
      <TextButton aria-disabled={left > 0 || busy} onClick={resend}>
        Enviar outro código{left > 0 && ` em ${left} s`}
      </TextButton>
      <p className={result?.wrong ? "font-bold text-late" : undefined} role={result?.wrong ? "alert" : "status"}>
        {result?.text}
      </p>
    </div>
  );
}
