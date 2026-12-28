/**
 * Gives `nx_app` and `nx_auth` their first password in a new environment, or cuts the one they have:
 *   pnpm db:role-passwords
 * Nobody sees or uses this password. Neon keeps in its statistics every password set by SQL, and only resets in the
 * panel the one of a role that already has some: so the one that counts is made there, right after, and goes
 * straight to the form of Hyperdrive.
 */
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
import postgres from "postgres";
import { ownerUrl } from "../db/owner.ts";

export async function setThrowawayPasswords(owner: string): Promise<void> {
  const client = postgres(owner, { max: 1, onnotice: () => {} });
  try {
    await client.begin(async (sql) => {
      for (const role of ["nx_app", "nx_auth"]) {
        // `alter role` takes no parameter. Letters, digits, "-" and "_" only, so nothing to escape.
        await sql.unsafe(`alter role ${role} password '${randomBytes(32).toString("base64url")}'`);
      }
    });
  } finally {
    await client.end();
  }
}

if (import.meta.main) {
  try {
    const owner = ownerUrl();
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await terminal.question(
      "As senhas atuais de nx_app e nx_auth param de valer: um app que já usa este banco cai até você trocar no Hyperdrive.\nDigite TROCAR para seguir: ",
    );
    terminal.close();
    if (answer.trim() !== "TROCAR") throw new Error("sem a confirmação.");
    await setThrowawayPasswords(owner);
    console.log(`Pronto. Para cada um dos dois papéis:
  1. No painel do Neon, em Roles, use "Reset password" e copie a senha nova.
  2. Cole no formulário do Hyperdrive, no painel da Cloudflare: nx_app em DB_APP, nx_auth em DB_AUTH.`);
  } catch (error) {
    // An error of the database may quote the command: only its code shows.
    const { code, message } = error as { code?: string; message: string };
    console.error(`\nNada mudou:\n- ${code ? `o banco recusou (${code}).` : message}`);
    process.exitCode = 1;
  }
}
