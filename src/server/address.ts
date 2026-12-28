import type { Context } from "hono";
import type { ApiEnv } from "./env";
import { NOT_FOUND, Refusal } from "./refusal";

/**
 * The app and the panel of Nexa are the same Worker at two addresses, and nothing of one is good at the other. True at the
 * panel, false in the app. Any other address, or a missing setting, is refused: it never counts as the app.
 */
export function atNexa(c: Context<ApiEnv>): boolean {
  const { APP_URL, NEXA_URL } = c.env;
  const { origin } = new URL(c.req.url);
  if (APP_URL && NEXA_URL && APP_URL !== NEXA_URL) {
    if (origin === NEXA_URL) return true;
    if (origin === APP_URL) return false;
  }
  throw new Refusal(NOT_FOUND);
}
