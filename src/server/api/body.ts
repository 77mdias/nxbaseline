import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type * as z from "zod/mini";
import { checkBody } from "@/contracts/fields";
import { Refusal } from "../refusal";
import { fail } from "./access";

/** For every route that reads a form. */
export const smallBody = bodyLimit({ maxSize: 8 * 1024, onError: (c) => fail(c, "validacao", "Pedido grande demais.") });

/** The clean request. Whatever is not a JSON object counts as an empty form. */
export async function readBody<Schema extends z.ZodMiniType>(c: Context, schema: Schema): Promise<z.output<Schema>> {
  const sent = (await c.req.json().catch(() => null)) as object | null;
  const { pedido, campos } = checkBody(schema, { ...sent });
  if (campos) throw new Refusal({ codigo: "validacao", mensagem: "Confira os campos.", campos });
  return pedido;
}
