import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Team } from "@/components/team/team";
import { refusals } from "@/contracts/acesso";
import { accessExamples as examples } from "@/contracts/acesso-exemplos";
import { ERROR_STATUS, type ErrorBody } from "@/contracts/error";
import type { TeamAnswer } from "@/lib/team";

/** As it will be with the API that voids the temporary passwords of who leaves. */
const voids = vi.hoisted(() => ({ is: false }));
vi.mock("@/lib/team", async (original) => ({
  ...(await original<typeof import("@/lib/team")>()),
  get VOIDS_TEMPORARY_PASSWORDS() {
    return voids.is;
  },
}));

const request = vi.fn<typeof fetch>();
const reload = vi.fn<() => void>();
const user = userEvent.setup();

beforeEach(() => {
  vi.stubGlobal("fetch", request);
  vi.spyOn(location, "reload").mockImplementation(reload);
});
afterEach(() => {
  voids.is = false;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  request.mockReset();
  reload.mockReset();
});

const ARENA = { slug: "arena-exemplo", nome: "Arena Exemplo" };
const TEAM: TeamAnswer = examples["GET /:arena/gestor/equipe"].respostas.com_convite;
const [me, model] = TEAM.gestores as [TeamAnswer["gestores"][number], TeamAnswer["gestores"][number]];
const ALONE: TeamAnswer = { gestores: [me], convites: [] };
const NO_INVITE: TeamAnswer = { ...TEAM, convites: [] };
const ACCEPTED: TeamAnswer = { gestores: [...TEAM.gestores, { ...(TEAM.convites[0] as TeamAnswer["convites"][number]), voce: false }], convites: [] };
const LOST = [
  { pessoa_id: "1", nome: "Ana Exemplo", precisa: "provisoria" },
  { pessoa_id: "2", nome: "Beto Exemplo", precisa: "provisoria" },
  { pessoa_id: "3", nome: "Caio Exemplo", precisa: "convite" },
];

const answer = (body: object) => request.mockResolvedValueOnce(Response.json(body));
const refuse = (body: ErrorBody) => request.mockResolvedValueOnce(Response.json(body, { status: ERROR_STATUS[body.erro.codigo] }));
const goOffline = () => request.mockRejectedValueOnce(new TypeError("Failed to fetch"));
const calls = () => request.mock.calls.map(([address, init]) => `${init?.method} ${String(address).replace("/api/v1/arena-exemplo/gestor/equipe", "")}`);
const body = (call: number) => JSON.parse(String(request.mock.calls[call]?.[1]?.body)) as Record<string, unknown>;

const show = (team = TEAM) => render(<Team arena={ARENA} team={team} />);
/** The one of a computer: a phone has the same in a list, which the style hides. */
const table = (name: string) => within(screen.getByRole("table", { name }));
const lines = (name: string) => table(name).getAllByRole<HTMLTableRowElement>("row").slice(1).map(({ cells }) => Array.from(cells, (cell) => cell.textContent));
const dialog = () => within(screen.getAllByRole("dialog").at(-1) as HTMLElement);
const press = (name: string) => user.click(dialog().getByRole("button", { name }));
const field = (label: string) => dialog().getByLabelText<HTMLInputElement>(label);

async function remove(sure = "Tirar") {
  await user.click(table("Gestores").getByRole("button", { name: "Remover Gestor Modelo" }));
  await press(sure);
}
async function cancel(sure = "Cancelar convite") {
  await user.click(table("Convites em aberto").getByRole("button", { name: "Cancelar convite de Pessoa Convidada" }));
  await press(sure);
}

async function fillIn(password = "a minha senha") {
  show();
  await user.click(screen.getByRole("button", { name: "Convidar gestor" }));
  await user.type(field("Nome"), " Renata Exemplo ");
  await user.type(field("E-mail"), "renata@exemplo.example");
  await press("Continuar");
  if (password) await user.type(field("Sua senha"), password);
}
const leave = () => dispatchEvent(new Event("beforeunload", { cancelable: true }));

