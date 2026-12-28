import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChooseAccess } from "@/components/entry/choose-access";
import { CreatePassword } from "@/components/entry/create-password";
import { Invite, type InviteView } from "@/components/entry/invite";
import { RecoverPage } from "@/components/entry/recover-page";
import { SignIn } from "@/components/entry/sign-in";
import { SignOut } from "@/components/entry/sign-out";
import { PASSWORD_RULE, refusals, signInAnswer } from "@/contracts/acesso";
import { accessExamples as examples } from "@/contracts/acesso-exemplos";
import { ERROR_STATUS, type ErrorBody } from "@/contracts/error";
import { SUPPORT_CONTACT } from "@/lib/support";

const request = vi.fn<typeof fetch>();
const open = vi.fn<(address: string | URL) => void>();
const user = userEvent.setup();

beforeEach(() => {
  vi.stubGlobal("fetch", request);
  vi.spyOn(location, "assign").mockImplementation(open);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  request.mockReset();
  open.mockReset();
});

const answer = (body: object) => request.mockResolvedValueOnce(Response.json(body));
const refuse = (body: ErrorBody) => request.mockResolvedValueOnce(Response.json(body, { status: ERROR_STATUS[body.erro.codigo] }));
const goOffline = () => request.mockRejectedValueOnce(new TypeError("Failed to fetch"));
const sent = (call = -1) => {
  const [address, init] = request.mock.calls.at(call) ?? [];
  return { address, body: JSON.parse(String(init?.body)) as Record<string, unknown> };
};

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const press = (name: string) => user.click(screen.getByRole("button", { name }));
const title = (name: string) => screen.findByRole("heading", { name });
const focused = () => document.activeElement;

const ARENA = { slug: "arena-exemplo", nome: "Arena Exemplo" };
const WAIT = "Muitas tentativas. Espere 15 minutos e tente de novo.";
const ENTRAR = examples["POST /entrar"];
const NOVA = examples["POST /senha/nova"];
const CONVITE = examples["POST /:arena/convites/:token"];
const CONVITE_CODIGO = examples["POST /:arena/convites/:token/codigo"];
const views = examples["GET /:arena/convites/:token"].respostas;
const CODE = "/api/v1/arena-exemplo/convites/o-token/codigo";
const ACCEPT = "/api/v1/arena-exemplo/convites/o-token";

async function signIn(login = "maria@exemplo.example", senha = "uma senha boa") {
  await user.type(screen.getByLabelText(/^E-mail/), login);
  await user.type(field("Senha"), senha);
  await press("Entrar");
}

async function askForCode() {
  answer({ ok: true });
  render(<RecoverPage arena="arena-exemplo" />);
  await user.type(field("E-mail"), "maria@exemplo.example");
  await press("Enviar o código");
  await title("Crie a senha nova.");
}

const another = () => screen.getByRole("button", { name: /^Enviar outro código/ });

const show = (invite: InviteView, account: string | null = null) =>
  render(<Invite account={account} invite={invite} token="o-token" />);

async function typeEmail(senha = "uma senha boa") {
  await press("Criar minha conta");
  await user.type(field("Seu e-mail"), "maria@exemplo.example");
  await user.type(field("Senha"), senha);
  answer(examples["POST /:arena/convites/:token/codigo"].respostas.sempre);
  await press("Continuar");
  await title("Confira o seu e-mail.");
}

async function accept(view: InviteView = views.com_telefone) {
  show(view, "maria@exemplo.example");
  answer(examples["POST /:arena/convites/:token/codigo"].respostas.sempre);
  await press("Aceitar");
  await title("Confirme que é você.");
}

