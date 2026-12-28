import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig, type Plugin } from "vite";
import app from "../../vite.config";

// Nothing here reaches a database or signs anything, but the Worker does not start without them.
for (const name of ["DB_APP", "DB_AUTH"]) {
  process.env[`CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_${name}`] ??= "postgres://nobody:nothing@127.0.0.1:1/none";
}

const real = fileURLToPath(new URL("../../src/server/api/index.ts", import.meta.url));

/** Every import of the API, from the worker or from a screen, gets the invented one. */
const simulatedApi: Plugin = {
  name: "simulated-api",
  enforce: "pre",
  load: (id) => (id.split("?")[0] === real ? 'export { api } from "@/../tests/simulator/api";' : undefined),
};

/**
 * The screens with invented answers:
 *   ./wt-run.sh --no-secrets -- pnpm exec vite dev --config tests/simulator/vite.config.ts
 * For the content policy as it is in production, `vite build` and `vite preview` with this same file, and `pnpm build` after.
 */
export default mergeConfig(app, defineConfig({ plugins: [simulatedApi] }));
