import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Env } from "@/server/env";
import { startDailyRoutine } from "@/server/jobs";
import { consumeTasks } from "@/server/queues";
import type { Task } from "@/server/queues/task";

// The steps of the routine that reach the database are proved in tests/db.
vi.mock("@/server/jobs/descarte-acesso", () => ({ descarteAcesso: async () => {} }));

const env = {} as Env;

function message(body: Task | null) {
  return { id: "id-1", body, ack: vi.fn<() => void>(), retry: vi.fn<() => void>() };
}

function batch(...messages: ReturnType<typeof message>[]) {
  return { queue: "nx-tarefas", messages } as unknown as MessageBatch<Task>;
}

const lines = vi.fn<(line: string) => void>();
beforeEach(() => void vi.spyOn(console, "log").mockImplementation(lines));
afterEach(() => {
  vi.restoreAllMocks();
  lines.mockReset();
});

it("settles each message on its own: a failure does not repeat the ones that worked", async () => {
  const works = message({ tipo: "rotina_global" });
  const unknown = message({ tipo: "constructor" });
  const notBuilt = message({ tipo: "cobranca" });
  const empty = message(null);
  await consumeTasks(batch(empty, unknown, notBuilt, works), env);

  expect(works.ack).toHaveBeenCalledOnce();
  expect(works.retry).not.toHaveBeenCalled();
  for (const failed of [empty, unknown, notBuilt]) {
    expect(failed.retry).toHaveBeenCalledOnce();
    expect(failed.ack).not.toHaveBeenCalled();
  }
});

it("logs only the allowed fields, whatever comes in the message", async () => {
  await consumeTasks(batch(message({ tipo: "rotina_global", nome: "Pessoa Exemplo" } as Task)), env);
  const line = JSON.parse(lines.mock.calls[0]?.[0] ?? "");
  expect(line).toMatchObject({ evento: "tarefa", codigo: "rotina_global", resultado: "ok" });
  expect(JSON.stringify(line)).not.toContain("Pessoa");
});

it("starts the daily routine through the queue", async () => {
  const send = vi.fn<(task: Task) => Promise<void>>();
  await startDailyRoutine({ TAREFAS: { send } } as unknown as Env);
  expect(send).toHaveBeenCalledWith({ tipo: "rotina_global" });
});
