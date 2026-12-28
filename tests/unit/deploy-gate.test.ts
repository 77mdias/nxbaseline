import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterAll, expect, it } from "vitest";

/** The first job of the workflow, run as it is written, with a `gh` that answers what each test says. */
const script = /run: \|\n([\s\S]*?)\n\n {2}publicar:/.exec(readFileSync(".github/workflows/deploy.yml", "utf8"))?.[1] ?? "";
const dir = mkdtempSync(`${tmpdir()}/gate-`);
afterAll(() => rmSync(dir, { recursive: true }));

// Takes the address and the `--jq` filter, like the real one, and fails when there is no answer.
writeFileSync(`${dir}/gh`, `#!/usr/bin/env bash
answer=$(jq -ec --arg path "\${2#repos/dono/projeto/}" 'to_entries[] | select(.key as $k | $path | startswith($k)) | .value' <<< "$ANSWERS" | tail -1)
[ -n "$answer" ] || { echo '{"message":"Not Found"}'; exit 1; }
jq -r "$4" <<< "$answer"
`);
chmodSync(`${dir}/gh`, 0o755);

const ci = (conclusion: string | null) => ({ "actions/workflows/ci.yml/runs": { workflow_runs: [{ conclusion }] } });
const branches = (env: string, ...names: string[]) => ({
  [`environments/${env}/deployment-branch-policies`]: { branch_policies: names.map((name) => ({ name })) },
});
const production = (count: number, bypass: object = { can_admins_bypass: false }) => ({
  "environments/producao": {
    ...bypass,
    protection_rules: [
      { type: "branch_policy" },
      { type: "required_reviewers", reviewers: Array.from({ length: count }, (_, id) => ({ type: "User", reviewer: { id } })) },
    ],
  },
});

function gate(AMBIENTE: string, answers: object, GITHUB_REF = "refs/heads/main"): string {
  const { status, stdout } = spawnSync("bash", ["-e", "-c", script], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      GITHUB_REPOSITORY: "dono/projeto",
      GITHUB_SHA: "0".repeat(40),
      GITHUB_REF,
      AMBIENTE,
      ANSWERS: JSON.stringify(answers),
    },
  });
  return status === 0 ? "goes on" : stdout.trim();
}

it("lets staging go on with main, a green ci and an environment only for main", () => {
  expect(gate("homologacao", { ...ci("success"), ...branches("homologacao", "main") })).toBe("goes on");
});

it("lets production go on only with someone to approve it, whom no administrator skips", () => {
  const ready = { ...ci("success"), ...branches("producao", "main") };
  expect(gate("producao", { ...production(1), ...ready })).toBe("goes on");
  const refused = "::error::O ambiente producao precisa exigir um revisor e não deixar administrador pular as regras.";
  const noRule = { can_admins_bypass: false, protection_rules: [{ type: "wait_timer" }] };
  for (const answers of [
    production(0),
    { "environments/producao": noRule },
    production(1, { can_admins_bypass: true }),
    production(1, { can_admins_bypass: null }),
    production(1, { can_admins_bypass: "false" }),
    production(1, {}),
    // GitHub does not answer, or answers something else.
    {},
    { "environments/producao": {} },
  ]) {
    expect(gate("producao", { ...answers, ...ready })).toBe(refused);
  }
});

it.each([
  ["another branch", { ...ci("success"), ...branches("homologacao", "main") }, "refs/heads/outra", "Só a main é publicada."],
  ["a ci that failed", { ...ci("failure"), ...branches("homologacao", "main") }, undefined, "O ci deste commit não passou (failure)"],
  ["a ci still running", { ...ci(null), ...branches("homologacao", "main") }, undefined, "O ci deste commit não passou (sem resultado)"],
  ["no environment", ci("success"), undefined, "O ambiente homologacao não existe no GitHub"],
  ["an environment for every branch", { ...ci("success"), ...branches("homologacao") }, undefined, "não está liberado só para a main"],
  ["an environment for more branches", { ...ci("success"), ...branches("homologacao", "main", "teste") }, undefined, "não está liberado só para a main"],
])("stops with %s", (_case, answers, ref, message) => expect(gate("homologacao", answers, ref)).toContain(message));
