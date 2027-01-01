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

O app abre em `http://localhost:<APP_PORT>`, o painel da Nexa em `http://nexa.localhost:<APP_PORT>`, e os e-mails enviados aparecem em `http://localhost:<MAIL_PORT>`. Cada worktree tem portas, contêineres e banco próprios. Para desligar: `./wt-run.sh --no-secrets -- docker compose down`.

As contas de exemplo, como `gestora@arena.example`, e as senhas delas estão em `db/seed/index.ts`. Banco criado antes de elas terem senha precisa ser refeito: `docker compose down -v`, pelo `wt-run.sh`, apaga o banco deste worktree.

No desenvolvimento, o React avisa no console que `eval()` não é permitido. É esperado: a política de conteúdo vale também ali, e em produção o React não usa `eval`.

## Comandos

| Comando | O que faz |
|---|---|
| `pnpm lint` · `pnpm typecheck` · `pnpm test` | Lint, tipos, testes de unidade, com as travas do repositório, e de tela (`tests/ui`, com DOM simulado) |
| `./wt-run.sh --no-secrets -- pnpm test:db` | Testes de banco e de rota, num banco criado só para eles; o `compose` precisa estar no ar |
| `pnpm site:build && pnpm test:build` | Build de verdade e teste dele: telas, API, fila e rotina no mesmo Worker, e a landing |
| `pnpm site:preview` | Abre a landing já montada, como ela vai ao ar, em `http://localhost:8787`. O e-mail não sai: vira arquivo local |
| `CLOUDFLARE_ENV=homologacao pnpm build && pnpm app:deploy homologacao` | Ensaia a publicação do app, sem gravar nem publicar |
| `pnpm db:new <nome>` | Cria uma migration |
| `./wt-run.sh --no-secrets -- pnpm db:migrate` · `pnpm db:rollback` | Aplica as migrations · desfaz a última |
| `./wt-run.sh --no-secrets -- pnpm db:seed` | Dados de exemplo e senha local dos papéis do banco. O `compose` já roda ao subir; recusa banco de outra máquina |
| `pnpm db:role-passwords` · `pnpm db:nexa-account` | Para quem administra um banco de verdade: primeira senha dos papéis · conta da Nexa |
| `pnpm app:setup homologacao` | Para quem administra as contas: cria o que falta da homologação no Neon, na Cloudflare e no GitHub |

## Onde fica cada coisa

