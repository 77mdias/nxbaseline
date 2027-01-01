import { defineConfig } from "vitest/config";
import { migrationVersions } from "./db/migrations.ts";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  define: { MIGRATIONS: JSON.stringify(migrationVersions().join()) },
  test: {
    // 4 on the dev machine, which has 16 GB and runs several agents. On CI, the default of Vitest.
    maxWorkers: process.env.CI ? undefined : 4,
    projects: [
      { extends: true, test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
      // Screens, in a simulated DOM. Testing Library cleans up after each test through the globals.
      { extends: true, test: { name: "ui", include: ["tests/ui/**/*.test.tsx"], environment: "happy-dom", globals: true } },
      // Needs DATABASE_URL_OWNER, where it creates a database only for this run.
      // The time is generous because the hash of a password is slow on purpose, and a busy machine makes it slower.
      {
        extends: true,
        test: { name: "db", include: ["tests/{db,routes}/**/*.test.ts"], globalSetup: "tests/db/setup.ts", testTimeout: 30_000, hookTimeout: 30_000 },
      },
      // After `db`, which leaves the roles on the server: some tests here change them, and everyone there uses them.
      {
        extends: true,
        test: { name: "deploy", include: ["tests/deploy/**/*.test.ts"], sequence: { groupOrder: 1 }, fileParallelism: false, testTimeout: 30_000 },
      },
      // Needs `pnpm site:build` first, which includes `pnpm build`.
      { extends: true, test: { name: "build", include: ["tests/build/**/*.test.ts"], testTimeout: 30_000 } },
    ],
  },
});