describe("signing in", () => {
  it("at the arena sends its address and opens the only access", async () => {
    answer(ENTRAR.respostas.um_acesso);
    render(<SignIn arena={ARENA} />);
    expect(screen.getByRole("heading", { name: "Entre na Arena Exemplo." })).toBeTruthy();
    await signIn("(11) 90000-0001");
    expect(sent()).toEqual({
      address: "/api/v1/entrar",
      body: { login: "(11) 90000-0001", senha: "uma senha boa", arena: "arena-exemplo" },
    });
    expect(open).toHaveBeenCalledExactlyOnceWith("/arena-exemplo/eu/aulas");
  });

  it("at the general address says how a phone gets in, and sends no arena", async () => {
    answer(ENTRAR.respostas.dois_acessos);
    render(<SignIn />);
    expect(screen.getByText("Entra com telefone? Use o link da sua arena.")).toBeTruthy();
    await signIn();
    expect(sent().body).not.toHaveProperty("arena");
    expect(open).toHaveBeenCalledExactlyOnceWith("/entrar/acessos");
  });

  it("with two accesses, one of them here, opens this one; with both here, asks", async () => {
    answer(ENTRAR.respostas.dois_acessos);
    const { unmount } = render(<SignIn arena={ARENA} />);
    await signIn();
    expect(open).toHaveBeenLastCalledWith("/arena-exemplo/eu/aulas");
    unmount();

    const both = [{ arena: ARENA, papel: "aluno" }, { arena: ARENA, papel: "socio" }];
    answer({ ...ENTRAR.respostas.um_acesso, vinculos: both });
    render(<SignIn arena={ARENA} />);
    await signIn();
    expect(open).toHaveBeenLastCalledWith("/entrar/acessos?arena=arena-exemplo");
  });

  it("without any access opens the general address, which says so", async () => {
    answer(signInAnswer.parse({ passo: "pronto", vinculos: [], provisoria_gerada_em: null }));
    render(<SignIn back="/arena-exemplo/gestor" />);
    await signIn();
    expect(open).toHaveBeenCalledExactlyOnceWith("/entrar");
  });

  it("goes back to where the session ended, but only inside this app", async () => {
    for (const [back, opened] of [
      ["/arena-exemplo/gestor", "/arena-exemplo/gestor"],
      ["https://example.com/", "/arena-exemplo/eu/aulas"],
      ["//example.com", "/arena-exemplo/eu/aulas"],
    ] as const) {
      answer(ENTRAR.respostas.um_acesso);
      const { unmount } = render(<SignIn arena={ARENA} back={back} notice="sessao" />);
      expect(screen.getByText("Sua sessão terminou. Entre de novo.").closest("output")).toBeTruthy();
      await signIn();
      expect(open).toHaveBeenLastCalledWith(opened);
      unmount();
    }
  });

  it("with a temporary password opens only the creation of the real one", async () => {
    answer(ENTRAR.respostas.com_senha_provisoria);
    render(<SignIn arena={ARENA} />);
    await signIn("(11) 90000-0001");
    expect(open).toHaveBeenCalledExactlyOnceWith("/arena-exemplo/criar-senha");
  });

  it("gives a Nexa account the same answer as a wrong password", async () => {
    for (const nexa of [ENTRAR.respostas.nexa, ENTRAR.respostas.nexa_primeira_vez]) {
      answer(nexa);
      const { unmount } = render(<SignIn />);
      await signIn();
      expect((await screen.findByRole("alert")).textContent).toBe(refusals.credencial.mensagem);
      expect(open).not.toHaveBeenCalled();
      unmount();
    }
  });

  it.each([
    ["a wrong password at the arena", () => refuse(ENTRAR.recusas.dado_errado_na_arena), refusals.credencial_na_arena.mensagem],
    ["no active access", () => refuse(ENTRAR.recusas.sem_vinculo_ativo), refusals.sem_vinculo.mensagem],
    ["an expired temporary password", () => refuse(ENTRAR.recusas.provisoria_vencida), refusals.provisoria_vencida.mensagem],
    ["too many attempts", () => refuse(ENTRAR.recusas.muitas_tentativas), refusals.tentativas.mensagem],
    ["no connection", goOffline, "Não deu para entrar. Confira a internet e toque em Entrar de novo."],
    ["an answer that is not ours", () => request.mockResolvedValueOnce(new Response("<p>", { status: 502 })), "Algo deu errado. Tente de novo."],
    ["no answer in time", () => request.mockRejectedValueOnce(new DOMException("", "TimeoutError")), "Algo deu errado. Tente de novo."],
  ])("%s: says so, keeps what was typed and lets the person try again", async (_, fail, message) => {
    fail();
    render(<SignIn arena={ARENA} />);
    await signIn();
    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect([field("E-mail ou telefone").value, field("Senha").value]).toEqual(["maria@exemplo.example", "uma senha boa"]);
    expect(focused()).toBe(screen.getByRole("button", { name: "Entrar" }));
    expect(open).not.toHaveBeenCalled();

    answer(ENTRAR.respostas.um_acesso);
    await user.keyboard("{Enter}");
    expect(open).toHaveBeenCalledOnce();
  });

  it("never judges the format of the login: only an empty field is wrong", async () => {
    refuse(ENTRAR.recusas.dado_errado);
    render(<SignIn />);
    await press("Entrar");
    expect(focused()).toBe(field("E-mail"));
    expect(screen.getByText("Escreva como você entra.")).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
    await signIn("11 90000-0001");
    expect(field("E-mail").type).toBe("text");
    expect((await screen.findByRole("alert")).textContent).toBe(refusals.credencial.mensagem);
  });

  it("sends once on a double click, and stays locked while the next page opens", async () => {
    answer(ENTRAR.respostas.um_acesso);
    render(<SignIn arena={ARENA} />);
    await user.type(field("E-mail ou telefone"), "maria@exemplo.example");
    await user.type(field("Senha"), "uma senha boa");
    await user.dblClick(screen.getByRole("button", { name: "Entrar" }));
    expect(request).toHaveBeenCalledOnce();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Entrando" }).disabled).toBe(true);
  });

  it("shows and hides the password without losing it", async () => {
    render(<SignIn arena={ARENA} />);
    await user.type(field("Senha"), "segredo");
    await press("Mostrar a senha");
    expect([field("Senha").type, field("Senha").value]).toEqual(["text", "segredo"]);
    await press("Ocultar a senha");
    expect(field("Senha").type).toBe("password");
  });
});

