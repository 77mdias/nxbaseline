import { type ErrorHandler, Hono } from "hono";
import { routePath } from "hono/route";
import type { ApiEnv } from "../env";
import { log } from "../log";
import { fail } from "./access";
import { refuseForeignOrigin } from "./origin";
import { acesso } from "./acesso";
import { aulas } from "./aulas";
import { cadastros } from "./cadastros";
import { caixa } from "./caixa";
import { cobrancas } from "./cobrancas";
import { demonstracao } from "./demonstracao";
import { eventos } from "./eventos";
import { evolucao } from "./evolucao";
import { jogos } from "./jogos";
import { kpis } from "./kpis";
import { matriculas } from "./matriculas";
import { nexa } from "./nexa";
import { publico } from "./publico";
import { recebimento } from "./recebimento";
import { repasses } from "./repasses";
import { saude } from "./saude";
import { socios } from "./socios";
import { titular } from "./titular";
import { torneios } from "./torneios";
import { treinos } from "./treinos";
import { unidades } from "./unidades";
import { webhooks } from "./webhooks";

/** Every module of the product, already mounted: a new route goes in its own file, never here. */
const modules = [
  acesso,
  nexa,
  cadastros,
  eventos,
  matriculas,
  aulas,
  titular,
  recebimento,
  webhooks,
  cobrancas,
  caixa,
  socios,
  kpis,
  repasses,
  treinos,
  evolucao,
  torneios,
  publico,
  jogos,
  unidades,
  demonstracao,
];

/** The message may quote a query or a value typed by someone: only the kind of error is logged. */
export const answerError: ErrorHandler<ApiEnv> = (error, c) => {
  log({ evento: "erro_api", rota: routePath(c), codigo: error.name });
  return fail(c, "erro_interno", "Algo deu errado. Tente de novo.");
};

export const api = new Hono<ApiEnv>();

api.use(async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});
api.use(refuseForeignOrigin);

api.route("/api", saude);
for (const routes of modules) api.route("/api/v1", routes);

api.notFound((c) => fail(c, "nao_encontrado", "Não encontrado."));
api.onError(answerError);
