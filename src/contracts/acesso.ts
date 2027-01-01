// The mini build: the full one probes `eval`, which the content policy reports when a screen imports this file.
import * as z from "zod/mini";
import type { ErrorBody, ErrorCode } from "./error";
import { EMAIL_ERROR, line, toE164 } from "./fields";
import { RESERVED_NAMES } from "./reserved-names";

export const ROLES = ["gestor", "professor", "aluno", "socio", "responsavel"] as const;
export type ArenaRole = (typeof ROLES)[number];

export const PLANS = ["pro", "premium"] as const;
export const ARENA_STATUS = ["ativa", "restrita", "encerrada"] as const;
/** Why Nexa changed the e-mail of someone: they lost it, or somebody else changed it. */
export const EMAIL_CHANGE_REASONS = ["perdeu_acesso", "troca_nao_reconhecida"] as const;

export const CODE_MINUTES = 15;
export const CODE_RESEND_SECONDS = 60;
export const ATTEMPTS_WINDOW_MINUTES = 15;
export const PROVISIONAL_HOURS = 24;
export const PROVISIONAL_LENGTH = 12;
/** The database fills in when an invite expires, and refuses a longer one. */
export const INVITE_DAYS = 7;

/**
 * `gestor` is whoever manages any arena, not only the one on the screen, and whoever accepts to manage one.
 * `pessoa` is everyone else. Whoever is promoted keeps the password they have until they change it.
 */
export const PASSWORD_MIN = { pessoa: 8, gestor: 12, nexa: 15 } as const;
export type PasswordProfile = keyof typeof PASSWORD_MIN;
const PASSWORD_MAX = 128;
/** Always visible, before any error, and the same text when the password is too short. No rule about kinds of character. */
export const PASSWORD_RULE = {
  pessoa: `Pelo menos ${PASSWORD_MIN.pessoa} caracteres.`,
  gestor: `Gestor usa uma senha de pelo menos ${PASSWORD_MIN.gestor} caracteres.`,
  nexa: `Conta da Nexa usa uma senha de pelo menos ${PASSWORD_MIN.nexa} caracteres.`,
} as const satisfies Record<PasswordProfile, string>;

// ---- Fields ---------------------------------------------------------------

const EMAIL_MAX = 254;
/** What an account without e-mail has in its place. It is never written to, nor accepted from anyone. */
export const NO_EMAIL_DOMAIN = "@sem-email.invalid";

const email = line(EMAIL_MAX, EMAIL_ERROR).check(
  z.toLowerCase(),
  z.email(EMAIL_ERROR),
  z.refine((address) => !address.endsWith(NO_EMAIL_DOMAIN), EMAIL_ERROR),
);

/** A password someone creates now. Where the request does not tell who it is, the server checks the profile after. */
const newPassword = (profile: PasswordProfile) =>
  z
    .string(PASSWORD_RULE[profile])
    .check(z.minLength(PASSWORD_MIN[profile], PASSWORD_RULE[profile]), z.maxLength(PASSWORD_MAX, `Use até ${PASSWORD_MAX} caracteres.`));

/** A password that already exists: its size is not checked, only whether it matches. */
const currentPassword = z.string("Escreva a sua senha.").check(z.minLength(1, "Escreva a sua senha."), z.maxLength(1000));

const CODE_ERROR = "O código tem 6 números.";
const code = z.string(CODE_ERROR).check(
  z.overwrite((typed) => typed.replace(/\s/g, "")),
  z.regex(/^\d{6}$/, CODE_ERROR),
);

const terms = z.literal(true, "Para continuar, aceite os Termos de Uso.");
const ADULT_ERROR = "Só quem tem 18 anos ou mais pode ser gestor.";
const adult = z.literal(true, ADULT_ERROR);

const personName = line(100, "Escreva o nome.");

const SLUG_ERROR = "Use de 3 a 40 letras minúsculas, números e hífens, como arena-exemplo.";
/** First segment of every address of the arena. */
export const slug = z.string(SLUG_ERROR).check(
  z.trim(),
  z.minLength(3, SLUG_ERROR),
  z.maxLength(40, SLUG_ERROR),
  z.regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, SLUG_ERROR),
  z.refine((name) => !RESERVED_NAMES.has(name), "Este endereço é reservado. Escolha outro."),
);

