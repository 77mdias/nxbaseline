import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const torneios = new Hono<ApiEnv>();
