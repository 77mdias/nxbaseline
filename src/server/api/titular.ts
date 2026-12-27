import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const titular = new Hono<ApiEnv>();
