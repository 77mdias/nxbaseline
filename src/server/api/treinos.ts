import { Hono } from "hono";
import type { ApiEnv } from "../env";

export const treinos = new Hono<ApiEnv>();
