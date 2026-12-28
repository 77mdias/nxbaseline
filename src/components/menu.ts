import type { ArenaRole } from "@/contracts/acesso";
import type { IconName } from "./ui/icon";

/**
 * `ready` turns on together with the screen, in the slice that builds it. `segment` is empty in the first screen of a
 * panel, and `roles` says who sees the item, when it is not everyone of the panel.
 */
export type MenuItem = { label: string; segment: string; ready: boolean; icon?: IconName; roles?: ArenaRole[] };
