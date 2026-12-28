import { expect, it } from "vitest";
import { unstable_readConfig as readConfig } from "wrangler";
import { hideStaging, httpsRedirect } from "@/server/http";

const development = readConfig({ config: "wrangler.jsonc" });
const landing = readConfig({ config: "wrangler.site.jsonc" });
const environments = ["homologacao", "producao"].map((env) => readConfig({ config: "wrangler.jsonc", env }));
const all = [development, landing, ...environments];

type Config = typeof development;
const domains = ({ routes = [] }: Config) => routes.map((route) => (typeof route === "string" ? route : route.pattern));
const queues = ({ queues: { producers = [], consumers = [] } }: Config) => [
  ...new Set([...producers, ...consumers].flatMap((queue) => [queue.queue, "dead_letter_queue" in queue ? queue.dead_letter_queue : undefined])),
].filter(Boolean);
const bindings = (config: Config) => [
  ...config.hyperdrive.map(({ binding }) => binding),
  ...(config.queues.producers ?? []).map(({ binding }) => binding),
  ...config.send_email.map(({ name }) => name),
  ...config.ratelimits.map(({ name }) => name),
  ...(config.secrets?.required ?? []).filter((name) => name !== "EMAIL_PERMITIDOS"),
];

// Outside a terminal, wrangler takes a domain from another Worker without asking: the landing would go off the air.
it("no Worker shares a name, an address or a queue with another, the landing included", () => {
  for (const values of [all.map(({ name }) => name), all.flatMap(domains), all.flatMap(queues)]) {
    expect(values.length).toBeGreaterThan(2);
    expect(new Set(values).size).toBe(values.length);
  }
});

it("each environment has all that development has, and runs next to the database", () => {
  for (const config of environments) {
    expect(bindings(config)).toEqual(bindings(development));
    expect(queues(config)).toHaveLength(2);
    expect(domains(config).length).toBeGreaterThan(0);
    expect(config).toMatchObject({
      placement: { region: "aws:sa-east-1" },
      limits: { cpu_ms: 2000 },
      version_metadata: { binding: "VERSAO" },
      workers_dev: false,
      preview_urls: false,
      observability: { logs: { invocation_logs: false }, traces: { enabled: false } },
    });
  }
});

it("only staging has a list of who may get e-mail, and sends every file through the Worker", () => {
  const [staging, production] = environments;
  expect(environments.map(({ vars }) => vars.AMBIENTE)).toEqual(["homologacao", "producao"]);
  expect(staging?.secrets?.required).toContain("EMAIL_PERMITIDOS");
  expect(production?.secrets?.required).not.toContain("EMAIL_PERMITIDOS");
  expect(staging?.assets).toEqual({ ...development.assets, run_worker_first: true });
  expect(production?.assets).toEqual(development.assets);
});

const redirect = () => httpsRedirect(new URL("http://nxbaseline-hml.wdias.tech/entrar")) ?? new Response();

it("each environment knows its own addresses, and production has one that is still of the landing", () => {
  const addresses = environments.map(({ vars }) => [vars.APP_URL, vars.NEXA_URL]);
  expect(addresses).toEqual([
    ["https://nxbaseline-hml.wdias.tech", "https://nxbaseline-nexa-hml.wdias.tech"],
    ["https://nxbaseline.wdias.tech", "https://nxbaseline-nexa.wdias.tech"],
  ]);
  const undeclared = environments.map((config, index) => addresses[index]?.filter((url) => !domains(config).some((domain) => url === `https://${domain}`)));
  expect(undeclared).toEqual([[], domains(landing).map((domain) => `https://${domain}`)]);
});

it("hides even the redirect to https in staging, and nothing elsewhere", () => {
  const hidden = hideStaging(redirect(), "homologacao");
  expect([hidden.status, hidden.headers.get("Location")]).toEqual([308, "https://nxbaseline-hml.wdias.tech/entrar"]);
  expect(hidden.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  for (const ambiente of ["producao", undefined]) expect(hideStaging(redirect(), ambiente).headers.has("X-Robots-Tag")).toBe(false);
});
