import { isIP } from "node:net";
import type { Context, MiddlewareHandler } from "hono";
import * as z from "zod/mini";
import { type AccessAnswer, type AccessRoute, refusals } from "@/contracts/acesso";
import { networkOf } from "../auth/attempts";
import { type Db, withDb } from "../db";
import type { ApiEnv } from "../env";
import { log } from "../log";
import { Refusal } from "../refusal";

/* What the routes of access and of the panel of Nexa have in common. */

/** The route in the contract fixes what may be answered. */
export const answer = <R extends AccessRoute>(c: Context, _route: R, body: AccessAnswer<R>) => c.json(body);

/** Cloudflare always sends it. Without it, in development, everyone shares one count. */
export function addressOf(c: Context): string {
  const address = c.req.header("CF-Connecting-IP") ?? "";
  // `%` is the name of a network card, which no address from outside has.
  return isIP(address) && !address.includes("%") ? address : "";
}

export const onAccounts = <T>(c: Context<ApiEnv>, run: (db: Db) => Promise<T>) => withDb(c.env.DB_AUTH, run);

/**
 * Every message goes out this way, after what it is about is saved: whether it arrived never changes the answer. The error
 * may quote an address, so only that it happened is logged.
 */
export function later(c: Context<ApiEnv>, evento: string, work: Promise<unknown>): void {
  c.executionCtx.waitUntil(work.catch(() => log({ evento, resultado: "falhou" })));
}

/** In front of everything that costs a hash. The count that decides is the one of the database. */
export const limitByAddress: MiddlewareHandler<ApiEnv> = async (c, next) => {
  const { success } = await c.env.ENTRY_LIMIT_IP.limit({ key: networkOf(addressOf(c)) });
  // The binding does not tell how long is left, so this is its whole period.
  if (!success) throw new Refusal(refusals.tentativas, 60);
  await next();
};

/** What is not an id is like the id of nobody: the answer is the one for what does not exist. */
export const idOrNobody = (id: string) => (z.uuid().safeParse(id).success ? id : "00000000-0000-0000-0000-000000000000");
