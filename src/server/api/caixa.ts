import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const caixa = new Hono<ApiEnv>();