/** The two check digits of a CNPJ. Since July 2026 the first 12 places may have letters, worth their ASCII code minus 48. */
function hasCnpjDigits(cnpj: string): boolean {
  if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj) || /^(.)\1+$/.test(cnpj)) return false;
  const digit = (length: number) => {
    let sum = 0;
    for (let index = 0; index < length; index++) {
      sum += (cnpj.charCodeAt(index) - 48) * (((length - 1 - index) % 8) + 2);
    }
    return sum % 11 < 2 ? 0 : 11 - (sum % 11);
  };
  return cnpj.endsWith(`${digit(12)}${digit(13)}`);
}

const CNPJ_ERROR = "Confira o CNPJ.";
const cnpj = z.string(CNPJ_ERROR).check(
  z.overwrite((typed) => typed.replace(/[\s./-]/g, "").toUpperCase()),
  z.refine(hasCnpjDigits, CNPJ_ERROR),
);

const address = line(200, "Escreva o endereço.");
const privacyContact = line(EMAIL_MAX, "Escreva o e-mail ou telefone para assuntos de privacidade.");

const dateTime = z.iso.datetime();
const id = z.uuid();
/** Shown as it comes. The API never sends the whole phone in this module. */
const maskedPhone = z.string().check(z.regex(/^\(••\) •••••-\d{4}$/));
const maskedEmail = z.string().check(z.regex(/^[^@]*•••[^@]*@[^@]+$/));

export type Login = { email: string; telefone?: undefined } | { email?: undefined; telefone: string };

/**
 * What was typed in "E-mail ou telefone", ready to look up. A phone only counts at the address of an arena.
 * Null means "treat it as a wrong password": same answer, same time and same count of attempts, never `validacao`.
 */
export function readLogin(typed: string, arena?: string): Login | null {
  if (typed.includes("@")) {
    const { data } = email.safeParse(typed);
    return data ? { email: data } : null;
  }
  const telefone = arena ? toE164(typed) : "";
  return telefone ? { telefone } : null;
}

/** `m•••a@exemplo.com`: enough for the owner to recognize it. */
export function maskEmail(whole: string): string {
  const at = whole.lastIndexOf("@");
  const name = whole.slice(0, at);
  return `${name.length > 2 ? name[0] : ""}•••${name.length > 2 ? name.at(-1) : ""}${whole.slice(at)}`;
}

// ---- Requests -------------------------------------------------------------

export const signIn = z.object({
  /** Absent at `/entrar`. */
  arena: z.optional(z.string().check(z.maxLength(40))),
  /** Read it with `readLogin`. */
  login: z.string("Escreva como você entra.").check(z.minLength(1, "Escreva como você entra."), z.maxLength(EMAIL_MAX)),
  senha: currentPassword,
});

export const recoveryRequest = z.object({ email });

export const newPasswordRequest = z.discriminatedUnion("como", [
  z.object({ como: z.literal("codigo"), email, codigo: code, senha: newPassword("pessoa") }),
  /** Whoever came in with a temporary password: the session opens nothing but this. */
  z.object({ como: z.literal("provisoria"), senha: newPassword("pessoa") }),
]);

export const secondFactor = z.discriminatedUnion("acao", [
  /** First time, or again while it was never confirmed. */
  z.object({ acao: z.literal("ligar"), senha: currentPassword }),
  z.object({ acao: z.literal("confirmar"), codigo: code }),
  z.object({ acao: z.literal("usar_reserva"), codigo_reserva: line(40, "Escreva um código de reserva.") }),
]);

/** With a session, the code goes to the e-mail of the account and the body is empty. Without one, `email` is required. */
export const inviteCodeRequest = z.object({ email: z.optional(email) });

