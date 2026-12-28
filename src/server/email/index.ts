import type { Env } from "../env";

const FROM = "pedidos@nxbaseline.wdias.tech";

const base64 = (text: string) => Buffer.from(text).toString("base64");

/**
 * Text only. Both parts go encoded, so nothing typed by someone can add a header.
 * shortcut: a subject over 45 bytes would need more than one encoded word; split it if one appears.
 */
function rawMessage(subject: string, text: string): string {
  return [
    `From: NxBaseline <${FROM}>`,
    `Subject: =?utf-8?B?${base64(subject)}?=`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${crypto.randomUUID()}@nxbaseline.wdias.tech>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    ...(base64(text).match(/.{1,76}/g) ?? []),
  ].join("\r\n");
}

/**
 * Resolves only after the message is accepted. The recipient is the `destination_address` of the
 * binding, which Cloudflare uses when the message names none: that only exists in the raw format,
 * because the structured `send()` always asks for `to`.
 */
export async function sendEmail(env: Pick<Env, "EMAIL">, { subject, text }: { subject: string; text: string }): Promise<void> {
  if (!env.EMAIL) throw new Error("e-mail not sent: no EMAIL binding");
  // Loaded here because this module only exists in the Workers runtime, and tests import the routes in Node.
  const { EmailMessage } = await import("cloudflare:email");
  let code: unknown;
  try {
    await env.EMAIL.send(new EmailMessage(FROM, "", rawMessage(subject, text)));
    return;
  } catch (error) {
    // The original error may quote addresses: only its code goes on.
    code = (error as { code?: unknown } | null)?.code;
  }
  throw new Error(`e-mail not sent: ${typeof code === "string" && /^E_[A-Z_]+$/.test(code) ? code : "unknown"}`);
}
