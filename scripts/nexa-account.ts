/**
 * Creates or marks an account of Nexa, which only the owner of the database can do:
 *   pnpm db:nexa-account      asks for the e-mail, without showing it
 * There is no password here. The person makes theirs in "Recuperar senha", with the code sent to that e-mail.
 */
import postgres from "postgres";
import { ownerUrl } from "../db/owner.ts";
import { askHidden } from "./ask.ts";
import { isAddress } from "./site-publish.ts";

export async function markNexaAccount(owner: string, email: string): Promise<"criada" | "marcada" | "já era"> {
  const client = postgres(owner, { max: 1, onnotice: () => {} });
  try {
    return await client.begin(async (sql) => {
      const [found] = await sql<{ id: string; admin_nexa: boolean; linked: boolean }[]>`
        select id, admin_nexa, exists (select from vinculos v where v.conta_id = u.id) as linked
        from "user" u where email = ${email} for update`;
      if (found?.admin_nexa) return "já era";
      if (found?.linked) throw new Error("esta conta é de alguém de uma arena. Conta da Nexa fica fora das arenas: use outro e-mail.");

      const [user] = await sql<{ id: string }[]>`
        insert into "user" (email, "emailVerified", admin_nexa) values (${email}, true, true)
        on conflict (email) do update set "emailVerified" = true, admin_nexa = true, "twoFactorEnabled" = false, trocar_senha = false,
          provisoria_expira_em = null, provisoria_usada_em = null, "updatedAt" = now()
        returning id`;
      const id = user?.id ?? "";
      // Anyone may have made the account that was there, with an e-mail that is not theirs: nothing that opens it stays.
      await sql`delete from session where "userId" = ${id}`;
      await sql`delete from verification where conta_id = ${id}`;
      await sql`delete from "twoFactor" where "userId" = ${id}`;
      await sql`delete from account where "userId" = ${id}`;
      await sql`insert into account ("userId", "accountId", "providerId") values (${id}, ${id}, 'credential')`;
      return found ? "marcada" : "criada";
    });
  } finally {
    await client.end();
  }
}

const RESULT = {
  criada: "Conta da Nexa criada.",
  marcada: "A conta já existia e agora é da Nexa. A senha, as sessões e o segundo fator de antes não valem mais.",
  "já era": "Esta conta já era da Nexa. Nada mudou.",
};

if (import.meta.main) {
  try {
    const owner = ownerUrl();
    const email = (await askHidden("E-mail da pessoa da Nexa (nada aparece enquanto você digita): ")).toLowerCase();
    if (!isAddress(email)) throw new Error("isto não tem formato de e-mail.");
    if (email !== (await askHidden("Digite o mesmo e-mail de novo: ")).toLowerCase()) throw new Error("os dois e-mails são diferentes.");
    console.log(RESULT[await markNexaAccount(owner, email)]);
    console.log("A pessoa cria a senha em Recuperar senha e liga o segundo fator na primeira entrada.");
  } catch (error) {
    // An error of the database may quote the e-mail or the address: only its code shows.
    const { code, message } = error as { code?: string; message: string };
    console.error(`\nNada mudou:\n- ${code ? `o banco recusou (${code}).` : message}`);
    process.exitCode = 1;
  }
}