const withNewEmail = z.object({ como: z.literal("email"), email, codigo: code, senha: newPassword("pessoa"), termos: terms });
const withPhone = z.object({ como: z.literal("telefone"), senha: newPassword("pessoa"), termos: terms });
/** Every account older than the invite, even without any link: signed in, with a code and a new password. */
const withAccount = z.object({ como: z.literal("conta"), codigo: code, senha: newPassword("pessoa") });

/** Not for a manager. Whoever does not know the arena sends nothing: the invite just expires. */
export const inviteAnswer = z.discriminatedUnion("como", [withNewEmail, withPhone, withAccount]);
const asManager = { senha: newPassword("gestor"), maior_de_18: adult };
/** When the role of the invite is `gestor`: never by phone, a longer password, and always declaring to be an adult. */
export const managerInviteAnswer = z.discriminatedUnion("como", [z.extend(withNewEmail, asManager), z.extend(withAccount, asManager)]);

export const emailCodeRequest = z.object({ senha_atual: currentPassword, email });
export const emailChange = z.object({ email, codigo: code, senha: newPassword("pessoa") });

export const lostEmailChange = z.object({
  email_atual: email,
  email_novo: email,
  motivo: z.enum(EMAIL_CHANGE_REASONS, "Escolha o motivo."),
  /** What the authenticator app of whoever asks shows now: an open session is not enough. No reserve code here. */
  codigo: code,
});

/** A manager is not invited here, but in `/gestor/equipe`, which asks for a password. */
export const personInvite = z.object({ papel: z.enum(["professor", "aluno", "socio", "responsavel"], "Escolha o perfil.") });

export const newManager = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("promover"), pessoa_id: id, senha: currentPassword }),
  z.object({ acao: z.literal("convidar"), nome: personName, email, maior_de_18: adult, senha: currentPassword }),
]);

const firstManager = z.object({ nome: personName, email });

export const newArena = z.object({
  organizacao: z.discriminatedUnion("tipo", [
    z.object({ tipo: z.literal("nova"), nome: line(100, "Escreva o nome da organização."), plano: z.enum(PLANS, "Escolha o plano.") }),
    z.object({ tipo: z.literal("existente"), id }),
  ]),
  nome: line(100, "Escreva o nome da arena."),
  slug,
  // These three may come later, but no authorization of a guardian goes out without them.
  cnpj: z.optional(cnpj),
  endereco: z.optional(address),
  contato_privacidade: z.optional(privacyContact),
  gestor: firstManager,
});

/** What is absent stays as it is. `gestor` invites again, and only while the arena never had a manager. */
export const arenaCorrection = z.object({
  cnpj: z.optional(cnpj),
  endereco: z.optional(address),
  contato_privacidade: z.optional(privacyContact),
  gestor: z.optional(firstManager),
});

// ---- Answers: strict, so that a field that tells two cases apart breaks the test --------------------

const done = z.strictObject({ ok: z.literal(true) });
/** The same with or without an account behind the address: only the message that arrives says it. */
const sentTo = z.strictObject({ enviado_para: maskedEmail });

const arena = z.strictObject({ slug: z.string(), nome: z.string() });
const link = z.strictObject({ arena, papel: z.enum(ROLES) });
export type Link = z.output<typeof link>;

const signedIn = z.strictObject({
  passo: z.literal("pronto"),
  /** One opens straight away; from two on, the person chooses. In order of arena. */
  vinculos: z.array(link),
  /** Only right after replacing a temporary password, for the notice about it. */
  provisoria_gerada_em: z.nullable(dateTime),
});

export const signInAnswer = z.discriminatedUnion("passo", [
  signedIn,
  z.strictObject({ passo: z.literal("trocar_senha") }),
  /** Only for a Nexa account. When it is not configured yet, the next step is `ligar`. */
  z.strictObject({ passo: z.literal("segundo_fator"), configurado: z.boolean() }),
]);
export type SignInAnswer = z.output<typeof signInAnswer>;

export const secondFactorAnswer = z.discriminatedUnion("passo", [
  /** `uri` goes into the QR and has the key to type by hand (`secret`). This is the only time both are shown. */
  z.strictObject({ passo: z.literal("escanear"), uri: z.string(), codigos_reserva: z.array(z.string()) }),
  signedIn,
]);

