/**
 * Invented data for development: `./wt-run.sh --no-secrets -- pnpm db:seed`. Running it again changes nothing.
 * It also gives the app roles a password, so the app connects as they do in production, never as a superuser.
 */
import postgres from "postgres";
import { hashPassword } from "../../src/server/auth/password.ts";

export const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "db"]);

export function assertLocal(url: string): void {
  const { hostname } = new URL(url);
  if (!LOCAL_HOSTS.has(hostname)) throw new Error("Só roda no banco local: este endereço é de outra máquina.");
}

/** The passwords protect nothing: this database only answers on this machine. They are the same in compose.yaml. */
export async function openRoles(sql: postgres.ISql): Promise<void> {
  await sql.unsafe("alter role nx_app password 'nx_app'; alter role nx_auth password 'nx_auth'");
}

const uuid = (kind: string, number: number) => `00000000-0000-4000-8000-${kind}${String(number).padStart(11, "0")}`;
const ORGANIZATION = uuid("a", 0);
const ARENA = uuid("a", 1);
const OTHER = uuid("a", 2);

const phone = (number: number) => `+551190000000${number}`;

/**
 * One for every example account, long enough for the one of Nexa. It protects nothing: the seed refuses any database that
 * is not of this machine.
 */
export const EXAMPLE_PASSWORD = "so-para-desenvolver-aqui";

/** `email` is null in an account that signs in only by phone. */
const accounts = [
  { id: uuid("b", 1), email: "gestora@arena.example" },
  { id: uuid("b", 2), email: "professor@arena.example" },
  { id: uuid("b", 3), email: null },
  { id: uuid("b", 4), email: null },
  { id: uuid("b", 5), email: "responsavel@arena.example" },
  { id: uuid("b", 6), email: "gestor@quadra.example" },
  { id: uuid("b", 7), email: "pessoa@nexa.example", admin_nexa: true },
];

/** `phone` is also the sign-in phone when there is an account. */
const people = [
  { arena_id: ARENA, id: uuid("c", 1), nome: "Gestora Exemplo", papel: "gestor", conta: 0 },
  { arena_id: ARENA, id: uuid("c", 2), nome: "Professor Exemplo", papel: "professor", conta: 1, phone: phone(2) },
  { arena_id: ARENA, id: uuid("c", 3), nome: "Aluna Exemplo", papel: "aluno", conta: 2, phone: phone(3) },
  { arena_id: ARENA, id: uuid("c", 4), nome: "Sócio Exemplo", papel: "socio", conta: 3, phone: phone(4) },
  { arena_id: ARENA, id: uuid("c", 5), nome: "Responsável Exemplo", papel: "responsavel", conta: 4, phone: phone(5) },
  { arena_id: ARENA, id: uuid("c", 6), nome: "Menor Exemplo", nascimento: "2014-05-20" },
  { arena_id: OTHER, id: uuid("c", 7), nome: "Gestor Modelo", papel: "gestor", conta: 5 },
  // The same account in two arenas, with another role: it chooses where to go in.
  { arena_id: OTHER, id: uuid("c", 8), nome: "Professor Exemplo", papel: "aluno", conta: 1, phone: phone(2) },
];

/** `false` when the examples were already there. */
export async function seed(url: string): Promise<boolean> {
  assertLocal(url);
  const client = postgres(url, { max: 1, onnotice: () => {} });
  try {
    return await client.begin(async (sql) => {
      const arenas = await sql`select id from arenas`;
      const seeded = arenas.some(({ id }) => id === ARENA);
      // A tunnel makes a distant database look local: with data that is not from here, nothing is touched.
      if (arenas.length > 0 && !seeded) throw new Error("Este banco já tem arenas que não são de exemplo. Nada mudou.");
      await openRoles(sql);
      if (seeded) return false;

      await sql`insert into organizacoes ${sql({ id: ORGANIZATION, nome: "Organização Exemplo", plano: "premium", limite_unidades: 3 })}`;
      await sql`insert into arenas ${sql([
        {
          id: ARENA,
          organizacao_id: ORGANIZATION,
          nome: "Arena Exemplo",
          slug: "arena-exemplo",
          cnpj: "11222333000181",
          endereco: "Rua Exemplo, 100, Cidade Exemplo, SP",
          contato_privacidade: "privacidade@arena.example",
        },
        // Without the data of the privacy terms, to see the screens that ask for them.
        { id: OTHER, organizacao_id: ORGANIZATION, nome: "Quadra Modelo", slug: "quadra-modelo", cnpj: null, endereco: null, contato_privacidade: null },
      ])}`;
      await sql`insert into "user" ${sql(
        accounts.map(({ id, email, admin_nexa = false }) => ({
          id,
          email: email ?? `${id}@sem-email.invalid`,
          emailVerified: email !== null,
          admin_nexa,
        })),
      )}`;
      const password = await hashPassword(EXAMPLE_PASSWORD);
      await sql`insert into account ${sql(accounts.map(({ id }) => ({ userId: id, accountId: id, providerId: "credential", password })))}`;

      await sql`insert into pessoas ${sql(
        people.map((person) => ({
          arena_id: person.arena_id,
          id: person.id,
          nome: person.nome,
          email_contato: accounts[person.conta ?? -1]?.email ?? null,
          telefone_contato: person.phone ?? null,
          maior_de_idade: person.nascimento === undefined,
          nascimento: person.nascimento ?? null,
        })),
      )}`;
      const linked = people.flatMap(({ arena_id, id: pessoa_id, papel, conta, phone: telefone }) =>
        papel ? [{ arena_id, pessoa_id, papel, conta_id: accounts[conta]?.id ?? "", telefone }] : [],
      );
      await sql`insert into vinculos ${sql(linked, "arena_id", "pessoa_id", "conta_id", "papel")}`;
      await sql`insert into logins_telefone ${sql(
        linked.filter(({ telefone }) => telefone),
        "arena_id", "pessoa_id", "conta_id", "telefone",
      )}`;
      await sql`insert into responsaveis ${sql({ arena_id: ARENA, menor_id: uuid("c", 6), responsavel_id: uuid("c", 5), parentesco: "mae" })}`;
      return true;
    });
  } finally {
    await client.end();
  }
}

if (import.meta.main) {
  const created = await seed(process.env.DATABASE_URL_OWNER ?? "");
  console.log(created ? "Dados de exemplo criados." : "Os dados de exemplo já estavam no banco.");
}
