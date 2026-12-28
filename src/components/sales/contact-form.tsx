"use client";

import { type ChangeEvent, type SubmitEvent, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { checkDemoRequest, type DemoRequestBody, MAX_LENGTH, UFS } from "@/contracts/demonstracao";
import { Button } from "../ui/button";
import { RadioField, SelectField, TextField } from "../ui/field";
import { EMAIL, PRIVACY_PAGE } from "./links";
import { UnderConstruction } from "./notes";
import { sendRequest } from "./send-request";
import { useHydrated } from "../use-hydrated";

const PROBLEMS = {
  offline: "Sem internet. O que você escreveu continua aqui. Toque de novo quando a conexão voltar.",
  failed: "Não deu para enviar. O que você escreveu continua aqui. Tente de novo em alguns minutos.",
  busy: "Muitas tentativas. Espere um minuto e tente de novo.",
};

const COURTS = [
  { value: "1_2", label: "1 a 2" },
  { value: "3_5", label: "3 a 5" },
  { value: "6_mais", label: "6 ou mais" },
];

const CONTACT_TYPES = [
  { value: "whatsapp", label: "WhatsApp" },
  { value: "email", label: "E-mail" },
];

type Errors = Record<string, string | undefined>;

/** The fields keep their own values, so no error or answer can erase what was typed. */
function read(form: HTMLFormElement): DemoRequestBody {
  const utm_source = new URLSearchParams(location.search).get("utm_source") ?? undefined;
  return { ...Object.fromEntries(new FormData(form)), utm_source } as DemoRequestBody;
}

export function ContactForm() {
  // Off until the script runs. A native submit would reach nothing, and `post` keeps the contact out of the address.
  const ready = useHydrated();
  const [state, setState] = useState<"open" | "sending" | "sent">("open");
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<keyof typeof PROBLEMS>();
  const [byEmail, setByEmail] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const done = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // The browser may have brought back what was filled in before a reload.
    if (form.current) setByEmail(read(form.current).contato_tipo === "email");

    /** Every "Quero conhecer" of the page also puts the focus where the person continues. */
    function goToForm(event: MouseEvent) {
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (!(event.target as Element).closest('a[href="#contato"]')) return;
      event.preventDefault();
      document.getElementById("contato")?.scrollIntoView();
      const first = form.current?.elements.namedItem("nome") as HTMLInputElement | undefined;
      (first ?? done.current)?.focus({ preventScroll: true });
    }
    document.addEventListener("click", goToForm);
    return () => document.removeEventListener("click", goToForm);
  }, []);

  function showErrors(campos: Errors) {
    const wrong = Array.from(form.current?.elements ?? []).find((field) => (field.getAttribute("name") ?? "") in campos);
    // Focus after the message is in the page, so that a screen reader reads both.
    flushSync(() => {
      setState("open");
      setErrors(campos);
      if (!wrong) setProblem("failed");
    });
    ((wrong as HTMLElement | undefined) ?? button.current)?.focus();
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = read(event.currentTarget);
    setProblem(undefined);
    const { campos } = checkDemoRequest(body);
    if (campos) return showErrors(campos);

    setErrors({});
    setState("sending");
    const outcome = await sendRequest(body);
    if (typeof outcome === "object") return showErrors(outcome.campos);
    flushSync(() => {
      setState(outcome === "sent" ? "sent" : "open");
      // What was sent, because the choice can change while the answer does not come.
      if (outcome === "sent") setByEmail(body.contato_tipo === "email");
      else setProblem(outcome);
    });
    (outcome === "sent" ? done : button).current?.focus();
  }

  /** A message goes away, or changes, as soon as its field does. */
  function recheck(event: ChangeEvent<HTMLFormElement>) {
    const { name } = event.target as unknown as HTMLInputElement;
    if (!errors[name]) return;
    const message = checkDemoRequest(read(event.currentTarget)).campos?.[name];
    setErrors((others) => ({ ...others, [name]: message }));
  }

  function changeContactType(event: ChangeEvent<HTMLInputElement>) {
    setByEmail(event.target.value === "email");
    const contact = form.current?.elements.namedItem("contato");
    if (contact instanceof HTMLInputElement) contact.value = "";
    setErrors((others) => ({ ...others, contato: undefined }));
  }

  if (state === "sent") {
    return (
      <div className="lead lead-sent">
        <h3 ref={done} tabIndex={-1}>
          Pedido recebido.
        </h3>
        <p className="ds-text-lede lede">
          A gente responde no seu {byEmail ? <span className="whitespace-nowrap">e-mail</span> : "WhatsApp"} em até 1 dia
          útil.
        </p>
        <p>
          <a href="#pix">Rever o Pix nas três telas</a>
        </p>
      </div>
    );
  }

  return (
    <form className="lead" method="post" noValidate onChange={recheck} onSubmit={submit} ref={form}>
      <UnderConstruction />
      <div className="fields">
        <TextField autoComplete="name" error={errors.nome} label="Seu nome" maxLength={MAX_LENGTH.nome} name="nome" required />
        <TextField
          autoComplete="organization"
          error={errors.nome_arena}
          label="Nome da arena"
          maxLength={MAX_LENGTH.nome_arena}
          name="nome_arena"
          required
        />
        <div className="city">
          <TextField
            autoComplete="address-level2"
            error={errors.cidade}
            label="Cidade"
            maxLength={MAX_LENGTH.cidade}
            name="cidade"
            required
          />
        </div>
        <div className="state">
          <SelectField autoComplete="address-level1" error={errors.uf} label="Estado" name="uf" required>
            <option value="">Escolha</option>
            {UFS.map((uf) => (
              <option key={uf}>{uf}</option>
            ))}
          </SelectField>
        </div>
        <div className="courts">
          <RadioField error={errors.quadras} label="Quantas quadras?" name="quadras" options={COURTS} required />
        </div>
        <RadioField
          defaultValue="whatsapp"
          error={errors.contato_tipo}
          label="Por onde a gente responde?"
          name="contato_tipo"
          onChange={changeContactType}
          options={CONTACT_TYPES}
        />
        <TextField
          autoComplete={byEmail ? "email" : "tel"}
          error={errors.contato}
          inputMode={byEmail ? "email" : "tel"}
          label={byEmail ? "E-mail" : "WhatsApp com DDD"}
          maxLength={MAX_LENGTH.contato}
          name="contato"
          required
          type={byEmail ? "email" : "tel"}
        />
      </div>
      {/* Only a robot fills this in: the server drops the request without saying so. */}
      <div aria-hidden className="sr-only">
        <input autoComplete="off" name="site" tabIndex={-1} type="text" />
      </div>
      {problem && (
        <p className="problem" role="alert">
          {PROBLEMS[problem]}
        </p>
      )}
      <noscript>
        <p className="mt-5 text-night">
          Este formulário precisa do JavaScript ligado no navegador. Se preferir, escreva para{" "}
          <a href={`mailto:${EMAIL}`}>{EMAIL}</a>.
        </p>
      </noscript>
      <div className="send">
        <Button disabled={!ready} ref={button} sending={state === "sending"} type="submit" variant="ink">
          Pedir contato
        </Button>
        <p>
          Usamos o seu contato só para falar sobre a entrada da sua arena. Veja a{" "}
          <a href={PRIVACY_PAGE}>Política de Privacidade</a>.
        </p>
      </div>
    </form>
  );
}
