import { type AccessAnswer, type AccessRoute, type Link, refusals, type SignInAnswer } from "./acesso";
import type { ErrorBody } from "./error";

/*
 * Invented answers of each route, one for each state of the screens, to build them before the API exists.
 * Import this file only from tests and from screens still under construction: it must not reach production.
 */

const ARENA = { slug: "arena-exemplo", nome: "Arena Exemplo" };
const OTHER = { slug: "quadra-modelo", nome: "Quadra Modelo" };
const student: Link = { arena: ARENA, papel: "aluno" };
const teacher: Link = { arena: OTHER, papel: "professor" };
const signedIn: Extract<SignInAnswer, { passo: "pronto" }> = {
  passo: "pronto",
  vinculos: [student],
  provisoria_gerada_em: null,
};

const organization = {
  id: "00000000-0000-4000-8000-0000000000a0",
  nome: "Organização Exemplo",
  plano: "pro",
  teste_ate: "2027-02-26T12:00:00.000Z",
} as const;
const complete = {
  id: "00000000-0000-4000-8000-0000000000a1",
  organizacao: organization,
  ...ARENA,
  cnpj: "11222333000181",
  endereco: "Rua Exemplo, 100, Cidade Exemplo, SP",
  contato_privacidade: "privacidade@arena.example",
  situacao: "ativa",
  criado_em: "2026-12-28T12:00:00.000Z",
  teve_gestor: true,
} as const;
/** Just registered: the first manager did not accept yet, and what the privacy terms need is missing. */
const incomplete = {
  ...complete,
  id: "00000000-0000-4000-8000-0000000000b1",
  ...OTHER,
  cnpj: null,
  endereco: null,
  contato_privacidade: null,
  teve_gestor: false,
} as const;

const refusal = (name: keyof typeof refusals): ErrorBody => ({ erro: refusals[name] });

/** Whoever types a new password may see any of these. */
const newPassword = {
  senha_repetida: refusal("senha_repetida"),
  senha_curta_gestor: refusal("senha_curta_gestor"),
  senha_curta_nexa: refusal("senha_curta_nexa"),
  senha_comum: refusal("senha_comum"),
};

type Examples = { [R in AccessRoute]: { respostas: Record<string, AccessAnswer<R>>; recusas: Record<string, ErrorBody> } };

