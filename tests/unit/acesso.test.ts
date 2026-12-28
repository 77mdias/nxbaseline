import { describe, expect, it } from "vitest";
import {
  accessRoutes,
  arenaCorrection,
  emailChange,
  emailCodeRequest,
  inviteAnswer,
  managerInviteAnswer,
  maskEmail,
  newArena,
  newManager,
  newPasswordRequest,
  PASSWORD_MIN,
  PASSWORD_RULE,
  provisionalRefusal,
  readLogin,
  recoveryRequest,
  refusals,
  slug,
} from "@/contracts/acesso";
import { accessExamples } from "@/contracts/acesso-exemplos";
import { ERROR_STATUS, type ErrorBody } from "@/contracts/error";
import { checkBody } from "@/contracts/fields";
import { RESERVED_NAMES } from "@/contracts/reserved-names";

const NO_EMAIL = "00000000-0000-4000-8000-000000000001@sem-email.invalid";

describe("examples", () => {
  const cases = Object.entries(accessExamples).map(([route, examples]) => ({ route, ...examples }));

  it("cover every route", () => expect(Object.keys(accessExamples)).toEqual(Object.keys(accessRoutes)));

  it.each(cases)("$route: every answer and refusal is in the contract", ({ route, respostas, recusas }) => {
    const { resposta, erros } = accessRoutes[route as keyof typeof accessRoutes];
    for (const answer of Object.values(respostas)) expect(checkBody(resposta, answer)).toEqual({ pedido: answer });
    for (const { erro } of Object.values<ErrorBody>(recusas)) {
      expect(erros).toContain(erro.codigo);
      expect(ERROR_STATUS).toHaveProperty(erro.codigo);
    }
  });
});

it("accepts an e-mail with a suffix, as another address", () => {
  for (const email of ["socia+nexa@gmail.example", "socia+gestora@gmail.example"]) {
    expect(checkBody(recoveryRequest, { email: email.toUpperCase() })).toEqual({ pedido: { email } });
    expect(readLogin(email)).toEqual({ email });
  }
});

describe("what would tell that an account exists", () => {
  it("a temporary password has one refusal, without room for a reason", () => {
    const body = { erro: refusals.provisoria };
    expect(provisionalRefusal.safeParse(body).success).toBe(true);
    for (const different of [
      { erro: { ...body.erro, motivo: "tem_email" } },
      { erro: { ...body.erro, campos: { pessoa: "tem e-mail" } } },
      { erro: { ...body.erro, mensagem: "Esta pessoa tem e-mail." } },
      { erro: { ...body.erro, codigo: "nao_encontrado" } },
      { ...body, outra_arena: true },
    ]) {
      expect(provisionalRefusal.safeParse(different).success).toBe(false);
    }
    expect(accessRoutes["POST /:arena/gestor/pessoas/:id/senha-provisoria"].erros).not.toContain("validacao");
  });

  it.each([
    ["POST /senha/codigo", { ok: true }],
    ["POST /:arena/convites/:token/codigo", { enviado_para: "m•••a@exemplo.example" }],
    ["POST /eu/email/codigo", { enviado_para: "m•••a@exemplo.example" }],
    ["POST /:arena/gestor/equipe", { ok: true }],
  ] as const)("%s: the answer takes nothing else", (route, answer) => {
    const { resposta } = accessRoutes[route];
    expect(resposta.safeParse(answer).success).toBe(true);
    expect(resposta.safeParse({ ...answer, conta_existe: true }).success).toBe(false);
  });

  it("a failure to send only shows where a message always goes out", () => {
    expect(accessRoutes["POST /senha/codigo"].erros).not.toContain("envio_indisponivel");
  });
});

