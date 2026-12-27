import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const demonstracao = new Hono<ApiEnv>();
