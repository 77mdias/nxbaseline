import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    projects: [
      { extends: true, test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
      // Needs DATABASE_URL_OWNER.
      { extends: true, test: { name: "db", include: ["tests/{db,routes}/**/*.test.ts"] } },
      // Needs `pnpm site:build` first, which includes `pnpm build`.
      { extends: true, test: { name: "build", include: ["tests/build/**/*.test.ts"], testTimeout: 30_000 } },
    ],
  },
});
