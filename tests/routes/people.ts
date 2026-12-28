import { randomBytes } from "node:crypto";
import type { ArenaRole } from "@/contracts/acesso";
import { hashPassword } from "@/server/auth/password";
import { hashOf, makeAccount, makeArena, makeMember, only, owner, somePhone } from "../db/fixtures";
import { type Browser, browser } from "./client";

export type Arena = Awaited<ReturnType<typeof makeArena>>;
export type Person = { conta: string; pessoa: string; email: string; telefone: string };

/** Good for every profile, and in no list. */
export const PASSWORD = "sete quadras ao sol de julho";
export const OTHER_PASSWORD = "chuva fina na rede da quadra";
/** Calculated once: it is slow on purpose. */
export const PASSWORD_HASH = await hashPassword(PASSWORD);

export const setPassword = (conta: string, hash = PASSWORD_HASH) => owner`update account set password = ${hash} where "userId" = ${conta}`;

/** Someone with access to the arena, by e-mail and by phone, or only by phone. */
export async function makePerson(arena: Arena, papel: ArenaRole = "aluno", kind: "com e-mail" | "sem e-mail" = "com e-mail"): Promise<Person> {
  const conta = await makeAccount(kind);
  await setPassword(conta);
  const telefone = somePhone();
  const { pessoa } = await makeMember(arena, papel, conta, telefone);
  return { conta, pessoa, email: await emailOf(conta), telefone };
}

export const emailOf = async (conta: string) => only(await owner<{ email: string }[]>`select email from "user" where id = ${conta}`).email;

export async function makeNexa(): Promise<{ conta: string; email: string }> {
  const conta = await makeAccount("com e-mail");
  await setPassword(conta);
  await owner`update "user" set admin_nexa = true where id = ${conta}`;
  return { conta, email: await emailOf(conta) };
}

export const enter = (page: Browser, login: string, senha: string, arena?: string) => page.call("POST /entrar", { body: { login, senha, arena } });

/** A browser where that person has just signed in. */
export async function signedIn(login: string, arena?: string, senha = PASSWORD): Promise<Browser> {
  const page = browser();
  const { status, body } = await enter(page, login, senha, arena);
  if (status !== 200) throw new Error(`could not sign in: ${JSON.stringify(body)}`);
  return page;
}

export const sessionsOf = (conta: string) => owner<{ token: string; expiresAt: Date }[]>`select token, "expiresAt" from session where "userId" = ${conta}`;

/** As if the person had signed in that long ago. */
export const ageSessions = (conta: string, days: number) => owner`
  update session set "createdAt" = "createdAt" - make_interval(days => ${days}), "expiresAt" = "expiresAt" - make_interval(days => ${days})
  where "userId" = ${conta}`;

/** Makes an invite as the owner, without a manager, and returns what goes in the link. */
export async function makeToken(arena: Arena, pessoa: string, papel: ArenaRole = "aluno", term: { criado_em?: Date; expira_em?: Date } = {}): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await owner`insert into convites ${owner({ arena_id: arena.id, pessoa_id: pessoa, papel, token_hash: hashOf(token), canal: "entregue_pelo_gestor", ...term })}`;
  return token;
}
