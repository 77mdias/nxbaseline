import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const eventos = new Hono<ApiEnv>();
