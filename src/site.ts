import { createApi } from "./server/api/create";
import { demonstracao } from "./server/api/demonstracao";
import type { Env } from "./server/env";
import { contentSecurityPolicy, httpsRedirect, withSecurityHeaders } from "./server/http";

/**
 * Entry of the landing, on air before the product: pages saved as files plus one route. No database,
 * queue, cron or sign-in. Delete it, with `wrangler.site.jsonc`, when `src/worker.ts` goes live.
 */
const api = createApi().route("/api/v1", demonstracao);

export default {
  // Only `/api/*` gets here: the pages and the 404 are files, served without running this code.
  async fetch(request, env, ctx) {
    const redirect = httpsRedirect(new URL(request.url));
    return redirect ?? withSecurityHeaders(await api.fetch(request, env, ctx), contentSecurityPolicy([]));
  },
} satisfies ExportedHandler<Env>;
