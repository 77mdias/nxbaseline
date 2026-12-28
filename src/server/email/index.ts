import type { Env } from "../env";

type Text = { subject: string; text: string };

const base64 = (text: string) => Buffer.from(text).toString("base64");

/** An encoded word holds 45 bytes: a longer subject becomes several, never cut inside a letter. */
function encodeSubject(subject: string): string {
  const words = [""];
  for (const letter of subject) {
    const longer = words.at(-1) + letter;
    if (Buffer.byteLength(longer) > 45) words.push(letter);
    else words[words.length - 1] = longer;
  }
  return words.map((word) => `=?utf-8?B?${base64(word)}?=`).join("\r\n ");
}

/** Text only. Both parts go encoded, so nothing typed by someone can add a header. */
function rawMessage(from: string, to: string, { subject, text }: Text): string {
  return [
    `From: NxBaseline <${from}>`,
    ...(to ? [`To: <${to}>`] : []),
    `Subject: ${encodeSubject(subject)}`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${crypto.randomUUID()}@nxbaseline.wdias.tech>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    ...(base64(text).match(/.{1,76}/g) ?? []),
  ].join("\r\n");
}

/** Resolves only after the message is accepted. */
async function deliver(env: Pick<Env, "EMAIL">, from: string, to: string, message: Text): Promise<void> {
  if (!env.EMAIL) throw new Error("e-mail not sent: no EMAIL binding");
  // Loaded here because this module only exists in the Workers runtime, and tests import the routes in Node.
  const { EmailMessage } = await import("cloudflare:email");
  let code: unknown;
  try {
    await env.EMAIL.send(new EmailMessage(from, to, rawMessage(from, to, message)));
    return;
  } catch (error) {
    // The original error may quote addresses: only its code goes on.
    code = (error as { code?: unknown } | null)?.code;
  }
  throw new Error(`e-mail not sent: ${typeof code === "string" && /^E_[A-Z_]+$/.test(code) ? code : "unknown"}`);
}

/**
 * For the landing. The recipient is the `destination_address` of the binding, which Cloudflare uses when the
 * message names none: that only exists in the raw format, because the structured `send()` always asks for `to`.
 */
export const sendEmail = (env: Pick<Env, "EMAIL">, message: Text) => deliver(env, "pedidos@nxbaseline.wdias.tech", "", message);

const ACCESS = "acesso@nxbaseline.wdias.tech";

/** One address and nothing else: no space, control character or sign that a header gives a meaning to. */
const ONE_ADDRESS = /^[^\s\p{C}@<>()[\],;:"\\]+@[^\s\p{C}@<>()[\],;:"\\]+$/u;

/** The addresses staging may write to. Compared whole: with `nome@` here, `nome+outro@` still gets nothing. */
const allowedInStaging = (env: Pick<Env, "EMAIL_PERMITIDOS">) =>
  (env.EMAIL_PERMITIDOS ?? "").toLowerCase().split(/[\s,;]+/).filter(Boolean);

/** False in staging without its list. The health check asks, so a deploy like that goes back. */
export const canSendEmail = (env: Pick<Env, "AMBIENTE" | "EMAIL_PERMITIDOS">) =>
  env.AMBIENTE !== "homologacao" || allowedInStaging(env).length > 0;

/** For codes, invites and notices of the app. No error says who would get the message, or what it says. */
export async function sendEmailTo(
  env: Pick<Env, "EMAIL" | "MAILPIT_URL" | "AMBIENTE" | "EMAIL_PERMITIDOS">,
  { to, ...message }: Text & { to: string },
): Promise<void> {
  if (!ONE_ADDRESS.test(to)) throw new Error("e-mail not sent: invalid recipient");
  // Only production and development write to anyone. A build that does not know where it runs writes to nobody.
  const open = env.AMBIENTE === "producao" || (import.meta.env.DEV && !env.AMBIENTE);
  if (!open && !allowedInStaging(env).includes(to.toLowerCase())) throw new Error("e-mail not sent: recipient not allowed");
  // The build of a deploy takes this block out, so no setting there can divert a message.
  if (import.meta.env.DEV && env.MAILPIT_URL) {
    const answer = await fetch(new URL("/api/v1/send", env.MAILPIT_URL), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ From: { Name: "NxBaseline", Email: ACCESS }, To: [{ Email: to }], Subject: message.subject, Text: message.text }),
    }).catch(() => null);
    if (!answer?.ok) throw new Error("e-mail not sent: no answer from Mailpit");
    return;
  }
  await deliver(env, ACCESS, to, message);
}
