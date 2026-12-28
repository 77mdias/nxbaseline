// The mini build: the full one probes `eval`, which the content policy reports when a screen imports this file.
import * as z from "zod/mini";

/** Line breaks and other control characters become a space, so no value can forge a line of an e-mail. */
const toSingleLine = (text: string) => text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim();

export const line = (maxLength: number, message: string) =>
  z.string(message).check(z.overwrite(toSingleLine), z.minLength(1, message), z.maxLength(maxLength, message));

export const EMAIL_ERROR = "Confira o e-mail, como nome@arena.com.br.";

/** `+55`, area code and number, however it was typed; empty when it is not a Brazilian number. */
export function toE164(text: string): string {
  const typed = text.replace(/[^\p{L}\p{N}]/gu, "");
  // Eight digits too: a business can use WhatsApp on its landline.
  const number = /^(?:55|0)?([1-9]{2}(?:9\d{8}|[2-5]\d{7}))$/.exec(typed)?.[1];
  return number ? `+55${number}` : "";
}

type Checked<T> = { pedido: T; campos?: undefined } | { pedido?: undefined; campos: Record<string, string> };

/** The clean request, or one message for each wrong field. A field inside another is named `gestor.email`. */
export function checkBody<Schema extends z.ZodMiniType>(schema: Schema, body: unknown): Checked<z.output<Schema>> {
  const { data, error } = schema.safeParse(body);
  if (!error) return { pedido: data };
  const campos: Record<string, string> = {};
  for (const { path, message } of error.issues) campos[path.join(".")] ??= message;
  return { campos };
}
