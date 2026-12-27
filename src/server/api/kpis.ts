import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const kpis = new Hono<ApiEnv>();
