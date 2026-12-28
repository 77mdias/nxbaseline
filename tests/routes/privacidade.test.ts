import { beforeEach, expect, it } from "vitest";
import { ROLES } from "@/contracts/acesso";
import { makeArena, makeLink, makePerson as makeRecord, owner } from "../db/fixtures";
import { type Browser, browser, nexaBrowser } from "./client";
import { ageSessions, type Arena, copyOf, makePerson, signedIn } from "./people";

/* A-81: who decides about the data of the person, for whoever has a role in the arena. */

const DATA = { cnpj: "11222333000181", contato_privacidade: "privacidade@exemplo.example" };

let arena: Arena;
let other: Arena;
beforeEach(async () => {
  [arena, other] = await Promise.all([makeArena(), makeArena()]);
  // The address is there to be seen if it ever comes out.
  await owner`update arenas set ${owner({ ...DATA, endereco: "Rua Exemplo, 1" })} where id = ${arena.id}`;
});

const see = (page: Browser, { slug }: Arena = arena) => page.call("GET /:arena/privacidade", { params: { arena: slug } });
const nameOf = ({ slug }: Arena) => ({ slug, nome: "Arena de Teste" });

it.each(ROLES)("%s reads it, and nothing else of the arena", async (papel) => {
  const { status, body } = await see(await signedIn((await makePerson(arena, papel)).email));
  expect({ status, body }).toEqual({ status: 200, body: { arena: nameOf(arena), ...DATA } });
});

it("is of the arena in the path, and what is missing there is null", async () => {
  const person = await makePerson(arena);
  await makeLink(other, await makeRecord(other), person.conta, "professor");
  const page = await signedIn(person.email);
  expect((await see(page, other)).body).toEqual({ arena: nameOf(other), cnpj: null, contato_privacidade: null });
  expect((await see(page)).body).toEqual({ arena: nameOf(arena), ...DATA });
});

it("is refused without an active link in that arena, and without a session", async () => {
  const [stranger, person] = await Promise.all([makePerson(other, "gestor"), makePerson(arena)]);
  expect(await see(await signedIn(stranger.email))).toMatchObject({ status: 403, body: { erro: { codigo: "sem_permissao" } } });

  const page = await signedIn(person.email);
  await owner`update vinculos set situacao = 'inativo' where pessoa_id = ${person.pessoa}`;
  expect(await see(page)).toMatchObject({ status: 403, body: { erro: { codigo: "sem_permissao" } } });
  expect(await see(browser())).toMatchObject({ status: 401, body: { erro: { codigo: "sem_sessao" } } });
});

it("asks who is only a manager for a sign-in of the last 7 days", async () => {
  const manager = await makePerson(arena, "gestor");
  const page = await signedIn(manager.email);
  await ageSessions(manager.conta, 8);
  expect(await see(page)).toMatchObject({ status: 401, body: { erro: { codigo: "sem_sessao" } } });
});

it("does not exist at the address of Nexa", async () => {
  const page = await signedIn((await makePerson(arena)).email);
  expect(await see(copyOf(page, nexaBrowser()))).toMatchObject({ status: 404, body: { erro: { codigo: "nao_encontrado" } } });
});
