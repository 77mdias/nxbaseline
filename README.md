# NxBaseline

Sistema de gestão para arenas de areia (beach tennis, vôlei e futevôlei): turmas, matrículas, cobranças, caixa, treinos e torneios. Em construção.

Um único Worker da Cloudflare atende telas, API, fila e rotina diária, com um banco Postgres. As telas usam Next.js 16 pelo [vinext](https://github.com/cloudflare/vinext); a API usa Hono e fica fora do Next.

## Rodar

Precisa de Docker, Node 24 e pnpm (`corepack enable`). Não precisa de nenhum segredo.

```sh
pnpm install
./wt-run.sh --no-secrets -- docker compose up --build --watch
./wt-run.sh --print   # mostra as portas deste worktree
```

O app abre em `http://localhost:<APP_PORT>` e os e-mails enviados aparecem em `http://localhost:<MAIL_PORT>`. Cada worktree tem portas, contêineres e banco próprios. Para desligar: `./wt-run.sh --no-secrets -- docker compose down`.

No desenvolvimento, o React avisa no console que `eval()` não é permitido. É esperado: a política de conteúdo vale também ali, e em produção o React não usa `eval`.

## Comandos

| Comando | O que faz |
|---|---|
| `pnpm lint` · `pnpm typecheck` · `pnpm test` | Lint, tipos e testes de unidade, com as travas do repositório |
| `./wt-run.sh --no-secrets -- pnpm test:db` | Testes de banco e de rota; o `compose` precisa estar no ar |
| `pnpm build && pnpm test:build` | Build de verdade e teste dele: telas, API, fila e rotina no mesmo Worker |
| `pnpm db:new <nome>` | Cria uma migration |
| `./wt-run.sh --no-secrets -- pnpm db:migrate` | Aplica as migrations |

## Onde fica cada coisa

| Caminho | Conteúdo |
|---|---|
| `src/worker.ts` | Entrada: manda `/api/*` para o Hono e o resto para as telas; recebe a fila e a rotina |
| `src/server/api/<modulo>.ts` | Rotas. Todos os módulos já estão registrados: preencha o seu arquivo |
| `src/server/queues`, `src/server/jobs` | Tarefas da fila e passos da rotina diária |
| `src/server/db` | Conexão por pedido (`withDb`) e transação com o contexto da arena (`withContext`) |
| `src/lib/api.ts` | `readApi`: como uma tela lê a API, dentro do processo |
| `src/app` | Telas. O item de menu de cada uma fica na pasta dela, em `menu.ts` |
| `src/components/ui` | Componentes base. A cor do foco depende do fundo: a faixa leva `on-night` (Petróleo ou Mar escuro), `on-accent` (Bola) ou `on-late` (atraso), e o cartão claro dentro dela leva `on-light` |
| `src/contracts` | Contratos entre telas e API |
| `db/migrations` | SQL do dbmate |
| `design-system`, `DESIGN.md` | Direção visual e tokens |

## Contribuir

1. Um assunto por PR, a partir da `main`. Commits pequenos, em inglês, no padrão [Conventional Commits](https://www.conventionalcommits.org/pt-br/).
2. Código em inglês; tabelas, rotas e textos de tela em português.
3. O PR só entra com os jobs `app` e `db` verdes.
4. Dependência em versão exata e publicada há pelo menos 7 dias. GitHub Action presa pelo SHA completo.

O CI recusa:

- rota de API sem `requireRole(...)` como primeiro passo;
- página, arquivo público ou rota de API cujo primeiro nome falte em `src/contracts/reserved-names.ts`, porque poderia colidir com o endereço de uma arena;
- tela que importe `src/server` ou recursos da Cloudflare;
- migration que apague, renomeie ou troque tipo sem a linha `-- destrutiva: aprovada`;
- tabela de arena sem RLS forçada, tabela global fora da lista e permissão a mais para o papel do app (`tests/db/catalog.ts`).

## Segurança

**Este repositório é público.** Não entram aqui, nem em issue, PR ou log: senha, token, chave, string de conexão, dado de cliente ou de pessoa real. Exemplos usam nomes inventados, como "Arena Exemplo". Segredos vêm do gerenciador de segredos na hora de rodar; o `.env.example` tem só os nomes.

- **Escrita só da própria origem.** Todo `POST`, `PUT`, `PATCH` e `DELETE` na API exige `Origin` igual ao endereço do app; só os webhooks ficam de fora, porque não usam cookie e têm token próprio. As telas só aceitam leitura.
- **Política de conteúdo fechada.** Script só do próprio endereço, com um nonce novo por pedido. Sem script de terceiro, `eval`, `<script>` escrito à mão ou atributo `style` no HTML do servidor.
- **Log por lista de campos permitidos** (`src/server/log.ts`): nunca corpo de pedido, nome, contato ou documento.

Achou uma falha? Não publique os detalhes em issue: peça um contato privado a [77mdias](https://github.com/77mdias).
