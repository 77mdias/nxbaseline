import { CODE_MINUTES } from "@/contracts/acesso";

/* Subjects never have a code or a name: mail services keep them in their records. */

export type Message = { subject: string; text: string };

const letter = (...paragraphs: string[]) => ["Olá!", ...paragraphs, "Um abraço,\nEquipe NxBaseline"].join("\n\n");

const theCode = (code: string) => [code, `Ele vale por ${CODE_MINUTES} minutos e funciona uma vez só.`];
const NEVER_TELL = "Não passe este código para ninguém, nem para quem disser que é da arena ou da NxBaseline. Nós nunca pedimos.";

export const recoveryCode = (code: string): Message => ({
  subject: "Código para criar uma senha nova",
  text: letter(
    "Recebemos um pedido para criar uma senha nova na sua conta da NxBaseline. Para continuar, digite este código na tela em que você pediu:",
    ...theCode(code),
    NEVER_TELL,
    "Não foi você? Pode ignorar esta mensagem: sem o código, a sua senha continua a mesma.",
  ),
});

export const emailCode = (code: string): Message => ({
  subject: "Código para confirmar o seu e-mail",
  text: letter(
    "Falta pouco para usar este e-mail na sua conta da NxBaseline. Digite este código na tela em que você pediu a mudança:",
    ...theCode(code),
    NEVER_TELL,
    "Não foi você? Pode ignorar esta mensagem: sem o código, nada muda.",
  ),
});

export const emailTaken = (): Message => ({
  subject: "Este e-mail já tem uma conta",
  text: letter(
    "Alguém pediu para usar este e-mail em outra conta da NxBaseline. Como ele já é de uma conta, nada mudou.",
    "Se foi você e quer ficar com uma conta só, entre com este e-mail e abra de novo o convite da arena.",
    "Não foi você? Não precisa fazer nada: a sua conta continua como estava.",
  ),
});

export const emailChanged = (): Message => ({
  subject: "O e-mail da sua conta mudou",
  text: letter(
    "O e-mail da sua conta na NxBaseline acabou de ser trocado. A partir de agora, este endereço não serve mais para entrar nem para recuperar a senha. Por segurança, os outros aparelhos saíram da conta.",
    "Foi você? Então está tudo certo.",
    "Não foi você? Procure logo a recepção da sua arena e conte o que aconteceu.",
  ),
});