describe("before the script runs", () => {
  it.each([
    ["sign-in", <SignIn arena={ARENA} key="a" />],
    ["recovery", <RecoverPage key="b" />],
    ["the new password", <CreatePassword arena="arena-exemplo" key="c" />],
  ])("%s cannot be sent natively, which would put the password in the address or lose the `Origin`", (_, page) => {
    const html = renderToString(page);
    expect(/<form[^>]*>/.exec(html)?.[0]).toContain('method="post"');
    expect(/<button[^>]*type="submit"[^>]*>/.exec(html)?.[0]).toContain('disabled=""');
    expect(html).not.toMatch(/\sstyle=|<style|<script/);
  });

  it.each([
    ["signing out", <SignOut key="a" to="/entrar?aviso=saiu" />, 1],
    ["an invite", <Invite account={null} invite={views.com_telefone} key="b" token="o-token" />, 2],
    ["an invite, with an account open", <Invite account="maria@exemplo.example" invite={views.com_telefone} key="c" token="o-token" />, 3],
  ])("no button of %s takes a click that would be lost", (_, page, count) => {
    const buttons = renderToString(page).match(/<button[^>]*>/g) ?? [];
    expect(buttons).toHaveLength(count);
    expect(buttons.filter((button) => !button.includes('disabled=""'))).toEqual([]);
    render(page);
    expect(screen.getAllByRole<HTMLButtonElement>("button").filter(({ disabled }) => disabled)).toEqual([]);
  });
});

describe("choosing the access", () => {
  it("leads to each one, and remembers only the arena and the role", async () => {
    const cookie = vi.spyOn(document, "cookie", "set");
    render(<ChooseAccess links={[...ENTRAR.respostas.dois_acessos.vinculos]} />);
    const links = screen.getAllByRole<HTMLAnchorElement>("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Arena Exemplo, aluno", "/arena-exemplo/eu/aulas"],
      ["Quadra Modelo, professor", "/quadra-modelo/professor/aulas"],
    ]);
    links[1]?.addEventListener("click", (event) => event.preventDefault());
    await user.click(links[1] as HTMLElement);
    expect(cookie.mock.lastCall?.[0]).toMatch(/^ultimo_acesso=quadra-modelo\.professor; Path=\/entrar\/acessos;/);
  });
});