| Caminho | Conteúdo |
|---|---|
| `src/worker.ts` | Entrada: manda `/api/*` para o Hono e o resto para as telas; recebe a fila e a rotina |
| `src/site.ts`, `wrangler.site.jsonc` | Entrada provisória da landing: páginas em arquivo e só a rota do pedido de demonstração |
| `scripts/site-*.ts` | Montar e publicar a landing |
| `scripts/deploy.ts`, `.github/workflows/deploy.yml` | Publicar o app: migrations, conferência do banco, código, saúde e volta |
| `db/catalog.ts` | Conferência do banco: o que nenhum papel do app pode ter. O CI e a publicação usam a mesma |
| `src/server/email` | `sendEmail`: texto para o destinatário fixo da landing. `sendEmailTo`: texto do app para uma pessoa; no `compose`, a mensagem cai no Mailpit |
| `src/server/api/<modulo>.ts` | Rotas. Todos os módulos já estão registrados: preencha o seu arquivo |
| `src/server/queues`, `src/server/jobs` | Tarefas da fila e passos da rotina diária |
| `src/server/auth` | Peças da entrada: senha, sessão, códigos e limite de tentativas. O Better Auth só grava, dentro da nossa transação, e nunca responde a um pedido |
| `src/server/services/acesso` | O que cada rota de acesso faz, com os textos dos e-mails |
| `src/server/services/nexa` | O que o painel da Nexa faz: arenas, convite do primeiro gestor e e-mail perdido |
| `src/server/db` | Conexão por pedido (`withDb`) e transação com o contexto da arena (`withContext`) |
| `src/lib/api.ts` | `readApi`: como uma tela lê a API, dentro do processo |
| `src/lib/access.ts` | Quem está entrando. Toda página de painel começa com `enter(arena, papéis, página)`: sem sessão, leva a Entrar com o caminho de volta; sem o papel, 403. As de `/nexa` começam com `enterNexa(página)`, que também dá 404 no endereço do app |
| `src/lib/send-access.ts` | `sendAccess`: toda escrita das telas de acesso, por `fetch`. Não defina `mode`: no convite, o Firefox mandaria `Origin: null`, e a API recusa |
| `src/components/entry`, `src/components/shell` | Telas de entrada, convite e erro · casca dos painéis |
| `src/components/nexa`, `src/app/nexa` | Telas do painel da Nexa. `panel(...)` põe a casca em volta de cada página. O `uqr`, que desenha o QR do segundo fator, só entra em `/nexa/entrar` |
| `src/app/app-theme.css` | Tema escuro do app, pelo aparelho. Vale onde houver `data-theme="auto"`; a landing não tem e fica clara |
| `tests/simulator` | API inventada para abrir as telas no navegador sem banco. Fica fora do build |
| `src/app` | Telas. O item de menu de cada uma fica na pasta dela, em `menu.ts` |
| `src/app/(sales)`, `src/components/sales` | Landing e `/privacidade`, iguais à prévia em `docs/previews`. A imagem de compartilhamento sai de `docs/previews/compartilhar.html` |
| `src/app/termos`, `src/app/privacidade/sistema`, `src/components/legal` | Termos de Uso e Política de Privacidade de quem usa o app; `/privacidade` é só da landing. O texto é o aprovado, palavra por palavra: mudou, muda a versão. A da política é `VERSION`, na página; a dos Termos fica em `src/lib/terms.ts`. Ao publicar, troque a versão e `EFFECTIVE_DATE`, escritos inteiros, e tire o `PRIVATE`, que deixa a página fora dos buscadores |
| `src/lib/support.ts` | O contato que as telas, os e-mails e os textos legais mostram |
| `src/lib/terms.ts` | A versão dos Termos de Uso, que a página mostra e cada aceite grava |
| `src/components/ui` | Componentes base. A cor do foco depende do fundo: a faixa leva `on-night` (Petróleo ou Mar escuro), `on-accent` (Bola) ou `on-late` (atraso), e o cartão claro dentro dela leva `on-light` |
| `src/contracts` | Contratos entre telas e API: `accessRoutes` tem pedido, resposta e erros de cada rota, e `acesso-exemplos.ts`, respostas inventadas para montar telas |
| `db/migrations` | SQL do dbmate. É a fonte: `src/server/db/schema.ts` só espelha as colunas, e um teste compara os dois |
| `db/seed` | Dados de exemplo |
| `public/fonts` | Fontes, guardadas por 30 dias no navegador: trocar o conteúdo de uma pede nome de arquivo novo |
| `design-system`, `DESIGN.md` | Direção visual e tokens |

## Ver as telas sem banco

O simulador responde pelo contrato, com dados inventados, e o que você digita escolhe a resposta. A lista está no começo de `tests/simulator/api.ts`: por exemplo, `dois@exemplo.example` tem dois acessos, a senha `errada` é recusada, `/arena-exemplo/convite/telefone` abre um convite e `nexanova@exemplo.example`, em `/nexa/entrar`, liga o segundo fator.

```sh
./wt-run.sh --no-secrets -- pnpm exec vite dev --config tests/simulator/vite.config.ts
```

Para ver com a política de conteúdo de produção, use `vite build` e `vite preview` com o mesmo `--config`, e rode `pnpm build` depois. As capturas ficam em `docs/capturas`.

## Banco

O app nunca se conecta como dono. São três papéis, e nenhum ignora a RLS:

| Papel | Alcança |
|---|---|
| `nx_app` | Tabelas de arena, só da arena que `withContext` informou. Nenhuma tabela de conta |
| `nx_auth` | Tabelas de conta e login. Nenhuma tabela de arena: convite, vínculos e telefone, só por função |
| `nx_nexa` | Só as funções do painel da Nexa. O `nx_auth` o assume com `set local role nx_nexa` |

