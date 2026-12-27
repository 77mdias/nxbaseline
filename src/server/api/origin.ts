import type { MiddlewareHandler } from "hono";
import type { ApiEnv } from "../env";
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
