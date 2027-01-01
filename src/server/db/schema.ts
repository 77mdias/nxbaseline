import { sql } from "drizzle-orm";
import { boolean, date, inet, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { ARENA_STATUS, EMAIL_CHANGE_REASONS, PLANS, ROLES } from "@/contracts/acesso";

/*
 * The columns of db/migrations, for typed queries. The SQL is the source: keys, checks, triggers and policies are
 * only there, and tests/db/schema.test.ts fails when a table, a column or a closed list differs.
 * Each property has the name of its column. That is also what the Drizzle adapter of Better Auth expects.
 */

const id = () => uuid().notNull().defaultRandom();
const arenaId = () => uuid().notNull();
const moment = () => timestamp({ withTimezone: true });
const now = () => moment().notNull().defaultNow();
/** Whoever changes the row does not have to remember it: Better Auth sends its own value. */
const updatedAt = () => now().$onUpdate(() => new Date());

const CHANNELS = ["enviado_pelo_sistema", "entregue_pelo_gestor"] as const;

// ---- Global: only nx_auth -------------------------------------------------

export const user = pgTable("user", {
  id: id(),
  name: text().notNull().default(""),
  email: text().notNull(),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  createdAt: now(),
  updatedAt: updatedAt(),
  twoFactorEnabled: boolean().notNull().default(false),
  trocar_senha: boolean().notNull().default(false),
  provisoria_expira_em: moment(),
  provisoria_usada_em: moment(),
  admin_nexa: boolean().notNull().default(false),
});

export const session = pgTable("session", {
  id: id(),
  userId: uuid().notNull(),
  token: text().notNull(),
  expiresAt: moment().notNull(),
  ipAddress: text(),
  userAgent: text(),
  createdAt: now(),
  updatedAt: updatedAt(),
});

export const account = pgTable("account", {
  id: id(),
  userId: uuid().notNull(),
  accountId: text().notNull(),
  providerId: text().notNull(),
  password: text(),
  accessToken: text(),
  refreshToken: text(),
  idToken: text(),
  accessTokenExpiresAt: moment(),
  refreshTokenExpiresAt: moment(),
  scope: text(),
  createdAt: now(),
  updatedAt: updatedAt(),
});

export const verification = pgTable("verification", {
  id: id(),
  identifier: text().notNull(),
  value: text().notNull(),
  expiresAt: moment().notNull(),
  conta_id: uuid(),
  createdAt: now(),
  updatedAt: updatedAt(),
});

export const twoFactor = pgTable("twoFactor", {
  id: id(),
  userId: uuid().notNull(),
  secret: text().notNull(),
  backupCodes: text().notNull(),
  verified: boolean().notNull().default(true),
  failedVerificationCount: integer().notNull().default(0),
  lockedUntil: moment(),
});

export const tentativas_login = pgTable("tentativas_login", {
  chave_hash: text().notNull(),
  contagem: integer().notNull().default(1),
  janela_inicio: now(),
});

export const registros_acesso = pgTable("registros_acesso", {
  id: id(),
  conta_id: uuid().notNull(),
  evento: text({ enum: ["entrada", "saida", "senha_trocada", "email_trocado"] }).notNull(),
  ip: inet(),
  quando: now(),
});

/** Written by the functions of the Nexa panel, and read only by the owner of the database. */
export const registros_nexa = pgTable("registros_nexa", {
  id: id(),
  conta_id: uuid().notNull(),
  acao: text({ enum: ["arena_cadastrada", "arena_corrigida", "primeiro_gestor_convidado", "email_trocado"] }).notNull(),
  alvo_id: uuid().notNull(),
  quando: now(),
});

/** Reached only through the functions of the Nexa panel. */
export const organizacoes = pgTable("organizacoes", {
  id: id(),
  nome: text().notNull(),
  plano: text({ enum: PLANS }).notNull(),
  limite_unidades: integer().notNull(),
  situacao: text({ enum: ["ativa", "encerrada"] }).notNull().default("ativa"),
  teste_iniciado_em: moment(),
  teste_ate: moment().notNull().default(sql`now() + interval '60 days'`),
  criado_em: now(),
});

// ---- Of each arena: only nx_app, and only the arena of the context --------

export const arenas = pgTable("arenas", {
  id: id(),
  organizacao_id: uuid().notNull(),
  nome: text().notNull(),
  slug: text().notNull(),
  cnpj: text(),
  endereco: text(),
  contato_privacidade: text(),
  situacao: text({ enum: ARENA_STATUS }).notNull().default("ativa"),
  dia_vencimento: integer(),
  day_use_centavos: integer(),
  criado_em: now(),
  primeiro_gestor_em: moment(),
});

export const pessoas = pgTable("pessoas", {
  arena_id: arenaId(),
  id: id(),
  nome: text().notNull(),
  email_contato: text(),
  telefone_contato: text(),
  maior_de_idade: boolean().notNull(),
  nascimento: date(),
  situacao: text({ enum: ["ativa", "excluida"] }).notNull().default("ativa"),
  criado_em: now(),
});

export const vinculos = pgTable("vinculos", {
  arena_id: arenaId(),
  id: id(),
  pessoa_id: uuid().notNull(),
  conta_id: uuid().notNull(),
  papel: text({ enum: ROLES }).notNull(),
  situacao: text({ enum: ["ativo", "inativo"] }).notNull().default("ativo"),
  criado_em: now(),
});

export const logins_telefone = pgTable("logins_telefone", {
  arena_id: arenaId(),
  id: id(),
  telefone: text().notNull(),
  pessoa_id: uuid().notNull(),
  conta_id: uuid().notNull(),
});

export const convites = pgTable("convites", {
  arena_id: arenaId(),
  id: id(),
  pessoa_id: uuid().notNull(),
  papel: text({ enum: ROLES }).notNull(),
  token_hash: text().notNull(),
  canal: text({ enum: CHANNELS }).notNull(),
  criado_em: now(),
  expira_em: moment().notNull().default(sql`now() + interval '168 hours'`),
  aceito_em: moment(),
  anulado_em: moment(),
});

export const responsaveis = pgTable("responsaveis", {
  arena_id: arenaId(),
  id: id(),
  menor_id: uuid().notNull(),
  responsavel_id: uuid().notNull(),
  parentesco: text({ enum: ["pai", "mae", "tutor", "guardiao"] }).notNull(),
  login_do_menor: boolean().notNull().default(false),
  inicio: now(),
  fim: moment(),
});

export const aceites = pgTable("aceites", {
  arena_id: arenaId(),
  id: id(),
  quem_id: uuid().notNull(),
  por_pessoa_id: uuid(),
  documento: text({ enum: ["termos_de_uso", "maior_de_18"] }).notNull(),
  versao: text().notNull(),
  canal: text({ enum: CHANNELS }).notNull(),
  ip: inet(),
  conferido_por: uuid(),
  quando: now(),
});

export const auditoria = pgTable("auditoria", {
  arena_id: arenaId(),
  id: id(),
  quem_id: uuid(),
  acao: text().notNull(),
  entidade: text().notNull(),
  entidade_id: uuid(),
  campos_alterados: text().array().notNull().default([]),
  motivo: text({ enum: EMAIL_CHANGE_REASONS }),
  quando: now(),
});
