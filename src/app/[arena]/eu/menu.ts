import type { MenuItem } from "@/components/menu";
import { aulas } from "./aulas/menu";
import { carteirinha } from "./carteirinha/menu";
import { evolucao } from "./evolucao/menu";
import { pagar } from "./pagar/menu";
import { treinos } from "./treinos/menu";

const items: MenuItem[] = [aulas, treinos, evolucao, pagar, carteirinha];

export const menu = items.filter((item) => item.ready);
