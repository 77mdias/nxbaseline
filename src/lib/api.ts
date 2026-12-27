import { env } from "cloudflare:workers";
import { headers } from "next/headers";
import { api } from "@/server/api";
import type { Env } from "@/server/env";

/**
 * The only door between screens and server: calls the API inside the process, without network, with
 * the headers (and so the session) of the page request. Same checks as a call from the browser.
 */
export async function readApi(path: `/api/${string}`): Promise<Response> {
  const incoming = new Headers(await headers());
  const url = new URL(path, `http://${incoming.get("host") ?? "localhost"}`);
  return api.request(url, { headers: incoming }, env as Env);
}
