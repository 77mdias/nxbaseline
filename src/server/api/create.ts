import { type ErrorHandler, Hono } from "hono";
import { routePath } from "hono/route";
import type { ApiEnv } from "../env";
import { log } from "../log";
import { NOT_FOUND, Refusal } from "../refusal";
import { fail } from "./access";
import { refuseForeignOrigin } from "./origin";

/** The message may quote a query or a value typed by someone: only the kind of error is logged. */
export const answerError: ErrorHandler<ApiEnv> = (error, c) => {
  if (error instanceof Refusal) {
    if (error.retryAfter) c.header("Retry-After", String(error.retryAfter));
    return fail(c, error.erro.codigo, error.erro.mensagem, error.erro.campos);
  }
  log({ evento: "erro_api", rota: routePath(c), codigo: error.name });
  return fail(c, "erro_interno", "Algo deu errado. Tente de novo.");
};

/** An API without routes, with what every entry of the product needs around them. */
export function createApi(): Hono<ApiEnv> {
  const api = new Hono<ApiEnv>();
  api.use(async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });
  api.use(refuseForeignOrigin);
  api.notFound((c) => fail(c, NOT_FOUND.codigo, NOT_FOUND.mensagem));
  api.onError(answerError);
  return api;
}
