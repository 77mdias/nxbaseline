import type { ReactNode } from "react";
import { ApiFailed } from "@/lib/access";
import { ServerFailed } from "./server-failed";

/**
 * Around every page that reads the API. A page that throws gets the one of vinext, in English and with inline styles
 * that our policy blocks, until the script runs. This answers with ours from the start.
 * shortcut: it goes out as 200, because a page cannot choose the status. The failure is in the log, as `erro_tela`: the
 * API alone does not log every answer a screen has no use for.
 */
export const screen =
  <Props,>(page: (props: Props) => Promise<ReactNode>, start?: string) =>
  (props: Props): Promise<ReactNode> =>
    page(props).catch((error: unknown) => {
      if (error instanceof ApiFailed) return <ServerFailed start={start} />;
      throw error;
    });
