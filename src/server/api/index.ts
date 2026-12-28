import { createApi } from "./create";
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
import { refuseOtherAddress } from "./origin";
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

export const api = createApi();

api.route("/api", saude);
// After the two of health, which answer at any address.
api.use(refuseOtherAddress);
for (const routes of modules) api.route("/api/v1", routes);
