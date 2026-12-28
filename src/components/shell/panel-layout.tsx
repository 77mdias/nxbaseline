import type { ReactNode } from "react";
import type { ArenaRole } from "@/contracts/acesso";
import { ApiFailed, findEntrance } from "@/lib/access";
import type { Panel } from "@/lib/entry";
import type { MenuItem } from "../menu";
import { Shell } from "./shell";

type Props = { params: Promise<{ arena: string }>; children: ReactNode };

/** The layout of a panel. When there is no session, or the API failed, the page is the one that answers. */
export function panelLayout(panel: Panel, roles: readonly ArenaRole[], menu: MenuItem[]) {
  return async function PanelLayout({ params, children }: Props) {
    const entrance = await findEntrance((await params).arena, roles).catch((error: unknown) => {
      if (error instanceof ApiFailed) return null;
      throw error;
    });
    if (!entrance) return children;
    return (
      <Shell entrance={entrance} menu={menu} panel={panel}>
        {children}
      </Shell>
    );
  };
}
