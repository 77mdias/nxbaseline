import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { refusals } from "@/contracts/acesso";
import { hashPassword } from "@/server/auth/password";
import { asApp } from "../db/connection";
import { makeArena, owner } from "../db/fixtures";
import { browser } from "./client";
import { type Arena, enter, makePerson, OTHER_PASSWORD, PASSWORD, PASSWORD_HASH, type Person, sessionsOf, signedIn } from "./people";

/** A temporary password. */
const SECRET = "Provis0ria12";
const SECRET_HASH = await hashPassword(SECRET);

let arena: Arena;
let person: Person;
beforeEach(async () => {
  arena = await makeArena();
  person = await makePerson(arena);
});

describe("a temporary password (TA-22)", () => {
  let manager: Person;
  let phoneOnly: Person;
  beforeEach(async () => {
    manager = await makePerson(arena, "gestor");
    phoneOnly = await makePerson(arena, "aluno", "sem e-mail");
  });

  const prepare = (pessoa: string) =>
    asApp({ arenaId: arena.id, contaId: manager.conta }, (tx) => tx.execute(sql`select preparar_provisoria(${pessoa}, ${SECRET_HASH}) as feita`));

  it("opens nothing but the change of password, and tells when it was made", async () => {
    const before = await signedIn(phoneOnly.telefone, arena.slug);
    await prepare(phoneOnly.pessoa);
    expect((await before.call("GET /eu")).status).toBe(401);

    const page = browser();
    expect((await enter(page, phoneOnly.telefone, SECRET, arena.slug)).body).toEqual({ passo: "trocar_senha" });
    const [session] = await sessionsOf(phoneOnly.conta);
    expect(session?.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 24 * 3_600_000);
    for (const route of ["GET /eu", "GET /eu/vinculos"] as const) expect((await page.call(route)).body.erro).toEqual(refusals.trocar_senha);
    for (const [route, body] of [["POST /eu/email/codigo", { senha_atual: SECRET, email: "nova@exemplo.example" }], ["PUT /eu/email", { email: "nova@exemplo.example", codigo: "000000", senha: PASSWORD }]] as const) {
      expect((await page.call(route, { body })).body.erro).toEqual(refusals.trocar_senha);
    }

    expect((await page.call("POST /senha/nova", { body: { como: "provisoria", senha: SECRET } })).body.erro).toEqual(refusals.senha_repetida);
    const { status, body } = await page.call("POST /senha/nova", { body: { como: "provisoria", senha: OTHER_PASSWORD } });
    expect({ status, body }).toMatchObject({ status: 200, body: { passo: "pronto", vinculos: [{ papel: "aluno" }] } });
    expect(Date.now() - Date.parse(String(body.provisoria_gerada_em))).toBeLessThan(60_000);
    expect((await page.call("GET /eu")).status).toBe(200);
    expect((await enter(browser(), phoneOnly.telefone, SECRET, arena.slug)).status).toBe(401);
    expect((await enter(browser(), phoneOnly.telefone, OTHER_PASSWORD, arena.slug)).body).toMatchObject({ provisoria_gerada_em: null });
  });

  it("works once, for 24 hours", async () => {
    await prepare(phoneOnly.pessoa);
    expect((await enter(browser(), phoneOnly.telefone, SECRET, arena.slug)).status).toBe(200);
    expect((await enter(browser(), phoneOnly.telefone, SECRET, arena.slug)).body.erro).toEqual(refusals.provisoria_vencida);

    await prepare(phoneOnly.pessoa);
    await owner`update "user" set provisoria_expira_em = now() where id = ${phoneOnly.conta}`;
    expect((await enter(browser(), phoneOnly.telefone, SECRET, arena.slug)).body.erro).toEqual(refusals.provisoria_vencida);
    expect((await enter(browser(), phoneOnly.telefone, "errada", arena.slug)).body.erro).toEqual(refusals.credencial_na_arena);
  });

  it("only one of two uses at the same moment comes in", async () => {
    await prepare(phoneOnly.pessoa);
    const answers = await Promise.all([1, 2].map(() => enter(browser(), phoneOnly.telefone, SECRET, arena.slug)));
    expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 401]);
    expect(await sessionsOf(phoneOnly.conta)).toHaveLength(1);
  });

  it("a session opened with one stops when the manager makes another, and a normal session cannot use this way", async () => {
    await prepare(phoneOnly.pessoa);
    const page = browser();
    await enter(page, phoneOnly.telefone, SECRET, arena.slug);
    await prepare(phoneOnly.pessoa);
    expect((await page.call("POST /senha/nova", { body: { como: "provisoria", senha: OTHER_PASSWORD } })).status).toBe(401);
    const normal = await signedIn(person.email);
    expect((await normal.call("POST /senha/nova", { body: { como: "provisoria", senha: OTHER_PASSWORD } })).status).toBe(401);
    expect((await owner`select password from account where "userId" = ${person.conta}`)[0]).toEqual({ password: PASSWORD_HASH });
  });
});