export const me = z.strictObject({
  /** Null when the person signs in only by phone. */
  email: z.nullable(z.string()),
  telefones: z.array(z.strictObject({ arena, telefone: maskedPhone })),
});

export const inviteView = z.strictObject({
  arena,
  papel: z.enum(ROLES),
  /** Null when the only way is an e-mail: no phone in the record of the arena, or a manager. */
  telefone: z.nullable(maskedPhone),
});

/**
 * `sem_acesso` has whoever could be in the hands of the manager who left, and what gives each one their access back: another
 * temporary password, or another invite. Empty when it is nobody.
 */
export const managerRemoved = z.strictObject({
  ok: z.literal(true),
  sem_acesso: z.array(z.strictObject({ pessoa_id: id, nome: z.string(), precisa: z.enum(["provisoria", "convite"]) })),
});

/** Shown once. */
export const provisionalPassword = z.strictObject({ senha: z.string().check(z.length(PROVISIONAL_LENGTH)), expira_em: dateTime });

const PROVISIONAL_REFUSAL = "Não dá para gerar a senha por aqui.";
/** The only refusal of a temporary password: it has e-mail, manages an arena, is from another one or does not exist. */
export const provisionalRefusal = z.strictObject({
  erro: z.strictObject({ codigo: z.literal("conflito"), mensagem: z.literal(PROVISIONAL_REFUSAL) }),
});

export const team = z.strictObject({
  gestores: z.array(z.strictObject({ pessoa_id: id, nome: z.string(), email: z.string(), voce: z.boolean() })),
  convites: z.array(z.strictObject({ pessoa_id: id, nome: z.string(), email: z.string(), expira_em: dateTime })),
});

export const nexaArena = z.strictObject({
  id,
  organizacao: z.strictObject({ id, nome: z.string(), plano: z.enum(PLANS), teste_ate: dateTime }),
  nome: z.string(),
  slug: z.string(),
  cnpj: z.nullable(z.string()),
  endereco: z.nullable(z.string()),
  contato_privacidade: z.nullable(z.string()),
  situacao: z.enum(ARENA_STATUS),
  criado_em: dateTime,
  /** True since the first manager accepted, even if none is left: from then on Nexa cannot invite one. */
  teve_gestor: z.boolean(),
});

// ---- Refusals -------------------------------------------------------------

type Refusal = ErrorBody["erro"];
const inField = (campo: string, mensagem: string): Refusal => ({
  codigo: "validacao",
  mensagem: "Confira os campos.",
  campos: { [campo]: mensagem },
});

