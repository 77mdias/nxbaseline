import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCode } from "@/server/auth/codes";
import { asAuth } from "../db/connection";
import { hashOf, makeArena, makePerson as makeRecord, owner, somePhone } from "../db/fixtures";
import { type Browser, browser, env, type Reply } from "./client";
import { codeFor, mail, mailTo } from "./mail";
import { type Arena, emailOf, enter, freshCode, makeNexa, makePerson, makeToken, nexaSignedIn, OTHER_PASSWORD, PASSWORD, type Person, signedIn } from "./people";

vi.mock("@/server/email", async (original) => ({ ...(await original()), sendEmailTo: (await import("./mail")).mail }));

/*
 * A message that does not go out: the answer is the one of a message that did, what was saved stays saved, and the log
 * says only that it failed. Each case runs twice, for two people alike, and only the sending changes.
 */

let arena: Arena;
let manager: Browser;
let nexa: Awaited<ReturnType<typeof makeNexa>>;
let panel: Browser;
let uri: string;
beforeEach(async () => {
  arena = await makeArena();
  manager = await signedIn((await makePerson(arena, "gestor")).email);
  nexa = await makeNexa();
  ({ page: panel, uri } = await nexaSignedIn(nexa));
});
afterEach(() => void vi.restoreAllMocks());

type Case = {
  route: string;
  /** Prepares and makes the request. `secrets` is what must not be in the log. */
  run: (person: Person, page: Browser, email: string) => Promise<{ reply: Reply; secrets: string[] }>;
  /** What the request had to save, whether or not the message arrived. */
  saved: (person: Person, email: string) => Promise<unknown>;
};

const rolesOf = ({ pessoa }: Person) => owner`select papel from vinculos where pessoa_id = ${pessoa} and situacao = 'ativo' order by papel`;
const codesOf = async ({ conta }: Person) => (await owner`select from verification where conta_id = ${conta}`).length;

const openInvites = async (_person: unknown, email: string) => (await owner`select from convites c join pessoas p on p.id = c.pessoa_id where p.email_contato = ${email} and c.anulado_em is null`).length;
const tokenIn = (email: string) => /convite\/([\w-]+)/.exec(mailTo(email)[0]?.text ?? "")?.[1] ?? "no link";

