import { expect, it } from "vitest";
import { unstable_readConfig as readConfig } from "wrangler";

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
  ...(config.secrets?.required ?? []),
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
      workers_dev: false,
      preview_urls: false,
      observability: { logs: { invocation_logs: false }, traces: { enabled: false } },
    });
  }
});
