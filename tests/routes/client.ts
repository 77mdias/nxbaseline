import { randomBytes } from "node:crypto";
import { expect } from "vitest";
import { type AccessRoute, accessRoutes } from "@/contracts/acesso";
import { ERROR_STATUS, type ErrorBody } from "@/contracts/error";
import { api } from "@/server/api";
import type { Env } from "@/server/env";
import { consumeTasks } from "@/server/queues";
import type { Task } from "@/server/queues/task";
import { hyperdrive } from "../db/connection";

export const HOST = "https://nxbaseline.example";
/** The panel of Nexa: the same API, at another address. */
export const NEXA_HOST = "https://nxbaseline-nexa.example";

/** What the queue got and `deliver` did not deliver yet. */
export const queued: Task[] = [];

export const env = {
  DB_APP: hyperdrive("nx_app"),
  DB_AUTH: hyperdrive("nx_auth"),
  BETTER_AUTH_SECRET: "invented-for-tests-invented-for-tests",
  CHAVE_HASH_V1: "invented-key-for-tests",
  APP_URL: HOST,
  NEXA_URL: NEXA_HOST,
  ENTRY_LIMIT_IP: { limit: async () => ({ success: true }) },
  TAREFAS: {
    send: async (task: Task) => void queued.push(task),
    sendBatch: async (messages: Iterable<{ body: Task }>) => void queued.push(...[...messages].map(({ body }) => body)),
  },
} as unknown as Env;

/** Delivers what is in the queue, as Cloudflare would. Returns what each message was about. */
export async function deliver(): Promise<Task[]> {
  const tasks = queued.splice(0);
  const messages = tasks.map((body) => ({ id: "id", body, ack: () => {}, retry: () => Promise.reject(new Error("the task failed")) }));
  await consumeTasks({ queue: "nx-tarefas", messages } as unknown as MessageBatch<Task>, env);
  return tasks;
}

type Options = { body?: unknown; origin?: string | null; env?: Partial<Env>; params?: Record<string, string> };

export type Reply = { status: number; body: Record<string, unknown> & Partial<ErrorBody>; headers: Headers; cookies: string[] };

/** Each one from another customer: the first four groups differ. */
const someAddress = () => `2001:db8:${randomBytes(4).toString("hex").match(/.{4}/g)?.join(":")}::1`;

/** A browser: keeps the cookies it gets, and sends the origin of the page. Each one has its own address. */
export function browser(ip = someAddress(), host = HOST) {
  const jar = new Map<string, string>();

  async function call(route: AccessRoute, { body, origin = host, env: other, params = {} }: Options = {}): Promise<Reply> {
    const [method = "", path = ""] = route.split(" ");
    const url = `${host}/api/v1${path.replace(/:(\w+)/g, (_all, name: string) => encodeURIComponent(params[name] ?? ""))}`;
    const headers = new Headers({ "CF-Connecting-IP": ip, "Content-Type": "application/json" });
    if (origin && method !== "GET") headers.set("Origin", origin);
    if (jar.size > 0) headers.set("Cookie", [...jar].map(([name, value]) => `${name}=${value}`).join("; "));

    const background: Promise<unknown>[] = [];
    const context = { waitUntil: (work: Promise<unknown>) => void background.push(work), passThroughOnException: () => {}, props: {} };
    const init = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
    const response = await api.request(url, init, { ...env, ...other }, context as unknown as ExecutionContext);
    // The answer is already closed here: what comes after can no longer change it.
    const answer = (await response.json()) as Reply["body"];
    await Promise.all(background);

    const cookies = response.headers.getSetCookie();
    for (const cookie of cookies) {
      const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
      if (/Max-Age=0/i.test(cookie)) jar.delete(name);
      else jar.set(name, value);
    }
    expectContract(route, response.status, answer);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    return { status: response.status, body: answer, headers: response.headers, cookies };
  }

  return { ip, jar, call };
}
export type Browser = ReturnType<typeof browser>;

/** The same, with the panel of Nexa open. */
export const nexaBrowser = (ip?: string) => browser(ip, NEXA_HOST);

/** Every answer of every test has to be one that the contract foresees. */
function expectContract(route: AccessRoute, status: number, body: Reply["body"]): void {
  const { resposta, erros } = accessRoutes[route];
  if (status === 200) {
    const { error } = resposta.safeParse(body);
    expect(error?.issues ?? []).toEqual([]);
    return;
  }
  const codigo = body.erro?.codigo ?? "erro_interno";
  // Any route may fail, and any write may be refused by its origin.
  expect([...erros, "erro_interno", ...(route.startsWith("GET") ? [] : ["sem_permissao"])]).toContain(codigo);
  expect(status).toBe(ERROR_STATUS[codigo]);
}
