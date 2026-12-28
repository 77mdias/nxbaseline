import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { experimental_readRawConfig as readRawConfig } from "wrangler";
import { SUPPORT_CONTACT } from "@/lib/support";
import { sendEmail, sendEmailTo } from "@/server/email";
import { emailChanged } from "@/server/services/acesso/mensagens";

vi.mock("cloudflare:email", () => ({
  EmailMessage: class {
    constructor(
      readonly from: string,
      readonly to: string,
      readonly raw: string,
    ) {}
  },
}));

type Sent = { from: string; to: string; raw: string };

/** Sends through a binding that does what `answer` says, and returns what reached it. */
async function send(email: { to?: string; subject: string; text: string }, answer = () => Promise.resolve()): Promise<Sent> {
  const sent: Sent[] = [];
  const binding = { send: (message: Sent) => (sent.push(message), answer()) } as unknown as SendEmail;
  const { to, ...message } = email;
  await (to === undefined ? sendEmail({ EMAIL: binding }, message) : sendEmailTo({ EMAIL: binding }, { to, ...message }));
  return sent[0] ?? { from: "", to: "", raw: "" };
}

const message = { subject: "Novo pedido de demonstração", text: `Arena São João\r\nBcc: outra@example.com\n${"ação ".repeat(60)}` };

it("sends text only, from a fixed address, and leaves the recipient to the binding", async () => {
  const { from, to, raw } = await send(message);
  expect([from, to]).toEqual(["pedidos@nxbaseline.wdias.tech", ""]);

  const [head = "", body = ""] = raw.split("\r\n\r\n");
  const headers = new Map(head.split("\r\n").map((line) => [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 2)]));
  expect([...headers.keys()]).toEqual([
    "From",
    "Subject",
    "Date",
    "Message-ID",
    "MIME-Version",
    "Content-Type",
    "Content-Transfer-Encoding",
  ]);
  const subject = /^=\?utf-8\?B\?(.+)\?=$/.exec(headers.get("Subject") ?? "")?.[1] ?? "";
  expect(Buffer.from(subject, "base64").toString()).toBe(message.subject);
  expect(headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
  expect(Buffer.from(body, "base64").toString()).toBe(message.text);
  expect(Math.max(...raw.split("\r\n").map((line) => line.length))).toBeLessThanOrEqual(76);
});

it("adds no header from a subject with a line break", async () => {
  expect((await send({ subject: "Pedido\r\nBcc: outra@example.com", text: "x" })).raw).not.toContain("Bcc");
});

it("fails without the binding, or when the message is refused, and repeats nothing of it", async () => {
  await expect(sendEmail({}, message)).rejects.toThrow("no EMAIL binding");
  const refuse = (error: unknown) => send(message, () => Promise.reject(error));
  const refused = Object.assign(new Error("email to pessoa@example.com not allowed"), { code: "E_RECIPIENT_NOT_ALLOWED" });
  await expect(refuse(refused)).rejects.toThrow(/^e-mail not sent: E_RECIPIENT_NOT_ALLOWED$/);
  await expect(refuse(new Error("pessoa@example.com"))).rejects.toThrow(/^e-mail not sent: unknown$/);
  await expect(refuse(null)).rejects.toThrow(/^e-mail not sent: unknown$/);
});

it("tells the old address of an account who to look for, whoever changed it", () => {
  expect(SUPPORT_CONTACT).toBe("contato@nxbaseline.wdias.tech");
  expect(emailChanged().text).toContain(`\n\nNão foi você? Fale com a gente em ${SUPPORT_CONTACT}.\n\n`);
});

