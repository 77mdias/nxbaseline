import type { Context, MiddlewareHandler } from "hono";
import { findTargetHandler } from "hono/utils/handler";
import { ERROR_STATUS, type ErrorBody, type ErrorCode } from "@/contracts/error";
import { refusals } from "@/contracts/acesso";
import { readSession } from "../auth/session";
import type { ApiEnv } from "../env";
import { NO_SESSION } from "../refusal";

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

const refuse = (c: Context, { codigo, mensagem, campos }: ErrorBody["erro"]) => fail(c, codigo, mensagem, campos);

/**
 * First handler of every route. A route without it fails `tests/unit/guards.test.ts`. Session, arena, role and link are
 * read from the database at every request, and the arena is always the one in the path.
 */
export function requireRole(...roles: [Role, ...Role[]]): MiddlewareHandler<ApiEnv> {
  const allowed: ReadonlySet<string> = new Set(roles);
  const guard: MiddlewareHandler<ApiEnv> = async (c, next) => {
    if (allowed.has("publico")) return next();
    const sessao = await readSession(c);
    if (!sessao) return refuse(c, NO_SESSION);
    if (sessao.trocarSenha) return refuse(c, refusals.trocar_senha);
    c.set("sessao", sessao);
    if (allowed.has("conta") || (allowed.has("nexa") && sessao.nexa)) return next();

    const links = sessao.vinculos.filter(({ slug, papel }) => slug === c.req.param("arena") && allowed.has(papel));
    if (links.length === 0) return fail(c, "sem_permissao", "Você não tem acesso a esta página.");
    // A manager needs a recent sign-in. Without it, whoever has another role here goes on with that one.
    const link = links.find(({ papel }) => papel === "gestor" && sessao.recente) ?? links.find(({ papel }) => papel !== "gestor");
    if (!link) return refuse(c, NO_SESSION);
    c.set("acesso", { arenaId: link.arena_id, papel: link.papel });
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
