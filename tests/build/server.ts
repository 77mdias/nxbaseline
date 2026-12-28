import { spawn } from "node:child_process";

/** A server in its own process. A machine short of memory takes a while to load the build, so the waits are generous. */
export function startServer(command: string, args: string[], env: Record<string, string> = {}) {
  const child = spawn(`node_modules/.bin/${command}`, args, { env: { ...process.env, NO_COLOR: "1", ...env } });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (output += chunk));

  /** Waits until the output has the pattern, and returns its first group. */
  async function printed(pattern: RegExp, what: string, seconds: number): Promise<string> {
    for (let tries = 0; tries < seconds * 10; tries++) {
      const value = pattern.exec(output)?.[1];
      if (value) return value;
      if (child.exitCode !== null) throw new Error(`the server stopped:\n${output}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`gave up waiting for ${what}`);
  }
  return { printed, stop: () => void child.kill() };
}
