import { expect, it, vi } from "vitest";
import { sendEmail } from "@/server/email";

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
async function send(email: { subject: string; text: string }, answer = () => Promise.resolve()): Promise<Sent> {
  const sent: Sent[] = [];
  const binding = { send: (message: Sent) => (sent.push(message), answer()) } as unknown as SendEmail;
  await sendEmail({ EMAIL: binding }, email);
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