- As funções que atravessam arenas são uma lista fechada, com quem executa cada uma, em `db/catalog.ts`.
- Toda função fixa `search_path = pg_catalog, pg_temp`, e nenhum papel do app cria objeto no banco, nem temporário. Com caminho vazio, um tipo temporário chamado `text` faria código de quem chama rodar como dono.
- O `nx_app` só cria vínculo para quem já tem um ativo naquela arena, com a mesma conta. Gente nova entra por `aceitar_convite`.
- Para tirar todos os acessos de alguém, trave os vínculos (`select … for update`) e altere em outro comando. Um `update` sozinho espera a promoção que outro gestor fez ao mesmo tempo, mas não enxerga o papel novo.
- O banco preenche `convites.expira_em` com 7 dias e recusa mais que isso. Não calcule o prazo no Worker: o relógio dele não é o do banco.
- Conta da Nexa só é marcada pelo dono do banco, com `pnpm db:nexa-account`. Ele pergunta o e-mail sem mostrar o que você digita. A pessoa cria a senha em Recuperar senha, no endereço da Nexa.
- `registros_nexa` guarda qual conta da Nexa fez cada ação. Só o dono do banco lê; a auditoria da arena diz apenas que foi a Nexa. As funções do painel que gravam recusam um contexto sem o `contaId` de uma conta da Nexa.
- `arenas.primeiro_gestor_em` é preenchida pelo banco, uma vez só, com o primeiro vínculo de gestor. É ela que fecha o convite do primeiro gestor pela Nexa, mesmo que o vínculo seja apagado.
- Ordem das travas, para dois pedidos não esperarem um pelo outro: vínculos dos gestores, conta, arena, convite, pessoa.
- `registros_acesso` guarda 6 meses. A rotina diária apaga o que passou disso, por função: o `nx_auth` não apaga direto.
- Regra de conta recusada pelo banco chega como erro `23514`, com o nome da regra em `constraint_name` (por exemplo, `vinculos_gestor_confirmado`).
- Teste de isolamento se conecta como `nx_app` ou `nx_auth` (`asApp` e `asAuth`, em `tests/db/connection.ts`): o dono é superusuário, e nele a RLS não vale.
- A migration cria os papéis sem senha. Fora do desenvolvimento, quem administra o banco define, com `pnpm db:role-passwords`.
- `/api/saude` responde 200 só se as duas conexões usam o papel certo e o banco tem todas as migrations que o código conhece, sem depender da ordem em que os PRs entraram. Banco à frente do código é aceito, porque é como ele fica depois de uma volta. `/api/vivo` não toca no banco.

## Publicar o app

O `wrangler.jsonc` declara dois ambientes e marca com `PENDENTE` o id do que ainda não existe. A publicação recusa enquanto houver um.

| | Homologação | Produção |
|---|---|---|
| Endereços | `nxbaseline-hml.wdias.tech`, `nxbaseline-nexa-hml.wdias.tech` | `nxbaseline.wdias.tech` (hoje da landing), `nxbaseline-nexa.wdias.tech` |
| Dados | só inventados | reais |
| E-mail | só para a lista do segredo `EMAIL_PERMITIDOS`, comparada pelo endereço inteiro. Sem a lista, nada sai e a saúde falha | para qualquer pessoa. A publicação recusa a lista |
| Buscadores | `X-Robots-Tag: noindex, nofollow` em toda resposta | livres |
| Aprovação | não pede | exige revisor no GitHub, sem atalho para administrador |

`pnpm app:setup homologacao` cria o que falta: projeto no Neon, migrations, Hyperdrives, filas, segredos do Worker e o ambiente do GitHub. Precisa de login feito no `wrangler`, no `gh` e no Neon, pergunta o que só uma pessoa sabe e não mostra nem guarda segredo. Rodar de novo não refaz o que existe. `pnpm app:setup homologacao emails` troca a lista de quem recebe e-mail. No fim, os dois ids que ele escreve no `wrangler.jsonc` entram na `main` por PR.

Em *Actions* → *deploy* → *Run workflow*, na `main`, escolha o ambiente. **Ensaio** vem marcado: faz tudo que não grava nem publica e diz o que faria. Só um roda por vez, e só com o `ci` daquele commit verde.

