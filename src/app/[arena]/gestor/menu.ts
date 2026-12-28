import type { MenuItem } from "@/components/menu";
import { cadastros } from "./cadastros/menu";
import { caixa } from "./caixa/menu";
import { cobrancas } from "./cobrancas/menu";
import { equipe } from "./equipe/menu";
import { pessoas } from "./pessoas/menu";
import { recebimento } from "./recebimento/menu";
import { repasses } from "./repasses/menu";
import { torneios } from "./torneios/menu";
import { turmas } from "./turmas/menu";
import { unidades } from "./unidades/menu";

const hoje: MenuItem = { label: "Hoje", segment: "", ready: true, icon: "home" };

const items: MenuItem[] = [hoje, turmas, pessoas, cobrancas, caixa, repasses, torneios, cadastros, recebimento, equipe, unidades];

export const menu = items.filter((item) => item.ready);
