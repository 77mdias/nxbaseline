import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const unidades = new Hono<ApiEnv>();
