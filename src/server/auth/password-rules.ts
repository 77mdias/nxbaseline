import { PASSWORD_MIN, type PasswordProfile, type refusals } from "@/contracts/acesso";
import { toE164 } from "@/contracts/fields";
import { COMMON_PASSWORDS } from "./common-passwords";

/** `Arena São João` and `arena-sao-joao` are the same password for who tries to guess it. */
const plain = (text: string) => text.normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");
/** Whoever is asked for a longer password adds a number at the end. */
const withoutNumber = (text: string) => text.replace(/\d+$/, "");

export type PasswordOwner = {
  perfil: PasswordProfile;
  /** Null when the account signs in only by phone. */
  email: string | null;
  /** Names and addresses of the arenas of the person, with the one of the invite. */
  arenas: readonly string[];
};

/**
 * Why a new password is refused, or null. Never answer this before the right code: it tells who the person is.
 * Any phone is refused, not only the one of the person, because the sign-in connection cannot read it.
 */
export function passwordProblem(
  senha: string,
  { perfil, email, arenas }: PasswordOwner,
): Extract<keyof typeof refusals, "senha_curta_gestor" | "senha_curta_nexa" | "senha_comum"> | null {
  if (perfil !== "pessoa" && senha.length < PASSWORD_MIN[perfil]) return perfil === "nexa" ? "senha_curta_nexa" : "senha_curta_gestor";

  const typed = plain(senha);
  const guesses = [typed, withoutNumber(typed)];
  const own = [...arenas, email ?? "", email?.split("@")[0] ?? ""].flatMap((name) => [plain(name), withoutNumber(plain(name))]);
  const guessable =
    // `11111111`, `abababab`: too few different characters for any list to have them all.
    new Set(senha.toLowerCase()).size < 5 ||
    guesses.some((guess) => guess && (COMMON_PASSWORDS.has(guess) || own.includes(guess))) ||
    // With the area code, and without it.
    toE164(senha) !== "" ||
    toE164(`11${senha}`) !== "";
  return guessable ? "senha_comum" : null;
}
