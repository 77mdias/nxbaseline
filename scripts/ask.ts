import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";

/** Asks in the terminal without showing what is typed. */
export async function askHidden(question: string): Promise<string> {
  if (!process.stdin.isTTY) throw new Error("rode em um terminal: a resposta é digitada na hora, e não fica em arquivo nem em comando.");
  // In a terminal, readline is what echoes the keys: writing nowhere hides them.
  const hidden = new Writable({ write: (_chunk, _encoding, done) => done() });
  const terminal = createInterface({ input: process.stdin, output: hidden, terminal: true });
  terminal.once("SIGINT", () => process.exit(130));
  try {
    process.stdout.write(question);
    return (await terminal.question("")).trim();
  } finally {
    process.stdout.write("\n");
    terminal.close();
  }
}
