import crypto from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { passwordProblem, type PasswordOwner } from "@/server/auth/password-rules";

afterEach(() => void vi.restoreAllMocks());

describe("the hash of a password", () => {
  it("has the cost the OWASP asks for written in it, and another salt each time", async () => {
    const [one, other] = await Promise.all([hashPassword("areia"), hashPassword("areia")]);
    expect(one).toMatch(/^scrypt\$16384\$8\$5\$[\w-]{22}\$[\w-]{43}$/);
    expect(other).not.toBe(one);
  });

  it("opens only with the same password, however the accents were typed", async () => {
    const hash = await hashPassword("ação na areia");
    expect(await verifyPassword(hash, "ação na areia".normalize("NFD"))).toBe(true);
    expect(await verifyPassword(hash, "acao na areia")).toBe(false);
  });

  it("goes on opening one saved with another cost", async () => {
    const salt = Buffer.from("salt for this test");
    const key = crypto.scryptSync("areia", salt, 32, { N: 1024, r: 8, p: 1 });
    expect(await verifyPassword(`scrypt$1024$8$1$${salt.toString("base64url")}$${key.toString("base64url")}`, "areia")).toBe(true);
  });

  it("costs the same single calculation when there is nothing to compare with", async () => {
    const scrypt = vi.spyOn(crypto, "scrypt");
    for (const hash of [null, undefined, "", "hash antigo", "scrypt$x"]) {
      scrypt.mockClear();
      expect(await verifyPassword(hash, "areia")).toBe(false);
      expect(scrypt).toHaveBeenCalledOnce();
      expect(scrypt.mock.calls[0]?.[3]).toEqual({ N: 16384, r: 8, p: 5 });
    }
  });
});

describe("a new password", () => {
  const owner: PasswordOwner = { perfil: "pessoa", email: "marina.sol@exemplo.example", arenas: ["Arena São João", "arena-sao-joao", "Quadra 10"] };
  const problem = (senha: string, more: Partial<PasswordOwner> = {}) => passwordProblem(senha, { ...owner, ...more });

  it.each([
    ["on the list", "password"],
    ["on the list, with capital letters and signs", "Beach-Tennis!"],
    ["a common word in Portuguese with the year", "flamengo2026"],
    ["a short common word with a number", "senha12345678"],
    ["a row of keys", "1q2w3e4r5t6y"],
    ["a row of numbers, as long as the one of Nexa has to be", "123456789012345"],
    ["the same few characters", "abababababab"],
    ["the name of the arena", "arena são joão"],
    ["the address of the arena with a number", "ArenaSaoJoao2026"],
    ["the e-mail", "marina.sol@exemplo.example"],
    ["what comes before the @", "marinasol99"],
    ["a phone", "(11) 90000-0000"],
    ["a phone without the area code", "900000000"],
  ])("cannot be %s", (_case, senha) => expect(problem(senha)).toBe("senha_comum"));

  it.each(["rede azul", "quadra 7 ao sol", "joaozinho da areia", "Marina joga as 7"])("may be %s, with no rule about kinds of character", (senha) => expect(problem(senha)).toBeNull());

  it("has 12 characters for a manager and 15 for Nexa", () => {
    expect(problem("rede alta 9", { perfil: "gestor" })).toBe("senha_curta_gestor");
    expect(problem("rede alta 99", { perfil: "gestor" })).toBeNull();
    expect(problem("rede alta 9999", { perfil: "nexa" })).toBe("senha_curta_nexa");
    expect(problem("rede alta 99999", { perfil: "nexa" })).toBeNull();
  });

  it("works for who has neither e-mail nor arena yet", () => {
    expect(problem("rede azul", { email: null, arenas: [] })).toBeNull();
    // Only a number: without it nothing is left, and nothing is not a name.
    expect(problem("7391846250173", { email: null, arenas: [""] })).toBeNull();
  });
});
