import type { AccessAnswer, AccessRoute } from "@/contracts/acesso";
import type { ErrorBody, ErrorCode } from "@/contracts/error";

type WriteRoute = Exclude<AccessRoute, `GET ${string}`>;
export type Refusal = Omit<ErrorBody["erro"], "codigo"> & { codigo: ErrorCode | "sem_conexao" };
export type Reply<R extends WriteRoute> = { answer: AccessAnswer<R>; refusal?: undefined } | { answer?: undefined; refusal: Refusal };

const FAILED: Refusal = { codigo: "erro_interno", mensagem: "Algo deu errado. Tente de novo." };

/** A write of the access contract, from the browser. Never throws. `names` fills in the `:names` of the route. */
export async function sendAccess<R extends WriteRoute>(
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
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    const late = error instanceof DOMException && error.name === "TimeoutError";
    return { refusal: late ? FAILED : { codigo: "sem_conexao", mensagem: "" } };
  }
  const answer: unknown = await response.json().catch(() => null);
  if (response.ok && answer) return { answer: answer as AccessAnswer<R> };
  return { refusal: (answer as Partial<ErrorBody> | null)?.erro ?? FAILED };
}