/** What the server alone finds out, with the text of each one, so that API and screens say the same. */
export const refusals = {
  credencial_na_arena: {
    codigo: "credencial_invalida",
    mensagem: "E-mail, telefone ou senha não conferem. Tente de novo ou recupere a senha.",
  },
  credencial: { codigo: "credencial_invalida", mensagem: "E-mail ou senha não conferem. Tente de novo ou recupere a senha." },
  /** Only after the right temporary password. */
  provisoria_vencida: { codigo: "credencial_invalida", mensagem: "Esta senha provisória não vale mais. Peça outra na recepção." },
  /** Only after the right password. */
  sem_vinculo: { codigo: "sem_permissao", mensagem: "Sua conta não tem acesso ativo aqui. Fale com a recepção da arena." },
  tentativas: {
    codigo: "muitas_tentativas",
    mensagem: `Muitas tentativas. Espere ${ATTEMPTS_WINDOW_MINUTES} minutos ou recupere a senha.`,
  },
  arena: { codigo: "nao_encontrado", mensagem: "Não achamos esta arena. Confira o link com quem te passou." },
  trocar_senha: { codigo: "trocar_senha", mensagem: "Crie a sua senha para continuar." },
  codigo: inField("codigo", "Este código não vale. Confira ou peça outro."),
  /** The authenticator app: wrong, or already used, also to sign in. */
  codigo_do_aplicativo: inField("codigo", "Este código não vale. Espere o próximo no aplicativo."),
  codigo_reserva: inField("codigo_reserva", "Este código de reserva não vale. Tente outro."),
  /** Asked to turn it on again: a session alone must not change what the account already uses. */
  segundo_fator_ligado: { codigo: "conflito", mensagem: "O segundo fator já está ligado nesta conta." },
  // About the new password, and only after the right code: before it, `gestor` or `nexa` would tell whose e-mail
  // it is. None of them uses up the code, so the person only has to type another password.
  senha_repetida: inField("senha", "Escolha uma senha diferente da atual."),
  senha_curta_gestor: inField("senha", PASSWORD_RULE.gestor),
  senha_curta_nexa: inField("senha", PASSWORD_RULE.nexa),
  /** On our list, or the name of the arena, the e-mail or the phone of the person. */
  senha_comum: inField("senha", "Esta senha é fácil de adivinhar. Escolha outra."),
  senha_atual: inField("senha_atual", "A senha atual não confere."),
  mesmo_email: inField("email", "Este já é o seu e-mail."),
  /** Used, expired, voided, of another arena or made up. */
  convite: { codigo: "link_invalido", mensagem: "Este convite não vale mais. Peça outro na recepção da arena." },
  convite_por_telefone: {
    codigo: "conflito",
    mensagem: "Não deu para criar o acesso por telefone. Use um e-mail ou fale com a recepção.",
  },
  /** Signed in with an account without e-mail, which is good for one arena only. */
  conta_so_telefone: {
    codigo: "conflito",
    mensagem: "Sua conta é só por telefone e vale em uma arena. Crie um acesso novo ou confirme um e-mail em Minha conta.",
  },
  provisoria: { codigo: "conflito", mensagem: PROVISIONAL_REFUSAL },
  ja_tem_acesso: { codigo: "conflito", mensagem: "Esta pessoa já tem este acesso." },
  senha_do_gestor: inField("senha", "A senha não confere. Nada mudou."),
  gestor_sem_email: {
    codigo: "conflito",
    mensagem: "Para ser gestor, a pessoa precisa confirmar um e-mail em Minha conta. Depois, tente de novo.",
  },
  gestor_menor: { codigo: "conflito", mensagem: ADULT_ERROR },
  /** Removing oneself, or the last one. */
  ultimo_gestor: { codigo: "conflito", mensagem: "A arena precisa de pelo menos um gestor." },
  slug_em_uso: inField("slug", "Este endereço já está em uso."),
  limite_unidades: { codigo: "conflito", mensagem: "Esta organização já tem todas as unidades do plano." },
  ja_teve_gestor: { codigo: "conflito", mensagem: "Esta arena já teve gestor. Agora, só um gestor da arena convida outro." },
  email_de_outra_conta: { codigo: "conflito", mensagem: "Este e-mail já é de outra conta." },
} as const satisfies Record<string, Refusal>;

// ---- Routes ---------------------------------------------------------------

type Route = { pedido?: z.ZodMiniType; resposta: z.ZodMiniType; erros: readonly ErrorCode[] };

const SESSION = ["sem_sessao", "trocar_senha"] as const;
const IN_ARENA = [...SESSION, "sem_permissao", "nao_encontrado"] as const;
const IN_NEXA = ["sem_sessao", "sem_permissao"] as const;

