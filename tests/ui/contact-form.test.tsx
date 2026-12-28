import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContactForm } from "@/components/sales/contact-form";

const request = vi.fn<typeof fetch>();
const user = userEvent.setup();

beforeEach(() => vi.stubGlobal("fetch", request));
afterEach(() => {
  vi.unstubAllGlobals();
  request.mockReset();
  history.replaceState(null, "", "/");
});

const button = () => screen.getByRole("button", { name: "Pedir contato" });
const value = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value;
const answer = (status: number, body: unknown = {}) => request.mockResolvedValueOnce(Response.json(body, { status }));

async function fillIn() {
  await user.type(screen.getByLabelText("Seu nome"), "Fulana Exemplo");
  await user.type(screen.getByLabelText("Nome da arena"), "Arena Exemplo");
  await user.type(screen.getByLabelText("Cidade"), "Cidade Exemplo");
  await user.selectOptions(screen.getByLabelText("Estado"), "SP");
  await user.click(screen.getByLabelText("3 a 5"));
  await user.type(screen.getByLabelText("WhatsApp com DDD"), "(11) 90000-0000");
}

function expectNothingLost() {
  expect(["Seu nome", "Nome da arena", "Cidade", "Estado", "WhatsApp com DDD"].map(value)).toEqual([
    "Fulana Exemplo",
    "Arena Exemplo",
    "Cidade Exemplo",
    "SP",
    "(11) 90000-0000",
  ]);
  expect(screen.getByLabelText<HTMLInputElement>("3 a 5").checked).toBe(true);
}

