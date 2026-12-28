import { describe, expect, it, vi } from "vitest";
import { slug } from "@/contracts/acesso";
import { showCnpj, suggestSlug, toBody, trial } from "@/lib/nexa";
import { orWait } from "@/lib/send-access";

describe("the address suggested from the name of an arena", () => {
  it.each([
    ["Praia São João", "praia-sao-joao"],
    ["  Areia & Cia. — Unidade 2  ", "areia-cia-unidade-2"],
    ["ÇÃÉÎÕÜ", "caeiou"],
    ["!!!", ""],
    ["Clube de Beach Tennis e Vôlei do Balneário", "clube-de-beach-tennis-e-volei-do-balnear"],
    ["Clube de Beach Tennis e Vôlei de Areia dos A", "clube-de-beach-tennis-e-volei-de-areia-d"],
    ["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa bbb", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"],
  ])("%j becomes %j", (name, expected) => {
    expect(suggestSlug(name)).toBe(expected);
    expect(slug.safeParse(expected).success).toBe(expected !== "");
  });
});

it("a form becomes the request: nested, and without what may come later and is empty", () => {
  expect(toBody({ nome: "", cnpj: " ", endereco: "Rua Exemplo, 100", "gestor.nome": "", "gestor.email": "a@b.example" })).toEqual({
    nome: "",
    endereco: "Rua Exemplo, 100",
    gestor: { nome: "", email: "a@b.example" },
  });
});

const until = (teste_ate: string) => trial({ id: "", nome: "", plano: "pro", teste_ate });

it("says when the trial ends, or ended, by the day in the arena", () => {
  vi.useFakeTimers({ now: new Date("2027-03-01T12:00:00Z") });
  // One in the morning in UTC is still the day before.
  expect([until("2027-03-29T01:00:00Z"), until("2027-02-28T12:00:00Z")]).toEqual(["Até 28 de março", "Terminou em 28 de fevereiro"]);
  vi.useRealTimers();
});

it("shows a CNPJ with its marks, also one with letters", () => {
  expect([showCnpj("11222333000181"), showCnpj("12ABC34501DE35"), showCnpj("")]).toEqual(["11.222.333/0001-81", "12.ABC.345/01DE-35", ""]);
});

it("changes only the text of too many attempts", () => {
  const other = { codigo: "conflito", mensagem: "x" } as const;
  expect(orWait(undefined)).toBeUndefined();
  expect(orWait(other)).toBe(other);
  expect(orWait({ codigo: "muitas_tentativas", mensagem: "y" })?.mensagem).toBe("Muitas tentativas. Espere 15 minutos e tente de novo.");
});
