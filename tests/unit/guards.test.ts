import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { RESERVED_NAMES } from "@/contracts/reserved-names";
import { api } from "@/server/api";
import { listRoutes, requireRole } from "@/server/api/access";
import type { ApiEnv } from "@/server/env";
import { unapprovedDestruction, unapprovedMigrations } from "../../db/migrations";
import { apiSegments, forbiddenInScreens, pageSegments, routesWithoutRole } from "./guards";

const filesIn = (dir: string, pattern: RegExp) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((file) => pattern.test(file));

describe("every API route declares a role", () => {
  it("holds for the whole API", () => {
    const routes = listRoutes(api);
    expect(routes.map(({ path }) => path)).toContain("/api/vivo");
    expect(routesWithoutRole(routes)).toEqual([]);
  });

  it("catches a route without role, with the role after the handler, or covered only by a middleware", () => {
    const caixa = new Hono<ApiEnv>();
    caixa.use("/:arena/gestor/*", requireRole("gestor"));
    caixa.get("/:arena/gestor/caixa", (c) => c.text("open"));
    caixa.post("/:arena/gestor/caixa", (c) => c.text("open"), requireRole("gestor"));
    caixa.get("/:arena/gestor/turmas", requireRole("gestor"), (c) => c.text("ok"));
    // An error handler of its own makes Hono wrap the handlers.
    caixa.onError((_error, c) => c.text("error", 500));
    const app = new Hono<ApiEnv>().route("/api/v1", caixa);
    expect(routesWithoutRole(listRoutes(app))).toEqual([
      "GET /api/v1/:arena/gestor/caixa",
      "POST /api/v1/:arena/gestor/caixa",
    ]);
  });
});

describe("no first segment can collide with an arena slug", () => {
  it("has every page, public file and API segment in the reserved names", () => {
    const taken = [...pageSegments("src/app"), ...readdirSync("public"), ...apiSegments(listRoutes(api))];
    expect(taken).toContain("nexa");
    expect(taken.filter((name) => !RESERVED_NAMES.has(name))).toEqual([]);
  });

  it("finds pages inside groups, metadata files and API segments", () => {
    const dir = mkdtempSync(`${tmpdir()}/app-`);
    try {
      for (const path of ["(sales)/precos", "[arena]/gestor", "_parts", "blog"]) mkdirSync(`${dir}/${path}`, { recursive: true });
      for (const file of ["manifest.ts", "layout.tsx"]) writeFileSync(`${dir}/${file}`, "");
      expect(pageSegments(dir).toSorted()).toEqual(["blog", "manifest.webmanifest", "precos"]);
    } finally {
      rmSync(dir, { recursive: true });
    }
    const relatorios = new Hono<ApiEnv>();
    relatorios.get("/relatorios", requireRole("conta"), (c) => c.text("ok"));
    relatorios.get("/:arena/gestor", requireRole("gestor"), (c) => c.text("ok"));
    expect(apiSegments(listRoutes(new Hono<ApiEnv>().route("/api/v1", relatorios)))).toEqual(["relatorios"]);
  });
});

describe("screens never reach the server code", () => {
  it("holds for src/app and src/components", () => {
    const files = ["src/app", "src/components"].flatMap((dir) => filesIn(dir, /\.[jt]sx?$/).map((file) => `${dir}/${file}`));
    expect(files).toContain("src/app/layout.tsx");
    expect(files.filter((file) => forbiddenInScreens(readFileSync(file, "utf8")).length > 0)).toEqual([]);
  });

  it.each([
    'import { withDb } from "@/server/db";',
    "import type { Env } from '../../server/env';",
    'const { api } = await import("@/server/api");',
    'export * from "../server";',
    'import { env } from "cloudflare:workers";',
    'import worker from "@/worker";',
    'import worker from "../worker.ts";',
    '"use cache";',
  ])("catches %s", (source) => expect(forbiddenInScreens(source)).toHaveLength(1));

  it.each(['import { readApi } from "@/lib/api";', 'import x from "vinext/server/fetch-handler";', '"use client";'])(
    "accepts %s",
    (source) => expect(forbiddenInScreens(source)).toEqual([]),
  );
});

it("no screen imports the invented answers of the contract", () => {
  const files = ["src/app", "src/components", "src/lib"].flatMap((dir) => filesIn(dir, /\.[jt]sx?$/).map((file) => `${dir}/${file}`));
  expect(files).toContain("src/lib/api.ts");
  expect(files.filter((file) => readFileSync(file, "utf8").includes("acesso-exemplos"))).toEqual([]);
});

