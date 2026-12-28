import { forbidden, notFound, redirect } from "next/navigation";
import { cache } from "react";
import { type AccessAnswer, type AccessRoute, type ArenaRole, type Link, slug } from "@/contracts/acesso";
import type { ErrorBody, ErrorCode } from "@/contracts/error";
import { log } from "@/server/log";
import { readApi } from "./api";
import { signInAgainPath } from "./entry";

/** Already logged. `screen` turns this into the error page. */
export class ApiFailed extends Error {}

type Read<R extends AccessRoute> = { answer: AccessAnswer<R>; code?: undefined } | { answer?: undefined; code: ErrorCode };

/** A read of the access contract. Any answer but the expected ones is a failure. */
async function read<R extends AccessRoute>(route: R, path: string, expected: ErrorCode[]): Promise<Read<R>> {
  const response = await readApi(`/api/v1/${path}`);
  const body: unknown = await response.json().catch(() => null);
  if (response.ok && body) return { answer: body as AccessAnswer<R> };
  const code = (body as Partial<ErrorBody> | null)?.erro?.codigo;
  if (code && expected.includes(code)) return { code };
  // The route as the contract writes it, and never the path: the one of an invite has its token.
  log({ evento: "erro_tela", rota: route, codigo: response.status });
  throw new ApiFailed(`${route}: ${response.status}`);
}

/** The accesses of whoever is signed in. Once for each page: the shell and the screen inside it both ask. */
export const readLinks = cache(async (): Promise<Link[] | "sem_sessao" | "trocar_senha"> => {
  const { answer, code } = await read("GET /eu/vinculos", "eu/vinculos", ["sem_sessao", "trocar_senha"]);
  return answer?.vinculos ?? (code as "sem_sessao" | "trocar_senha");
});

/** The arena of the address. A name no arena can have does not even reach the API. */
export const readArena = cache(async (name: string): Promise<Link["arena"]> => {
  if (slug.safeParse(name).data !== name) notFound();
  const { answer } = await read("GET /:arena/publico", `${name}/publico`, ["nao_encontrado"]);
  return answer?.arena ?? notFound();
});

/** What the invite may show, or why it does not open. */
export async function readInvite(arena: string, token: string) {
  if (slug.safeParse(arena).data !== arena) notFound();
  const path = `${arena}/convites/${encodeURIComponent(token)}`;
  return read("GET /:arena/convites/:token", path, ["link_invalido", "muitas_tentativas"]);
}

/** How the account signs in, or null without a session. */
export async function readAccount(): Promise<string | null> {
  const { answer } = await read("GET /eu", "eu", ["sem_sessao", "trocar_senha"]);
  return answer ? (answer.email ?? answer.telefones[0]?.telefone ?? "") : null;
}

export type Entrance = { arena: Link["arena"]; roles: ArenaRole[]; links: Link[] };

/**
 * The manager routes ask for a sign-in of the last 7 days, while `GET /eu/vinculos` still answers for 30.
 * shortcut: no screen of the panel reads anything yet, so this asks the only manager route there is and throws the
 * answer away; drop it when "Hoje" has a read of its own. Until the route exists its 404 refuses nobody: the role was
 * already checked, and the panel has no data.
 */
const managerRefusal = cache(
  async (arena: string) =>
    (await read("GET /:arena/gestor/equipe", `${arena}/gestor/equipe`, ["sem_sessao", "sem_permissao", "nao_encontrado"])).code,
);

/** What the person is in the arena, or null when they have to sign in again. Without any of the roles there, 403. */
export async function findEntrance(name: string, roles: readonly ArenaRole[]): Promise<Entrance | null> {
  if (slug.safeParse(name).data !== name) notFound();
  const links = await readLinks();
  if (links === "sem_sessao") return null;
  if (links === "trocar_senha") redirect(`/${name}/criar-senha`);
  const mine = links.filter((link) => link.arena.slug === name && roles.includes(link.papel));
  if (!mine[0]) forbidden();
  const refusal = roles.every((role) => role === "gestor") && (await managerRefusal(name));
  if (refusal === "sem_sessao") return null;
  if (refusal === "sem_permissao") forbidden();
  return { arena: mine[0].arena, roles: mine.map(({ papel }) => papel), links };
}

/**
 * The first line of every page of a panel: the layout alone would not keep the page out of the HTML, because both
 * render at the same time. `page` is where to come back to after signing in again, and only the page knows it.
 * `tests/unit/guards.test.ts` fails when a page forgets this.
 */
export async function enter(arena: string, roles: readonly ArenaRole[], page: string): Promise<Entrance> {
  return (await findEntrance(arena, roles)) ?? redirect(signInAgainPath(arena, `/${arena}/${page}`));
}
