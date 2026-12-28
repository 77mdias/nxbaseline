// Only `node:crypto` here: `db/seed` imports this file in plain Node, without the `@/` paths.
import crypto from "node:crypto";

/** The lowest OWASP accepts for scrypt with this N. They go inside each hash, so they can grow without breaking old ones. */
const COST = { N: 16384, r: 8, p: 5 };
const KEY_BYTES = 32;

function derive(password: string, salt: Buffer, cost: typeof COST): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // The same letter may be typed as one or two characters, depending on the keyboard.
    crypto.scrypt(password.normalize("NFKC"), salt, KEY_BYTES, cost, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

/** `scrypt$N$r$p$salt$key` */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await derive(password, salt, COST);
  return ["scrypt", COST.N, COST.r, COST.p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

/** Without a hash it does the same work and answers false, so nobody learns from the time that there is no account. */
export async function verifyPassword(hash: string | null | undefined, password: string): Promise<boolean> {
  const [, N, r, p, salt, key] = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([\w-]+)\$([\w-]+)$/.exec(hash ?? "") ?? [];
  if (!salt || !key) {
    await derive(password, crypto.randomBytes(16), COST);
    return false;
  }
  const typed = await derive(password, Buffer.from(salt, "base64url"), { N: Number(N), r: Number(r), p: Number(p) });
  const saved = Buffer.from(key, "base64url");
  return typed.length === saved.length && crypto.timingSafeEqual(typed, saved);
}
