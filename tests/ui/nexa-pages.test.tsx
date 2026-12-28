import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ArenaPage, { generateMetadata as arenaTitle } from "@/app/nexa/arenas/[id]/page";
import RegisterPage, { generateMetadata as registerTitle } from "@/app/nexa/arenas/nova/page";
import ArenasPage, { generateMetadata as arenasTitle } from "@/app/nexa/arenas/page";
import AccountsPage, { generateMetadata as accountsTitle } from "@/app/nexa/contas/page";
import SignInPage, { generateMetadata as signInTitle } from "@/app/nexa/entrar/page";
import NexaPage from "@/app/nexa/page";
import { accessExamples as examples } from "@/contracts/acesso-exemplos";
import type { NexaArena } from "@/lib/nexa";
import { api } from "../simulator/api";

/** The pages as the server runs them, over the simulated API. */
const { person, path } = vi.hoisted(() => ({ person: { is: "" }, path: { is: "/nexa/arenas" } }));

vi.mock("@/lib/api", () => ({
  readApi: (address: string) => api.request(`http://localhost${address}`, { headers: { "X-Simulado": person.is } }),
  appHost: () => "app.example",
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`to ${to}`);
  },
  notFound: () => {
    throw new Error("404");
  },
  usePathname: () => path.is,
}));

const [complete, incomplete] = examples["GET /nexa/arenas"].respostas.duas.arenas as unknown as [NexaArena, NexaArena];
type Page = (props: never) => Promise<ReactNode>;
type Visit = { id?: string; query?: string };

const open = async (page: unknown, who: string, { id = "", query = "" }: Visit = {}) => {
  person.is = who;
  const props = { params: Promise.resolve({ id }), searchParams: Promise.resolve(Object.fromEntries(new URLSearchParams(query))) };
  return render(await (page as Page)(props as never));
};

/** What the page answers: the title it shows, or where it sends the person. */
const visit = (page: unknown, who: string, more?: Visit) =>
  open(page, who, more).then(
    ({ container, unmount }) => {
      const title = container.querySelector("h1")?.textContent;
      unmount();
      return title;
    },
    (error: Error) => error.message,
  );

afterEach(() => {
  path.is = "/nexa/arenas";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const PANEL = [
  ["the start", NexaPage, "to /nexa/arenas", "arenas"],
  ["the arenas", ArenasPage, "Arenas", "arenas"],
  ["the registration", RegisterPage, "Cadastrar arena", "arenas/nova"],
  ["one arena", ArenaPage, "Arena Exemplo", `arenas/${complete.id}`],
  ["the accounts", AccountsPage, "Trocar e-mail perdido", "contas"],
] as const;

describe("the panel of Nexa opens only with a session of its own", () => {
  it.each(PANEL)("%s", async (_, page, title, back) => {
    const { id } = complete;
    expect(await visit(page, "nexa", { id })).toBe(title);
    for (const nobody of ["", "gestor"]) {
      expect(await visit(page, nobody, { id })).toBe(`to /nexa/entrar?aviso=sessao&volta=${encodeURIComponent(`/nexa/${back}`)}`);
    }
    expect(await visit(page, "foradaqui", { id })).toBe("404");
  });

  it("the sign-in gives way to a session, except when it ended, and is a 404 in the app", async () => {
    expect(await visit(SignInPage, "")).toBe("Painel da Nexa.");
    expect(await visit(SignInPage, "nexa")).toBe("to /nexa/arenas");
    expect(await visit(SignInPage, "nexa", { query: "aviso=sessao" })).toBe("Painel da Nexa.");
    for (const query of ["", "aviso=sessao"]) expect(await visit(SignInPage, "foradaqui", { query })).toBe("404");
    expect(await visit(SignInPage, "falha")).toBe("Bola fora.");
  });

  it("no title says there is a panel to who is not at its address", async () => {
    const titles = [signInTitle, arenasTitle, registerTitle, arenaTitle, accountsTitle];
    person.is = "nexa";
    expect(await Promise.all(titles.map((title) => title()))).toEqual(
      ["Entrar", "Arenas", "Cadastrar arena", "Arena", "Trocar e-mail"].map((title) => ({ title: `${title} · Nexa` })),
    );
    person.is = "foradaqui";
    expect(await Promise.all(titles.map((title) => title()))).toEqual(titles.map(() => ({})));
  });
});

describe("the arenas", () => {
  it("come in the order of the API, with the plan, the trial, the situation and what is missing", async () => {
    await open(ArenasPage, "nexa");
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((row) => row.querySelector("a")?.getAttribute("href"))).toEqual([complete, incomplete].map(({ id }) => `/nexa/arenas/${id}`));
    expect(rows[0]?.textContent).toMatch(/^Arena Exemplo\/arena-exemploOrganização ExemploPro(Até|Terminou em) 26 de fevereiroAtiva$/);
    expect(rows[1]?.textContent).toMatch(/AtivaGestorDados para a autorização$/);
    // The same in a phone, in two lines.
    expect(screen.getByText("Falta: Gestor · Dados para a autorização")).toBeTruthy();
    expect(screen.getByText(/Sem eles, nenhuma autorização de menor sai\.$/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Cadastrar arena" }).getAttribute("href")).toBe("/nexa/arenas/nova");
  });

  it("without any, say so and offer the first", async () => {
    await open(ArenasPage, "nexavazia");
    expect(screen.getByText("Nenhuma arena ainda.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByRole("link", { name: "Cadastrar arena" })).toBeTruthy();
  });

  it("one that does not exist says so inside the panel", async () => {
    await open(ArenaPage, "nexa", { id: "nao-existe" });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Não achamos esta arena.");
    expect(screen.getByRole("link", { name: "Ver as arenas" }).getAttribute("href")).toBe("/nexa/arenas");
    expect(screen.getByRole("navigation")).toBeTruthy();
  });
});

describe("the shell of Nexa", () => {
  it("has its own name, the two screens and the way out, and nothing that does not exist yet", async () => {
    path.is = "/nexa/arenas/nova";
    await open(RegisterPage, "nexa");
    expect(screen.getByText("Nexa")).toBeTruthy();
    const items = Array.from(screen.getByRole("navigation").querySelectorAll("a, button"));
    expect(items.map((item) => [item.textContent, item.getAttribute("href"), item.getAttribute("aria-current")])).toEqual([
      ["Arenas", "/nexa/arenas", "true"],
      ["Trocar e-mail", "/nexa/contas", null],
      ["Sair", null, null],
    ]);
  });

  it("stays when the API fails, with a way to try again", async () => {
    const lines = vi.spyOn(console, "log").mockImplementation(() => {});
    const reload = vi.spyOn(location, "reload").mockImplementation(() => {});
    await open(ArenasPage, "falha");
    expect(screen.getByText("Não deu para carregar. Seus dados estão salvos.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Arenas" })).toBeTruthy();
    expect(lines.mock.calls).toEqual([[JSON.stringify({ evento: "erro_tela", rota: "GET /nexa/arenas", codigo: 500 })]]);
    await userEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it("signs out once, or says why it did not", async () => {
    const assign = vi.spyOn(location, "assign").mockImplementation(() => {});
    const request = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal("fetch", request);
    await open(ArenasPage, "nexa");
    await userEvent.click(screen.getByRole("button", { name: "Sair" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Não deu para sair. Confira a internet e toque em Sair de novo.");
    await userEvent.dblClick(screen.getByRole("button", { name: "Sair" }));
    expect(request).toHaveBeenCalledTimes(2);
    expect(assign).toHaveBeenCalledExactlyOnceWith("/nexa/entrar?aviso=saiu");
  });
});
