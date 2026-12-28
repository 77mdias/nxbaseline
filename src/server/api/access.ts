import type { Context, MiddlewareHandler } from "hono";
import { findTargetHandler } from "hono/utils/handler";
import { ERROR_STATUS, type ErrorBody, type ErrorCode } from "@/contracts/error";
import type { ApiEnv } from "../env";

/**
 * `publico` needs nothing, `conta` needs a session, `nexa` the Nexa panel session, `webhook` its own
 * token. The others are the roles a person has in an arena.
 */
export type Role =
  | "publico"
  | "conta"
  | "nexa"
  | "webhook"
  | "gestor"
  | "professor"
  | "aluno"
  | "socio"
  | "responsavel";

const declaredRoles = new WeakMap<object, readonly Role[]>();

export function fail(c: Context, codigo: ErrorCode, mensagem: string, campos?: Record<string, string>): Response {
  return c.json({ erro: { codigo, mensagem, campos } } satisfies ErrorBody, ERROR_STATUS[codigo]);
}

/** First handler of every route. A route without it fails `tests/unit/guards.test.ts`. */
export function requireRole(...roles: [Role, ...Role[]]): MiddlewareHandler<ApiEnv> {
  const guard: MiddlewareHandler<ApiEnv> = async (c, next) => {
    // shortcut: there is no session yet, so only public routes open; B1.1 checks session and role here.
    if (!roles.includes("publico")) return fail(c, "sem_sessao", "Entre para continuar.");
    await next();
  };
  declaredRoles.set(guard, roles);
  return guard;
}

export type RouteInfo = { method: string; path: string; roles: readonly Role[] | undefined };

type RegisteredRoute = { method: string; path: string; handler: (...args: never[]) => unknown };

/**
 * Every route Hono knows, with the roles its first handler declares. Middleware of the whole API
 * (`/*`) is left out; anything a module registers counts as a route.
 */
export function listRoutes(app: { routes: RegisteredRoute[] }): RouteInfo[] {
  const routes = new Map<string, RouteInfo>();
  for (const { method, path, handler } of app.routes) {
    const key = `${method} ${path}`;
    if (key === "ALL /*" || routes.has(key)) continue;
    routes.set(key, { method, path, roles: declaredRoles.get(findTargetHandler(handler)) });
  }
  return [...routes.values()];
}
