import type { ErrorBody } from "@/contracts/error";

/**
 * Stops a request with an answer the person can act on. Thrown inside a transaction, it also undoes what was saved.
 * `answerError` turns it into the response.
 */
export class Refusal extends Error {
  override name = "Refusal";
  constructor(
    readonly erro: ErrorBody["erro"],
    /** Seconds, for `Retry-After`. */
    readonly retryAfter?: number,
  ) {
    // Not the message for the person: nothing here should end up in a log.
    super(erro.codigo);
  }
}

export const NOT_FOUND = { codigo: "nao_encontrado", mensagem: "Não encontrado." } as const satisfies ErrorBody["erro"];

export const NO_SESSION = { codigo: "sem_sessao", mensagem: "Entre para continuar." } as const satisfies ErrorBody["erro"];
