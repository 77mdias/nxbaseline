/** Error codes of the API and the HTTP status each one carries. Body: `{ erro: { codigo, mensagem, campos? } }`. */
export const ERROR_STATUS = {
  validacao: 400,
  sem_sessao: 401,
  credencial_invalida: 401,
  sem_permissao: 403,
  trocar_senha: 403,
  arena_restrita: 403,
  nao_encontrado: 404,
  conflito: 409,
  ja_paga: 409,
  repasse_registrado: 409,
  recebimento_desligado: 409,
  link_invalido: 410,
  chave_invalida: 422,
  chave_pode_transferir: 422,
  chave_sem_permissao: 422,
  muitas_tentativas: 429,
  erro_interno: 500,
  asaas_indisponivel: 502,
  envio_indisponivel: 502,
  banco_indisponivel: 503,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export type ErrorBody = {
  erro: { codigo: ErrorCode; mensagem: string; campos?: Record<string, string> };
};