A ordem é banco antes do código, e para no primeiro erro:

1. Recusa Hyperdrive pendente, `APP_URL` ou `NEXA_URL` que não seja `https://` com um endereço de `routes`, migration destrutiva sem aprovação e segredo que falta no Worker. Em produção, recusa também um build com `[contato a confirmar]`, com `[data da publicação]`, com os Termos de Uso em rascunho ou com uma versão que termine em `-rascunho`; em homologação, só avisa.
2. Aplica as migrations. Se uma falha, o Worker não é tocado.
3. Confere o banco (`db/catalog.ts`): papel do app com `TEMP`, `CREATE`, `BYPASSRLS` ou tabela sua, função sem caminho fixo ou aberta a mais, tabela de arena sem RLS forçada, `nx_nexa` com login, dono sem `BYPASSRLS`.
4. Publica e espera `/api/saude` responder 200 três vezes seguidas em cada endereço. A versão anterior ainda responde por até um minuto, então a pergunta leva o id da nova no cabeçalho `X-Versao`: outra versão responde 503, sem dizer qual é.
5. Sem isso, volta para a versão que estava no ar e termina com erro. O banco não volta.

Cada ambiente do GitHub, liberado só para a `main`, guarda três segredos: `DATABASE_URL_OWNER` (com `sslmode=verify-full`), `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`. O `app:setup` já faz isso na homologação. Os segredos do app ficam no Worker: `pnpm exec wrangler secret put <nome> --name <worker>` pergunta o valor sem mostrar.

**O endereço da landing.** `nxbaseline.wdias.tech` ainda é do Worker `nxbaseline`, e o link de todo convite aponta para lá (`APP_URL`). Por isso a publicação em produção é recusada até um PR pôr esse endereço em `routes` de `producao` e apagar `wrangler.site.jsonc` e `src/site.ts`. O app assume o endereço, com a landing e o formulário dentro dele, **antes** de a Nexa cadastrar a primeira arena. Antes dessa troca, o app precisa receber sozinho o pedido de demonstração, que hoje depende do destinatário e dos limites da landing. Uma trava do CI impede o mesmo endereço nos dois arquivos: fora de um terminal, o wrangler tira o domínio do outro Worker sem perguntar, e a volta não o devolve.

## Entrada e sessão

- **App e painel da Nexa são o mesmo Worker em dois endereços**, `APP_URL` e `NEXA_URL`, comparados por igualdade (`src/server/address.ts`). Outro endereço, ou variável faltando, recebe 404; só `/api/vivo` e `/api/saude` respondem em qualquer um. `/nexa/…` só existe no painel. Entrar, sair, senha, segundo fator e `/eu` existem nos dois. Todo o resto só existe no app, então rota nova já nasce do lado certo.
- **As páginas abrem nos dois endereços; quem separa é a API.** Por isso toda página de `/nexa` a consulta antes de montar, e o título dela sai de `nexaTitle`: no app, é a mesma 404 de qualquer endereço que não existe.
- Segredo do segundo fator, QR e códigos de reserva só existem na memória da tela `/nexa/entrar`: nunca em endereço, título, log, armazenamento do navegador ou HTML do servidor.
- No painel só vale conta da Nexa, com segundo fator, e no app só conta que não é. Isso é conferido ao entrar, ao recuperar a senha e a cada pedido com sessão. No endereço errado, a resposta é a de senha errada.
- Link de mensagem usa `inviteLink`, que parte de `APP_URL`, nunca do endereço do pedido.
- O painel só alcança as arenas pelas funções do `nx_nexa`, dentro de `asNexa` (`src/server/services/nexa`).
- Trocar o e-mail perdido de alguém pede na hora o código do aplicativo de quem está no painel (`confirmSecondFactor`), com a mesma contagem de erros da entrada. O código segue gasto mesmo se a troca for recusada.
- `requireRole(...)` lê do banco, a cada pedido, a sessão, a conta e os vínculos ativos. A arena é sempre a do caminho, e chega à rota em `c.var.acesso`; quem pediu, em `c.var.sessao`.
- A sessão dura 30 dias (12 horas na conta da Nexa) e não se renova com o uso. As rotas de gestor pedem uma entrada nos últimos 7 dias.
- Recusa que a pessoa entende é `throw new Refusal(refusals.…)`. Dentro de uma transação, ela também desfaz o que foi gravado.
- Senha ou código só se confere dentro de `guarded(...)`: 5 erros pelo que foi digitado e 20 por endereço (no IPv6, por rede `/64`), em 15 minutos, contados igual quando a conta não existe.
- E-mail e mensagem de fila saem depois do commit, e uma falha neles não muda a resposta. Código, link e endereço nunca vão para a fila.
- Mudar quem é gestor começa por `holdManagers`, que trava os vínculos num comando e os lê em outro (`src/server/services/acesso/equipe.ts`).
- Retirar um gestor anula as provisórias que ele gerou nos últimos 7 dias, se foram a última de cada pessoa, e a resposta diz quem precisa de quê (`sem_acesso`). Conta sem e-mail confirmado perde a senha e as sessões, e pede outra provisória. Conta que confirmou e-mail depois perde só os vínculos daquela arena, e volta por convite. Se essa conta era de outro gestor, vale para ele o mesmo que para quem sai: caem também os convites e as provisórias que ele gerou. Quem pede a retirada nunca é atingido.
- `CHAVE_HASH_V1` protege os códigos e as tentativas; `BETTER_AUTH_SECRET` assina o cookie e cifra o segundo fator. Trocar a segunda derruba todas as sessões e inutiliza o segundo fator já ligado, que só o dono do banco apaga.

