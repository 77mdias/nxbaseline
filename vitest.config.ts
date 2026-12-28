import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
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
      // Needs `pnpm site:build` first, which includes `pnpm build`.
      { extends: true, test: { name: "build", include: ["tests/build/**/*.test.ts"], testTimeout: 30_000 } },
    ],
  },
});
