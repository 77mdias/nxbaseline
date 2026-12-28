import type { AccessAnswer } from "@/contracts/acesso";
import { day } from "./day";

export type NexaArena = AccessAnswer<"GET /nexa/arenas">["arenas"][number];

export const PLAN_NAMES: Record<NexaArena["organizacao"]["plano"], string> = { pro: "Pro", premium: "Premium" };

/** They may come later, but without the three no authorization of a guardian goes out. */
export const PRIVACY_DATA = ["cnpj", "endereco", "contato_privacidade"] as const;

export const lacksPrivacyData = (arena: NexaArena) => PRIVACY_DATA.some((name) => !arena[name]);

export const trial = ({ teste_ate }: NexaArena["organizacao"]) =>
  `${Date.parse(teste_ate) > Date.now() ? "Até" : "Terminou em"} ${day(teste_ate)}`;

/** The address in the app, from the name of the arena. What the contract still refuses, like a reserved one, the form says. */
export const suggestSlug = (name: string) =>
  name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .slice(0, 40)
    .replace(/-$/, "");

/** `11.222.333/0001-81`. The contract takes the marks out again. */
export const showCnpj = (cnpj: string) => cnpj.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, "$1.$2.$3/$4-$5");

/** The fields of a form as the contract nests them: `gestor.email` goes inside `gestor`. What may come later goes out when empty. */
export function toBody(fields: Record<string, unknown>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(fields)) {
    const [outer = "", inner] = name.split(".");
    if (inner) body[outer] = { ...(body[outer] as object | undefined), [inner]: value };
    else if (String(value).trim() || !(PRIVACY_DATA as readonly string[]).includes(name)) body[name] = value;
  }
  return body;
}
