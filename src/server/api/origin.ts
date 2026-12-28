import type { MiddlewareHandler } from "hono";
import { atNexa } from "../address";
import type { ApiEnv } from "../env";
import { NOT_FOUND, Refusal } from "../refusal";
import { fail } from "./access";

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Other projects live under the same registrable domain, so `SameSite=Lax` alone does not stop them:
 * every write must say it comes from this very origin. Hono's `csrf()` is not enough here, because it
 * lets JSON bodies and requests without `Origin` through.
 * Webhooks are the only exception: they use no cookie and have their own token.
 */
export const refuseForeignOrigin: MiddlewareHandler<ApiEnv> = async (c, next) => {
  const url = new URL(c.req.url);
  const allowed =
    READS.has(c.req.method) ||
    url.pathname.startsWith("/api/v1/webhooks/") ||
    c.req.header("Origin") === url.origin;
  if (!allowed) return fail(c, "sem_permissao", "Pedido recusado.");
  await next();
};

/** First name of the routes about an account, and not about an arena: the only ones that both addresses have. */
const OF_ACCOUNT: ReadonlySet<string | undefined> = new Set(["entrar", "sair", "senha", "2fa", "eu"]);

/** `/nexa` only answers at the panel, and everything else only in the app: a new route is already on its side (A-09). */
export const refuseOtherAddress: MiddlewareHandler<ApiEnv> = async (c, next) => {
  const nexa = atNexa(c);
  const name = c.req.path.split("/")[3];
  if (!OF_ACCOUNT.has(name) && nexa !== (name === "nexa")) throw new Refusal(NOT_FOUND);
  await next();
};
