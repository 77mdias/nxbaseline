import type { AccessAnswer } from "@/contracts/acesso";

export type TeamAnswer = AccessAnswer<"GET /:arena/gestor/equipe">;

/** Who can no longer sign in, because the way in they had came from a manager who was taken away. */
export type LostAccess = { pessoa_id: string; nome: string; precisa: "provisoria" | "convite" };

/**
 * Turn it on together with the API that answers `sem_acesso` when a manager is taken away. Until then the temporary
 * passwords they made go on, and neither the question before nor the message after a lost connection may say otherwise.
 */
export const VOIDS_TEMPORARY_PASSWORDS = false;

/** "Ana, Beto e Caio" */
export const listNames = (people: { nome: string }[]) => new Intl.ListFormat("pt-BR").format(people.map(({ nome }) => nome));
