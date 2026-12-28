import { createHmac, randomBytes } from "node:crypto";
import type { ArenaRole } from "@/contracts/acesso";
import { hashPassword } from "@/server/auth/password";
import { hashOf, makeAccount, makeArena, makeMember, only, owner, somePhone } from "../db/fixtures";
import { type Browser, browser, nexaBrowser } from "./client";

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

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** What an authenticator app shows (RFC 6238), from the key in the QR code. `step` is 1 for the next code. */
export function appCode(uri: string, step = 0): string {
  const secret = new URL(uri).searchParams.get("secret") ?? "";
  const bits = [...secret.replace(/=+$/, "")].map((letter) => BASE32.indexOf(letter).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + step));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = (mac.at(-1) ?? 0) & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** A browser at the panel, where that account has just turned its second factor on. */
export async function nexaSignedIn(nexa: { email: string }) {
  const page = nexaBrowser();
  await enter(page, nexa.email, PASSWORD);
  const { body } = await page.call("POST /2fa", { body: { acao: "ligar", senha: PASSWORD } });
  const { uri, codigos_reserva: reserves } = body as unknown as { uri: string; codigos_reserva: string[] };
  const code = appCode(uri);
  const { status } = await page.call("POST /2fa", { body: { acao: "confirmar", codigo: code } });
  if (status !== 200) throw new Error("the second factor was refused");
  return { page, uri, reserves, code };
}

/** A code of the app that is good now, as if the ones used before were from some minutes ago. */
export async function freshCode(nexa: { conta: string }, uri: string): Promise<string> {
  await owner`delete from verification where conta_id = ${nexa.conta}`;
  return appCode(uri);
}

/** `to` with the same cookies as `from`, as if someone had copied them. */
export function copyOf(from: Browser, to: Browser): Browser {
  for (const [name, value] of from.jar) to.jar.set(name, value);
  return to;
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
