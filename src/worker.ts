import pages from "vinext/server/fetch-handler";
import { api } from "./server/api";
import type { Env } from "./server/env";
import { contentSecurityPolicy, createNonce, FONT_CACHE, httpsRedirect, withSecurityHeaders } from "./server/http";
import { startDailyRoutine } from "./server/jobs";
import { consumeTasks } from "./server/queues";
import type { Task } from "./server/queues/task";

/** Screens only read: every write goes through the API, which checks origin and role. */
function renderPage(request: Request, csp: string, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  // vinext takes the nonce for its scripts from the policy in the request; this also drops one sent by a client.
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", csp);
  return pages.fetch(new Request(request, { headers }), env, ctx);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const redirect = httpsRedirect(url);
    if (redirect) return redirect;

    const csp = contentSecurityPolicy([`'nonce-${createNonce()}'`], import.meta.env.DEV);
    const response = url.pathname.startsWith("/api/")
      ? await api.fetch(request, env, ctx)
      : await renderPage(request, csp, env, ctx);
    const secured = withSecurityHeaders(response, csp);
    // Here and not in `public/_headers`, where the rule would also keep the 404 of a missing font.
    if (response.status < 400 && /^\/fonts\/[^/]+\.woff2$/.test(url.pathname)) secured.headers.set("Cache-Control", FONT_CACHE);
    // The address of an invite has its token: not even our own pages and files get it. In any status, and only here.
    if (/^\/[^/]+\/convite\/[^/]/.test(url.pathname)) secured.headers.set("Referrer-Policy", "no-referrer");
    return secured;
  },
  queue: (batch, env) => consumeTasks(batch, env),
  scheduled: (_controller, env) => startDailyRoutine(env),
} satisfies ExportedHandler<Env, Task>;
