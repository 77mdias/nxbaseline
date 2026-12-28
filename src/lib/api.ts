import { env } from "cloudflare:workers";
import { headers } from "next/headers";
import { api } from "@/server/api";
import type { Env } from "@/server/env";

/** Host of the app, where the arenas are. The panel of Nexa is at another one, so it comes from the setting. */
export const appHost = (): string => URL.parse((env as Env).APP_URL)?.host ?? "";

/**
 * The only door between screens and server: calls the API inside the process, without network, with
 * the headers (and so the session) of the page request. Same checks as a call from the browser.
 */
export async function readApi(path: `/api/${string}`): Promise<Response> {
  const incoming = new Headers(await headers());
  const { APP_URL, NEXA_URL } = env as Env;
  // The API answers only at these two, and the headers have the host without the scheme.
  const address = [APP_URL, NEXA_URL].find((known) => URL.parse(known)?.host === incoming.get("host"));
  return api.request(new URL(path, address ?? "http://localhost"), { headers: incoming }, env as Env);
}
