import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { twoFactor } from "better-auth/plugins/two-factor";
import { eq } from "drizzle-orm";
import type { Tx } from "../db";
import * as schema from "../db/schema";
import type { Env } from "../env";
import { secretOf } from "./hash";
import { hashPassword, verifyPassword } from "./password";

/**
 * Better Auth inside a transaction of ours: what it saves is undone with the rest. It never answers a request, only our
 * routes call it, so its own cookies, origin check and rate limit do not take part.
 */
export function authIn(tx: Tx, env: Env) {
  return betterAuth({
    appName: "NxBaseline",
    baseURL: "https://better-auth.invalid",
    secret: secretOf(env, "BETTER_AUTH_SECRET"),
    database: drizzleAdapter(tx, { provider: "pg", schema }),
    advanced: { database: { generateId: "uuid" } },
    emailAndPassword: {
      enabled: true,
      password: { hash: hashPassword, verify: ({ hash, password }) => verifyPassword(hash, password) },
    },
    // No session lasts longer because it was used, and none is read from a cookie: one that ended stops at once.
    session: { disableSessionRefresh: true, cookieCache: { enabled: false } },
    plugins: [twoFactor()],
    // Its messages may have an e-mail in them.
    logger: { disabled: true },
    telemetry: { enabled: false },
  });
}

/** An account that signs in with a password. `email` was confirmed, or is null for who signs in only by phone. */
export async function createAccount(tx: Tx, env: Env, email: string | null, passwordHash: string): Promise<string> {
  const { internalAdapter } = await authIn(tx, env).$context;
  const user = await internalAdapter.createUser(
    { name: "", email: email ?? `${crypto.randomUUID()}@sem-email.invalid`, emailVerified: email !== null },
    { method: "email" },
  );
  await internalAdapter.createAccount({ userId: user.id, accountId: user.id, providerId: "credential", password: passwordHash });
  return user.id;
}

/**
 * From here on nothing from before opens the account: password, temporary password, sessions and pending codes.
 * The password goes first: a sign-in with the old one, at this same moment, waits for it or loses its session below.
 */
export async function replacePassword(tx: Tx, env: Env, contaId: string, passwordHash: string): Promise<void> {
  const { internalAdapter } = await authIn(tx, env).$context;
  await internalAdapter.updatePassword(contaId, passwordHash);
  // Not through Better Auth, which leaves out, in silence, the columns it does not know.
  await tx
    .update(schema.user)
    .set({ trocar_senha: false, provisoria_expira_em: null, provisoria_usada_em: null })
    .where(eq(schema.user.id, contaId));
  await internalAdapter.deleteUserSessions(contaId);
  await tx.delete(schema.verification).where(eq(schema.verification.conta_id, contaId));
}
