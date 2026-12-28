import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { encode } from "uqr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArenaRecord } from "@/components/nexa/arena-record";
import { ChangeEmail } from "@/components/nexa/change-email";
import { QrCode } from "@/components/nexa/qr-code";
import { RegisterArena } from "@/components/nexa/register-arena";
import { NexaSignIn } from "@/components/nexa/sign-in";
import { PASSWORD_RULE, refusals } from "@/contracts/acesso";
import { accessExamples as examples } from "@/contracts/acesso-exemplos";
import { ERROR_STATUS, type ErrorBody } from "@/contracts/error";
import type { NexaArena } from "@/lib/nexa";

const request = vi.fn<typeof fetch>();
const open = vi.fn<(address: string | URL) => void>();
const user = userEvent.setup();

beforeEach(() => {
  vi.stubGlobal("fetch", request);
  vi.spyOn(location, "assign").mockImplementation(open);
  vi.stubGlobal("scrollTo", vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  request.mockReset();
  open.mockReset();
  document.title = "";
});

const answer = (body: object) => request.mockResolvedValueOnce(Response.json(body));
const refuse = (body: ErrorBody) => request.mockResolvedValueOnce(Response.json(body, { status: ERROR_STATUS[body.erro.codigo] }));
const goOffline = () => request.mockRejectedValueOnce(new TypeError("Failed to fetch"));
const sent = () => {
  const [address, init] = request.mock.lastCall ?? [];
  return { route: `${init?.method} ${String(address)}`, body: JSON.parse(String(init?.body)) as Record<string, unknown> };
};

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string) => user.click(button(name));
const title = (name: string) => screen.findByRole("heading", { level: 1, name });
const alertText = async () => (await screen.findByRole("alert")).textContent;
const focused = () => document.activeElement;
/** The question is over the page, which has a button with the same name. */
const box = () => within(screen.getByRole("dialog"));

const NO_SESSION: ErrorBody = { erro: { codigo: "sem_sessao", mensagem: "Entre para continuar." } };
const WAIT = "Muitas tentativas. Espere 15 minutos e tente de novo.";
const ENTRAR = examples["POST /entrar"];
const FACTOR = examples["POST /2fa"];
const { uri, codigos_reserva } = FACTOR.respostas.ligar;
const SECRET = "EXEMPLOEXEMPLOEXEMPLO";
const [complete, incomplete] = examples["GET /nexa/arenas"].respostas.duas.arenas as unknown as [NexaArena, NexaArena];
const HOST = "app.example";

async function signIn(next: object = ENTRAR.respostas.nexa) {
  answer(next);
  await user.type(field("E-mail"), "pessoa@nexa.example");
  await user.type(field("Senha"), "uma senha bem comprida");
  await press("Entrar");
}

async function scan() {
  await signIn(ENTRAR.respostas.nexa_primeira_vez);
  await title("Ligue o segundo fator.");
  answer(FACTOR.respostas.ligar);
  await user.type(field("Senha"), "uma senha bem comprida");
  await press("Continuar");
  await title("Leia o código com o seu aplicativo de autenticação.");
}

async function confirm() {
  await scan();
  answer(FACTOR.respostas.confirmado);
  await user.type(field("Código de 6 números"), "123456");
  await press("Confirmar");
  await title("Guarde os códigos de reserva.");
}

/** Whether the browser would ask before leaving. */
const asksToLeave = () => !dispatchEvent(new Event("beforeunload", { cancelable: true }));

