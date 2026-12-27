import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const aulas = new Hono<ApiEnv>();