export const accessExamples = {
  "GET /:arena/publico": { respostas: { arena: { arena: ARENA } }, recusas: { sem_arena: refusal("arena") } },

  "POST /entrar": {
    respostas: {
      um_acesso: signedIn,
      dois_acessos: { ...signedIn, vinculos: [student, teacher] },
      /** Only without an arena in the request: with one, it is the refusal `sem_vinculo_ativo`. */
      sem_vinculo: { ...signedIn, vinculos: [] },
      com_senha_provisoria: { passo: "trocar_senha" },
      nexa: { passo: "segundo_fator", configurado: true },
      nexa_primeira_vez: { passo: "segundo_fator", configurado: false },
    },
    recusas: {
      dado_errado_na_arena: refusal("credencial_na_arena"),
      dado_errado: refusal("credencial"),
      provisoria_vencida: refusal("provisoria_vencida"),
      sem_vinculo_ativo: refusal("sem_vinculo"),
      muitas_tentativas: refusal("tentativas"),
      sem_arena: refusal("arena"),
    },
  },
  "POST /sair": { respostas: { feito: { ok: true } }, recusas: {} },
  "POST /senha/codigo": { respostas: { sempre: { ok: true } }, recusas: { muitas_tentativas: refusal("tentativas") } },
  "POST /senha/nova": {
    respostas: {
      recuperada: { ...signedIn, vinculos: [student, teacher] },
      depois_da_provisoria: { ...signedIn, provisoria_gerada_em: "2027-03-12T14:30:00.000Z" },
    },
    recusas: { codigo_errado: refusal("codigo"), ...newPassword, muitas_tentativas: refusal("tentativas") },
  },
  "POST /2fa": {
    respostas: {
      ligar: {
        passo: "escanear",
        uri: "otpauth://totp/NxBaseline:pessoa@nexa.example?secret=EXEMPLOEXEMPLOEXEMPLO&issuer=NxBaseline&digits=6&period=30",
        codigos_reserva: ["exemp-lo001", "exemp-lo002", "exemp-lo003", "exemp-lo004"],
      },
      confirmado: { ...signedIn, vinculos: [] },
    },
    recusas: {
      codigo_errado: refusal("codigo_do_aplicativo"),
      reserva_errada: refusal("codigo_reserva"),
      ja_ligado: refusal("segundo_fator_ligado"),
      muitas_tentativas: refusal("tentativas"),
    },
  },

  "GET /eu": {
    respostas: {
      com_email: { email: "maria@exemplo.example", telefones: [] },
      com_os_dois: { email: "maria@exemplo.example", telefones: [{ arena: ARENA, telefone: "(••) •••••-0001" }] },
      so_telefone: { email: null, telefones: [{ arena: ARENA, telefone: "(••) •••••-0001" }] },
    },
    recusas: { trocar_senha: refusal("trocar_senha") },
  },
  "GET /eu/vinculos": { respostas: { dois_acessos: { vinculos: [student, teacher] }, nenhum: { vinculos: [] } }, recusas: {} },
  "POST /eu/email/codigo": {
    respostas: { sempre: { enviado_para: "m•••a@exemplo.example" } },
    recusas: { senha_atual_errada: refusal("senha_atual"), mesmo_email: refusal("mesmo_email") },
  },
  "PUT /eu/email": {
    respostas: { salvo: { ok: true } },
    recusas: { codigo_errado: refusal("codigo"), ...newPassword },
  },
  "GET /:arena/privacidade": {
    respostas: {
      com_os_dois: { arena: ARENA, cnpj: complete.cnpj, contato_privacidade: complete.contato_privacidade },
      sem_nenhum: { arena: ARENA, cnpj: null, contato_privacidade: null },
    },
    recusas: { trocar_senha: refusal("trocar_senha") },
  },

  "GET /:arena/convites/:token": {
    respostas: {
      com_telefone: { ...student, telefone: "(••) •••••-0001" },
      so_email: { ...student, telefone: null },
      gestor: { arena: ARENA, papel: "gestor", telefone: null },
    },
    recusas: { nao_vale_mais: refusal("convite") },
  },
  "POST /:arena/convites/:token/codigo": {
    respostas: { sempre: { enviado_para: "m•••a@exemplo.example" } },
    recusas: { nao_vale_mais: refusal("convite"), conta_so_telefone: refusal("conta_so_telefone") },
  },
  "POST /:arena/convites/:token": {
    respostas: { entrou: { vinculo: student }, entrou_gestor: { vinculo: { arena: ARENA, papel: "gestor" } } },
    recusas: {
      codigo_errado: refusal("codigo"),
      ...newPassword,
      nao_vale_mais: refusal("convite"),
      telefone_nao_deu: refusal("convite_por_telefone"),
    },
  },

  "POST /:arena/gestor/pessoas/:id/convite": {
    respostas: {
      sempre: { link: "https://nxbaseline.example/arena-exemplo/convite/exemplo-de-token", expira_em: "2027-01-04T12:00:00.000Z" },
    },
    recusas: { ja_tem_acesso: refusal("ja_tem_acesso") },
  },
  "POST /:arena/gestor/pessoas/:id/senha-provisoria": {
    respostas: { gerada: { senha: "exemplo-1234", expira_em: "2027-03-13T14:30:00.000Z" } },
    recusas: { todos_os_motivos: refusal("provisoria") },
  },
  "GET /:arena/gestor/equipe": {
    respostas: {
      com_convite: {
        gestores: [
          { pessoa_id: "00000000-0000-4000-8000-0000000000c1", nome: "Gestora Exemplo", email: "gestora@arena.example", voce: true },
          { pessoa_id: "00000000-0000-4000-8000-0000000000c2", nome: "Gestor Modelo", email: "gestor@arena.example", voce: false },
        ],
        convites: [
          {
            pessoa_id: "00000000-0000-4000-8000-0000000000c3",
            nome: "Pessoa Convidada",
            email: "convidada@arena.example",
            expira_em: "2027-01-04T12:00:00.000Z",
          },
        ],
      },
    },
    recusas: {},
  },
  "POST /:arena/gestor/equipe": {
    respostas: { promovida: { ok: true }, convidada: { ok: true } },
    recusas: {
      senha_errada: refusal("senha_do_gestor"),
      sem_email_confirmado: refusal("gestor_sem_email"),
      menor_de_18: refusal("gestor_menor"),
      ja_tem_acesso: refusal("ja_tem_acesso"),
    },
  },
  "DELETE /:arena/gestor/equipe/:pessoa_id": {
    respostas: {
      ninguem_afetado: { ok: true, sem_acesso: [] },
      precisa_de_provisoria: { ok: true, sem_acesso: [{ pessoa_id: "00000000-0000-4000-8000-0000000000c4", nome: "Aluna Exemplo", precisa: "provisoria" }] },
      precisa_de_convite: { ok: true, sem_acesso: [{ pessoa_id: "00000000-0000-4000-8000-0000000000c5", nome: "Professor Exemplo", precisa: "convite" }] },
    },
    recusas: { ultimo: refusal("ultimo_gestor") },
  },

  "GET /nexa/arenas": { respostas: { duas: { arenas: [complete, incomplete] }, nenhuma: { arenas: [] } }, recusas: {} },
  "POST /nexa/arenas": {
    respostas: { cadastrada: { arena: incomplete } },
    recusas: { endereco_em_uso: refusal("slug_em_uso"), limite_do_plano: refusal("limite_unidades") },
  },
  "PATCH /nexa/arenas/:id": { respostas: { corrigida: { arena: complete } }, recusas: { ja_teve_gestor: refusal("ja_teve_gestor") } },
  "POST /nexa/contas/trocar-email": {
    respostas: { trocado: { ok: true } },
    recusas: {
      codigo_errado: refusal("codigo_do_aplicativo"),
      email_de_outra_conta: refusal("email_de_outra_conta"),
      muitas_tentativas: refusal("tentativas"),
    },
  },
} satisfies Examples;