describe("signing in at the panel of Nexa", () => {
  it("sends no arena, always asks for the second factor and opens the arenas", async () => {
    render(<NexaSignIn />);
    expect(screen.getByRole("heading", { name: "Painel da Nexa." })).toBeTruthy();
    await signIn();
    expect(sent()).toEqual({ route: "POST /api/v1/entrar", body: { login: "pessoa@nexa.example", senha: "uma senha bem comprida" } });
    expect(focused()).toBe(await title("Digite os 6 números do aplicativo."));
    expect(open).not.toHaveBeenCalled();
    answer(FACTOR.respostas.confirmado);
    await user.type(field("Código de 6 números"), "123 456");
    await press("Entrar");
    expect(sent()).toEqual({ route: "POST /api/v1/2fa", body: { acao: "confirmar", codigo: "123456" } });
    expect(open).toHaveBeenCalledExactlyOnceWith("/nexa/arenas");
  });

  it.each([
    ["/nexa/arenas/nova", "/nexa/arenas/nova"],
    ["https://example.com/nexa/arenas", "/nexa/arenas"],
    ["/nexa/../entrar", "/nexa/arenas"],
    ["/entrar", "/nexa/arenas"],
  ])("goes back to %s only inside the panel", async (back, opened) => {
    render(<NexaSignIn back={back} notice="sessao" />);
    expect(screen.getByText("Sua sessão terminou. Entre de novo.")).toBeTruthy();
    await signIn();
    answer(FACTOR.respostas.confirmado);
    await user.type(await screen.findByLabelText("Código de 6 números"), "123456{Enter}");
    expect(open).toHaveBeenCalledExactlyOnceWith(opened);
  });

  it("keeps what was typed after a wrong password, with the text of the contract", async () => {
    render(<NexaSignIn />);
    refuse(ENTRAR.recusas.dado_errado);
    await user.type(field("E-mail"), "pessoa@nexa.example");
    await user.type(field("Senha"), "outra{Enter}");
    expect(await alertText()).toBe(refusals.credencial.mensagem);
    expect([field("E-mail").value, field("Senha").value]).toEqual(["pessoa@nexa.example", "outra"]);
    refuse(ENTRAR.recusas.muitas_tentativas);
    await press("Entrar");
    expect(await alertText()).toBe(refusals.tentativas.mensagem);
  });

  it("a wrong or used code says to wait for the next, and too many do not send to the recovery", async () => {
    render(<NexaSignIn />);
    await signIn();
    refuse(FACTOR.recusas.codigo_errado);
    await user.type(await screen.findByLabelText("Código de 6 números"), "000000{Enter}");
    expect(await screen.findByText("Este código não vale. Espere o próximo no aplicativo.")).toBeTruthy();
    expect([focused(), field("Código de 6 números").value]).toEqual([field("Código de 6 números"), "000000"]);
    refuse(FACTOR.recusas.muitas_tentativas);
    await user.keyboard("{Enter}");
    expect(await alertText()).toBe(WAIT);
  });

  it("takes a reserve code as it is written", async () => {
    render(<NexaSignIn />);
    await signIn();
    await user.click(await screen.findByRole("button", { name: "Usar um código de reserva" }));
    expect(focused()).toBe(await title("Use um código de reserva."));
    expect(screen.getByText("Escreva como está, com maiúsculas e minúsculas.")).toBeTruthy();
    expect(screen.getByText(/Fale com quem cuida do sistema\. Por aqui não dá para desligar\.$/)).toBeTruthy();
    refuse(FACTOR.recusas.reserva_errada);
    await user.type(field("Código de reserva"), "Ab1cD-Ef2gH{Enter}");
    expect(await screen.findByText("Este código de reserva não vale. Tente outro.")).toBeTruthy();
    answer(FACTOR.respostas.confirmado);
    await user.keyboard("{Enter}");
    expect(sent().body).toEqual({ acao: "usar_reserva", codigo_reserva: "Ab1cD-Ef2gH" });
    expect(open).toHaveBeenCalledOnce();
  });

  it("starts over when the ten minutes are gone, at any step", async () => {
    render(<NexaSignIn notice="saiu" />);
    for (const step of ["ask", "password", "scan"]) {
      if (step === "scan") await scan();
      else await signIn(step === "ask" ? ENTRAR.respostas.nexa : ENTRAR.respostas.nexa_primeira_vez);
      refuse(NO_SESSION);
      if (step === "password") await user.type(await screen.findByLabelText("Senha"), "uma senha{Enter}");
      else await user.type(await screen.findByLabelText("Código de 6 números"), "123456{Enter}");
      expect(focused()).toBe(await title("Painel da Nexa."));
      expect(screen.getByText("O tempo acabou. Entre de novo.")).toBeTruthy();
      expect([field("E-mail").value, field("Senha").value]).toEqual(["", ""]);
    }
  });

  it("says in the recovery whose accounts are here, the same with and without one", async () => {
    const seen = [];
    for (const email of ["pessoa@nexa.example", "gestora@arena.example"]) {
      const { container, unmount } = render(<NexaSignIn />);
      await press("Esqueci a senha");
      expect(screen.getByText("Só para contas da Nexa. É gestor, professor ou aluno? Use o link da sua arena.").id).toBe(
        field("E-mail").getAttribute("aria-describedby"),
      );
      answer({ ok: true });
      await user.type(field("E-mail"), `${email}{Enter}`);
      await title("Crie a senha nova.");
      expect(screen.getByText("Não chegou? Confira se digitou o e-mail exato da conta.")).toBeTruthy();
      seen.push(container.textContent);
      unmount();
    }
    expect(seen[0]).toBe(seen[1]);
  });

  it("recovers the password with the rule of 15, keeps the code and ends in the second factor", async () => {
    render(<NexaSignIn />);
    await press("Esqueci a senha");
    expect(focused()).toBe(await title("Recupere a senha."));
    expect(screen.queryByText(/recepção da arena/)).toBeNull();
    answer({ ok: true });
    await user.type(field("E-mail"), "pessoa@nexa.example{Enter}");
    await title("Crie a senha nova.");
    expect(screen.getByText(PASSWORD_RULE.nexa)).toBeTruthy();
    await user.type(field("Código de 6 números"), "123456");
    for (const short of ["curta", "quatorze-letra"]) {
      await user.clear(field("Senha nova"));
      await user.type(field("Senha nova"), `${short}{Enter}`);
      expect(screen.getAllByText(PASSWORD_RULE.nexa)).toHaveLength(1);
      expect(screen.queryByText(PASSWORD_RULE.pessoa)).toBeNull();
    }
    expect(request).toHaveBeenCalledOnce();
    refuse({ erro: refusals.senha_curta_nexa });
    await user.type(field("Senha nova"), " comprida{Enter}");
    expect(await screen.findAllByText(PASSWORD_RULE.nexa)).toHaveLength(1);
    expect(field("Código de 6 números").value).toBe("123456");
    answer(ENTRAR.respostas.nexa_primeira_vez);
    await user.keyboard("{Enter}");
    expect(await screen.findByText("Senha trocada. Os outros aparelhos saíram da conta.")).toBeTruthy();
    await press("Continuar");
    expect(focused()).toBe(await title("Ligue o segundo fator."));
  });
});

