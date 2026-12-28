import type { ReactNode } from "react";
import { SignOutTab } from "@/components/nexa/sign-out-tab";
import { NotLoaded } from "@/components/shell/not-loaded";
import { PanelFrame } from "@/components/shell/shell";
import { Tabs } from "@/components/shell/tabs";
import { Logo } from "@/components/ui/logo";
import { ApiFailed } from "@/lib/access";
import { menu } from "./menu";

/**
 * Around every page of the panel of Nexa. The page comes first: it may send the person to sign in, or be a 404, and then
 * there is no panel at all. What is around it has nobody's data, so it stays when the API fails.
 */
export const panel =
  <Props,>(page: (props: Props) => Promise<ReactNode>) =>
  async (props: Props): Promise<ReactNode> => {
    const screen = await page(props).catch((error: unknown) => {
      if (error instanceof ApiFailed) return <NotLoaded />;
      throw error;
    });
    return (
      <PanelFrame
        head={
          <p className="flex items-center gap-3">
            <Logo className="h-auto w-[128px]" on="night" />
            <span className="ds-text-h-card border-l-2 border-current/40 pl-3">Nexa</span>
          </p>
        }
        side
        tabs={
          <Tabs base="/nexa" items={menu} side>
            <SignOutTab />
          </Tabs>
        }
      >
        {screen}
      </PanelFrame>
    );
  };