describe("recovering the password", () => {
  const SENT = "Se este e-mail tiver conta, o código chega em alguns minutos.";

  it("says the same for any address, and moves the focus to the next title", async () => {
    await askForCode();
    expect(sent()).toEqual({ address: "/api/v1/senha/codigo", body: { email: "maria@exemplo.example" } });
    expect(screen.getByText(SENT)).toBeTruthy();
    expect(focused()).toBe(screen.getByRole("heading"));
    expect(screen.getByText("Vale por 15 minutos.")).toBeTruthy();
    const code = field("Código de 6 números");
    expect([code.autocomplete, code.inputMode, code.maxLength]).toEqual(["one-time-code", "numeric", -1]);
    expect(field("Senha nova").autocomplete).toBe("new-password");
  });

  it("tells who has no e-mail, or lost it, where to go", () => {
    render(<RecoverPage />);
    expect(screen.getByText(/^Entra só com telefone\? Peça uma senha provisória na recepção da arena\./)).toBeTruthy();
    expect(screen.getByText(/^Não abre mais este e-mail\?/).textContent).toContain(`em ${SUPPORT_CONTACT}. Conferimos`);
    expect(screen.getByRole("link", { name: SUPPORT_CONTACT }).getAttribute("href")).toBe("mailto:contato@nxbaseline.wdias.tech");
  });

  it("says the same with and without an account", async () => {
    const seen = [];
    for (const email of ["maria@exemplo.example", "ninguem@exemplo.example"]) {
      const { container, unmount } = render(<RecoverPage arena="arena-exemplo" />);
      expect(container.textContent).not.toContain("Só para contas da Nexa");
      answer({ ok: true });
      await user.type(field("E-mail"), `${email}{Enter}`);
      await title("Crie a senha nova.");
      expect(screen.getByText("Não chegou? Confira se digitou o e-mail exato da conta.")).toBeTruthy();
      seen.push(container.textContent);
      unmount();
    }
    expect(seen[0]).toBe(seen[1]);
  });

  it("shows the rule before any error, and changes the password with a pasted code", async () => {
    await askForCode();
    expect(screen.getByText(PASSWORD_RULE.pessoa)).toBeTruthy();
    answer(NOVA.respostas.recuperada);
    await user.click(field("Código de 6 números"));
    await user.paste(" 123 456 ");
    await user.type(field("Senha nova"), "outra senha");
    await press("Salvar");
    expect(sent()).toEqual({
      address: "/api/v1/senha/nova",
      body: { como: "codigo", email: "maria@exemplo.example", codigo: "123456", senha: "outra senha" },
    });
    expect(await screen.findByText("Senha trocada. Os outros aparelhos saíram da conta.")).toBeTruthy();
    await press("Continuar");
    expect(open).toHaveBeenCalledExactlyOnceWith("/arena-exemplo/eu/aulas");
  });

  it("keeps the code when only the password is refused, and from then on shows the rule of managers", async () => {
    await askForCode();
    refuse(NOVA.recusas.senha_curta_gestor);
    await user.type(field("Código de 6 números"), "123456");
    await user.type(field("Senha nova"), "oito1234");
    await press("Salvar");
    expect(await screen.findAllByText(PASSWORD_RULE.gestor)).toHaveLength(1);
    expect(screen.queryByText(PASSWORD_RULE.pessoa)).toBeNull();
    expect(focused()).toBe(field("Senha nova"));
    expect([field("Código de 6 números").value, field("Senha nova").value]).toEqual(["123456", "oito1234"]);

    await user.keyboard("5678");
    expect(field("Senha nova").getAttribute("aria-invalid")).toBeNull();
    expect(screen.getByText(PASSWORD_RULE.gestor)).toBeTruthy();
    answer(NOVA.respostas.recuperada);
    await user.keyboard("{Enter}");
    expect(sent().body).toMatchObject({ codigo: "123456", senha: "oito12345678" });
  });

  it("keeps the password when only the code is refused", async () => {
    await askForCode();
    refuse(NOVA.recusas.codigo_errado);
    await user.type(field("Código de 6 números"), "000000");
    await user.type(field("Senha nova"), "outra senha");
    await press("Salvar");
    expect(await screen.findByText("Este código não vale. Confira ou peça outro.")).toBeTruthy();
    expect(focused()).toBe(field("Código de 6 números"));
    expect(field("Senha nova").value).toBe("outra senha");
  });

  it("does not say it failed for whom has an account: only the limit of attempts and the connection", async () => {
    render(<RecoverPage />);
    await user.type(field("E-mail"), "maria@exemplo.example");
    refuse(examples["POST /senha/codigo"].recusas.muitas_tentativas);
    await press("Enviar o código");
    expect((await screen.findByRole("alert")).textContent).toBe(WAIT);
    goOffline();
    await press("Enviar o código");
    expect((await screen.findByRole("alert")).textContent).toContain("Confira a internet");
    expect(field("E-mail").value).toBe("maria@exemplo.example");
  });

  it("tells whoever tried the code too many times to wait, and not to recover the password, which is this", async () => {
    await askForCode();
    refuse(NOVA.recusas.muitas_tentativas);
    await user.type(field("Código de 6 números"), "123456");
    await user.type(field("Senha nova"), "outra senha");
    await press("Salvar");
    expect((await screen.findByRole("alert")).textContent).toBe(WAIT);
    expect([field("Código de 6 números").value, field("Senha nova").value]).toEqual(["123456", "outra senha"]);
  });

  it("sends another code only after 60 seconds, and then waits again", async () => {
    await askForCode();
    expect(another().getAttribute("aria-disabled")).toBe("true");
    await user.click(another());
    expect(request).toHaveBeenCalledOnce();

    const later = Date.now() + 61_000;
    vi.spyOn(Date, "now").mockImplementation(() => later);
    await vi.waitFor(() => expect(another().getAttribute("aria-disabled")).toBe("false"), { timeout: 3000 });
    answer({ ok: true });
    await user.click(another());
    expect(request).toHaveBeenCalledTimes(2);
    expect(await screen.findAllByText(SENT)).toHaveLength(2);
    expect(another().getAttribute("aria-disabled")).toBe("true");
    expect(focused()).toBe(another());
  });
});

