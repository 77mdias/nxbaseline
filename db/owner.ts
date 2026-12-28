import { LOCAL_HOSTS } from "./seed/index.ts";

/** The address of the owner of the database, who reaches everything, checked before anyone connects with it. */
export function ownerUrl(given = process.env.DATABASE_URL_OWNER): string {
  if (!given) throw new Error("falta DATABASE_URL_OWNER, o endereço do dono do banco.");
  const url = URL.canParse(given) ? new URL(given) : undefined;
  if (!url || !/^postgres(ql)?:$/.test(url.protocol)) throw new Error("DATABASE_URL_OWNER não é um endereço de Postgres.");
  // With `require`, dbmate and `postgres` accept any certificate, and the password could go to someone else.
  if (!LOCAL_HOSTS.has(url.hostname) && url.searchParams.get("sslmode") !== "verify-full") {
    throw new Error("DATABASE_URL_OWNER precisa terminar com sslmode=verify-full, que confere se o servidor é mesmo o do banco.");
  }
  // In the address Neon gives. `postgres` would send it as a setting, which the server refuses.
  url.searchParams.delete("channel_binding");
  return url.href;
}

/** Takes the address of a database out of a text, whole or in parts: the logs of the deploy are public. */
export function hideAddress(text: string, address: string): string {
  const { href, username, password, hostname } = new URL(address);
  return [address, href, password, decodeURIComponent(password), username, hostname]
    .filter((part) => part !== "")
    .reduce((clean, part) => clean.replaceAll(part, "(oculto)"), text);
}
