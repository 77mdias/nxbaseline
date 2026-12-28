"use client";

import { useState } from "react";
import { PASSWORD_MIN, PASSWORD_RULE, type PasswordProfile } from "@/contracts/acesso";
import { PasswordField } from "../ui/password-field";

const RULES: readonly string[] = Object.values(PASSWORD_RULE);

/** The contract checks the shortest of the rules, and would show that one. `campos` is what it found. */
export const checkNewPassword = (senha: unknown, profile: PasswordProfile, campos?: Record<string, string>) =>
  String(senha).length < PASSWORD_MIN[profile] ? { ...campos, senha: PASSWORD_RULE[profile] } : campos;

/**
 * The rule shows before any error. When the server answers with the rule of managers, which the screen of recovery
 * cannot know before, that one stays, instead of going back to the shorter one.
 */
export function NewPasswordField({ label = "Senha nova", rule, error }: { label?: string; rule: string; error?: string }) {
  const [refused, setRefused] = useState<string>();
  if (error && error !== refused && RULES.includes(error)) setRefused(error);
  const help = refused ?? rule;
  return (
    <PasswordField
      autoComplete="new-password"
      error={error}
      help={help === error ? undefined : help}
      label={label}
      name="senha"
      required
    />
  );
}