describe("turning the second factor on", () => {
  it("shows the key only after the password, and the codes only after the confirmation", async () => {
    const { container } = render(<NexaSignIn />);
    await scan();
    expect(sent()).toEqual({ route: "POST /api/v1/2fa", body: { acao: "ligar", senha: "uma senha bem comprida" } });
    expect(screen.getByRole("img", { name: /^Código QR/ })).toBeTruthy();
    expect(screen.getByText("EXEM PLOE XEMP LOEX EMPL O")).toBeTruthy();
    expect(container.innerHTML).not.toContain(codigos_reserva[0]);
    refuse(FACTOR.recusas.codigo_errado);
    await user.type(field("Código de 6 números"), "000000{Enter}");
    expect(await screen.findByText("Este código não vale. Espere o próximo no aplicativo.")).toBeTruthy();
    answer(FACTOR.respostas.confirmado);
    await user.keyboard("{Enter}");
    expect(focused()).toBe(await title("Guarde os códigos de reserva."));
    expect(screen.getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual([...codigos_reserva]);
    expect(container.innerHTML).not.toMatch(/EXEM ?PLO|<svg[^>]*role="img"/);
  });

  it("warns before leaving with the codes not kept, and only then", async () => {
    render(<NexaSignIn />);
    expect(asksToLeave()).toBe(false);
    await confirm();
    expect(asksToLeave()).toBe(true);
    await press("Entrar no painel");
    expect(open).not.toHaveBeenCalled();
    expect(focused()).toBe(field("Guardei os códigos"));
    await user.click(field("Guardei os códigos"));
    expect(asksToLeave()).toBe(false);
    await press("Entrar no painel");
    expect(open).toHaveBeenCalledExactlyOnceWith("/nexa/arenas");
  });

  describe("when a confirmation got no answer, and the next one says that the session ended", () => {
    const ENDED = "O segundo fator pode já estar ligado. Guarde os códigos e entre de novo.";

    it.each([
      ["no connection", goOffline],
      ["no answer in time", () => request.mockRejectedValueOnce(new DOMException("", "TimeoutError"))],
      ["an answer cut in half", () => request.mockResolvedValueOnce(new Response('{"passo":'))],
    ])("%s: shows the codes to keep, and only then goes back to the start", async (_, fail) => {
      render(<NexaSignIn />);
      await scan();
      fail();
      await user.type(field("Código de 6 números"), "123456{Enter}");
      await screen.findByRole("alert");
      refuse(NO_SESSION);
      await press("Confirmar");
      expect(focused()).toBe(await title("Guarde os códigos de reserva."));
      expect(screen.getByText(ENDED)).toBeTruthy();
      expect(screen.getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual([...codigos_reserva]);
      expect(screen.queryByRole("button", { name: "Entrar no painel" })).toBeNull();

      expect(asksToLeave()).toBe(true);
      await press("Entrar de novo");
      expect(focused()).toBe(field("Guardei os códigos"));
      await user.click(field("Guardei os códigos"));
      expect(asksToLeave()).toBe(false);
      await press("Entrar de novo");
      expect(focused()).toBe(await title("Painel da Nexa."));
      expect(screen.queryByText("O tempo acabou. Entre de novo.")).toBeNull();
      expect(open).not.toHaveBeenCalled();
    });

    it("a confirmation the server refused is not that: the time is just over", async () => {
      const { container } = render(<NexaSignIn />);
      await scan();
      await user.type(field("Código de 6 números"), "123456");
      refuse(FACTOR.recusas.codigo_errado);
      await press("Confirmar");
      refuse({ erro: { codigo: "erro_interno", mensagem: "Algo deu errado. Tente de novo." } });
      await press("Confirmar");
      refuse(NO_SESSION);
      await press("Confirmar");
      await title("Painel da Nexa.");
      expect(screen.getByText("O tempo acabou. Entre de novo.")).toBeTruthy();
      expect(container.innerHTML).not.toContain(codigos_reserva[0]);
    });

    it("the answer that was only late still opens the panel", async () => {
      render(<NexaSignIn />);
      await scan();
      goOffline();
      await user.type(field("Código de 6 números"), "123456{Enter}");
      expect(await alertText()).toBe("Não deu para confirmar. Confira a internet e toque em Confirmar de novo.");
      answer(FACTOR.respostas.confirmado);
      await press("Confirmar");
      await title("Guarde os códigos de reserva.");
      expect(screen.queryByText(ENDED)).toBeNull();
      expect(button("Entrar no painel")).toBeTruthy();
    });
  });

  it("forgets everything when the page is left, even if the browser keeps the page", async () => {
    const { container } = render(<NexaSignIn />);
    await scan();
    act(() => void dispatchEvent(new Event("pagehide")));
    expect(screen.getByRole("heading").textContent).toBe("Painel da Nexa.");
    expect(container.innerHTML).not.toContain("EXEM");
  });

  it("copies only when asked, and says when it could not", async () => {
    const write = vi.spyOn(navigator.clipboard, "writeText");
    render(<NexaSignIn />);
    await scan();
    expect(write).not.toHaveBeenCalled();
    await user.click(screen.getByText("Digitar a chave"));
    await press("Copiar");
    expect(write).toHaveBeenLastCalledWith(SECRET);
    expect(await screen.findByText("Copiado.")).toBeTruthy();
    write.mockRejectedValueOnce(new Error("no"));
    await press("Copiar");
    expect(await screen.findByText("Não deu para copiar. Selecione e copie à mão.")).toBeTruthy();
  });

  it("says when it is already on, or the password is wrong", async () => {
    render(<NexaSignIn />);
    await signIn(ENTRAR.respostas.nexa_primeira_vez);
    refuse({ erro: refusals.senha_do_gestor });
    await user.type(await screen.findByLabelText("Senha"), "errada{Enter}");
    expect(await screen.findByText("A senha não confere. Nada mudou.")).toBeTruthy();
    refuse(FACTOR.recusas.ja_ligado);
    await user.keyboard("{Enter}");
    expect(await alertText()).toBe(refusals.segundo_fator_ligado.mensagem);
  });

  it("never puts the key, a code or the password in an address, the title, the storage, a cookie or the console", async () => {
    const stored = vi.spyOn(Storage.prototype, "setItem");
    const cookie = vi.spyOn(document, "cookie", "set");
    const written = (["log", "info", "warn", "error"] as const).map((name) => vi.spyOn(console, name));
    render(<NexaSignIn />);
    await confirm();
    await user.click(field("Guardei os códigos"));
    await press("Entrar no painel");
    expect([stored.mock.calls, cookie.mock.calls, ...written.map(({ mock }) => mock.calls)].flat()).toEqual([]);
    const seen = [...request.mock.calls.map(([address]) => address), ...open.mock.calls.flat(), location.href, document.title].join(" ");
    expect(seen).not.toMatch(/EXEMPLO|exemp-lo|123456|senha%20|uma senha/);
  });

  it("draws the squares of the encoder, in black on white, with nothing but attributes", () => {
    const html = renderToString(<QrCode label="Código QR" text={uri} />);
    const { data, size } = encode(uri, { ecc: "M", border: 4 });
    const dark = new Set(Array.from(/d="([^"]*)" fill="#000"/.exec(html)?.[1]?.matchAll(/M(\d+) (\d+)h1v1h-1z/g) ?? [], ([, x, y]) => `${x},${y}`));
    expect(data.map((row, y) => row.map((_, x) => dark.has(`${x},${y}`)))).toEqual(data);
    // Four white squares on each side.
    expect(data.every((row, y) => row.every((on, x) => !on || Math.min(x, y, size - 1 - x, size - 1 - y) >= 4))).toBe(true);
    expect(html).toContain(`viewBox="0 0 ${size} ${size}"`);
    expect(html).toContain('fill="#fff"');
    expect(html).toContain('role="img"');
    expect(html).not.toMatch(/style=|otpauth|EXEMPLO/);
  });
});

const register = (organizations = [complete.organizacao]) => render(<RegisterArena host={HOST} organizations={organizations} />);

async function fill() {
  await user.type(field("Nome da organização"), "Organização Nova");
  await user.click(screen.getByRole("radio", { name: "Pro" }));
  await user.type(field("Nome da arena"), "Praia São João");
  await user.type(field("Nome"), "Gestora Exemplo");
  await user.type(field("E-mail"), "Gestora@Praia.example");
}

async function sendArena() {
  await press("Cadastrar e convidar");
  await user.click(box().getByRole("button", { name: "Cadastrar e convidar" }));
}

describe("registering an arena", () => {
  it("asks before it sends, sends once and opens the arena with its own address", async () => {
    const replace = vi.spyOn(history, "replaceState");
    register();
    await fill();
    expect(field("Endereço no app").value).toBe("praia-sao-joao");
    expect(screen.getByText("app.example/praia-sao-joao. Não muda depois.")).toBeTruthy();
    await press("Cadastrar e convidar");
    expect(request).not.toHaveBeenCalled();
    expect(focused()).toBe(box().getByRole("heading", { name: "Cadastrar Praia São João?" }));
    expect(box().getAllByText(/./, { selector: "p" }).map(({ textContent }) => textContent)).toEqual([
      "Endereço: app.example/praia-sao-joao. Não muda depois.",
      "Convite de gestor para gestora@praia.example.",
    ]);
    answer({ arena: { ...incomplete, nome: "Praia São João", slug: "praia-sao-joao" } });
    await user.dblClick(box().getByRole("button", { name: "Cadastrar e convidar" }));
    expect(focused()).toBe(await title("Praia São João"));
    expect(request).toHaveBeenCalledOnce();
    expect(sent()).toEqual({
      route: "POST /api/v1/nexa/arenas",
      body: {
        organizacao: { tipo: "nova", nome: "Organização Nova", plano: "pro" },
        nome: "Praia São João",
        slug: "praia-sao-joao",
        gestor: { nome: "Gestora Exemplo", email: "gestora@praia.example" },
      },
    });
    expect(screen.getByRole("status").textContent).toBe(
      "Praia São João cadastrada. Convite enviado para gestora@praia.example. Não chegou em alguns minutos? Toque em Convidar de novo.",
    );
    expect(replace.mock.lastCall?.[2]).toBe(`/nexa/arenas/${incomplete.id}`);
    expect(document.title).toBe("Praia São João · Nexa");
  });

  it("does nothing on Voltar or Esc, and gives the focus back to the button", async () => {
    register();
    await fill();
    await press("Cadastrar e convidar");
    await user.click(box().getByRole("button", { name: "Voltar" }));
    await vi.waitFor(() => expect(focused()).toBe(button("Cadastrar e convidar")));
    await new Promise((resolve) => setTimeout(resolve, 500));
    await press("Cadastrar e convidar");
    // What the browser does on Esc.
    act(() => screen.getByRole<HTMLDialogElement>("dialog").close());
    await vi.waitFor(() => expect(focused()).toBe(button("Cadastrar e convidar")));
    expect(request).not.toHaveBeenCalled();
    expect(field("Nome da arena").value).toBe("Praia São João");
  });

  it("says what is missing in each field, before any question", async () => {
    register();
    await press("Cadastrar e convidar");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(focused()).toBe(field("Nome da organização"));
    for (const text of ["Escreva o nome da organização.", "Escolha o plano.", "Escreva o nome da arena.", "Escreva o nome."]) expect(screen.getByText(text)).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "Já existe" }));
    await press("Cadastrar e convidar");
    expect(screen.getByText("Escolha a organização.")).toBeTruthy();
    expect(focused()).toBe(screen.getByRole("combobox"));
  });

  it("follows the name until the person writes an address, and refuses what the contract does", async () => {
    register();
    await user.type(field("Nome da arena"), "Entrar");
    await press("Cadastrar e convidar");
    expect(screen.getByText("Este endereço é reservado. Escolha outro.")).toBeTruthy();
    await user.clear(field("Endereço no app"));
    await user.type(field("Endereço no app"), "Minha Arena");
    await user.type(field("Nome da arena"), " na praia");
    expect(field("Endereço no app").value).toBe("Minha Arena");
    expect(screen.getByText(/^Use de 3 a 40 letras minúsculas/)).toBeTruthy();
  });

  it("takes a name typed before the script ran", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    container.innerHTML = renderToString(<RegisterArena host={HOST} organizations={[]} />);
    (container.querySelector('[name="nome"]') as HTMLInputElement).value = "Praia Cedo";
    render(<RegisterArena host={HOST} organizations={[]} />, { container, hydrate: true });
    expect(field("Endereço no app").value).toBe("praia-cedo");
  });

  it.each([
    ["an address in use", () => refuse(examples["POST /nexa/arenas"].recusas.endereco_em_uso), "Este endereço já está em uso.", "Endereço no app"],
    ["the limit of the plan", () => refuse(examples["POST /nexa/arenas"].recusas.limite_do_plano), refusals.limite_unidades.mensagem, undefined],
    ["too many invites", () => refuse({ erro: refusals.tentativas }), WAIT, undefined],
    ["no connection", goOffline, "Não salvou. Confira a internet e toque em Cadastrar e convidar de novo.", undefined],
  ])("%s: says so and loses nothing", async (_, fail, message, where) => {
    register();
    await fill();
    await user.type(field("CNPJ"), "11.222.333/0001-81");
    fail();
    await sendArena();
    expect(await screen.findByText(message)).toBeTruthy();
    expect(focused()).toBe(where ? field(where) : button("Cadastrar e convidar"));
    expect([field("Nome da arena").value, field("CNPJ").value, field("E-mail").value]).toEqual(["Praia São João", "11.222.333/0001-81", "Gestora@Praia.example"]);
    expect(open).not.toHaveBeenCalled();
  });

  it("when the session ended, signs in from another tab and keeps the form", async () => {
    register();
    await fill();
    refuse(NO_SESSION);
    await sendArena();
    expect(await alertText()).toBe("Sua sessão terminou. Entre de novo. Entrar em outra aba");
    const link = screen.getByRole("link", { name: "Entrar em outra aba" });
    expect([link.getAttribute("href"), link.getAttribute("target")]).toEqual(["/nexa/entrar?aviso=sessao", "_blank"]);
    expect(field("Nome da arena").value).toBe("Praia São João");
    expect(open).not.toHaveBeenCalled();
  });

  it("uses an organization that is already there, without what was typed for a new one", async () => {
    register();
    await fill();
    await user.click(screen.getByRole("radio", { name: "Já existe" }));
    await user.selectOptions(screen.getByRole("combobox"), "Organização Exemplo (Pro)");
    answer({ arena: incomplete });
    await sendArena();
    expect(sent().body.organizacao).toEqual({ tipo: "existente", id: complete.organizacao.id });
  });

  it("is off without internet, and says why", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    register([]);
    expect(button("Cadastrar e convidar").disabled).toBe(true);
    expect(screen.getByText("Para cadastrar, espere a internet voltar.")).toBeTruthy();
    // With no organization yet, there is nothing to choose.
    expect(screen.queryByRole("radio", { name: "Já existe" })).toBeNull();
  });
});

