import type { DemoRequestBody } from "@/contracts/demonstracao";
import type { ErrorBody } from "@/contracts/error";

/** `offline`: the request did not get out. `failed`: no answer in time, or one this screen does not expect. */
export type Outcome = "sent" | "busy" | "offline" | "failed" | { campos: Record<string, string> };

/** Never throws, and only says `sent` when the server took the request. */
export async function sendRequest(body: DemoRequestBody): Promise<Outcome> {
  let response: Response;
  try {
    response = await fetch("/api/v1/publico/demonstracoes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    return error instanceof DOMException && error.name === "TimeoutError" ? "failed" : "offline";
  }
  if (response.status === 201) return "sent";
  if (response.status === 429) return "busy";
  if (response.status !== 400) return "failed";
  const answer = (await response.json().catch(() => null)) as Partial<ErrorBody> | null;
  return answer?.erro?.campos ? { campos: answer.erro.campos } : "failed";
}
