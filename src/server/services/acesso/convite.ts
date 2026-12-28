import { eq, sql } from "drizzle-orm";
import type * as z from "zod/mini";
import { type ArenaRole, type inviteAnswer, type inviteCodeRequest, type Link, type managerInviteAnswer, refusals } from "@/contracts/acesso";
import { TERMS_VERSION } from "@/lib/terms";
import { createAccount, replacePassword } from "../../auth";
import { countMessage, guarded } from "../../auth/attempts";
import { createCode, findCode, type Purpose, spendCode } from "../../auth/codes";
import { tokenHash } from "../../auth/hash";
import { hashPassword } from "../../auth/password";
import { passwordProblem } from "../../auth/password-rules";
import { type OpenSession, openSession, type Session } from "../../auth/session";
import { type Db, type Tx, withContext } from "../../db";
import { user } from "../../db/schema";
import type { Env } from "../../env";
import { NO_SESSION, Refusal } from "../../refusal";
import { checkNewPassword, lockAccount, record } from "./conta";
import { inviteCode, inviteToKnownEmail, type Message } from "./mensagens";
import { refusing } from "./regras";

/** Where the screen of the app opens it, also when Nexa makes the invite: never the address of the request. */
export const inviteLink = ({ APP_URL }: Env, slug: string, token: string): string => `${APP_URL}/${slug}/convite/${token}`;

/** An invite that is still good, with the arena it is from. */
export type Invite = { hash: string; arena: { id: string; slug: string; nome: string }; papel: ArenaRole; telefone: string | null };

const stillGood = async (tx: Tx, hash: string) =>
  (await tx.execute<{ papel: ArenaRole; telefone: string | null }>(sql`select papel, telefone from ver_convite(${hash})`))[0];

/** Used, expired, voided, of another arena or made up: one refusal for all. */
export async function openInvite(db: Db, slug: string, token: string): Promise<Invite> {
  const hash = tokenHash(token);
  const [arena] = await db.execute<{ id: string; nome: string }>(sql`select id, nome from arena_por_slug(${slug})`);
  const invite = arena && (await withContext(db, { arenaId: arena.id, readOnly: true }, (tx) => stillGood(tx, hash)));
  if (!invite) throw new Refusal(refusals.convite);
  return { hash, arena: { id: arena.id, slug, nome: arena.nome }, papel: invite.papel, telefone: invite.telefone };
}

/**
 * The message to send after this is saved. With an address in the request, it is for a new account; without one, for the
 * account that is signed in.
 */
export async function prepareInviteCode(
  db: Db,
  env: Env,
  invite: Invite,
  sessao: Session | null,
  { email }: z.output<typeof inviteCodeRequest>,
  { ip, link }: { ip: string; link: string },
): Promise<Message & { to: string }> {
  if (!email && !sessao) throw new Refusal({ codigo: "validacao", mensagem: "Confira os campos.", campos: { email: "Escreva o seu e-mail." } });
  if (!email && !sessao?.email) throw new Refusal(refusals.conta_so_telefone);
  const to = email ?? sessao?.email ?? "";
  await countMessage(db, env, [["email", to], ["convite", invite.hash]], ip);

  const message = await withContext(db, {}, async (tx) => {
    // The same work whether or not the e-mail has an account. When it has, the code is never shown and never accepted.
    const [conta] = await tx.select({ id: user.id }).from(user).where(eq(user.email, to));
    const code = await createCode(tx, env, ["aceitar_convite", invite.hash, email ?? conta?.id ?? ""], conta?.id ?? null);
    return email && conta ? inviteToKnownEmail(invite.arena.nome, link) : inviteCode(invite.arena.nome, code);
  });
  return { to, ...message };
}

const spend = async (tx: Tx, { id }: { id: string }) => {
  if (!(await spendCode(tx, id))) throw new Refusal(refusals.codigo);
};