## Publicar a landing

A landing vai ao ar antes do produto, em um Worker próprio, sem banco, fila, rotina nem login. As páginas são arquivos gerados no build, servidos sem rodar código. Só quem administra a conta da Cloudflare publica, da própria máquina.

**1. Uma vez só, no painel da Cloudflare**

- **Redirecionar para https.** Arquivo não passa pelo código, então quem redireciona é uma regra. No domínio `wdias.tech`, em *Rules* → *Overview*: *Create rule* → *Redirect Rule*, com estes valores, e *Deploy*.

  | Campo | Valor |
  |---|---|
  | Rule name | `nxbaseline https` |
  | When incoming requests match | *Wildcard pattern* |
  | Request URL | `http://nxbaseline.wdias.tech/*` |
  | Target URL | `https://nxbaseline.wdias.tech/${1}` |
  | Status code | *308* |
  | Preserve query string | marcado |

  Não use *Always Use HTTPS*: ele muda o domínio inteiro, com os outros projetos.
- **Sem script da Cloudflare.** O *Web Analytics* do domínio (RUM) põe um script de outro endereço nas páginas. A política de conteúdo o bloqueia, e a conferência do site acusa. Em *Rules* → *Overview*: *Create rule* → *Configuration Rule*, com estes valores, e *Deploy*.

  | Campo | Valor |
  |---|---|
  | Rule name | `nxbaseline sem RUM` |
  | When incoming requests match | *Custom filter expression* |
  | Field, Operator, Value | *Hostname*, *equals*, `nxbaseline.wdias.tech` |
  | Disable Real User Monitoring (RUM) | *Add*, e deixe ligado |

  Não desligue o *Web Analytics* do domínio: os outros projetos usam.
- **E-mail.** Em *Compute* → *Email Service* → *Email Sending*, ative `nxbaseline.wdias.tech` (*Onboard Domain*) e, em *Settings* dele, desligue *Enable email preview*, que guardaria o conteúdo dos pedidos. Em *Email Routing* → *Destination Addresses*, cadastre e confirme o endereço que vai receber os pedidos.

**2. Data da política**

Confira se `EFFECTIVE_DATE`, em `src/app/(sales)/privacidade/page.tsx`, é a data do dia. Se não for, troque e mescle na `main`. Com o texto `[data da publicação]` no lugar da data, a publicação é recusada; o ensaio só avisa.

**3. Ensaiar e publicar**

