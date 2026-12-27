import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const evolucao = new Hono<ApiEnv>();
