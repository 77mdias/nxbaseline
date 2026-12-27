import type { MenuItem } from "@/components/menu";
import { cadastros } from "./cadastros/menu";
import { caixa } from "./caixa/menu";
import { cobrancas } from "./cobrancas/menu";
import { pessoas } from "./pessoas/menu";
import { recebimento } from "./recebimento/menu";
import { repasses } from "./repasses/menu";
import { torneios } from "./torneios/menu";
import { turmas } from "./turmas/menu";
import { unidades } from "./unidades/menu";

const items: MenuItem[] = [turmas, pessoas, cobrancas, caixa, repasses, torneios, cadastros, recebimento, unidades];

export const menu = items.filter((item) => item.ready);
