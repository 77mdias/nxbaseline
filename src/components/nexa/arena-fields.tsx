import type { ReactNode } from "react";
import { INVITE_DAYS } from "@/contracts/acesso";
import { type NexaArena, showCnpj } from "@/lib/nexa";
import { TextField } from "../ui/field";

/** About someone else, so the browser must not offer the data of who is typing. */
const ELSE = { autoComplete: "off", spellCheck: false } as const;

type Errors = Record<string, string | undefined>;

/** The three that may come later. With `arena`, what it already has. */
export const PrivacyFields = ({ errors, help, arena }: { errors: Errors; help?: string; arena?: NexaArena }) => (
  <>
    <TextField {...ELSE} defaultValue={showCnpj(arena?.cnpj ?? "")} error={errors.cnpj} help={help} label="CNPJ" name="cnpj" />
    <TextField {...ELSE} defaultValue={arena?.endereco ?? ""} error={errors.endereco} help={help} label="Endereço" name="endereco" />
    <TextField
      {...ELSE}
      autoCapitalize="none"
      defaultValue={arena?.contato_privacidade ?? ""}
      error={errors.contato_privacidade}
      help={help}
      label="Contato de privacidade"
      name="contato_privacidade"
    />
  </>
);

/** Who gets the invite, always typed again. */
export const ManagerFields = ({ errors }: { errors: Errors }) => (
  <>
    <TextField {...ELSE} error={errors["gestor.nome"]} label="Nome" name="gestor.nome" required />
    <TextField
      {...ELSE}
      autoCapitalize="none"
      error={errors["gestor.email"]}
      help={`Enviamos o convite para este e-mail. Vale por ${INVITE_DAYS} dias. Confira letra por letra: quem abrir o convite passa a ver tudo da arena.`}
      inputMode="email"
      label="E-mail"
      name="gestor.email"
      required
      type="email"
    />
  </>
);

export const invited = (email: string) => `Convite enviado para ${email}. Não chegou em alguns minutos? Toque em Convidar de novo.`;

/** One of the parts of a long form. */
export const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <fieldset className="group/part min-w-0 border-t-2 border-border pt-5">
    <legend className="ds-text-h-card float-left mb-4 w-full">{title}</legend>
    <div className="clear-both grid gap-5">{children}</div>
  </fieldset>
);

export const SESSION_ENDED = "/nexa/entrar?aviso=sessao";
