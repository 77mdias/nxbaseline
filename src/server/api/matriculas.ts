import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const matriculas = new Hono<ApiEnv>();
