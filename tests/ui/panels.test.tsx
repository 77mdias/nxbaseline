import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AccountPage from "@/app/[arena]/conta/page";
import InvitePage from "@/app/[arena]/convite/[token]/page";
import CreatePasswordPage from "@/app/[arena]/criar-senha/page";
import MyClassesPage from "@/app/[arena]/eu/aulas/page";
import MemberCardPage from "@/app/[arena]/eu/carteirinha/page";
import MemberLayout from "@/app/[arena]/eu/layout";
import MemberPage from "@/app/[arena]/eu/page";
import ManagerLayout from "@/app/[arena]/gestor/layout";
import TodayPage from "@/app/[arena]/gestor/page";
import ArenaEntryPage from "@/app/[arena]/page";
import ClassesPage from "@/app/[arena]/professor/aulas/page";
import ChooseAccessPage from "@/app/entrar/acessos/page";
import EntryPage from "@/app/entrar/page";
import { refusals } from "@/contracts/acesso";
import { api } from "../simulator/api";

/** The pages as the server runs them, over the simulated API. */
const { person, search, cookie } = vi.hoisted(() => ({
  person: { is: "" },
  search: { is: "" },
  cookie: vi.fn<(name: string) => { value: string } | undefined>(),
}));

vi.mock("@/lib/api", () => ({
  readApi: (path: string) => api.request(`http://localhost${path}`, { headers: { "X-Simulado": person.is } }),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: cookie }) }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`to ${path}`);
  },
  forbidden: () => {
    throw new Error("403");
  },
  notFound: () => {
    throw new Error("404");
  },
  usePathname: () => "/arena-exemplo/eu/aulas",
  useSearchParams: () => new URLSearchParams(search.is),
}));

type Page = (props: { params: Promise<never>; searchParams: Promise<never> }) => Promise<ReactNode>;

/** What the page answers: the title it shows, or where it sends the person. */
async function visit(page: unknown, who: string, { arena = "arena-exemplo", token = "", query = "" } = {}): Promise<string> {
  person.is = who;
  const props = { params: Promise.resolve({ arena, token }), searchParams: Promise.resolve(Object.fromEntries(new URLSearchParams(query))) };
  try {
    const { container, unmount } = render(await (page as Page)(props as never));
    const title = container.querySelector("h1")?.textContent ?? "";
    unmount();
    return title;
  } catch (error) {
    return (error as Error).message;
  }
}

const layout = (who: string) => visit((props: object) => ManagerLayout({ ...props, children: <h1>dentro</h1> } as never), who);

const shell = async (who: string, Layout = MemberLayout) => {
  person.is = who;
  return render(await Layout({ params: Promise.resolve({ arena: "arena-exemplo" }), children: null }));
};

const open = async (who: string, de = "") => {
  person.is = who;
  return render(await AccountPage({ params: Promise.resolve({ arena: "arena-exemplo" }), searchParams: Promise.resolve({ de }) }));
};

