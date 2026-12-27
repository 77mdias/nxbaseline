import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const jogos = new Hono<ApiEnv>();
