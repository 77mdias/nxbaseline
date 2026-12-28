import type { MenuItem } from "@/components/menu";
import { arenas } from "./arenas/menu";
import { contas } from "./contas/menu";
import { demonstracoes } from "./demonstracoes/menu";

const items: MenuItem[] = [arenas, contas, demonstracoes];

export const menu = items.filter((item) => item.ready);