beforeEach(() => cookie.mockReset());
afterEach(() => {
  search.is = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a panel opens only for who has the role in that arena", () => {
  it.each([
    ["a manager, today", TodayPage, "gestor", "Hoje"],
    ["a manager, before the team route exists", TodayPage, "semequipe", "Hoje"],
    ["a student at the manager's", TodayPage, "aluno", "403"],
    ["a teacher at the manager's", TodayPage, "professor", "403"],
    ["a teacher, the classes", ClassesPage, "professor", "Turmas"],
    ["a manager at the teacher's", ClassesPage, "gestor", "403"],
    ["a student, the classes", MyClassesPage, "aluno", "Aulas"],
    ["a guardian, the classes", MyClassesPage, "responsavel", "Aulas"],
    ["a member at the classes", MyClassesPage, "socio", "403"],
    ["a member, the card", MemberCardPage, "socio", "Carteirinha"],
    ["a student at the card", MemberCardPage, "aluno", "403"],
    ["a student, the panel", MemberPage, "aluno", "to /arena-exemplo/eu/aulas"],
    ["a member, the panel", MemberPage, "socio", "to /arena-exemplo/eu/carteirinha"],
    ["both, the panel", MemberPage, "dupla", "to /arena-exemplo/eu/aulas"],
    ["an account without access", MyClassesPage, "semacesso", "403"],
    ["any role, the account", AccountPage, "professor", "Minha conta"],
    ["a temporary password", TodayPage, "provisoria", "to /arena-exemplo/criar-senha"],
    ["nobody", MyClassesPage, "", "to /arena-exemplo?aviso=sessao&volta=%2Farena-exemplo%2Feu%2Faulas"],
    ["the API down", MyClassesPage, "falha", "Bola fora."],
  ])("%s", async (_, page, who, outcome) => expect(await visit(page, who)).toBe(outcome));

  it("not for the same role in another arena, nor for a name that is another address", async () => {
    expect(await visit(MyClassesPage, "aluno", { arena: "quadra-modelo" })).toBe("403");
    for (const arena of ["/example.com", "\\example.com", "nexa", "A"]) expect(await visit(MyClassesPage, "", { arena })).toBe("404");
  });

  it("the shell does not show up around a refusal", async () => {
    expect(await layout("aluno")).toBe("403");
    person.is = "";
    const { container } = render(await ManagerLayout({ params: Promise.resolve({ arena: "arena-exemplo" }), children: "a página" }));
    expect(container.innerHTML).toBe("a página");
  });
});

describe("a manager with a sign-in older than 7 days", () => {
  it("gets to the form without a cycle, comes back after the password, and stays a student meanwhile", async () => {
    const sentTo = "/arena-exemplo?aviso=sessao&volta=%2Farena-exemplo%2Fgestor";
    expect(await visit(TodayPage, "antigo")).toBe(`to ${sentTo}`);
    expect(await visit(ArenaEntryPage, "antigo", { query: sentTo.split("?")[1] })).toBe("Entre na Arena Exemplo.");
    expect(await visit(EntryPage, "antigo", { query: "aviso=sessao" })).toBe("Entre na sua arena.");
    expect(await visit(MyClassesPage, "antigo")).toBe("Aulas");
    expect(await visit(TodayPage, "renovado")).toBe("Hoje");
  });
});

