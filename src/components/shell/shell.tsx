import type { ReactNode } from "react";
import type { Entrance } from "@/lib/access";
import type { Panel } from "@/lib/entry";
import type { MenuItem } from "../menu";
import { Icon } from "../ui/icon";
import { Install } from "./install";
import { OfflineNotice } from "./offline-notice";
import { Tabs } from "./tabs";
import { Welcome } from "./welcome";

type ShellProps = {
  entrance: Entrance;
  panel: Panel;
  menu: MenuItem[];
  children: ReactNode;
};

type FrameProps = { side: boolean; head: ReactNode; tabs: ReactNode; children: ReactNode };

/** What every panel has around its screens: a side bar in a computer, or a bar at the top, and `tabs` at the bottom of a phone. */
export function PanelFrame({ side, head, tabs, children }: FrameProps) {
  return (
    <div className={`min-h-dvh ${side ? "lg:grid lg:grid-cols-[var(--layout-side-app)_minmax(0,1fr)]" : ""}`} data-theme="auto">
      <header
        className={
          side
            ? "bg-night text-[#EEF4F3] on-night lg:sticky lg:top-0 lg:h-dvh lg:overflow-auto lg:border-r-2 lg:border-border lg:px-3 lg:py-5"
            : "bg-night text-[#EEF4F3] on-night lg:flex lg:items-center lg:gap-10 lg:border-b-2 lg:border-border lg:bg-surface lg:px-(--layout-edge) lg:py-2.5 lg:text-text lg:on-light"
        }
      >
        <div className={`flex min-h-14 items-center justify-between gap-3 pl-4 pr-2 ${side ? "lg:mb-6 lg:px-3 lg:pr-0" : "lg:contents"}`}>
          {head}
        </div>
        {tabs}
      </header>
      <div className="min-w-0">
        <OfflineNotice />
        <main className={`px-(--layout-edge) pt-8 pb-28 lg:pt-12 ${side ? "" : "lg:mx-auto lg:max-w-[calc(720px+2*var(--layout-edge))]"}`}>
          {children}
        </main>
      </div>
    </div>
  );
}

/** Around every screen of a panel of an arena. Managers and teachers have the side bar. */
export function Shell({ entrance: { arena, roles }, panel, menu, children }: ShellProps) {
  const side = panel !== "eu";
  const items = menu.filter((item) => !item.roles || item.roles.some((role) => roles.includes(role)));
  return (
    <PanelFrame
      head={
        <>
          <p className="ds-text-h-card wrap-anywhere">{arena.nome}</p>
          <a
            aria-label="Minha conta"
            className={`grid size-11 flex-none place-items-center rounded-btn hover:bg-current/10 ${side ? "" : "lg:order-last lg:ml-auto"}`}
            href={`/${arena.slug}/conta?de=${panel}`}
          >
            <Icon className="size-6" name="person" />
          </a>
        </>
      }
      side={side}
      tabs={<Tabs base={`/${arena.slug}/${panel}`} items={items} side={side} />}
    >
      {/* Only here, and so never at the sign-in: with it, a browser may offer to install the app by itself. React puts it in the head. */}
      <link href={`/${arena.slug}/manifest.webmanifest`} rel="manifest" />
      <Welcome arena={arena.nome} />
      {children}
      <Install arena={arena} />
    </PanelFrame>
  );
}

/** A screen before it has data: what is missing, in one sentence. */
export const EmptyScreen = ({ title, children }: { title: string; children: string }) => (
  <>
    <h1 className="ds-text-h-section">{title}</h1>
    <p className="mt-6 max-w-[46ch] border-t-2 border-border pt-6 text-text-soft">{children}</p>
  </>
);
