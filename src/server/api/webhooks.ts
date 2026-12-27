import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const webhooks = new Hono<ApiEnv>();
