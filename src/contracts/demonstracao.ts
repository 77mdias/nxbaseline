// The mini build: the full one probes `eval`, which the content policy reports when a screen imports this file.
import * as z from "zod/mini";
import { checkBody, EMAIL_ERROR, line, toE164 } from "./fields";

export const UFS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA",
  "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
] as const;

/** For the `maxlength` of each field: a longer text gets the same message as an empty one. */
export const MAX_LENGTH = { nome: 100, nome_arena: 100, cidade: 100, contato: 254, utm_source: 30 } as const;

const WHATSAPP_ERROR = "Confira o número com DDD, como (11) 90000-0000.";

// An intersection, because both sides report their errors at once.
const demoRequest = z.intersection(
  z.object({
    nome: line(MAX_LENGTH.nome, "Escreva o seu nome."),
    nome_arena: line(MAX_LENGTH.nome_arena, "Escreva o nome da arena."),
    cidade: line(MAX_LENGTH.cidade, "Escreva a cidade."),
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
        contato: z.string(WHATSAPP_ERROR).check(z.overwrite(toE164), z.minLength(1, WHATSAPP_ERROR)),
      }),
      z.object({
        contato_tipo: z.literal("email"),
        contato: line(MAX_LENGTH.contato, EMAIL_ERROR).check(z.email(EMAIL_ERROR)),
      }),
    ],
    "Escolha WhatsApp ou e-mail.",
  ),
);

/** A request already checked and cleaned. */
export type DemoRequest = z.output<typeof demoRequest>;

/** What the screen sends. `site` is the hidden field: always empty when a person fills in the form. */
export type DemoRequestBody = z.input<typeof demoRequest> & { site: string };

/** The clean request, or one message for each wrong field. */
export const checkDemoRequest = (body: Record<string, unknown>) => checkBody(demoRequest, body);
