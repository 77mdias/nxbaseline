import type { MenuItem } from "@/components/menu";
import { demonstracoes } from "./demonstracoes/menu";

const items: MenuItem[] = [demonstracoes];

export const menu = items.filter((item) => item.ready);
