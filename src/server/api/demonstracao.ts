import { type Context, Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { routePath } from "hono/route";
import { checkDemoRequest } from "@/contracts/demonstracao";
import type { Env } from "../env";
import { log } from "../log";
import { forwardDemoRequest, type SendEmail } from "../services/demonstracao";
import { fail, requireRole } from "./access";
import { refuseForeignOrigin } from "./origin";

/** Absent where the form is not served. The count is approximate and kept by each Cloudflare location. */
type DemoEnv = { Bindings: Env & { DEMO_LIMIT_IP?: RateLimit; DEMO_LIMIT_TOTAL?: RateLimit } };

const received = (c: Context) => c.json({ recebido: true }, 201);

const unavailable = (c: Context) =>
  fail(c, "envio_indisponivel", "Não deu para enviar. Tente de novo em alguns minutos.");

function tooMany(c: Context): Response {
  // The binding does not tell how long is left, so this is its whole period.
  c.header("Retry-After", "60");
  return fail(c, "muitas_tentativas", "Muitas tentativas. Espere um minuto e tente de novo.");
}

const logAnswer: MiddlewareHandler = async (c, next) => {
  const start = Date.now();
  await next();
  log({ evento: "pedido_demo", rota: routePath(c), codigo: c.res.status, duracao_ms: Date.now() - start });
};

const limitByAddress: MiddlewareHandler<DemoEnv> = async (c, next) => {
  if (!c.env.DEMO_LIMIT_IP || !c.env.DEMO_LIMIT_TOTAL) return unavailable(c);
  // Cloudflare always sends the address; without it, everyone shares one count.
  const { success } = await c.env.DEMO_LIMIT_IP.limit({ key: c.req.header("CF-Connecting-IP") ?? "" });
  if (!success) return tooMany(c);
  await next();
};

export function demoRoutes(sendEmail: SendEmail): Hono<DemoEnv> {
  const routes = new Hono<DemoEnv>();
  routes.post(
    "/publico/demonstracoes",
    requireRole("publico"),
    logAnswer,
    // Again here, because the landing entry mounts this module without the rest of the API.
    refuseForeignOrigin,
    limitByAddress,
    bodyLimit({ maxSize: 8 * 1024, onError: (c) => fail(c, "validacao", "Pedido grande demais.") }),
    async (c) => {
      // Whatever is not a JSON object counts as an empty form.
      const sent = (await c.req.json().catch(() => null)) as object | null;
      const body: Record<string, unknown> = { ...sent };
      // Only a robot fills in the hidden field, and it must not learn that it was noticed.
      if (body.site) return received(c);

      const { pedido, campos } = checkDemoRequest(body);
      if (campos) return fail(c, "validacao", "Confira os campos.", campos);

      // Counted only now, so that wrong requests do not use up everyone's share.
      const total = await c.env.DEMO_LIMIT_TOTAL?.limit({ key: "total" });
      if (!total?.success) return tooMany(c);

      try {
        await forwardDemoRequest(c.env, pedido, sendEmail);
      } catch {
        // The error may quote the message, which has personal data: not even its text is logged.
        return unavailable(c);
      }
      return received(c);
    },
  );
  return routes;
}

// shortcut: there is no e-mail service yet, so every request answers 502; pass the real `sendEmail` once it exists.
export const demonstracao = demoRoutes(() => Promise.reject(new Error("no e-mail service")));
