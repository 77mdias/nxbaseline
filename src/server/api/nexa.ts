import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const nexa = new Hono<ApiEnv>();