describe("the login someone types", () => {
  it.each([
    ["(11) 90000-0000", "arena-exemplo", { telefone: "+5511900000000" }],
    ["+55 11 90000 0000", "arena-exemplo", { telefone: "+5511900000000" }],
    ["011900000000", "arena-exemplo", { telefone: "+5511900000000" }],
    [" Maria@Exemplo.example ", "arena-exemplo", { email: "maria@exemplo.example" }],
    [" Maria@Exemplo.example ", undefined, { email: "maria@exemplo.example" }],
    // The rest is treated as a wrong password.
    ["(11) 90000-0000", undefined, null],
    [NO_EMAIL, "arena-exemplo", null],
    [NO_EMAIL.toUpperCase(), undefined, null],
    ["+5511900000000@", "arena-exemplo", null],
    ["12345", "arena-exemplo", null],
    ["", "arena-exemplo", null],
  ])("%j at %s", (typed, arena, login) => expect(readLogin(typed, arena)).toEqual(login));

  it("is refused as a new e-mail when it is the address of an account without e-mail", () => {
    const wrong = { campos: { email: "Confira o e-mail, como nome@arena.com.br." } };
    expect(checkBody(recoveryRequest, { email: NO_EMAIL })).toEqual(wrong);
    expect(checkBody(emailCodeRequest, { senha_atual: "x", email: NO_EMAIL })).toEqual(wrong);
    expect(checkBody(emailChange, { codigo: "123456", senha: "senha nova", email: NO_EMAIL })).toEqual(wrong);
    expect(checkBody(inviteAnswer, { como: "email", codigo: "123456", senha: "senha nova", termos: true, email: NO_EMAIL })).toEqual(wrong);
  });

  it.each([
    ["maria@exemplo.example", "m•••a@exemplo.example"],
    ["jo@exemplo.example", "•••@exemplo.example"],
  ])("%s is shown as %s", (email, masked) => {
    expect(maskEmail(email)).toBe(masked);
    expect(accessRoutes["POST /eu/email/codigo"].resposta.safeParse({ enviado_para: masked }).success).toBe(true);
  });
});

describe("accepting an invite", () => {
  const account = { como: "conta", codigo: "123 456", senha: "senha nova" };

  it("cleans the code and asks for the terms of whoever creates an account", () => {
    expect(checkBody(inviteAnswer, account)).toEqual({ pedido: { ...account, codigo: "123456" } });
    expect(checkBody(inviteAnswer, { como: "telefone", senha: "curta" }).campos).toEqual({
      senha: "Pelo menos 8 caracteres.",
      termos: "Para continuar, aceite os Termos de Uso.",
    });
  });

  it("asks a manager to be an adult, and never takes a phone", () => {
    const existing = { como: "conta", codigo: "123456", senha: "senha bem nova" };
    const adult = { maior_de_18: "Só quem tem 18 anos ou mais pode ser gestor." };
    expect(checkBody(managerInviteAnswer, existing).campos).toEqual(adult);
    expect(checkBody(managerInviteAnswer, { ...existing, maior_de_18: false }).campos).toEqual(adult);
    expect(checkBody(managerInviteAnswer, { ...existing, maior_de_18: true }).campos).toBeUndefined();
    expect(checkBody(managerInviteAnswer, { como: "telefone", senha: "senha bem nova", termos: true, maior_de_18: true }).campos).toHaveProperty("como");
  });
});