describe("after a temporary password", () => {
  it("creates the password and says when the arena generated the other one", async () => {
    answer(NOVA.respostas.depois_da_provisoria);
    render(<CreatePassword arena="arena-exemplo" />);
    await user.type(field("Senha nova"), "curta");
    await press("Salvar");
    expect(request).not.toHaveBeenCalled();
    expect(focused()).toBe(field("Senha nova"));
    await user.keyboard(" não é mais{Enter}");
    expect(sent().body).toEqual({ como: "provisoria", senha: "curta não é mais" });
    expect(await screen.findByText("A arena gerou uma senha provisória para você em 12 de março.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Continuar" }).getAttribute("href")).toBe("/arena-exemplo/eu/aulas");
  });

  it("asks to sign in again when the session ended", async () => {
    refuse({ erro: { codigo: "sem_sessao", mensagem: "Entre para continuar." } });
    render(<CreatePassword arena="arena-exemplo" />);
    await user.type(field("Senha nova"), "uma senha boa{Enter}");
    expect(open).toHaveBeenCalledExactlyOnceWith("/arena-exemplo?aviso=sessao&volta=%2Farena-exemplo%2Fcriar-senha");
  });
});

describe("an invite", () => {
  it("shows only the arena, the role and the masked phone", async () => {
    const { container } = show(views.com_telefone);
    expect(screen.getByRole("heading").textContent).toBe("A Arena Exemplo abriu um acesso para você.");
    expect(container.textContent).toContain("Você entra como aluno.");
    await press("Criar minha conta");
    expect([field("Seu e-mail").value, field("Seu e-mail").autocomplete]).toEqual(["", "email"]);
  });

  it("creates an account by e-mail: the code, the terms and in", async () => {
    show(views.so_email);
    await typeEmail();
    expect(sent()).toEqual({ address: CODE, body: { email: "maria@exemplo.example" } });
    expect(focused()).toBe(screen.getByRole("heading"));
    expect(screen.getByText(/^Abra a mensagem que enviamos para/).textContent).toBe(
      "Abra a mensagem que enviamos para maria@exemplo.example e siga o que ela diz. Se vier um código, digite aqui.",
    );

    await user.type(field("Código de 6 números"), "123456");
    await press("Criar minha conta");
    expect(screen.getByText("Para continuar, aceite os Termos de Uso.")).toBeTruthy();
    expect(focused()).toBe(screen.getByRole("checkbox", { name: /^Li e aceito os/ }));
    await user.keyboard("[Space]");
    expect(screen.queryByText("Para continuar, aceite os Termos de Uso.")).toBeNull();
    answer(CONVITE.respostas.entrou);
    await press("Criar minha conta");
    expect(sent()).toEqual({
      address: ACCEPT,
      body: { como: "email", email: "maria@exemplo.example", senha: "uma senha boa", codigo: "123456", termos: true },
    });
    expect(open).toHaveBeenCalledExactlyOnceWith("/arena-exemplo/eu/aulas?aviso=entrou");
  });

  it("opens the terms and the policy of the app in another tab, and says so", async () => {
    show(views.so_email);
    await typeEmail();
    const links = screen.getAllByRole("link").map((link) => [link.getAttribute("aria-label"), link.getAttribute("href")]);
    expect(links).toEqual([
      ["Termos de Uso (abre em outra aba)", "/termos"],
      ["Política de Privacidade (abre em outra aba)", "/privacidade/sistema"],
    ]);
    // The address here has the token of the invite.
    for (const link of screen.getAllByRole("link")) expect([link.getAttribute("target"), link.getAttribute("rel")]).toEqual(["_blank", "noopener noreferrer"]);
  });

  it("after too many attempts says to wait, and not to recover a password that does not exist yet", async () => {
    show(views.so_email);
    await press("Criar minha conta");
    await user.type(field("Seu e-mail"), "maria@exemplo.example");
    await user.type(field("Senha"), "uma senha boa");
    refuse({ erro: refusals.tentativas });
    await press("Continuar");
    expect((await screen.findByRole("alert")).textContent).toBe(WAIT);
    answer(CONVITE_CODIGO.respostas.sempre);
    await press("Continuar");
    await user.type(await screen.findByLabelText("Código de 6 números"), "123456");
    await user.click(screen.getByRole("checkbox"));
    refuse({ erro: refusals.tentativas });
    await press("Criar minha conta");
    expect((await screen.findByRole("alert")).textContent).toBe(WAIT);
  });

  it("changes the e-mail without losing the password or what was accepted", async () => {
    show(views.gestor);
    await typeEmail("uma senha bem boa");
    for (const box of screen.getAllByRole("checkbox")) await user.click(box);
    await press("Trocar o e-mail");
    expect([field("Seu e-mail").value, field("Senha").value]).toEqual(["maria@exemplo.example", "uma senha bem boa"]);
    answer(examples["POST /:arena/convites/:token/codigo"].respostas.sempre);
    await press("Continuar");
    await title("Confira o seu e-mail.");
    expect(screen.getAllByRole<HTMLInputElement>("checkbox").map(({ checked }) => checked)).toEqual([true, true]);
    expect(field("Código de 6 números").value).toBe("");
  });

  it("brings the password back when only it is refused, with the code still there", async () => {
    show(views.so_email);
    await typeEmail();
    await user.type(field("Código de 6 números"), "123456");
    await user.click(screen.getByRole("checkbox"));
    refuse(CONVITE.recusas.senha_comum);
    await press("Criar minha conta");
    expect(await screen.findByText("Esta senha é fácil de adivinhar. Escolha outra.")).toBeTruthy();
    expect(focused()).toBe(field("Senha"));
    expect(field("Senha").closest(".hidden")).toBeNull();
    expect(field("Código de 6 números").value).toBe("123456");
    await user.clear(field("Senha"));
    await user.keyboard("bem mais difícil");
    expect(field("Senha").closest(".hidden")).toBeNull();
    answer(CONVITE.respostas.entrou);
    await user.keyboard("{Enter}");
    expect(sent().body).toMatchObject({ codigo: "123456", senha: "bem mais difícil", termos: true });
  });

  it("creates an account by phone, without any code", async () => {
    show(views.com_telefone);
    await press("Criar minha conta");
    await user.type(field("Senha"), "uma senha boa");
    await user.click(screen.getByRole("radio", { name: "Telefone" }));
    expect(screen.getByText("(••) •••••-0001")).toBeTruthy();
    expect(screen.getByText("Vale só na Arena Exemplo. Se esquecer a senha, a recepção gera outra.")).toBeTruthy();
    await user.click(screen.getByRole("checkbox"));
    refuse(CONVITE.recusas.telefone_nao_deu);
    await press("Criar minha conta");
    expect((await screen.findByRole("alert")).textContent).toBe(refusals.convite_por_telefone.mensagem);
    answer(CONVITE.respostas.entrou);
    await press("Criar minha conta");
    expect(sent()).toEqual({ address: ACCEPT, body: { como: "telefone", senha: "uma senha boa", termos: true } });
    expect(open).toHaveBeenCalledOnce();
  });

  it("without a phone on record offers only the e-mail", async () => {
    show(views.so_email);
    await press("Criar minha conta");
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("to a manager asks for 12 characters and 18 years, and opens the panel", async () => {
    show(views.gestor);
    await press("Criar minha conta");
    expect(screen.queryByRole("radio")).toBeNull();
    expect(field("Seu e-mail").value).toBe("");
    expect(screen.getByText(PASSWORD_RULE.gestor)).toBeTruthy();
    await user.type(field("Seu e-mail"), "gestora@exemplo.example");
    await user.type(field("Senha"), "oito1234");
    await press("Continuar");
    expect(request).not.toHaveBeenCalled();
    expect(focused()).toBe(field("Senha"));
    await user.keyboard("5678");
    answer(examples["POST /:arena/convites/:token/codigo"].respostas.sempre);
    await press("Continuar");
    await user.type(await screen.findByLabelText("Código de 6 números"), "123456");
    await user.click(screen.getByRole("checkbox", { name: /^Li e aceito os/ }));
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Tenho 18 anos ou mais" }).checked).toBe(false);
    await press("Criar minha conta");
    expect(screen.getByText("Só quem tem 18 anos ou mais pode ser gestor.")).toBeTruthy();
    await user.click(screen.getByRole("checkbox", { name: "Tenho 18 anos ou mais" }));
    answer(CONVITE.respostas.entrou_gestor);
    await press("Criar minha conta");
    expect(sent().body).toMatchObject({ como: "email", maior_de_18: true, termos: true, senha: "oito12345678" });
    expect(open).toHaveBeenCalledExactlyOnceWith("/arena-exemplo/gestor?aviso=entrou");
  });

  it("signs in with the account that exists without sending the arena, and comes back to this page", async () => {
    answer(signInAnswer.parse({ passo: "pronto", vinculos: [], provisoria_gerada_em: null }));
    show(views.com_telefone);
    await press("Já tenho conta");
    await title("Entre na sua arena.");
    expect(screen.getByText(/^Sua conta é só por telefone\? Crie um acesso novo aqui\./)).toBeTruthy();
    await user.type(field("E-mail"), "maria@exemplo.example");
    await user.type(field("Senha"), "a antiga");
    await press("Entrar");
    expect(sent()).toEqual({ address: "/api/v1/entrar", body: { login: "maria@exemplo.example", senha: "a antiga" } });
    expect(open).toHaveBeenCalledExactlyOnceWith("/arena-exemplo/convite/o-token");
  });

  describe("with an account already open", () => {
    it("says whose account it is, and links it with the code and a new password", async () => {
      await accept();
      expect(sent()).toEqual({ address: CODE, body: {} });
      expect(screen.getByText("A antiga para de valer em todos os seus acessos, e os outros aparelhos saem da conta.")).toBeTruthy();
      expect(screen.queryByRole("checkbox")).toBeNull();
      await user.type(field("Código enviado para m•••a@exemplo.example"), "123456");
      await user.type(field("Senha nova"), "uma senha nova");
      refuse(CONVITE.recusas.senha_repetida);
      await press("Confirmar e entrar");
      expect(await screen.findByText("Escolha uma senha diferente da atual.")).toBeTruthy();
      expect(field("Código enviado para m•••a@exemplo.example").value).toBe("123456");
      answer(CONVITE.respostas.entrou);
      await press("Confirmar e entrar");
      expect(sent()).toEqual({ address: ACCEPT, body: { como: "conta", codigo: "123456", senha: "uma senha nova" } });
      expect(open).toHaveBeenCalledExactlyOnceWith("/arena-exemplo/eu/aulas?aviso=entrou");
    });

    it("after too many attempts says to wait, before and after the code", async () => {
      show(views.com_telefone, "maria@exemplo.example");
      refuse({ erro: refusals.tentativas });
      await press("Aceitar");
      expect((await screen.findByRole("alert")).textContent).toBe(WAIT);
      answer(CONVITE_CODIGO.respostas.sempre);
      await press("Aceitar");
      await user.type(await screen.findByLabelText("Código enviado para m•••a@exemplo.example"), "123456");
      await user.type(field("Senha nova"), "uma senha nova");
      refuse({ erro: refusals.tentativas });
      await press("Confirmar e entrar");
      expect((await screen.findByRole("alert")).textContent).toBe(WAIT);
    });

    it("asks a manager for the 18 years too", async () => {
      await accept(views.gestor);
      expect(screen.getByRole("checkbox", { name: "Tenho 18 anos ou mais" })).toBeTruthy();
      expect(screen.getByText(PASSWORD_RULE.gestor)).toBeTruthy();
    });

    it("sends nothing for whoever does not know the arena", async () => {
      show(views.com_telefone, "maria@exemplo.example");
      expect(screen.getByText("Você está na conta maria@exemplo.example.")).toBeTruthy();
      await press("Não conheço esta arena");
      await title("Tudo bem.");
      expect(screen.getByText("Nada foi ligado à sua conta.")).toBeTruthy();
      expect(request).not.toHaveBeenCalled();
    });

    it("signs out and comes back, to use another account", async () => {
      answer({ ok: true });
      show(views.com_telefone, "maria@exemplo.example");
      const cookie = vi.spyOn(document, "cookie", "set");
      await press("Usar outra conta");
      expect(sent().address).toBe("/api/v1/sair");
      expect(cookie.mock.lastCall?.[0]).toMatch(/^ultimo_acesso=; Path=\/entrar\/acessos; Max-Age=0;/);
      expect(open).toHaveBeenCalledExactlyOnceWith("/arena-exemplo/convite/o-token");
    });

    it("explains an account with only a phone, and asks to sign in again when the session ended", async () => {
      show(views.com_telefone, "(••) •••••-0001");
      refuse(examples["POST /:arena/convites/:token/codigo"].recusas.conta_so_telefone);
      await press("Aceitar");
      expect((await screen.findByRole("alert")).textContent).toBe(refusals.conta_so_telefone.mensagem);
      refuse({ erro: { codigo: "sem_sessao", mensagem: "Entre para continuar." } });
      await press("Aceitar");
      await title("Entre na sua arena.");
      expect(screen.getByText("Sua sessão terminou. Entre de novo.")).toBeTruthy();
    });
  });

  it("that is not good any more says so at any step", async () => {
    show(views.so_email);
    await typeEmail();
    await user.type(field("Código de 6 números"), "123456");
    await user.click(screen.getByRole("checkbox"));
    refuse(CONVITE.recusas.nao_vale_mais);
    await press("Criar minha conta");
    await title("Bola fora.");
    expect(screen.getByText("Este convite não vale mais. Peça outro na recepção da arena.")).toBeTruthy();
  });

  it("never puts the code, the password or the token in the storage, the title or another address", async () => {
    const stored = vi.spyOn(Storage.prototype, "setItem");
    const written = vi.spyOn(console, "log");
    show(views.so_email);
    await typeEmail("segredo-da-maria");
    await user.type(field("Código de 6 números"), "123456");
    await user.click(screen.getByRole("checkbox"));
    answer(CONVITE.respostas.entrou);
    await press("Criar minha conta");
    expect([stored.mock.calls, written.mock.calls, document.cookie, document.title]).toEqual([[], [], "", ""]);
    const addresses = [...request.mock.calls.map(([address]) => String(address)), ...open.mock.calls.map(([address]) => String(address))];
    expect(addresses.join(" ")).not.toMatch(/segredo|123456|maria/);
    expect(open.mock.lastCall?.[0]).not.toContain("o-token");
  });
});
