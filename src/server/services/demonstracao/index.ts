import type { DemoRequest } from "@/contracts/demonstracao";
import type { Env } from "../../env";

/** Throws when the message is not accepted. Sender and recipient are its business, never the caller's. */
export type SendEmail = (env: Env, message: { subject: string; text: string }) => Promise<void>;

/** Nothing from the form here: mail services keep the subject in their records. */
const SUBJECT = "Novo pedido de contato pelo site";

const COURTS = { "1_2": "1 a 2", "3_5": "3 a 5", "6_mais": "6 ou mais" };

export async function forwardDemoRequest(env: Env, pedido: DemoRequest, sendEmail: SendEmail): Promise<void> {
  const lines = [
    `Nome: ${pedido.nome}`,
    `Arena: ${pedido.nome_arena}`,
    `Cidade: ${pedido.cidade}`,
    `Estado: ${pedido.uf}`,
    `Quadras: ${COURTS[pedido.quadras]}`,
    `${pedido.contato_tipo === "email" ? "E-mail" : "WhatsApp"}: ${pedido.contato}`,
  ];
  if (pedido.utm_source) lines.push(`Origem: ${pedido.utm_source}`);
  await sendEmail(env, { subject: SUBJECT, text: lines.join("\n") });
}
