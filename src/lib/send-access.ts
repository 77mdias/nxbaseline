import { type AccessAnswer, type AccessRoute, ATTEMPTS_WINDOW_MINUTES } from "@/contracts/acesso";
import type { ErrorBody, ErrorCode } from "@/contracts/error";

export type Refusal = Omit<ErrorBody["erro"], "codigo"> & { codigo: ErrorCode | "sem_conexao" | "sem_resposta" };
export type Reply<R extends AccessRoute> = { answer: AccessAnswer<R>; refusal?: undefined } | { answer?: undefined; refusal: Refusal };

/** It took too long, or what came was not from the API: what was asked for may have been done. */
const NO_ANSWER: Refusal = { codigo: "sem_resposta", mensagem: "Algo deu errado. Tente de novo." };

/** The text of the contract ends with "ou recupere a senha", which only helps who is typing their own password. */
export const orWait = <R extends Refusal | undefined>(refusal: R): R =>
  refusal?.codigo === "muitas_tentativas"
    ? { ...refusal, mensagem: `Muitas tentativas. Espere ${ATTEMPTS_WINDOW_MINUTES} minutos e tente de novo.` }
    : refusal;

/**
 * The access contract, from the browser: every write, and a list that a screen reads again after one. Never throws.
 * `names` fills in the `:names` of the route.
 */
export async function sendAccess<R extends AccessRoute>(
  route: R,
  body: Record<string, unknown> = {},
  names: Record<string, string> = {},
): Promise<Reply<R>> {
  const [method, path = ""] = route.split(" ");
  let response: Response;
  try {
    response = await fetch(`/api/v1${path.replace(/:(\w+)/g, (_, name: string) => encodeURIComponent(names[name] ?? ""))}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    const late = error instanceof DOMException && error.name === "TimeoutError";
    return { refusal: late ? NO_ANSWER : { codigo: "sem_conexao", mensagem: "" } };
  }
  const answer: unknown = await response.json().catch(() => null);
  if (response.ok && answer) return { answer: answer as AccessAnswer<R> };
  return { refusal: (answer as Partial<ErrorBody> | null)?.erro ?? NO_ANSWER };
}
