import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { requireRole, type Role } from "@/server/api/access";
import type { ApiEnv } from "@/server/env";
import { asApp } from "../db/connection";
import { makeArena, makeLink, makePerson as makeRecord, owner } from "../db/fixtures";
import { vinculos } from "@/server/db/schema";
import { type Browser, env, HOST, NEXA_HOST, nexaBrowser } from "./client";
import { ageSessions, type Arena, copyOf, enter, makeNexa, makePerson, PASSWORD, type Person, signedIn } from "./people";

/** The check every route of an arena goes through, on routes made only for this test. */
const app = new Hono<ApiEnv>();
const open = (path: string, ...roles: [Role, ...Role[]]) => app.get(path, requireRole(...roles), (c) => c.json(c.var.acesso ?? {}));
open("/conta", "conta");
open("/nexa", "nexa");
open("/:arena/gestor", "gestor");
open("/:arena/aluno", "aluno");
open("/:arena/quadra", "gestor", "professor");

async function visit(page: Browser, path: string, host = HOST) {
  const headers = { Cookie: [...page.jar].map(([name, value]) => `${name}=${value}`).join("; ") };
  const response = await app.request(host + path, { headers }, env);
  const body = (await response.json()) as { papel?: string; arenaId?: string; erro?: { codigo: string } };
  return body.erro?.codigo ?? body;
}

let arena: Arena;
let other: Arena;
let person: Person;
beforeEach(async () => {
  [arena, other] = await Promise.all([makeArena(), makeArena()]);
  person = await makePerson(arena);
});

/** The manager of the arena promotes the person, as the app does. */
const promote = (person_: Person) =>
  asApp({ arenaId: arena.id }, (tx) => tx.insert(vinculos).values({ arena_id: arena.id, pessoa_id: person_.pessoa, conta_id: person_.conta, papel: "gestor" }));

describe("a session", () => {
  it("of arena A is refused in the path of arena B, whatever the role there", async () => {
    const manager = await makePerson(arena, "gestor");
    const page = await signedIn(manager.email);
    expect(await visit(page, `/${arena.slug}/gestor`)).toEqual({ arenaId: arena.id, papel: "gestor" });
    for (const path of ["gestor", "aluno", "quadra"]) expect(await visit(page, `/${other.slug}/${path}`)).toBe("sem_permissao");
    expect(await visit(page, "/nao-existe/gestor")).toBe("sem_permissao");
  });

  it("of a student is refused in the routes of a manager (TA-11)", async () => {
    const page = await signedIn(person.email);
    expect(await visit(page, `/${arena.slug}/aluno`)).toEqual({ arenaId: arena.id, papel: "aluno" });
    expect(await visit(page, `/${arena.slug}/gestor`)).toBe("sem_permissao");
  });

  it("has in each arena only the role the person has there, and loses it at the next request", async () => {
    await makeLink(other, await makeRecord(other), person.conta, "gestor");
    const page = await signedIn(person.email);
    expect(await visit(page, `/${other.slug}/gestor`)).toEqual({ arenaId: other.id, papel: "gestor" });
    expect(await visit(page, `/${other.slug}/aluno`)).toBe("sem_permissao");
    expect(await visit(page, `/${arena.slug}/gestor`)).toBe("sem_permissao");

    await owner`update vinculos set situacao = 'inativo' where conta_id = ${person.conta} and arena_id = ${other.id}`;
    expect(await visit(page, `/${other.slug}/gestor`)).toBe("sem_permissao");
    expect(await visit(page, `/${arena.slug}/aluno`)).toEqual({ arenaId: arena.id, papel: "aluno" });
    expect((await page.call("GET /eu/vinculos")).body.vinculos).toHaveLength(1);
  });

  it("stops at the next request when it is ended somewhere else", async () => {
    const page = await signedIn(person.email);
    expect(await visit(page, "/conta")).toEqual({});
    await owner`delete from session where "userId" = ${person.conta}`;
    expect(await visit(page, "/conta")).toBe("sem_sessao");
  });
});

describe("the routes of a manager", () => {
  it("ask for a sign-in of the last 7 days, and the rest of the person goes on", async () => {
    await promote(person);
    const page = await signedIn(person.email);
    await ageSessions(person.conta, 6);
    expect(await visit(page, `/${arena.slug}/gestor`)).toEqual({ arenaId: arena.id, papel: "gestor" });
    await ageSessions(person.conta, 2);
    expect(await visit(page, `/${arena.slug}/gestor`)).toBe("sem_sessao");
    expect(await visit(page, `/${arena.slug}/aluno`)).toEqual({ arenaId: arena.id, papel: "aluno" });
    expect((await page.call("GET /eu")).status).toBe(200);
    expect(await visit(await signedIn(person.email), `/${arena.slug}/gestor`)).toEqual({ arenaId: arena.id, papel: "gestor" });
  });

  it("ask whoever was promoted with an old session to sign in again", async () => {
    const page = await signedIn(person.email);
    await ageSessions(person.conta, 8);
    await promote(person);
    expect(await visit(page, `/${arena.slug}/gestor`)).toBe("sem_sessao");
  });

  it("let an old session in only with the other role, where a route takes both", async () => {
    const teacher = await makePerson(arena, "professor");
    await promote(teacher);
    const page = await signedIn(teacher.email);
    expect(await visit(page, `/${arena.slug}/quadra`)).toMatchObject({ papel: "gestor" });
    await ageSessions(teacher.conta, 8);
    expect(await visit(page, `/${arena.slug}/quadra`)).toMatchObject({ papel: "professor" });
  });
});

describe("the panel of Nexa", () => {
  it("does not open with the password alone, nor to anyone from an arena", async () => {
    const page = nexaBrowser();
    expect((await enter(page, (await makeNexa()).email, PASSWORD)).status).toBe(200);
    const manager = await signedIn((await makePerson(arena, "gestor")).email);
    for (const visitor of [page, copyOf(manager, nexaBrowser())]) expect(await visit(visitor, "/nexa", NEXA_HOST)).toBe("sem_sessao");
  });
});
