import { randomInt, randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { refusals } from "@/contracts/acesso";
import { createCode } from "@/server/auth/codes";
import { asAuth, hyperdrive } from "../db/connection";
import { hashOf, makeArena, makePerson as makeRecord, only, owner, somePhone } from "../db/fixtures";
import { type Browser, browser, env, type Reply } from "./client";
import { codeFor, mailTo } from "./mail";
import { type Arena, makeNexa, makePerson, makeToken, nexaSignedIn, OTHER_PASSWORD, PASSWORD, type Person, signedIn } from "./people";

vi.mock("@/server/email", async (original) => ({ ...(await original()), sendEmailTo: (await import("./mail")).mail }));

/*
 * Two managers at the same moment, each with a connection, by the routes (A-51). The first request stops right before it
 * is saved, with everything it holds; the second one starts, and only then does the first go on.
 */

let arena: Arena;
let first: Person;
let second: Person;
let pages: Browser[];
beforeEach(async () => {
  arena = await makeArena();
  [first, second] = await Promise.all([makePerson(arena, "gestor"), makePerson(arena, "gestor")]);
  pages = await Promise.all([first, second].map(({ email }) => signedIn(email)));
});

const page = (index: number) => pages[index] as Browser;
const promote = (from: Browser, pessoa_id: string, more = {}) =>
  from.call("POST /:arena/gestor/equipe", { params: { arena: arena.slug }, body: { acao: "promover", pessoa_id, senha: PASSWORD }, env: more });
const remove = (from: Browser, pessoa_id: string, more = {}) => from.call("DELETE /:arena/gestor/equipe/:pessoa_id", { params: { arena: arena.slug, pessoa_id }, env: more });

const rolesOf = async (pessoa: string) =>
  (await owner<{ papel: string }[]>`select papel from vinculos where pessoa_id = ${pessoa} and situacao = 'ativo' order by papel`).map(({ papel }) => papel);
const managers = async () => (await owner`select from vinculos where arena_id = ${arena.id} and papel = 'gestor' and situacao = 'ativo'`).length;

const accept = (token: string, email: string, codigo: string, more = {}) =>
  browser().call("POST /:arena/convites/:token", {
    params: { arena: arena.slug, token },
    body: { como: "email", email, codigo, senha: PASSWORD, termos: true, maior_de_18: true },
    env: more,
  });

/** Runs both, with `one` still open when `two` starts to wait for it. */
async function inOrder<T>(one: (slow: object) => Promise<T>, two: () => Promise<T>, write = "auditoria:INSERT"): Promise<[T, T]> {
  const key = randomInt(1, 2 ** 31);
  // Every change of a manager writes the trail when it already holds everything it needs.
  const stop = { "teste.esperar": write, "teste.trava": String(key) };
  const slow = { DB_APP: hyperdrive("nx_app", stop), DB_AUTH: hyperdrive("nx_auth", stop) };
  const stopped = () => owner<{ pid: number }[]>`select pid from pg_locks where locktype = 'advisory' and objid = ${key} and not granted`;
  const answers: Promise<T>[] = [];
  await owner.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${key})`;
    answers.push(one(slow));
    await expect.poll(async () => (await stopped()).length, { timeout: 20_000 }).toBe(1);
    const [{ pid } = { pid: 0 }] = await stopped();
    answers.push(two());
    const behind = () => owner`select from pg_stat_activity where ${pid} = any (pg_blocking_pids(pid))`;
    await expect.poll(async () => (await behind()).length, { timeout: 20_000 }).toBe(1);
  });
  const [a, b] = await Promise.all(answers);
  return [a as T, b as T];
}

describe("a promotion and a removal of the same person", () => {
  it("promotion first: the removal waits, sees the new role and takes it away", async () => {
    const student = await makePerson(arena);
    const [promoted, removed] = await inOrder((slow) => promote(page(0), student.pessoa, slow), () => remove(page(1), student.pessoa));
    expect([promoted.status, removed.status]).toEqual([200, 200]);
    expect(await rolesOf(student.pessoa)).toEqual(["aluno"]);
  });

  it("removal first: the promotion waits, and finds nobody with access to promote", async () => {
    const third = await makePerson(arena, "gestor");
    const [removed, promoted] = await inOrder((slow) => remove(page(0), third.pessoa, slow), () => promote(page(1), third.pessoa));
    expect(removed.status).toBe(200);
    expect(promoted.body.erro).toEqual(refusals.gestor_sem_email);
    expect(await rolesOf(third.pessoa)).toEqual([]);
  });
});

describe("two managers who remove each other", () => {
  it("leave one: the second is no longer a manager when its turn comes", async () => {
    const [one, two] = await inOrder((slow) => remove(page(0), second.pessoa, slow), () => remove(page(1), first.pessoa));
    expect([one.status, two.status]).toEqual([200, 403]);
    expect(await managers()).toBe(1);
  });

  it("leave one when nothing puts them in order", async () => {
    const answers = await Promise.all([remove(page(0), second.pessoa), remove(page(1), first.pessoa)]);
    expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 403]);
    expect(await managers()).toBe(1);
  });
});

/** `now()` is when a transaction began: to a request that waited, what was made `meanwhile` is from the future. */
const whileWaiting = async <T>(request: () => Promise<T>, meanwhile: () => Promise<unknown>): Promise<T> => {
  let answer: Promise<T> | undefined;
  await owner.begin(async (tx) => {
    const [{ pid } = { pid: 0 }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
    await tx`select from vinculos where arena_id = ${arena.id} for update`;
    answer = request();
    await expect.poll(async () => (await owner`select from pg_stat_activity where ${pid} = any (pg_blocking_pids(pid))`).length, { timeout: 20_000 }).toBe(1);
    await meanwhile();
  });
  return answer as Promise<T>;
};

describe("an invite made while another request waits for its turn", () => {
  it("is replaced by the one that comes after", async () => {
    const pessoa = await makeRecord(arena, somePhone());
    const invite = () => page(0).call("POST /:arena/gestor/pessoas/:id/convite", { params: { arena: arena.slug, id: pessoa }, body: { papel: "aluno" } });
    const { status } = await whileWaiting(invite, () => makeToken(arena, pessoa));
    expect(status).toBe(200);
    expect(await owner`select from convites where pessoa_id = ${pessoa} and anulado_em is null`).toHaveLength(1);
    expect(await owner`select from convites where pessoa_id = ${pessoa}`).toHaveLength(2);
  });

  it("is voided when the request takes a manager away", async () => {
    const pessoa = await makeRecord(arena, somePhone());
    const { status } = await whileWaiting(() => remove(page(0), second.pessoa), () => makeToken(arena, pessoa, "gestor"));
    expect(status).toBe(200);
    expect(await managers()).toBe(1);
    expect(await owner`select from convites where pessoa_id = ${pessoa} and anulado_em is null`).toHaveLength(0);
  });
});

describe("voiding the invite of a manager while the person accepts it", () => {
  let email: string;
  let token: string;
  let codigo: string;
  let pessoa: string;
  // With the role they had before still there, inactive, both sides reach for the same link.
  const prepare = async (before: "never came in" | "was a manager") => {
    pessoa = before === "never came in" ? await makeRecord(arena, somePhone()) : (await makePerson(arena, "gestor")).pessoa;
    await owner`update vinculos set situacao = 'inativo' where pessoa_id = ${pessoa}`;
    token = await makeToken(arena, pessoa, "gestor");
    email = `${randomUUID()}@exemplo.example`;
    codigo = await asAuth({}, (tx) => createCode(tx, env, ["aceitar_convite", hashOf(token), email], null));
  };
  const outcome = async () =>
    only(await owner`select aceito_em is not null as aceito, anulado_em is not null as anulado from convites where token_hash = ${hashOf(token)}`);

  it.each(["never came in", "was a manager"] as const)("accepted first: the invite is no longer open (%s)", async (before) => {
    await prepare(before);
    const [accepted, voided] = await inOrder((slow) => accept(token, email, codigo, slow), () => remove(page(0), pessoa));
    expect([accepted.status, voided.status]).toEqual([200, 404]);
    expect(await outcome()).toEqual({ aceito: true, anulado: false });
    expect(await rolesOf(pessoa)).toEqual(["gestor"]);
  });

  it.each(["never came in", "was a manager"] as const)("voided first: nobody comes in (%s)", async (before) => {
    await prepare(before);
    const [voided, accepted] = await inOrder((slow) => remove(page(0), pessoa, slow), () => accept(token, email, codigo));
    expect([voided.status, accepted.status]).toEqual([200, 410]);
    expect(await outcome()).toEqual({ aceito: false, anulado: true });
    expect(await rolesOf(pessoa)).toEqual([]);
    expect(await owner`select from "user" where email = ${email}`).toHaveLength(0);
  });
});

const waiting = async () => (await owner`select from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()`).length;

/** Both reach for what the owner holds, `one` ahead of `two`, and go on in that order. */
async function inLineFor<A, B>(pessoa: string, one: () => Promise<A>, two: () => Promise<B>): Promise<[A, B]> {
  let answers: [Promise<A>, Promise<B>] | undefined;
  await owner.begin(async (tx) => {
    await tx`select from pessoas where id = ${pessoa} for update`;
    const ahead = one();
    await expect.poll(waiting, { timeout: 20_000 }).toBe(1);
    answers = [ahead, two()];
    await expect.poll(waiting, { timeout: 20_000 }).toBe(2);
  });
  return Promise.all(answers as [Promise<A>, Promise<B>]);
}

const invites = async () => {
  const rows = await owner`select aceito_em is not null as aceito, anulado_em is not null as anulado from convites where arena_id = ${arena.id}`;
  return rows.map(({ aceito, anulado }) => (aceito ? "aceito" : anulado ? "anulado" : "aberto")).toSorted();
};

describe("inviting the same manager again while the person accepts (A-74)", () => {
  let email: string;
  let pessoa: string;
  let token: string;
  let codigo: string;
  beforeEach(async () => {
    email = `${randomUUID()}@exemplo.example`;
    pessoa = await makeRecord(arena);
    await owner`update pessoas set email_contato = ${email} where id = ${pessoa}`;
    token = await makeToken(arena, pessoa, "gestor");
    codigo = await asAuth({}, (tx) => createCode(tx, env, ["aceitar_convite", hashOf(token), email], null));
  });
  const again = () =>
    page(0).call("POST /:arena/gestor/equipe", { params: { arena: arena.slug }, body: { acao: "convidar", nome: "Nome Corrigido", email, maior_de_18: true, senha: PASSWORD } });

  it("accepted first: whoever invites waits, and hears that the person already has this access", async () => {
    const [accepted, invited] = await inLineFor(pessoa, () => accept(token, email, codigo), again);
    expect(accepted.status).toBe(200);
    expect(invited).toMatchObject({ status: 409, body: { erro: refusals.ja_tem_acesso } });
    expect(await rolesOf(pessoa)).toEqual(["gestor"]);
    expect(await invites()).toEqual(["aceito"]);
  });

  it("invited first: the link from before no longer opens, and the new one is good", async () => {
    const [invited, accepted] = await inLineFor(pessoa, again, () => accept(token, email, codigo));
    expect([invited.status, accepted.status]).toEqual([200, 410]);
    expect(await rolesOf(pessoa)).toEqual([]);
    expect(await invites()).toEqual(["aberto", "anulado"]);
    expect(await owner`select nome from pessoas where id = ${pessoa}`).toEqual([{ nome: "Nome Corrigido" }]);
  });
});

/** Whether the link in the message to that address still opens. */
const opens = async (email: string) => {
  const token = /\/convite\/([\w-]+)$/m.exec(mailTo(email)[0]?.text ?? "")?.[1] ?? "";
  return (await browser().call("GET /:arena/convites/:token", { params: { arena: arena.slug, token } })).status;
};

describe("the first manager, invited again by Nexa", () => {
  let panel: Browser;
  let pessoa: string;
  let token: string;
  beforeEach(async () => {
    ({ page: panel } = await nexaSignedIn(await makeNexa()));
    arena = await makeArena();
    pessoa = await makeRecord(arena);
    token = await makeToken(arena, pessoa, "gestor");
  });
  const again = (email: string, more = {}) => panel.call("PATCH /nexa/arenas/:id", { params: { id: arena.id }, body: { gestor: { nome: "Pessoa Convidada", email } }, env: more });

  it("twice at the same moment: only the last link opens", async () => {
    const [one, two] = [`${randomUUID()}@exemplo.example`, `${randomUUID()}@exemplo.example`];
    const answers = await inOrder((slow) => again(one, slow), () => again(two));
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    expect([await opens(one), await opens(two)]).toEqual([410, 200]);
  });

  describe("at the moment the person accepts the one from before (A-74)", () => {
    const email = `${randomUUID()}@exemplo.example`;
    let codigo: string;
    beforeEach(async () => {
      codigo = await asAuth({}, (tx) => createCode(tx, env, ["aceitar_convite", hashOf(token), email], null));
    });

    it("invited first: the link from before no longer opens, and the new one is good", async () => {
      const [invited, accepted] = await inLineFor(pessoa, () => again(email), () => accept(token, email, codigo));
      expect([invited.status, accepted.status]).toEqual([200, 410]);
      expect(await rolesOf(pessoa)).toEqual([]);
      expect(await opens(email)).toBe(200);
    });

    it("accepted first: they come in, and Nexa hears that the arena has had a manager", async () => {
      const [accepted, invited] = await inLineFor(pessoa, () => accept(token, email, codigo), () => again(email));
      expect(accepted.status).toBe(200);
      expect(await owner`select from arenas where id = ${arena.id} and primeiro_gestor_em is not null`).toHaveLength(1);
      expect(invited).toMatchObject({ status: 409, body: { erro: refusals.ja_teve_gestor } });
      expect(await rolesOf(pessoa)).toEqual(["gestor"]);
    });
  });
});

/** `second` makes it by the route, which leaves the line that says whose it is. */
const makeInvite = async (id: string) => {
  const { body } = await page(1).call("POST /:arena/gestor/pessoas/:id/convite", { params: { arena: arena.slug, id }, body: { papel: "professor" } });
  return String(body.link).split("/").at(-1) ?? "";
};

describe("taking a manager away while an invite they kept is accepted (A-69)", () => {
  let token: string;
  let pessoa: string;
  let use: (more?: object) => Promise<Reply>;

  const withOwnAccount = async () => {
    const codigo = await asAuth({}, (tx) => createCode(tx, env, ["aceitar_convite", hashOf(token), second.conta], second.conta));
    const body = { como: "conta", codigo, senha: OTHER_PASSWORD, maior_de_18: true };
    return (more = {}) => page(1).call("POST /:arena/convites/:token", { params: { arena: arena.slug, token }, body, env: more });
  };
  const prepare = async (whose: "for themselves" | "for someone else") => {
    pessoa = whose === "for themselves" ? second.pessoa : await makeRecord(arena, somePhone());
    token = await makeInvite(pessoa);
    if (whose === "for themselves") {
      use = await withOwnAccount();
      return;
    }
    const email = `${randomUUID()}@exemplo.example`;
    const codigo = await asAuth({}, (tx) => createCode(tx, env, ["aceitar_convite", hashOf(token), email], null));
    use = (more) => accept(token, email, codigo, more);
  };
  const outcome = async () =>
    only(await owner`select aceito_em is not null as aceito, anulado_em is not null as anulado from convites where token_hash = ${hashOf(token)}`);

  it.each(["for themselves", "for someone else"] as const)("accepted first: that access stays, and they are no longer a manager (%s)", async (whose) => {
    await prepare(whose);
    const [accepted, removed] = await inOrder((slow) => use(slow), () => remove(page(0), second.pessoa));
    expect([accepted.status, removed.status]).toEqual([200, 200]);
    expect(await outcome()).toEqual({ aceito: true, anulado: false });
    expect(await rolesOf(pessoa)).toEqual(["professor"]);
    expect(await managers()).toBe(1);
  });

  it.each(["for themselves", "for someone else"] as const)("taken away first: nobody comes in (%s)", async (whose) => {
    await prepare(whose);
    const [removed, accepted] = await inOrder((slow) => remove(page(0), second.pessoa, slow), () => use());
    expect([removed.status, accepted.status]).toEqual([200, 410]);
    expect(await outcome()).toEqual({ aceito: false, anulado: true });
    expect(await rolesOf(pessoa)).toEqual([]);
    expect(await managers()).toBe(1);
  });

  it("neither waits for the other when they use the invite of another manager with their own account", async () => {
    // Accepting holds the invite and then looks at the links of this account, one of which is being taken away.
    pessoa = await makeRecord(arena, somePhone());
    token = await makeToken(arena, pessoa, "gestor");
    use = await withOwnAccount();
    const [accepted, removed] = await inOrder((slow) => use(slow), () => remove(page(0), second.pessoa), "logins_telefone:INSERT");
    expect([accepted.status, removed.status]).toEqual([410, 200]);
    expect(await outcome()).toEqual({ aceito: false, anulado: true });
    expect(await rolesOf(pessoa)).toEqual([]);
  });
});

const affected = ({ body }: Reply) => body.sem_acesso;

describe("a temporary password in the hands of the manager who is taken away (A-73)", () => {
  let student: Person;
  const makeProvisional = (more = {}) => page(1).call("POST /:arena/gestor/pessoas/:id/senha-provisoria", { params: { arena: arena.slug, id: student.pessoa }, env: more });
  const passwordOf = async () => only(await owner<{ password: string }[]>`select password from account where "userId" = ${student.conta}`).password;
  const statusOf = async () => only(await owner`select "emailVerified" as confirmado from "user" where id = ${student.conta}`);
  beforeEach(async () => {
    student = await makePerson(arena, "aluno", "sem e-mail");
  });

  it("made first: the removal waits, and ends it", async () => {
    const [made, removed] = await inOrder((slow) => makeProvisional(slow), () => remove(page(0), second.pessoa));
    expect([made.status, removed.status]).toEqual([200, 200]);
    expect(affected(removed)).toMatchObject([{ pessoa_id: student.pessoa, precisa: "provisoria" }]);
    expect(await passwordOf()).toBe("");
    expect((await browser().call("POST /entrar", { body: { login: student.telefone, senha: made.body.senha, arena: arena.slug } })).status).toBe(401);
  });

  it("taken away first: it waits, and is refused", async () => {
    const before = await passwordOf();
    const [removed, made] = await inOrder((slow) => remove(page(0), second.pessoa, slow), () => makeProvisional());
    expect(removed.body).toEqual({ ok: true, sem_acesso: [] });
    expect(made.body.erro).toEqual(refusals.provisoria);
    expect(await passwordOf()).toBe(before);
  });

  describe("while an e-mail is being confirmed", () => {
    let phone: Browser;
    let email: string;
    beforeEach(async () => {
      const { body } = await makeProvisional();
      phone = await signedIn(student.telefone, arena.slug, String(body.senha));
      await phone.call("POST /senha/nova", { body: { como: "provisoria", senha: OTHER_PASSWORD } });
      email = `${randomUUID()}@exemplo.example`;
      await phone.call("POST /eu/email/codigo", { body: { senha_atual: OTHER_PASSWORD, email } });
    });
    const confirm = (more = {}) => phone.call("PUT /eu/email", { body: { email, codigo: codeFor(email), senha: PASSWORD }, env: more });

    it("confirmed first: the removal waits, sees it, and ends what the account has here", async () => {
      const [confirmed, removed] = await inOrder((slow) => confirm(slow), () => remove(page(0), second.pessoa), "user:UPDATE");
      expect([confirmed.status, removed.status]).toEqual([200, 200]);
      expect(affected(removed)).toMatchObject([{ pessoa_id: student.pessoa, precisa: "convite" }]);
      expect(await rolesOf(student.pessoa)).toEqual([]);
      expect(await statusOf()).toEqual({ confirmado: true });
      expect((await phone.call("GET /eu/vinculos")).body).toEqual({ vinculos: [] });
    });

    it("taken away first: the code is no longer good, and the account keeps no e-mail", async () => {
      const [removed, confirmed] = await inOrder((slow) => remove(page(0), second.pessoa, slow), () => confirm(), "account:UPDATE");
      expect(affected(removed)).toMatchObject([{ pessoa_id: student.pessoa, precisa: "provisoria" }]);
      expect(confirmed.body.erro).toEqual(refusals.codigo);
      expect(await statusOf()).toEqual({ confirmado: false });
      expect(await passwordOf()).toBe("");
      expect((await phone.call("GET /eu")).status).toBe(401);
    });

    // Accepting with one's own account holds the account and then the invite; so does the removal.
    describe("and then they accept an invite that the manager made", () => {
      let token: string;
      let use: (more?: object) => Promise<Reply>;
      beforeEach(async () => {
        await confirm();
        token = await makeInvite(student.pessoa);
        const codigo = await asAuth({}, (tx) => createCode(tx, env, ["aceitar_convite", hashOf(token), student.conta], student.conta));
        use = (more = {}) => phone.call("POST /:arena/convites/:token", { params: { arena: arena.slug, token }, body: { como: "conta", codigo, senha: OTHER_PASSWORD }, env: more });
      });

      it("accepted first: the removal waits, and ends the new access too", async () => {
        const [accepted, removed] = await inOrder((slow) => use(slow), () => remove(page(0), second.pessoa), "account:UPDATE");
        expect([accepted.status, removed.status]).toEqual([200, 200]);
        expect(affected(removed)).toMatchObject([{ pessoa_id: student.pessoa, precisa: "convite" }]);
        expect(await rolesOf(student.pessoa)).toEqual([]);
      });

      it("taken away first: the invite is no longer good", async () => {
        const [removed, accepted] = await inOrder((slow) => remove(page(0), second.pessoa, slow), () => use());
        expect([removed.status, accepted.status]).toEqual([200, 410]);
        expect(await rolesOf(student.pessoa)).toEqual([]);
      });
    });
  });
});

describe("a removed manager", () => {
  it("cannot finish a promotion that was waiting", async () => {
    const student = await makePerson(arena);
    const [removed, promoted] = await inOrder((slow) => remove(page(0), second.pessoa, slow), () => promote(page(1), student.pessoa));
    expect([removed.status, promoted.status]).toEqual([200, 403]);
    expect(await rolesOf(student.pessoa)).toEqual(["aluno"]);
  });
});
