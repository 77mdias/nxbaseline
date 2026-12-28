import { CODE_MINUTES, INVITE_DAYS, PASSWORD_MIN } from "@/contracts/acesso";
import { SUPPORT_CONTACT } from "@/lib/support";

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
    `Não foi você? Fale com a gente em ${SUPPORT_CONTACT}.`,
  ),
});

const NEXA_CHANGES = {
  email: "O e-mail e a senha da sua conta no painel da Nexa acabaram de ser trocados. A partir de agora, este endereço não serve mais para entrar nem para recuperar a senha.",
  senha: "A senha da sua conta no painel da Nexa acabou de ser trocada.",
  segundo_fator: "O segundo fator da sua conta no painel da Nexa acabou de ser ligado em um aplicativo de autenticação.",
};

/** An account of Nexa reaches every arena, so it hears of every change of how it signs in. */
export const nexaAccountChanged = (change: keyof typeof NEXA_CHANGES): Message => ({
  subject: "Mudança na sua conta da Nexa",
  text: letter(
    NEXA_CHANGES[change],
    "Foi você? Então está tudo certo.",
    "Não foi você? Fale agora com quem cuida da Nexa com você: alguém pode estar usando a sua conta.",
  ),
});

export const inviteCode = (arena: string, code: string): Message => ({
  subject: "Código para aceitar o convite",
  text: letter(
    `Que bom ter você aqui! Para abrir o seu acesso à ${arena}, digite este código na tela do convite:`,
    ...theCode(code),
    NEVER_TELL,
    "Não conhece esta arena? Pode ignorar esta mensagem: sem o código, nada é criado nem ligado a você.",
  ),
});

export const inviteToKnownEmail = (arena: string, link: string): Message => ({
  subject: "Você já tem uma conta na NxBaseline",
  text: letter(
    `Alguém abriu um convite da ${arena} com este e-mail, que já tem uma conta na NxBaseline. Você não precisa criar outra.`,
    `Entre com este e-mail e a sua senha, e depois abra o convite de novo para aceitar:\n${link}`,
    "Esqueceu a senha? Dá para criar uma nova na tela de entrada.",
    "Não conhece esta arena? Pode ignorar esta mensagem: nada mudou na sua conta.",
  ),
});

export const managerInvite = (arena: string, link: string): Message => ({
  subject: "Convite para ser gestor de uma arena",
  text: letter(
    `Você foi convidado para ser gestor da ${arena} na NxBaseline. Gestor cuida de tudo da arena: pessoas, turmas, cobranças e caixa.`,
    `Para aceitar, abra este link em até ${INVITE_DAYS} dias:\n${link}`,
    "Ele é só seu e funciona uma vez. Não encaminhe esta mensagem.",
    "Não esperava este convite? Pode ignorar: ele vence sozinho.",
  ),
});

type NewManager = { arena: string; nome: string; email: string; por: string | null };
const thanksTo = (por: string | null) => (por ? ` Quem fez o convite ou a promoção foi ${por}.` : "");

export const youAreManager = ({ arena, por }: NewManager): Message => ({
  subject: "Agora você é gestor da arena",
  text: letter(
    `A partir de agora você é gestor da ${arena} na NxBaseline.${thanksTo(por)}`,
    `Você passa a ver e mudar tudo da arena, inclusive os dados das pessoas. Cuide bem da sua senha: gestor usa uma de pelo menos ${PASSWORD_MIN.gestor} caracteres.`,
    "Não esperava esta mensagem? Fale com a arena.",
  ),
});

export const newManagerNotice = ({ arena, nome, email, por }: NewManager): Message => ({
  subject: "A sua arena tem um novo gestor",
  text: letter(
    `${nome} (${email}) agora é gestor da ${arena} na NxBaseline.${thanksTo(por)}`,
    "Avisamos todos os gestores quando isso acontece, porque um gestor vê e muda tudo da arena.",
    "Não estava combinado? Entre na arena, abra a lista de gestores e tire o acesso.",
  ),
});
