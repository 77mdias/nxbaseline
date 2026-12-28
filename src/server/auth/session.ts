import { and, eq, gt, not, sql } from "drizzle-orm";
import type { Context } from "hono";
import { deleteCookie, getCookie, getSignedCookie, setCookie, setSignedCookie } from "hono/cookie";
import type { ArenaRole, Link } from "@/contracts/acesso";
import { atNexa } from "../address";
import { type Tx, withContext, withDb } from "../db";
import { session, user } from "../db/schema";
import type { ApiEnv, Env } from "../env";
import { secretOf } from "./hash";
import { authIn } from "./index";

const HOUR = 60 * 60 * 1000;

/** Fixed: using the app never extends a session, and the database checks its end at every request. */
const SESSION_HOURS = { pessoa: 30 * 24, nexa: 12 } as const;
/**
 * The routes of a manager also ask for a recent sign-in. It is checked there, and not saved as a shorter session, because
 * whoever is promoted keeps the session they already had.
 */
const MANAGER_DAYS = 7;
export const SECOND_FACTOR_MINUTES = 10;

export type OpenSession = { token: string; expiresAt: Date };

/** `until` ends it sooner, and never later. */
export async function openSession(
  tx: Tx,
  env: Env,
  contaId: string,
  { ip = null, nexa = false, until = null }: { ip?: string | null; nexa?: boolean; until?: Date | null } = {},
): Promise<OpenSession> {
  const { internalAdapter } = await authIn(tx, env).$context;
  const end = Date.now() + SESSION_HOURS[nexa ? "nexa" : "pessoa"] * HOUR;
  const expiresAt = new Date(Math.min(end, until?.getTime() ?? end));
  // The last argument lets our end take the place of the one Better Auth calculates.
  const { token } = await internalAdapter.createSession(contaId, false, { ipAddress: ip, expiresAt }, true);
  return { token, expiresAt };
}

// ---- Cookies --------------------------------------------------------------

const SESSION = "nx_sessao";
const SECOND_FACTOR = "nx_segundo_fator";
/** `__Host-`: only this very address sends or receives it, always over https. */
const OPTIONS = { prefix: "host", httpOnly: true, sameSite: "Lax" } as const;

/** The signature keeps what is in the database from being enough to come in. */
export async function giveSession(c: Context<ApiEnv>, { token, expiresAt }: OpenSession): Promise<void> {
  deleteCookie(c, SECOND_FACTOR, OPTIONS);
  await setSignedCookie(c, SESSION, token, secretOf(c.env, "BETTER_AUTH_SECRET"), { ...OPTIONS, expires: expiresAt });
}

/** Between the password and the second factor there is no session, only this. */
export function giveSecondFactor(c: Context<ApiEnv>, token: string): void {
  deleteCookie(c, SESSION, OPTIONS);
  setCookie(c, SECOND_FACTOR, token, { ...OPTIONS, maxAge: SECOND_FACTOR_MINUTES * 60 });
}

export function dropCookies(c: Context<ApiEnv>): void {
  deleteCookie(c, SESSION, OPTIONS);
  deleteCookie(c, SECOND_FACTOR, OPTIONS);
}

export const secondFactorToken = (c: Context<ApiEnv>): string | undefined => getCookie(c, SECOND_FACTOR, "host");

export async function sessionToken(c: Context<ApiEnv>): Promise<string | undefined> {
  if (!getCookie(c, SESSION, "host")) return undefined;
  return (await getSignedCookie(c, secretOf(c.env, "BETTER_AUTH_SECRET"), SESSION, "host")) || undefined;
}

// ---- Who is asking --------------------------------------------------------

export type ArenaLink = { arena_id: string; slug: string; arena: string; papel: ArenaRole; telefone: string | null };

/** The active links of the account, which also becomes the one of the context. */
export async function linksOf(tx: Tx, contaId: string): Promise<ArenaLink[]> {
  await tx.execute(sql`select set_config('app.conta_id', ${contaId}, true)`);
  return [...(await tx.execute<ArenaLink>(sql`select arena_id, slug, arena, papel, telefone from meus_vinculos()`))];
}

export const toLink = ({ slug, arena, papel }: ArenaLink): Link => ({ arena: { slug, nome: arena }, papel });

export type Session = {
  id: string;
  contaId: string;
  /** Null when the person signs in only by phone. */
  email: string | null;
  /** Came in with a temporary password: opens nothing but the change of it. */
  trocarSenha: boolean;
  /** Only opened after the second factor. */
  nexa: boolean;
  /** Recent enough for the routes of a manager. */
  recente: boolean;
  vinculos: ArenaLink[];
};

declare module "hono" {
  interface ContextVariableMap {
    /** Set by `requireRole`, on every route that is not public. */
    sessao: Session;
    /** Set by `requireRole`, on the routes of an arena. */
    acesso: { arenaId: string; papel: ArenaRole };
  }
}

/**
 * In an account of Nexa, only a session that came from the second factor is good. An account may be marked while it has
 * sessions open, and how long each was made to last tells which kind it is. One hour more, for clocks that do not agree.
 */
const passedSecondFactor = and(user.twoFactorEnabled, sql`${session.expiresAt} - ${session.createdAt} <= make_interval(hours => ${SESSION_HOURS.nexa + 1})`);

/**
 * Read from the database at every request: what ended, and a link that was taken away, stop at once. The cookie only goes
 * to the address that made it, but someone can copy it: at the panel only an account of Nexa has a session, and in the app
 * only one that is not (A-09).
 */
export async function readSession(c: Context<ApiEnv>): Promise<Session | null> {
  const token = await sessionToken(c);
  if (!token) return null;
  const rightAccount = atNexa(c) ? and(user.admin_nexa, passedSecondFactor) : not(user.admin_nexa);
  return withDb(c.env.DB_AUTH, (db) =>
    withContext(db, { readOnly: true }, async (tx) => {
      const [found] = await tx
        .select({
          id: session.id,
          contaId: user.id,
          email: sql<string | null>`case when ${user.emailVerified} then ${user.email} end`,
          trocarSenha: user.trocar_senha,
          nexa: user.admin_nexa,
          recente: sql<boolean>`${session.createdAt} > now() - make_interval(days => ${MANAGER_DAYS})`,
        })
        .from(session)
        .innerJoin(user, eq(user.id, session.userId))
        .where(and(eq(session.token, token), gt(session.expiresAt, sql`now()`), rightAccount));
      return found ? { ...found, vinculos: await linksOf(tx, found.contaId) } : null;
    }),
  );
}

/** Again, inside the transaction that depends on it. */
export async function isOpen(tx: Tx, { id }: Session): Promise<boolean> {
  return (await tx.select({ id: session.id }).from(session).where(and(eq(session.id, id), gt(session.expiresAt, sql`now()`)))).length === 1;
}