describe("one arena", () => {
  it("shows its data, and what is missing", () => {
    const { unmount } = render(<ArenaRecord arena={complete} host={HOST} />);
    for (const text of ["app.example/arena-exemplo", "Organização Exemplo, Pro", "11.222.333/0001-81", "privacidade@arena.example"]) expect(screen.getByText(text)).toBeTruthy();
    // Someone was a manager here: Nexa does not invite any more.
    expect(screen.queryByText(/convite de gestor/)).toBeNull();
    expect(screen.queryByText("Sem eles, nenhuma autorização de menor sai.")).toBeNull();
    unmount();
    render(<ArenaRecord arena={incomplete} host={HOST} />);
    expect(screen.getAllByText("Falta").length).toBeGreaterThan(0);
    expect(screen.getByText("Sem eles, nenhuma autorização de menor sai.")).toBeTruthy();
    expect(screen.getByText("Ninguém aceitou o convite de gestor ainda.")).toBeTruthy();
  });

  it("sends only what changed, never erases, and says it is saved", async () => {
    render(<ArenaRecord arena={complete} host={HOST} />);
    await press("Corrigir dados");
    await user.clear(field("Endereço"));
    await press("Salvar");
    expect(screen.getByText("Para tirar este dado, escreva o novo no lugar.")).toBeTruthy();
    expect(focused()).toBe(field("Endereço"));
    expect(request).not.toHaveBeenCalled();
    await user.keyboard("Rua Nova, 200");
    expect(screen.queryByText("Para tirar este dado, escreva o novo no lugar.")).toBeNull();
    answer({ arena: { ...complete, endereco: "Rua Nova, 200" } });
    await press("Salvar");
    expect(await screen.findByText("Dados salvos.")).toBeTruthy();
    expect(request).toHaveBeenCalledOnce();
    expect(sent()).toEqual({ route: `PATCH /api/v1/nexa/arenas/${complete.id}`, body: { endereco: "Rua Nova, 200" } });
    expect(screen.getByText("Rua Nova, 200")).toBeTruthy();
    expect(focused()).toBe(button("Corrigir dados"));
  });

  it("sends nothing when nothing changed", async () => {
    render(<ArenaRecord arena={complete} host={HOST} />);
    await press("Corrigir dados");
    await press("Salvar");
    expect(request).not.toHaveBeenCalled();
    expect(focused()).toBe(button("Corrigir dados"));
  });

  it("invites the first manager again, with empty fields", async () => {
    render(<ArenaRecord arena={incomplete} host={HOST} notice="Convite enviado." />);
    await press("Convidar de novo");
    expect([field("Nome").value, field("E-mail").value]).toEqual(["", ""]);
    expect(screen.getByText("O convite anterior para de valer.")).toBeTruthy();
    await press("Convidar de novo");
    expect(screen.getByText("Escreva o nome.")).toBeTruthy();
    await user.type(field("Nome"), "Outra Pessoa");
    await user.type(field("E-mail"), "outra@praia.example");
    refuse({ erro: refusals.tentativas });
    await press("Convidar de novo");
    expect(await alertText()).toBe(WAIT);
    refuse(examples["PATCH /nexa/arenas/:id"].recusas.ja_teve_gestor);
    await press("Convidar de novo");
    expect(await alertText()).toBe("Esta arena já teve gestor. Agora, só um gestor da arena convida outro.");
    expect(field("E-mail").value).toBe("outra@praia.example");
    answer({ arena: incomplete });
    await press("Convidar de novo");
    expect(sent().body).toEqual({ gestor: { nome: "Outra Pessoa", email: "outra@praia.example" } });
    expect((await screen.findByText(/^Convite enviado para outra@praia\.example\. Não chegou/)).closest("output")).toBeTruthy();
    expect(focused()).toBe(button("Convidar de novo"));
  });
});

