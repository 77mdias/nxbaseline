import { describe, expect, it } from "vitest";
import type { Link } from "@/contracts/acesso";
import { internalPath, lastFirst, readEntryMarks, signInAgainPath, startPath } from "@/lib/entry";

const link = (slug: string, papel: Link["papel"]): Link => ({ arena: { slug, nome: slug }, papel });

describe("the page to go back to", () => {
  it.each(["/arena-exemplo/gestor", "/arena-exemplo/eu/aulas?mes=2027-03", "/arena-exemplo/conta?de=eu"])("accepts %s", (path) =>
    expect(internalPath(path)).toBe(path),
  );

  it.each([
    undefined,
    null,
    "",
    "arena-exemplo/gestor",
    "https://example.com/gestor",
    "javascript:alert(1)",
    "data:text/html,oi",
    "//example.com",
    "///example.com",
    "/\\example.com",
    "\\\\example.com",
    "/arena\\exemplo",
    "/\t/example.com",
    "/\n/example.com",
    " //example.com",
    "/..//example.com",
    "/.//example.com",
    "/arena/..//example.com",
    "/%2e%2e//example.com",
  ])("refuses %j", (address) => expect(internalPath(address)).toBeNull());

  it("keeps an encoded bar encoded: it is not another address", () => {
    expect(internalPath("/%2Fexample.com")).toBe("/%2Fexample.com");
  });

  it("survives the trip through the address of the sign-in", async () => {
    const back = "/arena-exemplo/eu/aulas?mes=2027-03&de=eu";
    const { searchParams } = new URL(signInAgainPath("arena-exemplo", back), "http://localhost");
    expect(readEntryMarks(Object.fromEntries(searchParams))).toEqual({ notice: "sessao", back });
  });

  it("reads nothing else from the address", () => {
    expect(readEntryMarks({ aviso: "Sua conta foi bloqueada", volta: ["/a", "/b"] })).toEqual({ notice: undefined, back: undefined });
  });
});

describe("where an account starts", () => {
  it.each([
    ["one access opens by itself", [link("a", "gestor")], undefined, "/a/gestor"],
    ["two accesses ask", [link("a", "aluno"), link("b", "professor")], undefined, "/entrar/acessos"],
    ["at the address of an arena, only its access counts", [link("a", "aluno"), link("b", "professor")], "b", "/b/professor/aulas"],
    ["two in the same arena ask between them", [link("a", "aluno"), link("a", "socio"), link("b", "socio")], "a", "/entrar/acessos?arena=a"],
    ["a member opens the card", [link("a", "socio")], "a", "/a/eu/carteirinha"],
    ["a guardian opens the classes", [link("a", "responsavel")], undefined, "/a/eu/aulas"],
    ["no access stays at the entrance", [], undefined, "/entrar"],
  ] as const)("%s", (_, links, arena, path) => expect(startPath([...links], arena)).toBe(path));

  it("the last choice comes first, and the others keep their order", () => {
    const links = [link("a", "aluno"), link("a", "socio"), link("b", "professor")];
    expect(lastFirst(links, "b.professor")).toEqual([links[2], links[0], links[1]]);
    expect(lastFirst(links, "b.gestor")).toEqual(links);
    expect(lastFirst(links)).toEqual(links);
  });
});
