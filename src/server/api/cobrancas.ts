import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const cobrancas = new Hono<ApiEnv>();
