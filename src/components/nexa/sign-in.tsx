"use client";

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { internalPath, NOTICES } from "@/lib/entry";
import { EntryFrame } from "../entry/entry-frame";
import { TextButton } from "../entry/link";
import { Notice } from "../entry/notice";
import { Recover } from "../entry/recover";
import { SignInForm } from "../entry/sign-in-form";
import { AskSecondFactor, TurnOnSecondFactor } from "./second-factor";

type Step = "password" | "recover" | "turn-on" | "ask";
type NexaSignInProps = {
  notice?: keyof typeof NOTICES;
  /** Where the person was, as it came in the address: only checked when it is about to open. */
  back?: string;
};

const factorStep = (configured: boolean): Step => (configured ? "ask" : "turn-on");

/**
 * Every step happens in this address: what comes between the password and the panel is only good for ten minutes, and the
 * key of the second factor must not outlive the page.
 */
export function NexaSignIn({ notice, back }: NexaSignInProps) {
  const [step, setStep] = useState<Step>("password");
  const [message, setMessage] = useState<keyof typeof NOTICES | undefined>(notice);

  useEffect(() => {
    /** The browser may keep the page as it was left, with a key or codes in it. */
    const forget = () => flushSync(() => setStep("password"));
    addEventListener("pagehide", forget);
    return () => removeEventListener("pagehide", forget);
  }, []);

  /** Another step is another frame, and the button that had the focus is gone. */
  function go(next: Step, why?: keyof typeof NOTICES) {
    flushSync(() => {
      setStep(next);
      setMessage(why);
    });
    scrollTo(0, 0);
    document.querySelector("h1")?.focus({ preventScroll: true });
  }

  function openPanel() {
    const path = internalPath(back);
    location.assign(path?.startsWith("/nexa/") ? path : "/nexa/arenas");
  }

  const factor = { onLate: () => go("password", "tempo"), onDone: openPanel };
  if (step === "turn-on") return <TurnOnSecondFactor {...factor} onSignIn={() => go("password")} />;
  if (step === "ask") return <AskSecondFactor {...factor} />;
  if (step === "recover") {
    return (
      <Recover
        onDone={(answer) => go(answer.passo === "segundo_fator" ? factorStep(answer.configurado) : "password")}
        profile="nexa"
        signIn="/nexa/entrar"
      />
    );
  }

  return (
    <EntryFrame title="Painel da Nexa.">
      {message && <Notice icon={message === "saiu" ? "check" : "clock"}>{NOTICES[message]}</Notice>}
      <SignInForm
        forgot={<TextButton onClick={() => go("recover")}>Esqueci a senha</TextButton>}
        onSecondFactor={(configured) => go(factorStep(configured))}
        onSignedIn={openPanel}
      />
    </EntryFrame>
  );
}
