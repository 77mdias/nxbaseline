import { createHash, createHmac } from "node:crypto";
import type { Env } from "../env";

type Secret = "BETTER_AUTH_SECRET" | "CHAVE_HASH_V1";

/** Without the secret the route fails: Better Auth would go on with a default one, and an empty key hides nothing. */
export function secretOf(env: Pick<Env, Secret>, name: Secret): string {
  const secret = env[name];
  if (!secret) throw new Error(`${name} is not set`);
  return secret;
}

/** What the database keeps of an invite link. The token has 256 random bits, so it needs no key. */
export const tokenHash = (token: string): string => createHash("sha256").update(token).digest("hex");

/** For what someone could find by trying them all, like a phone or a code of six digits. */
export const keyedHash = (env: Env, parts: readonly string[]): string =>
  createHmac("sha256", secretOf(env, "CHAVE_HASH_V1")).update(JSON.stringify(parts)).digest("hex");