/** Everything after `/api/v1`. Any route may also answer `erro_interno`; a write, `sem_permissao` by origin. */
export const accessRoutes = {
  /** The name of the arena, for its sign-in page. */
  "GET /:arena/publico": { resposta: z.strictObject({ arena }), erros: ["nao_encontrado"] },

  "POST /entrar": {
    pedido: signIn,
    resposta: signInAnswer,
    erros: ["validacao", "credencial_invalida", "sem_permissao", "nao_encontrado", "muitas_tentativas"],
  },
  "POST /sair": { resposta: done, erros: [] },
  /** Always the same answer. A failure to send cannot show here: it would happen only to who has an account. */
  "POST /senha/codigo": { pedido: recoveryRequest, resposta: done, erros: ["validacao", "muitas_tentativas"] },
  "POST /senha/nova": {
    pedido: newPasswordRequest,
    resposta: signInAnswer,
    erros: ["validacao", "sem_sessao", "muitas_tentativas"],
  },
  "POST /2fa": {
    pedido: secondFactor,
    resposta: secondFactorAnswer,
    erros: ["validacao", "sem_sessao", "conflito", "muitas_tentativas"],
  },

  "GET /eu": { resposta: me, erros: SESSION },
  "GET /eu/vinculos": { resposta: z.strictObject({ vinculos: z.array(link) }), erros: SESSION },
  "POST /eu/email/codigo": {
    pedido: emailCodeRequest,
    resposta: sentTo,
    erros: ["validacao", ...SESSION, "muitas_tentativas", "envio_indisponivel"],
  },
  "PUT /eu/email": { pedido: emailChange, resposta: done, erros: ["validacao", ...SESSION, "muitas_tentativas"] },
  /** Who decides about the data of whoever has a role there. The CNPJ has no punctuation. */
  "GET /:arena/privacidade": {
    resposta: z.strictObject({ arena, cnpj: z.nullable(z.string()), contato_privacidade: z.nullable(z.string()) }),
    erros: IN_ARENA,
  },

  "GET /:arena/convites/:token": { resposta: inviteView, erros: ["link_invalido", "muitas_tentativas"] },
  "POST /:arena/convites/:token/codigo": {
    pedido: inviteCodeRequest,
    resposta: sentTo,
    erros: ["validacao", "link_invalido", "conflito", "muitas_tentativas", "envio_indisponivel"],
  },
  /** `pedido` is `managerInviteAnswer` when the invite is for a manager. */
  "POST /:arena/convites/:token": {
    pedido: inviteAnswer,
    resposta: z.strictObject({ vinculo: link }),
    erros: ["validacao", "sem_sessao", "link_invalido", "conflito", "muitas_tentativas"],
  },

  "POST /:arena/gestor/pessoas/:id/convite": {
    pedido: personInvite,
    resposta: z.strictObject({ link: z.url(), expira_em: dateTime }),
    erros: ["validacao", ...IN_ARENA, "conflito"],
  },
  /** Every refusal is `provisionalRefusal`, even for a person that does not exist. */
  "POST /:arena/gestor/pessoas/:id/senha-provisoria": {
    resposta: provisionalPassword,
    erros: [...IN_ARENA, "conflito", "muitas_tentativas"],
  },
  "GET /:arena/gestor/equipe": { resposta: team, erros: IN_ARENA },
  "POST /:arena/gestor/equipe": {
    pedido: newManager,
    resposta: done,
    erros: ["validacao", ...IN_ARENA, "conflito", "muitas_tentativas"],
  },
  /** Also voids the open invites for a manager, and what they could still open with a temporary password they made. */
  "DELETE /:arena/gestor/equipe/:pessoa_id": { resposta: managerRemoved, erros: [...IN_ARENA, "conflito"] },

  "GET /nexa/arenas": { resposta: z.strictObject({ arenas: z.array(nexaArena) }), erros: IN_NEXA },
  /** This one and the next send the invite of the first manager by e-mail, which has a limit. */
  "POST /nexa/arenas": {
    pedido: newArena,
    resposta: z.strictObject({ arena: nexaArena }),
    erros: ["validacao", ...IN_NEXA, "nao_encontrado", "conflito", "muitas_tentativas"],
  },
  "PATCH /nexa/arenas/:id": {
    pedido: arenaCorrection,
    resposta: z.strictObject({ arena: nexaArena }),
    erros: ["validacao", ...IN_NEXA, "nao_encontrado", "conflito", "muitas_tentativas"],
  },
  "POST /nexa/contas/trocar-email": {
    pedido: lostEmailChange,
    resposta: done,
    erros: ["validacao", ...IN_NEXA, "nao_encontrado", "conflito", "muitas_tentativas"],
  },
} as const satisfies Record<string, Route>;

export type AccessRoute = keyof typeof accessRoutes;
export type AccessAnswer<R extends AccessRoute> = z.output<(typeof accessRoutes)[R]["resposta"]>;
