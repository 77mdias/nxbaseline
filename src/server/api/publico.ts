import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const publico = new Hono<ApiEnv>();
