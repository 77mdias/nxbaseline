import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import vinext from "vinext";
import { defineConfig } from "vite";
import { migrationVersions } from "./db/migrations.ts";

export default defineConfig({
  plugins: [vinext(), tailwindcss(), cloudflare({ viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] } })],
  // Read by `/api/saude`. A new migration needs a new build, or a restart in development.
  define: { MIGRATIONS: JSON.stringify(migrationVersions().join()) },
  // Small files stay files: as `data:` they would break the Content-Security-Policy.
  build: { assetsInlineLimit: 0 },
  // Port 3000 only inside the container; `wt-run.sh` picks the one on the host.
  server: { host: true, port: 3000, strictPort: true },
});
