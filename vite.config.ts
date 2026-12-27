import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import vinext from "vinext";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [vinext(), tailwindcss(), cloudflare({ viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] } })],
  // Small files stay files: as `data:` they would break the Content-Security-Policy.
  build: { assetsInlineLimit: 0 },
  // Port 3000 only inside the container; `wt-run.sh` picks the one on the host.
  server: { host: true, port: 3000, strictPort: true },
});
