import crypto, { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refusals } from "@/contracts/acesso";
import { makeArena, owner } from "../db/fixtures";
import { keyedHash } from "@/server/auth/hash";
import { browser, env } from "./client";
import { type Arena, enter, makePerson, PASSWORD, type Person } from "./people";

let arena: Arena;
let person: Person;
beforeEach(async () => {
  arena = await makeArena();
  person = await makePerson(arena);
});
afterEach(() => void vi.restoreAllMocks());

const nobody = () => `${randomUUID()}@exemplo.example`;

describe("the limit of errors", () => {
  it.each([["an account", () => person.email], ["no account", () => `${randomUUID()}@exemplo.example`]])("closes %s after 5, for whoever tries, and says how long to wait", async (_case, login) => {
    const typed = login();
    const errors = [];
    for (let time = 0; time < 5; time++) errors.push((await enter(browser(), typed, "errada")).status);
    expect(errors).toEqual([401, 401, 401, 401, 401]);
    const scrypt = vi.spyOn(crypto, "scrypt");
    // Not even the right password goes on.
    const blocked = await enter(browser(), typed, PASSWORD);
    expect(blocked).toMatchObject({ status: 429, body: { erro: refusals.tentativas } });
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(14 * 60);
    expect(Number(blocked.headers.get("Retry-After"))).toBeLessThanOrEqual(15 * 60);
    expect(scrypt).not.toHaveBeenCalled();
  });

  it("holds when the tries come all at once", async () => {
    const scrypt = vi.spyOn(crypto, "scrypt");
    const statuses = await Promise.all(Array.from({ length: 9 }, async () => (await enter(browser(), person.email, "errada")).status));
    expect(statuses.toSorted()).toEqual([401, 401, 401, 401, 401, 429, 429, 429, 429]);
    expect(scrypt).toHaveBeenCalledTimes(5);
  });

  it("closes an address after 20, whatever it types, and the right password does not count", async () => {
    const page = browser();
    for (let time = 0; time < 3; time++) expect((await enter(page, person.email, PASSWORD)).status).toBe(200);
    const statuses = await Promise.all(Array.from({ length: 20 }, async () => (await enter(browser(page.ip), `${randomUUID()}@exemplo.example`, "errada")).status));
    expect(new Set(statuses)).toEqual(new Set([401]));
    expect((await enter(browser(page.ip), person.email, PASSWORD)).status).toBe(429);
    expect((await enter(browser(), person.email, PASSWORD)).status).toBe(200);
  });

  it.each([
    ["two addresses of the same IPv6 customer", "2001:db8:A:b::1", "2001:db8:a:b:ffff:1:2:3", 429],
    ["the short and the whole form", "2001:db8:c::7", "2001:0db8:000c:0000:0000:0000:0000:0007", 429],
    ["an IPv4 and the same one written as IPv6", "192.0.2.41", "::ffff:192.0.2.41", 429],
    ["two IPv6 customers", "2001:db8:d:1::1", "2001:db8:d:2::1", 200],
    ["two IPv4 written as IPv6", "::ffff:192.0.2.51", "::ffff:192.0.2.52", 200],
  ])("counts %s as the network they are from, for errors and for messages", async (_case, one, other, expected) => {
    await Promise.all(Array.from({ length: 20 }, () => enter(browser(one), nobody(), "errada")));
    expect((await enter(browser(other), person.email, PASSWORD)).status).toBe(expected);
    await Promise.all(Array.from({ length: 20 }, () => browser(one).call("POST /senha/codigo", { body: { email: nobody() } })));
    expect((await browser(other).call("POST /senha/codigo", { body: { email: nobody() } })).status).toBe(expected);
  });

  it("gives Cloudflare the network, and keeps the whole address only in the access log", async () => {
    const keys: string[] = [];
    const watched = { ENTRY_LIMIT_IP: { limit: async ({ key }: { key: string }) => ({ success: Boolean(keys.push(key)) }) } };
    for (const ip of ["2001:db8:e:f::9", "2001:db8:e:f:1::"]) await browser(ip).call("POST /entrar", { body: { login: person.email, senha: PASSWORD }, env: watched });
    expect(new Set(keys).size).toBe(1);
    expect(await owner`select host(ip) as ip from registros_acesso where conta_id = ${person.conta} order by quando`).toEqual([{ ip: "2001:db8:e:f::9" }, { ip: "2001:db8:e:f:1::" }]);
  });

  it("counts a phone apart in each arena: errors in B never show in A", async () => {
    const other = await makeArena();
    for (let time = 0; time < 5; time++) await enter(browser(), person.telefone, "errada", other.slug);
    expect((await enter(browser(), person.telefone, "errada", other.slug)).status).toBe(429);
    expect((await enter(browser(), person.telefone, PASSWORD, arena.slug)).status).toBe(200);
  });

  it("opens again after 15 minutes, and Cloudflare may close the door before", async () => {
    const page = browser();
    for (let time = 0; time < 5; time++) await enter(page, person.email, "errada");
    await owner`update tentativas_login set janela_inicio = janela_inicio - interval '15 minutes' where chave_hash = ${keyedHash(env, ["entrar", person.email])}`;
    expect((await enter(page, person.email, PASSWORD)).status).toBe(200);

    const closed = { ENTRY_LIMIT_IP: { limit: async () => ({ success: false }) } };
    const { status, headers } = await browser().call("POST /entrar", { body: { login: person.email, senha: PASSWORD }, env: closed });
    expect({ status, wait: headers.get("Retry-After") }).toEqual({ status: 429, wait: "60" });
  });
});
