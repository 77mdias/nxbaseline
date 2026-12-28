import type { Tx } from "../db";
import type { Env } from "../env";
import { authIn } from "./index";

const DAY = 24 * 60 * 60 * 1000;

/** Fixed: using the app never extends a session, and the database checks the end of it at every request. */
export const SESSION_MS = { pessoa: 30 * DAY, nexa: DAY / 2 } as const;

/** The token that goes into the cookie. `until` ends it sooner, and never later. */
export async function openSession(
  tx: Tx,
  env: Env,
  contaId: string,
  { ip = null, nexa = false, until = null }: { ip?: string | null; nexa?: boolean; until?: Date | null } = {},
): Promise<{ token: string; expiresAt: Date }> {
  const { internalAdapter } = await authIn(tx, env).$context;
  const end = Date.now() + SESSION_MS[nexa ? "nexa" : "pessoa"];
  const expiresAt = new Date(Math.min(end, until?.getTime() ?? end));
  // The last argument lets our end take the place of the one Better Auth calculates.
  const { token } = await internalAdapter.createSession(contaId, false, { ipAddress: ip, expiresAt }, true);
  return { token, expiresAt };
}