describe("a new password", () => {
  const code = { codigo: "123456" };
  const email = "pessoa@exemplo.example";
  const adult = { maior_de_18: true };

  it.each([
    ["recovering", newPasswordRequest, { como: "codigo", email, ...code }, "pessoa"],
    ["after a temporary one", newPasswordRequest, { como: "provisoria" }, "pessoa"],
    ["changing the e-mail", emailChange, { email, ...code }, "pessoa"],
    ["accepting by phone", inviteAnswer, { como: "telefone", termos: true }, "pessoa"],
    ["accepting with an account", inviteAnswer, { como: "conta", ...code }, "pessoa"],
    ["accepting to manage, with an account", managerInviteAnswer, { como: "conta", ...code, ...adult }, "gestor"],
    ["accepting to manage, with a new e-mail", managerInviteAnswer, { como: "email", email, ...code, termos: true, ...adult }, "gestor"],
  ] as const)("%s: only the length counts, not the kinds of character", (_case, schema, body, profile) => {
    const min = PASSWORD_MIN[profile];
    expect(checkBody(schema, { ...body, senha: "a".repeat(min) }).campos).toBeUndefined();
    expect(checkBody(schema, { ...body, senha: "a".repeat(min - 1) }).campos).toEqual({ senha: PASSWORD_RULE[profile] });
  });

  it("is refused with the text of the rule when the server finds out it is too short for the profile", () => {
    expect(PASSWORD_MIN).toEqual({ pessoa: 8, gestor: 12, nexa: 15 });
    for (const profile of ["gestor", "nexa"] as const) {
      expect(PASSWORD_RULE[profile]).toContain(`${PASSWORD_MIN[profile]} caracteres`);
      expect(refusals[`senha_curta_${profile}`].campos).toEqual({ senha: PASSWORD_RULE[profile] });
    }
  });
});

describe("the team of an arena", () => {
  it("asks for the password of whoever promotes or invites", () => {
    const person = { acao: "promover", pessoa_id: "00000000-0000-4000-8000-0000000000c1" };
    const guest = { acao: "convidar", nome: "Pessoa Exemplo", email: "pessoa@exemplo.example", maior_de_18: true };
    for (const body of [person, guest]) {
      expect(checkBody(newManager, body).campos).toEqual({ senha: "Escreva a sua senha." });
      expect(checkBody(newManager, { ...body, senha: "x" }).campos).toBeUndefined();
    }
  });
});

describe("registering an arena", () => {
  const body = {
    organizacao: { tipo: "nova", nome: "Organização Exemplo", plano: "pro" },
    nome: "Arena Exemplo",
    slug: "arena-exemplo",
    gestor: { nome: "Gestora Exemplo", email: "gestora@arena.example" },
  };

  it("takes the three data of the privacy terms now or later", () => {
    expect(checkBody(newArena, body)).toEqual({ pedido: body });
    const data = { cnpj: "11.222.333/0001-81", endereco: "Rua Exemplo, 100", contato_privacidade: "privacidade@arena.example" };
    expect(checkBody(newArena, { ...body, ...data }).pedido).toMatchObject({ ...data, cnpj: "11222333000181" });
    expect(checkBody(arenaCorrection, {})).toEqual({ pedido: {} });
  });

  it("names a wrong field inside another", () => {
    expect(checkBody(newArena, { ...body, gestor: { nome: "", email: "x" }, organizacao: { tipo: "nova", nome: "O", plano: "basico" } }).campos).toEqual({
      "organizacao.plano": "Escolha o plano.",
      "gestor.nome": "Escreva o nome.",
      "gestor.email": "Confira o e-mail, como nome@arena.com.br.",
    });
  });

  it.each(["11222333000181", "11.222.333/0001-81", "12ABC34501DE35", "12.abc.345/01de-35"])("accepts the CNPJ %s", (cnpj) =>
    expect(checkBody(arenaCorrection, { cnpj }).campos).toBeUndefined(),
  );
  it.each(["11222333000182", "12ABC34501DE36", "00000000000000", "1122233300018", "", "12ABC34501DEAA"])("refuses the CNPJ %j", (cnpj) =>
    expect(checkBody(arenaCorrection, { cnpj }).campos).toEqual({ cnpj: "Confira o CNPJ." }),
  );

  it("refuses every reserved name as the address of an arena", () => {
    expect([...RESERVED_NAMES].filter((name) => slug.safeParse(name).success)).toEqual([]);
    expect(checkBody(newArena, { ...body, slug: "entrar" }).campos).toEqual({ slug: "Este endereço é reservado. Escolha outro." });
  });

  it.each(["Arena", "arena_exemplo", "arena--exemplo", "-arena", "ab", "a".repeat(41), "aréna"])("refuses %s as an address", (name) =>
    expect(slug.safeParse(name).success).toBe(false),
  );
});