const cases: Case[] = [
  {
    route: "POST /senha/codigo",
    run: async ({ email }) => ({ reply: await browser().call("POST /senha/codigo", { body: { email } }), secrets: [email, codeFor(email)] }),
    saved: codesOf,
  },
  {
    route: "POST /eu/email/codigo",
    run: async (_person, page, email) => ({ reply: await page.call("POST /eu/email/codigo", { body: { senha_atual: PASSWORD, email } }), secrets: [email, codeFor(email)] }),
    saved: codesOf,
  },
  {
    route: "PUT /eu/email, which tells the old address",
    run: async (person, page, email) => {
      mail.mockResolvedValueOnce();
      await page.call("POST /eu/email/codigo", { body: { senha_atual: PASSWORD, email } });
      const codigo = codeFor(email);
      return { reply: await page.call("PUT /eu/email", { body: { email, codigo, senha: OTHER_PASSWORD } }), secrets: [person.email, email, codigo] };
    },
    saved: async ({ conta }, email) => ({ changed: (await emailOf(conta)) === email, enters: (await enter(browser(), email, OTHER_PASSWORD)).status }),
  },
  {
    route: "POST /:arena/convites/:token/codigo, for a new account",
    run: async (_person, _page, email) => {
      const token = await makeToken(arena, await makeRecord(arena, somePhone()));
      const reply = await browser().call("POST /:arena/convites/:token/codigo", { params: { arena: arena.slug, token }, body: { email } });
      return { reply, secrets: [email, codeFor(email), token] };
    },
    saved: async (_person, email) => (await owner`select from "user" where email = ${email}`).length,
  },
  {
    route: "POST /:arena/convites/:token/codigo, for an account that exists",
    run: async (person, page) => {
      // The masked address in the answer has the first and the last letter.
      const address = `n${randomUUID()}o@exemplo.example`;
      await owner`update "user" set email = ${address} where id = ${person.conta}`;
      const token = await makeToken(arena, await makeRecord(arena, somePhone()));
      const reply = await page.call("POST /:arena/convites/:token/codigo", { params: { arena: arena.slug, token }, body: {} });
      return { reply, secrets: [address, codeFor(address), token] };
    },
    saved: codesOf,
  },
  {
    route: "POST /:arena/gestor/equipe, inviting",
    run: async (_person, _page, email) => {
      const reply = await manager.call("POST /:arena/gestor/equipe", { params: { arena: arena.slug }, body: { acao: "convidar", nome: "Pessoa Convidada", email, maior_de_18: true, senha: PASSWORD } });
      return { reply, secrets: [email, "Pessoa Convidada", tokenIn(email)] };
    },
    saved: openInvites,
  },
  {
    route: "POST /:arena/gestor/equipe, promoting, which goes through the queue",
    run: async ({ pessoa, email }) => ({
      reply: await manager.call("POST /:arena/gestor/equipe", { params: { arena: arena.slug }, body: { acao: "promover", pessoa_id: pessoa, senha: PASSWORD } }),
      secrets: [email],
    }),
    saved: rolesOf,
  },
  {
    route: "POST /:arena/convites/:token, as a manager, which goes through the queue",
    run: async ({ pessoa, conta, email }, page) => {
      const token = await makeToken(arena, pessoa, "gestor");
      const codigo = await asAuth({}, (tx) => createCode(tx, env, ["aceitar_convite", hashOf(token), conta], conta));
      const body = { como: "conta", codigo, senha: OTHER_PASSWORD, maior_de_18: true };
      return { reply: await page.call("POST /:arena/convites/:token", { params: { arena: arena.slug, token }, body }), secrets: [email, codigo, token] };
    },
    saved: rolesOf,
  },
  {
    route: "POST /nexa/arenas, inviting the first manager",
    run: async (_person, _page, email) => {
      const slug = `arena-${randomUUID().slice(0, 8)}`;
      const body = { organizacao: { tipo: "nova", nome: "Organização Exemplo", plano: "pro" }, nome: "Arena Exemplo", slug, gestor: { nome: "Pessoa Convidada", email } };
      const reply = await panel.call("POST /nexa/arenas", { body });
      // What was made has its own ids and dates.
      return { reply: { ...reply, body: Object.fromEntries(Object.keys(reply.body.arena as object).map((name) => [name, true])) }, secrets: [email, slug, "Pessoa Convidada", tokenIn(email)] };
    },
    saved: openInvites,
  },
  {
    route: "PATCH /nexa/arenas/:id, inviting again",
    run: async (_person, _page, email) => {
      const { id, slug } = await makeArena();
      const reply = await panel.call("PATCH /nexa/arenas/:id", { params: { id }, body: { gestor: { nome: "Pessoa Convidada", email } } });
      return { reply: { ...reply, body: Object.fromEntries(Object.keys(reply.body.arena as object).map((name) => [name, true])) }, secrets: [email, slug, "Pessoa Convidada", tokenIn(email)] };
    },
    saved: openInvites,
  },
  {
    route: "POST /nexa/contas/trocar-email, which tells the old address",
    run: async (person, _page, email) => {
      const codigo = await freshCode(nexa, uri);
      const reply = await panel.call("POST /nexa/contas/trocar-email", { body: { email_atual: person.email, email_novo: email, motivo: "perdeu_acesso", codigo } });
      return { reply, secrets: [person.email, email, codigo] };
    },
    saved: async ({ conta }, email) => (await emailOf(conta)) === email,
  },
];

describe("a message that fails", () => {
  it.each(cases)("$route: same answer, same data, nothing in the log", async ({ run, saved }) => {
    const lines = vi.spyOn(console, "log").mockImplementation(() => {});
    const results = [];
    for (const works of [true, false]) {
      const person = await makePerson(arena);
      const page = await signedIn(person.email);
      // The masked address in the answer is the same for both.
      const email = `n${randomUUID()}o@exemplo.example`;
      if (!works) {
        mail.mockImplementation(async (_env, { to, text }) => Promise.reject(new Error(`refused: ${to} ${text}`)));
        vi.spyOn(env.TAREFAS, "sendBatch").mockRejectedValue(new Error(`refused: ${person.email}`));
      }
      const { reply, secrets } = await run(person, page, email);
      mail.mockImplementation(async () => {});
      const { status, body } = reply;
      results.push({ status, body, headers: [...reply.headers.keys()], saved: await saved(person, email) });
      const written = JSON.stringify(lines.mock.calls);
      expect(written.includes("falhou")).toBe(!works);
      for (const secret of secrets) expect(written).not.toContain(secret);
    }
    expect(results[0]?.status).toBe(200);
    expect(results[1]).toEqual(results[0]);
  });
});