describe("the list", () => {
  it("has who manages, says who is me, and does not offer to take me away", () => {
    show();
    expect(lines("Gestores")).toEqual([
      ["Gestora Exemplo", "gestora@arena.example", "Você", ""],
      ["Gestor Modelo", "gestor@arena.example", "", expect.stringContaining("Remover")],
    ]);
    expect(screen.queryByRole("button", { name: "Remover Gestora Exemplo" })).toBeNull();
    expect(screen.getByText("Cada pessoa entra com a própria conta. Assim fica registrado quem deu baixa.")).toBeTruthy();
  });

  it("has the open invites and until when they are good, and nothing about them when there is none", () => {
    const { unmount } = show();
    expect(lines("Convites em aberto")).toEqual([["Pessoa Convidada", "convidada@arena.example", "Vale até 4 de janeiro", expect.stringContaining("Cancelar convite")]]);
    expect(screen.getByText("Errou o e-mail? Cancele o convite e convide de novo.")).toBeTruthy();
    unmount();
    show(NO_INVITE);
    expect(screen.queryByText("Convites em aberto")).toBeNull();
    expect(screen.queryByText(/^Errou o e-mail/)).toBeNull();
  });

  it("without internet turns the actions off and says why", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    show();
    expect(screen.getAllByRole<HTMLButtonElement>("button").every((button) => button.disabled)).toBe(true);
    expect(screen.getByText("Para mudar os gestores, espere a internet voltar.")).toBeTruthy();
  });
});

