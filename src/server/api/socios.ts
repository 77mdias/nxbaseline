import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const socios = new Hono<ApiEnv>();