describe("whoever is already in and opens the entrance", () => {
  it.each([
    ["one access", EntryPage, "aluno", "to /arena-exemplo/eu/aulas"],
    ["two accesses", EntryPage, "dois", "to /entrar/acessos"],
    ["one of them at the arena", ArenaEntryPage, "dois", "to /arena-exemplo/eu/aulas"],
    ["two at the arena", ArenaEntryPage, "dupla", "to /entrar/acessos?arena=arena-exemplo"],
    ["a temporary password", ArenaEntryPage, "provisoria", "to /arena-exemplo/criar-senha"],
    ["nobody", ArenaEntryPage, "", "Entre na Arena Exemplo."],
    ["one access at the choice", ChooseAccessPage, "aluno", "to /arena-exemplo/eu/aulas"],
    ["nobody at the choice", ChooseAccessPage, "", "to /entrar?aviso=sessao"],
    ["two at the choice", ChooseAccessPage, "dois", "Onde você quer entrar?"],
    ["nothing pending at the new password", CreatePasswordPage, "aluno", "to /arena-exemplo"],
  ])("%s", async (_, page, who, outcome) => expect(await visit(page, who)).toBe(outcome));

  it("without any access reads why, and can leave", async () => {
    person.is = "semacesso";
    render(await EntryPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText(refusals.sem_vinculo.mensagem)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sair" })).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("an arena that does not exist is a 404", async () => {
    expect(await visit(ArenaEntryPage, "", { arena: "nao-existe" })).toBe("404");
  });

  it("sees the last choice first", async () => {
    person.is = "dois";
    cookie.mockReturnValue({ value: "quadra-modelo.professor" });
    render(await ChooseAccessPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["Quadra Modelo, professor", "Arena Exemplo, aluno"]);
  });
});

it("an invite says whose account is open, and one that is not good is a 404", async () => {
  expect(await visit(InvitePage, "", { token: "aluno" })).toBe("A Arena Exemplo abriu um acesso para você.");
  expect(await visit(InvitePage, "semacesso", { token: "aluno" })).toBe("A Arena Exemplo quer ligar o cadastro dela à sua conta.");
  expect(await visit(InvitePage, "", { token: "vencido" })).toBe("404");
});

describe("the shell", () => {
  it("has two screens for who is a student and a member, and one for the others", async () => {
    const { unmount } = await shell("dupla");
    expect(screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href"), link.getAttribute("aria-current")])).toEqual([
      ["", "/arena-exemplo/conta?de=eu", null],
      ["Aulas", "/arena-exemplo/eu/aulas", "page"],
      ["Carteirinha", "/arena-exemplo/eu/carteirinha", null],
    ]);
    expect(screen.getByRole("link", { name: "Minha conta" })).toBeTruthy();
    unmount();
    await shell("gestor", ManagerLayout);
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["", "Hoje"]);
  });

  it("welcomes whoever comes from an invite, once", async () => {
    search.is = "aviso=entrou";
    const replace = vi.spyOn(history, "replaceState");
    await shell("aluno");
    expect(screen.getByText("Pronto. Você já está na Arena Exemplo.").closest("output")).toBeTruthy();
    expect(replace.mock.lastCall?.[2]).not.toContain("aviso");
  });

  it("says since when the screen is, without internet, and turns off what needs it", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    vi.spyOn(performance, "timeOrigin", "get").mockReturnValue(new Date(2027, 2, 12, 17, 42).getTime());
    person.is = "aluno";
    render(await AccountPage({ params: Promise.resolve({ arena: "arena-exemplo" }), searchParams: Promise.resolve({}) }));
    expect(screen.getByText("Sem internet. Mostrando o que carregou às 17h42.")).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Sair" }).disabled).toBe(true);
    expect(screen.getByText("Para sair, espere a internet voltar.")).toBeTruthy();
    online.mockReturnValue(true);
    act(() => void dispatchEvent(new Event("online")));
    expect(screen.queryByText(/^Sem internet/)).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Sair" }).disabled).toBe(false);
  });
});

describe("my account", () => {
  it("offers another access only to who has one, inside the panel the person came from", async () => {
    const { unmount } = await open("aluno", "gestor");
    expect(screen.queryByRole("link", { name: "Trocar de acesso" })).toBeNull();
    expect(screen.getByRole("link", { name: "Aulas" })).toBeTruthy();
    unmount();
    await open("antigo", "gestor");
    expect(screen.getByRole("link", { name: "Trocar de acesso" }).getAttribute("href")).toBe("/entrar/acessos");
    expect(screen.getByRole("link", { name: "Hoje" })).toBeTruthy();
  });

  it("signs out, forgets the last access and says so at the entrance of the arena, or says it failed", async () => {
    const assign = vi.spyOn(location, "assign").mockImplementation(() => {});
    const written = vi.spyOn(document, "cookie", "set");
    const request = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal("fetch", request);
    await open("aluno");
    await userEvent.click(screen.getByRole("button", { name: "Sair" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Não deu para sair. Confira a internet e toque em Sair de novo.");
    expect(assign).not.toHaveBeenCalled();
    expect(written).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Sair" }));
    expect(assign).toHaveBeenCalledExactlyOnceWith("/arena-exemplo?aviso=saiu");
    // The same path as when it was written: with another one, the browser would keep the old cookie.
    expect(written.mock.calls).toEqual([["ultimo_acesso=; Path=/entrar/acessos; Max-Age=0; SameSite=Lax; Secure"]]);
  });
});