describe("inviting a manager", () => {
  it("asks for who, then for the age and the password, and only then sends", async () => {
    await fillIn("");
    expect(dialog().getByRole("heading").textContent).toBe("Convidar Renata Exemplo para gestor?");
    expect(document.activeElement).toBe(dialog().getByRole("heading"));
    expect(dialog().getByText("Renata Exemplo passa a ver e mudar tudo da Arena Exemplo: contatos, matrículas, mensalidades, caixa, repasses e os dados dos alunos, inclusive menores.")).toBeTruthy();
    expect(dialog().getByText("Vamos avisar Renata Exemplo e os outros gestores por e-mail.")).toBeTruthy();
    await press("Convidar");
    expect(dialog().getByText("Só quem tem 18 anos ou mais pode ser gestor.")).toBeTruthy();
    expect(dialog().getByText("Escreva a sua senha.")).toBeTruthy();
    expect(request).not.toHaveBeenCalled();

    await user.click(dialog().getByRole("checkbox", { name: "Renata Exemplo tem 18 anos ou mais" }));
    await user.type(field("Sua senha"), "a minha senha");
    answer({ ok: true });
    answer({ ...TEAM, convites: [...TEAM.convites, { ...TEAM.convites[0], pessoa_id: "nova", nome: "Renata Exemplo", email: "renata@exemplo.example" }] });
    await press("Convidar");
    expect((await screen.findByText("Convite enviado para renata@exemplo.example. Vale por 7 dias.")).closest("output")).toBeTruthy();
    expect(calls()).toEqual(["POST ", "GET "]);
    expect(body(0)).toEqual({ acao: "convidar", nome: "Renata Exemplo", email: "renata@exemplo.example", maior_de_18: true, senha: "a minha senha" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await vi.waitFor(() => expect(lines("Convites em aberto")).toHaveLength(2));
  });

  it("with the wrong password takes only it off the screen", async () => {
    await fillIn();
    await user.click(dialog().getByRole("checkbox"));
    refuse({ erro: refusals.senha_do_gestor });
    await press("Convidar");
    expect(await screen.findByText("A senha não confere. Nada mudou.")).toBeTruthy();
    expect(field("Sua senha").value).toBe("");
    expect(document.activeElement).toBe(field("Sua senha"));
    expect(dialog().getByRole<HTMLInputElement>("checkbox").checked).toBe(true);
    await press("Cancelar");
    expect([field("Nome").value, field("E-mail").value]).toEqual([" Renata Exemplo ", "renata@exemplo.example"]);
  });

  it.each([
    [refusals.tentativas, "Muitas tentativas. Espere 15 minutos e tente de novo."],
    [refusals.ja_tem_acesso, "Esta pessoa já tem este acesso."],
  ])("says what was refused, and the password does not stay: %o", async (erro, text) => {
    await fillIn();
    await user.click(dialog().getByRole("checkbox"));
    refuse({ erro });
    await press("Convidar");
    expect((await screen.findByRole("alert")).textContent).toContain(text);
    expect(field("Sua senha").value).toBe("");
  });

  it("Esc closes only the question, and then the form", async () => {
    await fillIn();
    expect(screen.getAllByRole("dialog")).toHaveLength(2);
    (screen.getAllByRole("dialog").at(-1) as HTMLDialogElement).close();
    await vi.waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
    expect(field("Nome").value).toBe(" Renata Exemplo ");
    (screen.getByRole("dialog") as HTMLDialogElement).close();
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("goes to the entrance when the sign-in is older than 7 days", async () => {
    await fillIn();
    await user.click(dialog().getByRole("checkbox"));
    refuse({ erro: { codigo: "sem_sessao", mensagem: "Entre para continuar." } });
    await press("Convidar");
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  });
});

it.each([
  ["a manager", remove],
  ["an invite", cancel],
])("Manter sends nothing: %s", async (_, start) => {
  show();
  await start("Manter");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

describe("taking a manager away", () => {
  it("asks before, without a word about temporary passwords while they go on, and says it is done", async () => {
    show();
    await user.click(table("Gestores").getByRole("button", { name: "Remover Gestor Modelo" }));
    expect(dialog().getByRole("heading").textContent).toBe("Tirar Gestor Modelo de gestor?");
    expect(dialog().getAllByRole("paragraph").map((line) => line.textContent)).toEqual([
      "Os convites que Gestor Modelo gerou e os de gestor ainda abertos param de valer. Outro gestor pode gerar de novo.",
    ]);
    answer({ ok: true });
    answer(ALONE);
    await press("Tirar");
    expect((await screen.findByText("Gestor Modelo não é mais gestor.")).closest("output")).toBeTruthy();
    expect(calls()).toEqual([`DELETE /${model.pessoa_id}`, "GET "]);
    expect(lines("Gestores")).toHaveLength(1);
    expect(screen.queryByText("Convites em aberto")).toBeNull();
    expect(screen.queryByText("Estas pessoas perderam o acesso:")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Gestores" }));
  });

  it("says who lost the access until it is read, and holds the page meanwhile", async () => {
    voids.is = true;
    show();
    answer({ ok: true, sem_acesso: LOST });
    // Even when the list does not come again, the person and the invites are out of it.
    goOffline();
    await user.click(table("Gestores").getByRole("button", { name: "Remover Gestor Modelo" }));
    expect(dialog().getAllByRole("paragraph").at(-1)?.textContent).toBe(
      "As senhas provisórias que Gestor Modelo gerou nos últimos 7 dias também param de valer, mesmo as que já foram trocadas. Quem usou uma delas pode precisar de um novo acesso.",
    );
    await press("Tirar");
    const block = within((await screen.findByRole("heading", { name: "Estas pessoas perderam o acesso:" })).closest("section") as HTMLElement);
    expect(block.getAllByRole("paragraph").map((line) => line.textContent)).toEqual([
      "Precisam de senha provisória nova: Ana Exemplo e Beto Exemplo.",
      "Precisam de outro convite: Caio Exemplo.",
      "Esta lista só aparece agora. Anote antes de sair.",
    ]);
    expect(lines("Gestores")).toHaveLength(1);
    expect(leave()).toBe(false);
    // For half a second after a question, a click may be the second tap of a double one, and does not count.
    await vi.waitFor(async () => {
      await user.click(block.getByRole("button", { name: "Entendi" }));
      expect(screen.queryByText("Estas pessoas perderam o acesso:")).toBeNull();
    });
    expect(leave()).toBe(true);
  });

  it("an empty list of who lost the access shows nothing", async () => {
    voids.is = true;
    show();
    answer({ ok: true, sem_acesso: [] });
    answer(ALONE);
    await remove();
    await screen.findByText("Gestor Modelo não é mais gestor.");
    expect(screen.queryByText("Estas pessoas perderam o acesso:")).toBeNull();
  });

  it.each([
    ["the person is gone", false, () => answer(ALONE), "Gestor Modelo não é mais gestor."],
    [
      "the person is gone, and others may have lost the access",
      true,
      () => answer(ALONE),
      "Gestor Modelo não é mais gestor. A conexão caiu, e não deu para mostrar quem perdeu o acesso. Quem não conseguir entrar vai procurar a recepção.",
    ],
    ["the person is still there", true, () => answer(TEAM), "Não deu para tirar Gestor Modelo. Tente de novo."],
    ["the list does not come", true, goOffline, "A conexão caiu. Gestor Modelo pode já ter saído. Confira a lista quando a internet voltar."],
  ])("when the connection falls, and %s", async (_, on, again, text) => {
    voids.is = on;
    show();
    goOffline();
    again();
    await remove();
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it("says that one has to stay", async () => {
    show();
    refuse({ erro: refusals.ultimo_gestor });
    answer(TEAM);
    await remove();
    expect((await screen.findByRole("alert")).textContent).toBe("A arena precisa de pelo menos um gestor.");
    expect(lines("Gestores")).toHaveLength(2);
  });

  it("goes to the entrance when the sign-in is older than 7 days", async () => {
    show();
    const ended = { erro: { codigo: "sem_sessao", mensagem: "Entre para continuar." } } as const;
    refuse(ended);
    refuse(ended);
    await remove();
    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
  });
});

describe("cancelling an invite", () => {
  it("asks before, looks again, and says it is done", async () => {
    show();
    await user.click(table("Convites em aberto").getByRole("button", { name: "Cancelar convite de Pessoa Convidada" }));
    expect(dialog().getByRole("heading").textContent).toBe("Cancelar o convite de Pessoa Convidada?");
    expect(dialog().getByText("O link para de valer.")).toBeTruthy();
    answer(TEAM);
    answer({ ok: true });
    answer(NO_INVITE);
    await press("Cancelar convite");
    expect((await screen.findByText("Convite cancelado.")).closest("output")).toBeTruthy();
    expect(calls()).toEqual(["GET ", `DELETE /${TEAM.convites[0]?.pessoa_id}`, "GET "]);
    expect(screen.queryByText("Convites em aberto")).toBeNull();
  });

  it("never takes away who has already accepted", async () => {
    show();
    answer(ACCEPTED);
    await cancel();
    expect(await screen.findByText("Este convite não está mais aberto. Confira a lista.")).toBeTruthy();
    expect(calls()).toEqual(["GET "]);
    expect(lines("Gestores")).toHaveLength(3);
  });

  it("closed at the same moment, shows the list as it is", async () => {
    show();
    answer(TEAM);
    refuse({ erro: { codigo: "nao_encontrado", mensagem: "Não achamos esta pessoa." } });
    answer(NO_INVITE);
    await cancel();
    expect(await screen.findByText("Este convite não está mais aberto. Confira a lista.")).toBeTruthy();
    expect(screen.queryByText("Convites em aberto")).toBeNull();
  });

  it("without internet says so, and the invite stays", async () => {
    show();
    goOffline();
    await cancel();
    expect((await screen.findByRole("alert")).textContent).toBe("Não deu para cancelar. Confira a internet e toque em Cancelar convite de novo.");
    expect(lines("Convites em aberto")).toHaveLength(1);
  });
});
