import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignInWays } from "@/components/account/sign-in-ways";
import { refusals } from "@/contracts/acesso";
import { accessExamples as examples } from "@/contracts/acesso-exemplos";
import { ERROR_STATUS, type ErrorBody } from "@/contracts/error";

const request = vi.fn<typeof fetch>();
const reload = vi.fn<() => void>();
const user = userEvent.setup();

beforeEach(() => {
  vi.stubGlobal("fetch", request);
  vi.spyOn(location, "reload").mockImplementation(reload);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  request.mockReset();
  reload.mockReset();
});

const answer = (body: object) => request.mockResolvedValueOnce(Response.json(body));
const refuse = (body: ErrorBody) => request.mockResolvedValueOnce(Response.json(body, { status: ERROR_STATUS[body.erro.codigo] }));
const refuseWith = (name: keyof typeof refusals) => refuse({ erro: refusals[name] });
const sent = () => {
  const [address, init] = request.mock.lastCall ?? [];
  return { address, method: init?.method, body: JSON.parse(String(init?.body)) as Record<string, unknown> };
};
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const press = (name: string) => user.click(screen.getByRole("button", { name }));
const title = (name: string) => screen.findByRole("heading", { name });

const { com_email, so_telefone } = examples["GET /eu"].respostas;
const NEW = "nova@exemplo.example";

async function askForCode(profile: "pessoa" | "gestor" = "pessoa") {
  render(<SignInWays me={com_email} profile={profile} />);
  await press("Trocar e-mail");
  await user.type(field("Senha atual"), "a de agora");
  await user.type(field("E-mail novo"), NEW);
  answer(examples["POST /eu/email/codigo"].respostas.sempre);
  await press("Continuar");
  await title("Confira o seu e-mail.");
}

describe("how the person signs in", () => {
  it("shows the e-mail, and that it may change but not go away", () => {
    render(<SignInWays me={com_email} profile="pessoa" />);
    expect(screen.getByText("maria@exemplo.example")).toBeTruthy();
    expect(screen.getByText("Confirmado")).toBeTruthy();
    expect(screen.getByText("Dá para trocar por outro, mas não ficar sem.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Remover/ })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Telefone" })).toBeNull();
  });

  it("offers one to who has none", async () => {
    render(<SignInWays me={so_telefone} profile="pessoa" />);
    expect(screen.getByText("Com um e-mail, você recupera a senha sozinho e usa a mesma conta em outras arenas.")).toBeTruthy();
    await press("Acrescentar e-mail");
    expect(document.activeElement).toBe(await title("Acrescentar e-mail"));
  });

  it("does not start without internet", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<SignInWays me={com_email} profile="pessoa" />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Trocar e-mail" }).disabled).toBe(true);
    expect(screen.getByText("Para mudar o e-mail, espere a internet voltar.")).toBeTruthy();
  });
});