```sh
pnpm exec wrangler login     # uma vez: abre o navegador para entrar na conta da Cloudflare
pnpm site:deploy --dry-run   # faz tudo, menos publicar; serve em qualquer branch
pnpm site:deploy             # só da main atualizada e limpa
```

O comando confere o redirecionamento, pergunta o e-mail de destino sem mostrar o que você digita (ou lê `DEMO_EMAIL_TO`, para quem usa um gerenciador de segredos), roda lint, tipos e testes, monta as páginas, testa o que montou, publica e confere o site no ar. O destinatário só existe na configuração do Worker: nunca em arquivo versionado, log ou linha de comando. Enquanto faltar uma página, o ensaio aceita a lista das que existem: `pnpm site:deploy --dry-run /`.

O wrangler não pede confirmação: se alguém tiver mudado este Worker pelo painel, ou criado outro destino para `nxbaseline.wdias.tech`, a publicação substitui.

**4. Voltar atrás**

`pnpm site:rollback` volta para a versão anterior. Rode uma vez só: a segunda desfaz a primeira. Depois da primeira publicação não há versão anterior; para tirar do ar, remova o domínio em *Workers & Pages* → `nxbaseline` → *Settings* → *Domains & Routes*.

## Contribuir

1. Um assunto por PR, a partir da `main`. Commits pequenos, em inglês, no padrão [Conventional Commits](https://www.conventionalcommits.org/pt-br/).
2. Código em inglês; tabelas, rotas e textos de tela em português.
3. O PR só entra com os jobs `app` e `db` verdes.
4. Dependência em versão exata e publicada há pelo menos 7 dias. GitHub Action presa pelo SHA completo.

Testes por camada (a máquina de dev tem 16 GB):

- edição: `pnpm exec vitest run --project unit --project ui --changed origin/main` e o arquivo de banco da própria mudança;
- antes do PR: `pnpm lint`, `pnpm typecheck`, `pnpm test` e os testes de banco da mudança;
- completa (banco e build): o CI do PR. Na máquina de dev, só pela fila: `./wt-run.sh --no-secrets --heavy -- pnpm site:build` e `pesado --medio -- ./wt-run.sh --no-secrets -- pnpm test:db`.

No PR, dizer o que rodou e o que ficou para o CI.

O CI recusa:

- rota de API sem `requireRole(...)` como primeiro passo;
- página de painel que não confere quem está entrando na primeira linha;
- página, arquivo público ou rota de API cujo primeiro nome falte em `src/contracts/reserved-names.ts`, porque poderia colidir com o endereço de uma arena;
- tela que importe `src/server` ou recursos da Cloudflare;
- arquivo público fora da lista `run_worker_first` do `wrangler.jsonc`, porque sairia sem os cabeçalhos de segurança;
- migration que apague, renomeie ou troque tipo sem a linha `-- destrutiva: aprovada`;
- tabela de arena sem RLS forçada, tabela global ou função do banco fora da lista e permissão a mais para um papel do app (`db/catalog.ts`);
- dois Workers com o mesmo nome, endereço, fila ou contagem de limite.

## Segurança

**Este repositório é público.** Não entram aqui, nem em issue, PR ou log: senha, token, chave, string de conexão, dado de cliente ou de pessoa real. Exemplos usam nomes inventados, como "Arena Exemplo". Segredos vêm do gerenciador de segredos na hora de rodar; o `.env.example` tem só os nomes.

- **Escrita só da própria origem.** Todo `POST`, `PUT`, `PATCH` e `DELETE` na API exige `Origin` igual ao endereço do pedido, que é o do app ou o do painel da Nexa; só os webhooks ficam de fora, porque não usam cookie e têm token próprio. As telas só aceitam leitura.
- **Política de conteúdo fechada.** Script só do próprio endereço, com um nonce novo por pedido ou, na landing, o hash de cada script embutido. Sem script de terceiro, `eval`, `<script>` escrito à mão ou atributo `style` no HTML do servidor.
- **Log por lista de campos permitidos** (`src/server/log.ts`): nunca corpo de pedido, nome, contato ou documento.

Achou uma falha? Não publique os detalhes em issue: [avise em privado pelo GitHub](https://github.com/77mdias/nxbaseline/security/advisories/new).