const CODE = "Código do seu aplicativo de autenticação";

async function fillChange() {
  await user.type(field("E-mail atual da conta"), "antigo@arena.example");
  await user.type(field("E-mail novo"), "Novo@arena.example");
  await user.click(screen.getByRole("radio", { name: "Perdeu o acesso ao e-mail" }));
  await user.click(field("Conferi a identidade desta pessoa."));
  await user.type(field(CODE), "123456");
}

async function sendChange() {
  await press("Trocar e-mail");
  await user.click(box().getByRole("button", { name: "Trocar e-mail" }));
}

describe("changing a lost e-mail", () => {
  it("asks for the identity and the code, asks again, and says nothing of the box to the API", async () => {
    render(<ChangeEmail />);
    expect(field("Conferi a identidade desta pessoa.").checked).toBe(false);
    expect(screen.getByText("Se você acabou de usar um código, espere o próximo.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /reserva/ })).toBeNull();
    await press("Trocar e-mail");
    for (const text of ["Escolha o motivo.", "Confira quem é a pessoa antes de trocar.", "O código tem 6 números."]) expect(screen.getByText(text)).toBeTruthy();
    await fillChange();
    await press("Trocar e-mail");
    expect(box().getByRole("heading").textContent).toBe("Trocar o e-mail desta conta?");
    expect(box().getByText("A senha atual para de valer, e a pessoa sai de todos os aparelhos. Avisamos o e-mail antigo.")).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
    answer({ ok: true });
    await user.click(box().getByRole("button", { name: "Trocar e-mail" }));
    expect(
      await screen.findByText("E-mail trocado. A senha antiga não vale mais. Peça para a pessoa tocar em Esqueci a senha, com o e-mail novo."),
    ).toBeTruthy();
    expect(request).toHaveBeenCalledOnce();
    expect(sent()).toEqual({
      route: "POST /api/v1/nexa/contas/trocar-email",
      body: { email_atual: "antigo@arena.example", email_novo: "novo@arena.example", motivo: "perdeu_acesso", codigo: "123456" },
    });
    expect([field("E-mail atual da conta").value, field(CODE).value, field("Conferi a identidade desta pessoa.").checked]).toEqual(["", "", false]);
    expect(focused()).toBe(screen.getByRole("heading", { level: 1 }));
  });

  it("the second tap of a double one changes nothing of what was under the question", async () => {
    render(<ChangeEmail />);
    await fillChange();
    await press("Trocar e-mail");
    await user.click(box().getByRole("button", { name: "Voltar" }));
    await user.click(field("Conferi a identidade desta pessoa."));
    expect(field("Conferi a identidade desta pessoa.").checked).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 500));
    await user.click(field("Conferi a identidade desta pessoa."));
    expect(field("Conferi a identidade desta pessoa.").checked).toBe(false);
  });

  const CONTAS = examples["POST /nexa/contas/trocar-email"].recusas;
  const SPENT = "Este código já foi usado. Digite o próximo.";
  it.each([
    ["a wrong or used code", () => refuse(CONTAS.codigo_errado), ["Este código não vale. Espere o próximo no aplicativo."], ""],
    ["no account", () => refuse({ erro: { codigo: "nao_encontrado", mensagem: "Não achamos conta com este e-mail." } }), ["Não achamos conta com este e-mail.", SPENT], ""],
    ["an e-mail of someone else", () => refuse(CONTAS.email_de_outra_conta), ["Este e-mail já é de outra conta.", SPENT], ""],
    ["the same e-mail", () => refuse({ erro: { codigo: "validacao", mensagem: "x", campos: { email_novo: "Use um e-mail diferente do atual." } } }), ["Use um e-mail diferente do atual."], "123456"],
    ["too many attempts", () => refuse(CONTAS.muitas_tentativas), [`${WAIT} A entrada desta conta no painel também fica fechada nesse tempo.`], "123456"],
    ["no connection", goOffline, ["Não salvou. Confira a internet e toque em Trocar e-mail de novo."], "123456"],
  ])("%s: takes only a spent code out, and says it was", async (_, fail, messages, code) => {
    render(<ChangeEmail />);
    await fillChange();
    fail();
    await sendChange();
    for (const message of messages) expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.queryAllByText(SPENT)).toHaveLength(messages.includes(SPENT) ? 1 : 0);
    expect([field("E-mail atual da conta").value, field("E-mail novo").value, field(CODE).value]).toEqual(["antigo@arena.example", "Novo@arena.example", code]);
    expect([field("Conferi a identidade desta pessoa.").checked, screen.getByRole<HTMLInputElement>("radio", { name: "Perdeu o acesso ao e-mail" }).checked]).toEqual([true, true]);
  });
});

it.each([
  ["the sign-in", <NexaSignIn key="a" />],
  ["the registration", <RegisterArena host={HOST} key="b" organizations={[complete.organizacao]} />],
  ["one arena", <ArenaRecord arena={incomplete} host={HOST} key="c" />],
  ["the change of e-mail", <ChangeEmail key="d" />],
])("before the script runs, no button of %s does anything, and no form goes out by itself", (_, page) => {
  const html = renderToString(page);
  const buttons = (html.match(/<button[^>]*>/g) ?? []).filter((tag) => !tag.includes('aria-label="Mostrar a senha"'));
  expect(buttons.length).toBeGreaterThan(0);
  expect(buttons.filter((tag) => !tag.includes('disabled=""'))).toEqual([]);
  expect((html.match(/<form[^>]*>/g) ?? []).filter((tag) => !tag.includes('method="post"'))).toEqual([]);
  expect(html).not.toMatch(/\sstyle=|<style|<script/);
});