describe("changing the e-mail", () => {
  it("asks for the password of now and the new e-mail, then for the code and a new password", async () => {
    await askForCode();
    expect(sent()).toEqual({ address: "/api/v1/eu/email/codigo", method: "POST", body: { senha_atual: "a de agora", email: NEW } });
    expect(document.activeElement?.textContent).toBe("Confira o seu e-mail.");
    expect(screen.getByRole("dialog").textContent).toContain(`Abra a mensagem que enviamos para ${NEW} e siga o que ela diz. Se vier um código, digite aqui.`);
    expect(screen.getByText("A antiga para de valer, e os outros aparelhos saem da conta.")).toBeTruthy();

    await user.type(field("Código de 6 números"), "123 456");
    await user.type(field("Senha nova"), "outra senha boa");
    answer({ ok: true });
    await press("Salvar");
    expect(sent()).toEqual({ address: "/api/v1/eu/email", method: "PUT", body: { email: NEW, codigo: "123456", senha: "outra senha boa" } });
    expect((await screen.findByText("E-mail salvo. Os outros aparelhos saíram da conta.")).closest("output")).toBeTruthy();
    expect(screen.getByText(NEW)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["senha_atual", "Senha atual", "A senha atual não confere."],
    ["mesmo_email", "E-mail novo", "Este já é o seu e-mail."],
  ] as const)("says in the field what was refused: %s", async (name, label, text) => {
    render(<SignInWays me={com_email} profile="pessoa" />);
    await press("Trocar e-mail");
    await user.type(field("Senha atual"), "a de agora");
    await user.type(field("E-mail novo"), NEW);
    refuseWith(name);
    await press("Continuar");
    expect(await screen.findByText(text)).toBeTruthy();
    expect(document.activeElement).toBe(field(label));
    expect([field("Senha atual").value, field("E-mail novo").value]).toEqual(["a de agora", NEW]);
  });

  it("keeps the code when the password is the one refused, and the other way round", async () => {
    await askForCode();
    await user.type(field("Código de 6 números"), "123456");
    await user.type(field("Senha nova"), "oito1234");
    for (const [name, text] of [
      ["senha_curta_gestor", "Gestor usa uma senha de pelo menos 12 caracteres."],
      ["senha_repetida", "Escolha uma senha diferente da atual."],
      ["codigo", "Este código não vale. Confira ou peça outro."],
    ] as const) {
      refuseWith(name);
      await press("Salvar");
      expect(await screen.findByText(text)).toBeTruthy();
      expect([field("Código de 6 números").value, field("Senha nova").value]).toEqual(["123456", "oito1234"]);
    }
  });

  it("does not send a password shorter than the one of a manager", async () => {
    await askForCode("gestor");
    await user.type(field("Código de 6 números"), "123456");
    await user.type(field("Senha nova"), "oito1234");
    await press("Salvar");
    expect(request).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(field("Senha nova"));
    expect(screen.getAllByText("Gestor usa uma senha de pelo menos 12 caracteres.")).toHaveLength(1);
  });

  it("corrects the address without closing, and types the password again", async () => {
    await askForCode();
    await press("Corrigir o e-mail");
    expect(document.activeElement).toBe(await title("Trocar e-mail"));
    expect([field("Senha atual").value, field("E-mail novo").value]).toEqual(["", NEW]);
  });

  it("without internet, or with too many attempts, says what to do and keeps what was typed", async () => {
    await askForCode();
    await user.type(field("Código de 6 números"), "123456");
    await user.type(field("Senha nova"), "outra senha boa");
    request.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await press("Salvar");
    expect((await screen.findByRole("alert")).textContent).toContain("Não salvou. Confira a internet e toque em Salvar de novo.");
    refuseWith("tentativas");
    await press("Salvar");
    expect(await screen.findByText("Muitas tentativas. Espere 15 minutos e tente de novo.")).toBeTruthy();
    expect(field("Senha nova").value).toBe("outra senha boa");
  });

  it("goes to the entrance when the session has ended", async () => {
    await askForCode();
    await user.type(field("Código de 6 números"), "123456");
    await user.type(field("Senha nova"), "outra senha boa");
    refuse({ erro: { codigo: "sem_sessao", mensagem: "Entre para continuar." } });
    await press("Salvar");
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(screen.queryByText("Entre para continuar.")).toBeNull();
  });

  it("changes nothing when it is closed before the end, and forgets the password", async () => {
    await askForCode();
    screen.getByRole<HTMLDialogElement>("dialog").close();
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("maria@exemplo.example")).toBeTruthy();
    await press("Trocar e-mail");
    expect(within(screen.getByRole("dialog")).getByLabelText<HTMLInputElement>("Senha atual").value).toBe("");
  });

  it("keeps nothing typed in the address or in the browser", async () => {
    const before = location.href;
    await askForCode();
    expect(location.href).toBe(before);
    expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
  });
});
