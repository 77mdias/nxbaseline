import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeArena, owner } from "../db/fixtures";
import { type Browser, browser, type Reply } from "./client";
import { codeFor, mail } from "./mail";
import { type Arena, emailOf, enter, makePerson, OTHER_PASSWORD, PASSWORD, type Person, signedIn } from "./people";

vi.mock("@/server/email", async (original) => ({ ...(await original()), sendEmailTo: (await import("./mail")).mail }));

/*
 * A message that does not go out: the answer is the one of a message that did, what was saved stays saved, and the log
 * says only that it failed. Each case runs twice, for two people alike, and only the sending changes.
 */

let arena: Arena;
beforeEach(async () => {
  arena = await makeArena();
});
afterEach(() => void vi.restoreAllMocks());

type Case = {
  route: string;
  /** Prepares and makes the request. `secrets` is what must not be in the log. */
  run: (person: Person, page: Browser, email: string) => Promise<{ reply: Reply; secrets: string[] }>;
  /** What the request had to save, whether or not the message arrived. */
  saved: (person: Person, email: string) => Promise<unknown>;
};

const codesOf = async ({ conta }: Person) => (await owner`select from verification where conta_id = ${conta}`).length;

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
      if (!works) mail.mockImplementation(async (_env, { to, text }) => Promise.reject(new Error(`refused: ${to} ${text}`)));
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
