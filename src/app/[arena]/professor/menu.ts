import type { MenuItem } from "@/components/menu";
import { aulas } from "./aulas/menu";
import { ganhos } from "./ganhos/menu";
import { notas } from "./notas/menu";
import { treinos } from "./treinos/menu";

const items: MenuItem[] = [aulas, treinos, notas, ganhos];

export const menu = items.filter((item) => item.ready);
