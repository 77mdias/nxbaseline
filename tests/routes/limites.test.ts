import crypto, { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refusals } from "@/contracts/acesso";
import { makeArena, owner } from "../db/fixtures";
import { browser } from "./client";
import { type Arena, enter, makePerson, PASSWORD, type Person } from "./people";

let arena: Arena;
let person: Person;
beforeEach(async () => {
  arena = await makeArena();
  person = await makePerson(arena);
});
afterEach(() => void vi.restoreAllMocks());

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

  it("counts a phone apart in each arena: errors in B never show in A", async () => {
    const other = await makeArena();
    for (let time = 0; time < 5; time++) await enter(browser(), person.telefone, "errada", other.slug);
    expect((await enter(browser(), person.telefone, "errada", other.slug)).status).toBe(429);
    expect((await enter(browser(), person.telefone, PASSWORD, arena.slug)).status).toBe(200);
  });

  it("opens again after 15 minutes, and Cloudflare may close the door before", async () => {
    const page = browser();
    for (let time = 0; time < 5; time++) await enter(page, person.email, "errada");
    await owner`update tentativas_login set janela_inicio = janela_inicio - interval '15 minutes'`;
    expect((await enter(page, person.email, PASSWORD)).status).toBe(200);

    const closed = { ENTRY_LIMIT_IP: { limit: async () => ({ success: false }) } };
    const { status, headers } = await browser().call("POST /entrar", { body: { login: person.email, senha: PASSWORD }, env: closed });
    expect({ status, wait: headers.get("Retry-After") }).toEqual({ status: 429, wait: "60" });
  });
});