it("every page of a panel starts by checking who is coming in", () => {
  const pages = filesIn("src/app/[arena]", /^(?:gestor|professor|eu|conta)\/(?:.*\/)?page\.tsx$/);
  expect(pages).toContain("gestor/page.tsx");
  const first = /export default screen\(async function \w+\([^)]*\) \{\n\s*(?:const [^=]+= )?await enter\(/;
  expect(pages.filter((file) => !first.test(readFileSync(`src/app/[arena]/${file}`, "utf8")))).toEqual([]);
});

it("every page of the panel of Nexa does too, and the sign-in asks the API which address this is", () => {
  const pages = filesIn("src/app/nexa", /(?:^|\/)page\.tsx$/);
  expect(pages.toSorted()).toEqual(expect.arrayContaining(["arenas/[id]/page.tsx", "arenas/page.tsx", "contas/page.tsx", "entrar/page.tsx", "page.tsx"]));
  const first = /export default panel\(async function \w+\([^)]*\) \{\n\s*(?:const [^=]+= )?await enterNexa\(/;
  const entrance = /export default screen\(async function \w+\([^)]*\) \{\n(?:\s*\/\/.*\n)?\s*const \w+ = await readNexa\(\);/;
  const wrong = pages.filter((file) => !(file === "entrar/page.tsx" ? entrance : first).test(readFileSync(`src/app/nexa/${file}`, "utf8")));
  expect(wrong).toEqual([]);
  // A fixed title would say, in the 404 of the app, that there is a panel.
  expect(pages.filter((file) => /export const metadata/.test(readFileSync(`src/app/nexa/${file}`, "utf8")))).toEqual([]);
});

it("only the sign-in of Nexa has what draws the QR", () => {
  const files = ["src/app", "src/components", "src/lib"].flatMap((dir) => filesIn(dir, /\.[jt]sx?$/).map((file) => `${dir}/${file}`));
  const importing = (name: string) => files.filter((file) => new RegExp(`from "[^"]*${name}"`).test(readFileSync(file, "utf8")));
  expect(importing("uqr")).toEqual(["src/components/nexa/qr-code.tsx"]);
  expect(importing("/qr-code")).toEqual(["src/components/nexa/second-factor.tsx"]);
  expect(importing("/second-factor")).toEqual(["src/components/nexa/sign-in.tsx"]);
  expect(importing("nexa/sign-in")).toEqual(["src/app/nexa/entrar/page.tsx"]);
});

describe("a destructive migration needs approval", () => {
  it("holds for db/migrations", () => expect(unapprovedMigrations()).toEqual([]));

  it.each([
    "drop table turmas;",
    "alter table turmas drop column nome;",
    "alter table turmas rename column nome to titulo;",
    "ALTER TABLE turmas ALTER COLUMN limite SET DATA TYPE text;",
    "alter table turmas alter limite type text;",
    "truncate turmas;",
    "delete from turmas;",
    "do $$ begin drop table turmas; end $$;",
    "do $$ begin execute 'drop table turmas'; end $$;",
    "select '--'; drop table turmas;",
    "-- create function later\ndo $$ begin drop table turmas; end $$;",
    "merge into turmas t using antigas a on a.id = t.id when matched then delete;",
    "select 1;\n-- migrate:down\nselect 2;\n-- migrate:up\ndrop table turmas;",
  ])("catches %s", (sql) => {
    expect(unapprovedDestruction(`-- migrate:up\n${sql}\n`)).toBe(true);
    expect(unapprovedDestruction(`-- migrate:up\n-- destrutiva: aprovada\n${sql}\n`)).toBe(false);
  });

  it.each([
    "create table turmas (id uuid, arena_id uuid references arenas on delete cascade);",
    "-- never drop this table\nalter table turmas add column nome text;",
    "revoke update, delete, truncate on caixa from nx_app;",
    "create trigger t before delete or truncate on caixa execute function f();",
    "alter type papel add value 'socio';",
    "create function descartar() returns void language sql as $$ delete from eventos_site $$;",
    "select 1;\n-- migrate:down\ndrop table turmas;",
  ])("accepts %s", (sql) => expect(unapprovedDestruction(`-- migrate:up\n${sql}\n`)).toBe(false));
});