export type Answer = z.output<typeof inviteAnswer> | z.output<typeof managerInviteAnswer>;

/**
 * All or nothing, in one transaction: the code is right and spent, the account is new or has a new password and nothing
 * open from before, the invite is still good, and the person comes in.
 */
export function acceptInvite(
  db: Db,
  env: Env,
  invite: Invite,
  sessao: Session | null,
  pedido: Answer,
  ip: string,
): Promise<{ vinculo: Link; sessao: OpenSession }> {
  const { hash, arena } = invite;
  const names = [arena.nome, arena.slug];

  const finish = async (tx: Tx, contaId: string, refusal: () => Promise<Refusal["erro"]> | Refusal["erro"]) => {
    await tx.execute(sql`select set_config('app.conta_id', ${contaId}, true)`);
    const [saved] = await tx.execute<{ papel: ArenaRole | null }>(sql`
      select aceitar_convite(${hash}, ${TERMS_VERSION}, ${"termos" in pedido}, ${"maior_de_18" in pedido}, ${ip || null}) as papel`);
    if (!saved?.papel) throw new Refusal(await refusal());
    await record(tx, contaId, ip || null, "entrada");
    return { vinculo: { arena: { slug: arena.slug, nome: arena.nome }, papel: saved.papel }, sessao: await openSession(tx, env, contaId, { ip: ip || null }) };
  };

  const checkFirstPassword = (email: string | null) => {
    const problem = passwordProblem(pedido.senha, { perfil: invite.papel === "gestor" ? "gestor" : "pessoa", email, arenas: names });
    if (problem) throw new Refusal(refusals[problem]);
  };

  /** Runs only with a good code, which is still unspent. Five errors with this invite and this account close it. */
  const withCode = <T>(owner: string, codigo: string, run: (tx: Tx, code: { id: string; conta_id: string | null }) => Promise<T>) => {
    const purpose: Purpose = ["aceitar_convite", hash, owner];
    return guarded(db, env, { parts: ["codigo", ...purpose], sliding: true }, ip, () =>
      withContext(db, { arenaId: arena.id }, async (tx) => {
        const code = await findCode(tx, env, purpose, codigo);
        if (!code) throw new Refusal(refusals.codigo);
        return run(tx, code);
      }),
    );
  };

  switch (pedido.como) {
    case "email":
      return withCode(pedido.email, pedido.codigo, async (tx, code) => {
        // The e-mail already had an account when the code was made.
        if (code.conta_id) throw new Refusal(refusals.codigo);
        checkFirstPassword(pedido.email);
        await spend(tx, code);
        const senha = await hashPassword(pedido.senha);
        // Or it got one since then.
        const contaId = await refusing({ user_email_key: refusals.codigo }, () => createAccount(tx, env, pedido.email, senha));
        return finish(tx, contaId, () => refusals.convite);
      });

    case "telefone":
      return withContext(db, { arenaId: arena.id }, async (tx) => {
        if (!invite.telefone) throw new Refusal(refusals.convite_por_telefone);
        checkFirstPassword(null);
        const contaId = await createAccount(tx, env, null, await hashPassword(pedido.senha));
        // While the invite is still good, what stopped it was the phone.
        return finish(tx, contaId, async () => ((await stillGood(tx, hash)) ? refusals.convite_por_telefone : refusals.convite));
      });

    case "conta": {
      if (!sessao) return Promise.reject(new Refusal(NO_SESSION));
      if (!sessao.email) return Promise.reject(new Refusal(refusals.conta_so_telefone));
      return withCode(sessao.contaId, pedido.codigo, async (tx, code) => {
        const conta = await lockAccount(tx, sessao.contaId);
        await checkNewPassword(tx, conta, pedido.senha, { arenas: names });
        await spend(tx, code);
        await replacePassword(tx, env, conta.id, await hashPassword(pedido.senha));
        return finish(tx, conta.id, () => refusals.convite);
      });
    }
  }
}
