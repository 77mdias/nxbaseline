import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const acesso = new Hono<ApiEnv>();