describe("sendEmailTo", () => {
  const to = "pessoa@example.com";

  it("writes to one person, from the address of the app", async () => {
    const { from, to: recipient, raw } = await send({ ...message, to });
    expect([from, recipient]).toEqual(["acesso@nxbaseline.wdias.tech", to]);
    expect(raw).toMatch(/^From: NxBaseline <acesso@nxbaseline\.wdias\.tech>\r\nTo: <pessoa@example\.com>\r\nSubject: =/);
    expect(Buffer.from(raw.split("\r\n\r\n")[1] ?? "", "base64").toString()).toBe(message.text);
  });

  it("splits a long subject without breaking a letter", async () => {
    const subject = "Seu convite para a Arena São João da Praia do Açaí 🏐 chegou, e vale por sete dias";
    const { raw } = await send({ to, subject, text: "x" });
    const words = [...raw.matchAll(/=\?utf-8\?B\?([^?]+)\?=/g)].map(([word, content = ""]) => {
      expect(word.length).toBeLessThanOrEqual(75);
      return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(content, "base64"));
    });
    expect(words.length).toBeGreaterThan(1);
    expect(words.join("")).toBe(subject);
  });

  it.each([
    "pessoa@example.com\r\nBcc: outra@example.com",
    "pessoa@example.com\n",
    "pessoa\u0000@example.com",
    "pessoa\u2028@example.com",
    "pessoa@example.com, outra@example.com",
    "Pessoa <pessoa@example.com>",
    "pessoa",
    "",
  ])("refuses %j before sending, and does not repeat it", async (address) => {
    const answer = vi.fn<() => Promise<void>>().mockResolvedValue();
    await expect(send({ ...message, to: address }, answer)).rejects.toThrow(/^e-mail not sent: invalid recipient$/);
    expect(answer).not.toHaveBeenCalled();
  });

  it("repeats nothing when the message is refused", async () => {
    const refuse = () => Promise.reject(Object.assign(new Error(`${to} ${message.text}`), { code: "E_RECIPIENT_SUPPRESSED" }));
    await expect(send({ ...message, to }, refuse)).rejects.toThrow(/^e-mail not sent: E_RECIPIENT_SUPPRESSED$/);
    await expect(sendEmailTo({}, { ...message, to })).rejects.toThrow("no EMAIL binding");
  });

  it("goes to Mailpit instead, when there is one", async () => {
    const received: unknown[] = [];
    let status = 200;
    const mailpit = createServer(async (request, response) => {
      received.push(request.method, request.url, JSON.parse(Buffer.concat(await request.toArray()).toString()));
      response.writeHead(status).end(to);
    });
    await new Promise<void>((ready) => void mailpit.listen(0, "127.0.0.1", ready));
    const env = { MAILPIT_URL: `http://127.0.0.1:${(mailpit.address() as AddressInfo).port}` };
    try {
      await sendEmailTo(env, { ...message, to });
      expect(received).toEqual([
        "POST",
        "/api/v1/send",
        {
          From: { Name: "NxBaseline", Email: "acesso@nxbaseline.wdias.tech" },
          To: [{ Email: to }],
          Subject: message.subject,
          Text: message.text,
        },
      ]);
      status = 400;
      await expect(sendEmailTo(env, { ...message, to })).rejects.toThrow(/^e-mail not sent: no answer from Mailpit$/);
    } finally {
      mailpit.close();
    }
    await expect(sendEmailTo(env, { ...message, to })).rejects.toThrow(/^e-mail not sent: no answer from Mailpit$/);
  });
});

const list = "Socia+Nexa@example.com, socia+gestora@example.com;\n gestor@arena.example";
const sendIn = async (env: { AMBIENTE?: "homologacao" | "producao"; EMAIL_PERMITIDOS?: string }, to: string) => {
  const binding = vi.fn<(message: Sent) => Promise<void>>().mockResolvedValue();
  const EMAIL = { send: binding } as unknown as SendEmail;
  const outcome = await sendEmailTo({ EMAIL, ...env }, { to, subject: "x", text: "y" }).then(() => "sent", (error: Error) => error.message);
  expect(binding).toHaveBeenCalledTimes(outcome === "sent" ? 1 : 0);
  return outcome;
};
const refused = "e-mail not sent: recipient not allowed";

describe("in staging, only who is on the list", () => {
  it.each(["socia+nexa@example.com", "SOCIA+GESTORA@example.com", "gestor@arena.example"])("writes to %s", async (to) => {
    expect(await sendIn({ AMBIENTE: "homologacao", EMAIL_PERMITIDOS: list }, to)).toBe("sent");
  });

  it.each(["socia@example.com", "socia+outra@example.com", "gestor+nexa@arena.example", "nexa@example.com", "gestor@arena.example.com"])(
    "does not write to %s, and does not repeat it",
    async (to) => expect(await sendIn({ AMBIENTE: "homologacao", EMAIL_PERMITIDOS: list }, to)).toBe(refused),
  );

  it("nor with the plain address on the list and a suffix in the message", async () => {
    expect(await sendIn({ AMBIENTE: "homologacao", EMAIL_PERMITIDOS: "socia@example.com" }, "socia+nexa@example.com")).toBe(refused);
  });

  it.each([undefined, "", " ,; "])("writes to nobody with the list %j", async (empty) => {
    expect(await sendIn({ AMBIENTE: "homologacao", EMAIL_PERMITIDOS: empty }, "gestor@arena.example")).toBe(refused);
  });

  it("writes to anyone in production", async () => {
    expect(await sendIn({ AMBIENTE: "producao" }, "pessoa@example.com")).toBe("sent");
  });

  it("writes to nobody from a build that does not know where it runs", async () => {
    vi.stubEnv("DEV", false);
    try {
      expect(await sendIn({}, "pessoa@example.com")).toBe(refused);
      expect(await sendIn({ AMBIENTE: "producao" }, "pessoa@example.com")).toBe("sent");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("the settings of a deploy", () => {
  const { rawConfig: app } = readRawConfig({ config: "wrangler.jsonc" });
  const { rawConfig: landing } = readRawConfig({ config: "wrangler.site.jsonc" });

  it("never bring Mailpit: only compose.yaml fills it in", () => {
    expect(app.vars).toMatchObject({ MAILPIT_URL: "" });
    for (const config of [landing, ...Object.values(app.env ?? {})]) expect(JSON.stringify(config)).not.toContain("MAILPIT");
  });

  it("count each limit on its own", () => {
    const limits = [app, landing, ...Object.values(app.env ?? {})].flatMap(({ ratelimits = [] }) => ratelimits);
    expect(limits).toContainEqual({ name: "ENTRY_LIMIT_IP", namespace_id: "7720", simple: { limit: 30, period: 60 } });
    const ids = limits.map(({ namespace_id }) => namespace_id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
