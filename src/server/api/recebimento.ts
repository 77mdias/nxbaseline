import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const recebimento = new Hono<ApiEnv>();
