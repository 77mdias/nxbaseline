import type { ArenaRole, Link } from "@/contracts/acesso";

/** The first screen of each role, after the arena. */
const FIRST_SCREEN: Record<ArenaRole, string> = {
  gestor: "gestor",
  professor: "professor/aulas",
  aluno: "eu/aulas",
  socio: "eu/carteirinha",
  responsavel: "eu/aulas",
};

export const ROLE_NAMES: Record<ArenaRole, string> = {
  gestor: "gestor",
  professor: "professor",
  aluno: "aluno",
  socio: "sócio",
  responsavel: "responsável",
};

/** What a page says when it opens, by the name that goes in the address. Anyone can write one there, so only these exist. */
export const NOTICES = {
  sessao: "Sua sessão terminou. Entre de novo.",
  saiu: "Você saiu.",
  /** Never in an address: the screen of the second factor is the one that finds it out. */
  tempo: "O tempo acabou. Entre de novo.",
} as const;

export type Panel = "gestor" | "professor" | "eu";

/** Student, member and guardian share one. */
export const panelOf = (role: ArenaRole): Panel => (role === "gestor" || role === "professor" ? role : "eu");

export const panelPath = ({ arena, papel }: Link) => `/${arena.slug}/${FIRST_SCREEN[papel]}`;

/** The cookie with the last choice, as `arena-exemplo.aluno`, and only sent to the page of the choice. */
export const LAST_ACCESS = "ultimo_acesso";

const writeLastAccess = (choice: string, seconds: number) => {
  document.cookie = `${LAST_ACCESS}=${choice}; Path=/entrar/acessos; Max-Age=${seconds}; SameSite=Lax; Secure`;
};

export const rememberAccess = ({ arena, papel }: Link) => writeLastAccess(`${arena.slug}.${papel}`, 31_536_000);

/** On signing out: whoever uses this device next must not read the arena and the role of the person before. */
export const forgetAccess = () => writeLastAccess("", 0);

/** The last choice first, and the others in the order of the API. */
export const lastFirst = (links: Link[], last = "") =>
  links.toSorted((a, b) => Number(`${b.arena.slug}.${b.papel}` === last) - Number(`${a.arena.slug}.${a.papel}` === last));

/** The only access opens by itself; from two on, the person chooses. `arena` keeps to the ones of its address. */
export function startPath(links: Link[], arena?: string): string {
  const mine = arena ? links.filter((link) => link.arena.slug === arena) : links;
  if (mine.length > 1) return arena ? `/entrar/acessos?arena=${arena}` : "/entrar/acessos";
  return mine[0] ? panelPath(mine[0]) : "/entrar";
}

/** Whoever comes here always gets the form, even if the account still answers: a manager screen asks for a newer sign-in. */
export const signInAgainPath = (entrance: string, back: string) => `/${entrance}?aviso=sessao&volta=${encodeURIComponent(back)}`;

const HERE = "http://aqui.invalid";

/** The page to open after signing in, or null when the address does not stay in this app. */
export function internalPath(address: string | null | undefined): string | null {
  if (!address?.startsWith("/") || address.includes("\\") || !URL.canParse(address, HERE)) return null;
  const { origin, pathname, search } = new URL(address, HERE);
  // Checked after the parser, which drops tabs and solves dots: "/\t/x" and "/..//x" only then show the two bars.
  return origin === HERE && !pathname.startsWith("//") ? pathname + search : null;
}

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** What the address of a sign-in page may bring: which notice to show and where the person was. */
export function readEntryMarks({ aviso, volta }: Awaited<SearchParams>): { notice?: keyof typeof NOTICES; back?: string } {
  return {
    notice: aviso === "sessao" || aviso === "saiu" ? aviso : undefined,
    back: typeof volta === "string" ? volta : undefined,
  };
}