describe("what is wrong in the form", () => {
  it("shows one message for each field, focuses the first and sends nothing", async () => {
    render(<ContactForm />);
    await user.click(button());
    for (const message of [
      "Escreva o seu nome.",
      "Escreva o nome da arena.",
      "Escreva a cidade.",
      "Escolha o estado.",
      "Escolha quantas quadras a arena tem.",
      "Confira o número com DDD, como (11) 90000-0000.",
    ]) {
      expect(screen.getByText(message)).toBeTruthy();
    }
    expect(document.activeElement).toBe(screen.getByLabelText("Seu nome"));
    expect(request).not.toHaveBeenCalled();
  });

  it("drops the message as soon as the field is right, and only that one", async () => {
    render(<ContactForm />);
    await user.click(button());
    await user.keyboard("Fulana");
    expect(screen.queryByText("Escreva o seu nome.")).toBeNull();
    expect(screen.getByText("Escreva a cidade.")).toBeTruthy();
  });

  it("asks for the e-mail when that is the choice, without the number typed before", async () => {
    render(<ContactForm />);
    await fillIn();
    await user.click(screen.getByRole("radio", { name: "E-mail" }));
    const email = screen.getByRole<HTMLInputElement>("textbox", { name: "E-mail" });
    expect([email.type, email.value]).toEqual(["email", ""]);
    await user.click(button());
    expect(screen.getByText("Confira o e-mail, como nome@arena.com.br.")).toBeTruthy();
    expect(document.activeElement).toBe(email);
  });

  it("shows what the server refused in the field it refused", async () => {
    answer(400, { erro: { codigo: "validacao", mensagem: "Confira os campos.", campos: { cidade: "Escreva a cidade." } } });
    render(<ContactForm />);
    await fillIn();
    await user.click(button());
    expect(await screen.findByText("Escreva a cidade.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("Cidade"));
    expect(screen.queryByRole("alert")).toBeNull();
    expectNothingLost();
  });
});

describe("sending", () => {
  it("works with the keyboard alone, and confirms with the focus on the confirmation", async () => {
    history.replaceState(null, "", "/?utm_source=instagram");
    answer(201, { recebido: true });
    render(<ContactForm />);
    await user.tab();
    await user.keyboard("Fulana Exemplo{Tab}Arena Exemplo{Tab}Cidade Exemplo{Tab}");
    await user.selectOptions(screen.getByLabelText("Estado"), "SP");
    await user.keyboard("{Tab}[Space]{Tab}{Tab}(11) 90000-0000{Enter}");
    expect(document.activeElement).toBe(await screen.findByRole("heading", { name: "Pedido recebido." }));
    expect(JSON.parse(String(request.mock.lastCall?.[1]?.body))).toEqual({
      nome: "Fulana Exemplo",
      nome_arena: "Arena Exemplo",
      cidade: "Cidade Exemplo",
      uf: "SP",
      quadras: "1_2",
      contato_tipo: "whatsapp",
      contato: "(11) 90000-0000",
      utm_source: "instagram",
      site: "",
    });
  });

  it("sends once on a double click, and carries what a robot wrote in the hidden field", async () => {
    const pending = Promise.withResolvers<Response>();
    request.mockReturnValueOnce(pending.promise);
    const { container } = render(<ContactForm />);
    await fillIn();
    const hidden = container.querySelector<HTMLInputElement>("[name=site]");
    if (hidden) hidden.value = "http://example.com";
    await user.dblClick(button());
    expect(request).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(request.mock.lastCall?.[1]?.body)).site).toBe("http://example.com");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Enviando" }).disabled).toBe(true);
    pending.resolve(Response.json({ recebido: true }, { status: 201 }));
    expect(await screen.findByText("Pedido recebido.")).toBeTruthy();
  });

  it("confirms the contact that was sent, even if the choice changed on the way", async () => {
    const pending = Promise.withResolvers<Response>();
    request.mockReturnValueOnce(pending.promise);
    render(<ContactForm />);
    await fillIn();
    await user.click(button());
    await user.click(screen.getByRole("radio", { name: "E-mail" }));
    pending.resolve(Response.json({ recebido: true }, { status: 201 }));
    expect(await screen.findByText("A gente responde no seu WhatsApp em até 1 dia útil.")).toBeTruthy();
  });

  const FAILED = "Não deu para enviar. O que você escreveu continua aqui. Tente de novo em alguns minutos.";
  it.each([
    ["429", () => answer(429), "Muitas tentativas. Espere um minuto e tente de novo."],
    ["502", () => answer(502), FAILED],
    ["200, which is not 201", () => answer(200, { recebido: true }), FAILED],
    ["400 without fields", () => answer(400, { erro: { codigo: "validacao" } }), FAILED],
    ["400 with a field that is not here", () => answer(400, { erro: { campos: { outro: "Confira." } } }), FAILED],
    ["400 that is not JSON", () => request.mockResolvedValueOnce(new Response("<p>", { status: 400 })), FAILED],
    ["no answer in time", () => request.mockRejectedValueOnce(new DOMException("", "TimeoutError")), FAILED],
    [
      "no connection",
      () => request.mockRejectedValueOnce(new TypeError("Failed to fetch")),
      "Sem internet. O que você escreveu continua aqui. Toque de novo quando a conexão voltar.",
    ],
  ])("%s: says so, loses nothing and lets the person try again", async (_, fail, message) => {
    fail();
    render(<ContactForm />);
    await fillIn();
    await user.click(button());
    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect(document.activeElement).toBe(button());
    expectNothingLost();

    answer(201);
    await user.keyboard("{Enter}");
    expect(await screen.findByText("Pedido recebido.")).toBeTruthy();
  });
});

it("every link to the form leads to its first field, and to the confirmation after sending", async () => {
  answer(201);
  render(
    <>
      <a href="#contato">Quero conhecer</a>
      <section id="contato">
        <ContactForm />
      </section>
    </>,
  );
  const link = screen.getByRole("link", { name: "Quero conhecer" });
  await user.click(link);
  expect(document.activeElement).toBe(screen.getByLabelText("Seu nome"));
  await fillIn();
  await user.click(button());
  const done = await screen.findByRole("heading", { name: "Pedido recebido." });
  await user.click(link);
  expect(document.activeElement).toBe(done);
});
