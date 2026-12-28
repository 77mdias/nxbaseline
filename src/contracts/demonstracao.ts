// The mini build: the full one probes `eval`, which the content policy reports when a screen imports this file.
import * as z from "zod/mini";

export const UFS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA",
  "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
] as const;

/** For the `maxlength` of each field: a longer text gets the same message as an empty one. */
export const MAX_LENGTH = { nome: 100, nome_arena: 100, cidade: 100, contato: 254, utm_source: 30 } as const;

/** Line breaks and other control characters become a space, so no value can forge a line of the e-mail. */
const toSingleLine = (text: string) => text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim();

const line = (field: keyof typeof MAX_LENGTH, message: string) =>
  z.string(message).check(
    z.overwrite(toSingleLine),
    z.minLength(1, message),
    z.maxLength(MAX_LENGTH[field], message),
  );

/** `+55`, area code and number, however it was typed; empty when it is not a Brazilian number. */
function toWhatsapp(text: string): string {
  const typed = text.replace(/[^\p{L}\p{N}]/gu, "");
  // Eight digits too: a business can use WhatsApp on its landline.
  const number = /^(?:55|0)?([1-9]{2}(?:9\d{8}|[2-5]\d{7}))$/.exec(typed)?.[1];
  return number ? `+55${number}` : "";
}

const WHATSAPP_ERROR = "Confira o número com DDD, como (11) 90000-0000.";
const EMAIL_ERROR = "Confira o e-mail, como nome@arena.com.br.";

// An intersection, because both sides report their errors at once.
const demoRequest = z.intersection(
  z.object({
    nome: line("nome", "Escreva o seu nome."),
    nome_arena: line("nome_arena", "Escreva o nome da arena."),
    cidade: line("cidade", "Escreva a cidade."),
    uf: z.enum(UFS, "Escolha o estado."),
    quadras: z.enum(["1_2", "3_5", "6_mais"], "Escolha quantas quadras a arena tem."),
    // Anyone can write a link with text here, even a person's name: only a plain code gets in, as it came.
    // The person does not see this field, so the rest is dropped, not refused.
    utm_source: z.catch(z.optional(z.string().check(z.regex(/^[a-z0-9_-]{1,30}$/))), undefined),
  }),
  z.discriminatedUnion(
    "contato_tipo",
    [
      z.object({
        contato_tipo: z.literal("whatsapp"),
        contato: z.string(WHATSAPP_ERROR).check(z.overwrite(toWhatsapp), z.minLength(1, WHATSAPP_ERROR)),
      }),
      z.object({
        contato_tipo: z.literal("email"),
        contato: line("contato", EMAIL_ERROR).check(z.email(EMAIL_ERROR)),
      }),
    ],
    "Escolha WhatsApp ou e-mail.",
  ),
);

/** A request already checked and cleaned. */
export type DemoRequest = z.output<typeof demoRequest>;

/** What the screen sends. `site` is the hidden field: always empty when a person fills in the form. */
export type DemoRequestBody = z.input<typeof demoRequest> & { site: string };

type Checked = { pedido: DemoRequest; campos?: undefined } | { pedido?: undefined; campos: Record<string, string> };

/** The clean request, or one message for each wrong field. */
export function checkDemoRequest(body: Record<string, unknown>): Checked {
  const { data, error } = demoRequest.safeParse(body);
  if (!error) return { pedido: data };
  const campos: Record<string, string> = {};
  for (const { path, message } of error.issues) campos[String(path[0])] ??= message;
  return { campos };
}
