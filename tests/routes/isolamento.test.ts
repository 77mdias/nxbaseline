import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { type AccessRoute, accessRoutes } from "@/contracts/acesso";
import { api } from "@/server/api";
import { listRoutes } from "@/server/api/access";
import { makeArena, makePerson as makeRecord, owner, somePhone } from "../db/fixtures";
import { type Browser, browser } from "./client";
import { type Arena, makePerson, makeToken, PASSWORD, type Person, signedIn } from "./people";

/* TA-10 and TA-11 on every route of an arena. The list is the real one, so a new route is already here. */

const ofManager = listRoutes(api)
  .filter(({ path, roles }) => path.startsWith("/api/v1/:arena/") && roles?.includes("gestor"))
  .map(({ method, path }) => `${method} ${path.replace("/api/v1", "")}`)
  .filter((route): route is AccessRoute => route in accessRoutes);

/** The only one that is also for the other roles. */
const PRIVACY = "GET /:arena/privacidade";

let here: Arena;
let there: Arena;
let manager: Person;
let student: Person;
let page: Browser;
let other: Person;
beforeEach(async () => {
  [here, there] = await Promise.all([makeArena(), makeArena()]);
  [manager, student] = await Promise.all([makePerson(here, "gestor"), makePerson(here)]);
  // Someone the other arena could do everything with.
  other = await makePerson(there, "gestor");
  await makeToken(there, await makeRecord(there, somePhone()), "gestor");
  page = await signedIn(manager.email);
});

/** Everything the other arena has, to see that nothing moved. */
const everything = async (arena: Arena) =>
  JSON.stringify(
    await owner`
      select (select jsonb_agg(p order by p.id) from pessoas p where p.arena_id = ${arena.id}) as pessoas,
        (select jsonb_agg(v order by v.id) from vinculos v where v.arena_id = ${arena.id}) as vinculos,
        (select jsonb_agg(c order by c.id) from convites c where c.arena_id = ${arena.id}) as convites,
        (select jsonb_agg(a order by a.id) from auditoria a where a.arena_id = ${arena.id}) as auditoria`,
  );

const request = (from: Browser, route: AccessRoute, arena: Arena, id: string) =>
  from.call(route, {
    params: { arena: arena.slug, id, pessoa_id: id },
    ...(route.startsWith("POST") ? { body: { papel: "professor", acao: "promover", pessoa_id: id, senha: PASSWORD } } : {}),
  });

describe("the routes of a manager", () => {
  it("are all here", () => expect(ofManager).toHaveLength(6));

  it.each(ofManager)("%s: with an id of another arena, nothing comes back and nothing changes", async (route) => {
    const before = await everything(there);
    for (const id of [other.pessoa, other.conta]) {
      const { status, body } = await request(page, route, here, id);
      // These two have no id of anyone in the request, so they answer about this arena.
      expect(["GET /:arena/gestor/equipe", PRIVACY].includes(route) ? [200] : [404, 409]).toContain(status);
      // Exactly like someone who does not exist.
      expect({ status, erro: body.erro }).toEqual({ status, erro: (await request(page, route, here, randomUUID())).body.erro });
      for (const secret of [other.pessoa, other.conta, other.email, other.telefone, there.slug]) expect(JSON.stringify(body)).not.toContain(secret);
    }
    expect(await everything(there)).toBe(before);
  });

  it.each(ofManager)("%s: a session of arena A in the path of B is refused", async (route) => {
    const before = await everything(there);
    for (const id of [other.pessoa, manager.pessoa]) expect((await request(page, route, there, id)).body.erro?.codigo).toBe("sem_permissao");
    expect(await everything(there)).toBe(before);
  });

  it.each(ofManager)("%s: a student gets 403 where it is not for them, nobody gets 401, and a manager who left gets 403 at once", async (route) => {
    expect((await request(await signedIn(student.email), route, here, student.pessoa)).status).toBe(route === PRIVACY ? 200 : 403);
    expect((await request(browser(), route, here, student.pessoa)).status).toBe(401);
    await owner`update vinculos set situacao = 'inativo' where pessoa_id = ${manager.pessoa}`;
    expect((await request(page, route, here, student.pessoa)).status).toBe(403);
  });
});
