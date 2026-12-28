import { afterEach, describe, expect, it, vi } from "vitest";
import { demoRoutes } from "@/server/api/demonstracao";

const HOST = "https://nxbaseline.wdias.tech";
const FORM = {
  nome: "Fulana Exemplo",
  nome_arena: "Arena Exemplo",
  cidade: "Cidade Exemplo",
  uf: "SP",
  quadras: "3_5",
  contato_tipo: "whatsapp",
  contato: "(11) 90000-0000",
  site: "",
};
const allow = { limit: async () => ({ success: true }) };
const refuse = { limit: async () => ({ success: false }) };

const sendEmail = vi.fn<Parameters<typeof demoRoutes>[0]>(async () => {});
const routes = demoRoutes(sendEmail);

const post = (
  body: unknown,
  headers: Record<string, string> = { Origin: HOST },
  limits: object = { DEMO_LIMIT_IP: allow, DEMO_LIMIT_TOTAL: allow },
) =>
  routes.request(
    `${HOST}/publico/demonstracoes`,
    { method: "POST", headers: { "CF-Connecting-IP": "192.0.2.7", ...headers }, body: JSON.stringify(body) },
    limits,
  );
const sentMessage = () => sendEmail.mock.lastCall?.[1];

afterEach(() => {
  vi.restoreAllMocks();
  sendEmail.mockReset();
});

describe("demo request", () => {
  it("answers one message for each wrong field, all at once", async () => {
    const response = await post({ contato_tipo: "whatsapp" });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      erro: {
        codigo: "validacao",
        mensagem: "Confira os campos.",
        campos: {
          nome: "Escreva o seu nome.",
          nome_arena: "Escreva o nome da arena.",
          cidade: "Escreva a cidade.",
          uf: "Escolha o estado.",
          quadras: "Escolha quantas quadras a arena tem.",
          contato: "Confira o número com DDD, como (11) 90000-0000.",
        },
      },
    });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it.each([
    ["nome", { nome: " \n " }],
    ["nome_arena", { nome_arena: "a".repeat(101) }],
    ["cidade", { cidade: 7 }],
    ["uf", { uf: "XX" }],
    ["quadras", { quadras: "4" }],
    ["contato_tipo", { contato_tipo: "telefone" }],
    ["contato", { contato: "90000-0000" }],
    ["contato", { contato: "nome@arena.com.br" }],
    ["contato", { contato_tipo: "email" }],
  ])("refuses only %s in %j", async (field, wrong) => {
    const response = await post({ ...FORM, ...wrong });
    expect(response.status).toBe(400);
    const { erro } = (await response.json()) as { erro: { campos: Record<string, string> } };
    expect(Object.keys(erro.campos)).toEqual([field]);
  });

  it.each([
    [{ contato: "+55 (11) 90000-0000" }, "WhatsApp: +5511900000000"],
    [{ contato: "55 3000-0000" }, "WhatsApp: +555530000000"],
    [{ contato_tipo: "email", contato: " nome@arena.com.br " }, "E-mail: nome@arena.com.br"],
    [{ utm_source: "instagram_bio-2" }, "Origem: instagram_bio-2"],
  ])("accepts %j", async (fields, lastLine) => {
    const response = await post({ ...FORM, ...fields });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ recebido: true });
    expect(sentMessage()?.text.split("\n").at(-1)).toBe(lastLine);
  });

  it.each(["Beltrana Exemplo", "Instagram", " instagram ", "instagram\n", "a".repeat(31), "", 7])(
    "accepts the request and drops the utm_source %j",
    async (utm_source) => {
      await post(FORM);
      const withoutSource = sentMessage()?.text;
      expect(withoutSource).not.toContain("Origem");
      expect((await post({ ...FORM, utm_source })).status).toBe(201);
      expect(sendEmail).toHaveBeenCalledTimes(2);
      expect(sentMessage()?.text).toBe(withoutSource);
    },
  );

  it("answers the same 201 when the hidden field is filled in, and sends nothing", async () => {
    const response = await post({ site: "https://example.com", uf: "XX" });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ recebido: true });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("answers 502 when the message is not accepted", async () => {
    sendEmail.mockRejectedValue(new Error("refused"));
    const response = await post(FORM);
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ erro: { codigo: "envio_indisponivel" } });
  });

  it.each([
    ["one address", { DEMO_LIMIT_IP: refuse, DEMO_LIMIT_TOTAL: allow }],
    ["everyone", { DEMO_LIMIT_IP: allow, DEMO_LIMIT_TOTAL: refuse }],
  ])("answers 429 over the limit of %s, and sends nothing", async (_limit, limits) => {
    const response = await post(FORM, undefined, limits);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(await response.json()).toMatchObject({ erro: { codigo: "muitas_tentativas" } });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it.each([
    ["DEMO_LIMIT_IP", { DEMO_LIMIT_TOTAL: allow }],
    ["DEMO_LIMIT_TOTAL", { DEMO_LIMIT_IP: allow }],
  ])("answers 502 without %s, and sends nothing", async (_missing, limits) => {
    const response = await post(FORM, undefined, limits);
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ erro: { codigo: "envio_indisponivel" } });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it.each<Record<string, string>>([{}, { Origin: "https://example.com" }])("refuses the origin in %j", async (headers) => {
    const response = await post(FORM, headers);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ erro: { codigo: "sem_permissao" } });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("logs only route, code and duration, even when the error quotes the request", async () => {
    const lines = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );
    sendEmail.mockImplementation(async (_env, { text }) => {
      throw new Error(text);
    });
    const answers = [await post(FORM), await post({ ...FORM, uf: "XX" }), await post({ ...FORM, site: "x" })];
    const logged = lines.flatMap(({ mock }) => mock.calls.map(([entry]) => JSON.parse(entry as string)));
    expect(logged).toEqual(
      [502, 400, 201].map((codigo) => ({
        evento: "pedido_demo",
        rota: "/publico/demonstracoes",
        codigo,
        duracao_ms: expect.any(Number),
      })),
    );
    expect((await Promise.all(answers.map((answer) => answer.text()))).join()).not.toMatch(/Exemplo|90000/);
  });

  it.each(["\r", "\n", "\r\n", "\t", "\u0085", "\u2028", "\u2029"])("keeps %j from forging a line", async (mark) => {
    await post(FORM);
    const subject = sentMessage()?.subject;
    const forged = `a${mark}WhatsApp: 0`;
    await post({ ...FORM, nome: forged, nome_arena: forged, cidade: forged, utm_source: forged });
    expect(sentMessage()).toEqual({
      subject,
      text: [
        "Nome: a WhatsApp: 0",
        "Arena: a WhatsApp: 0",
        "Cidade: a WhatsApp: 0",
        "Estado: SP",
        "Quadras: 3 a 5",
        "WhatsApp: +5511900000000",
      ].join("\n"),
    });
  });
});
