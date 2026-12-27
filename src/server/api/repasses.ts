import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const repasses = new Hono<ApiEnv>();
