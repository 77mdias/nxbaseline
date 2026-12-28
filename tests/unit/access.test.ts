import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFailed, readInvite } from "@/lib/access";

const readApi = vi.hoisted(() => vi.fn<(path: string) => Promise<Response>>());
vi.mock("@/lib/api", () => ({ readApi }));

const TOKEN = "um-token-que-nao-pode-aparecer";

describe("an answer no screen knows how to treat", () => {
  const lines = vi.spyOn(console, "log").mockImplementation(() => {});
  beforeEach(() => void lines.mockClear());

  it.each([
    [
      "a failure of the API",
      () => Response.json({ erro: { codigo: "erro_interno", mensagem: "Maria Exemplo, maria@exemplo.example, 123456" } }, { status: 500 }),
      500,
    ],
    ["a refusal that is not of this route", () => Response.json({ erro: { codigo: "conflito", mensagem: "x" } }, { status: 409 }), 409],
    ["something that is not JSON", () => new Response("<p>", { status: 502 }), 502],
  ])("%s goes once to the log, with the route of the contract and nothing of the address or of the answer", async (_, answer, status) => {
    readApi.mockResolvedValueOnce(answer());
    const failure = await readInvite("arena-exemplo", TOKEN).catch((error: unknown) => error);
    expect(readApi).toHaveBeenLastCalledWith(`/api/v1/arena-exemplo/convites/${TOKEN}`);
    expect(lines.mock.calls).toEqual([[JSON.stringify({ evento: "erro_tela", rota: "GET /:arena/convites/:token", codigo: status })]]);
    // The framework may write the message of an error on its own.
    expect(failure).toBeInstanceOf(ApiFailed);
    expect(String(failure)).not.toContain(TOKEN);
  });

  it("a refusal the screen expects is not a failure", async () => {
    readApi.mockResolvedValueOnce(Response.json({ erro: { codigo: "link_invalido", mensagem: "x" } }, { status: 410 }));
    expect(await readInvite("arena-exemplo", TOKEN)).toEqual({ code: "link_invalido" });
    expect(lines).not.toHaveBeenCalled();
  });
});
