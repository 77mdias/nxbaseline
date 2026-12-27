# NxBaseline: DESIGN.md

> **Situação:** direção aprovada em 2026-12-27. Nome: NxBaseline ("baseline" é a linha de fundo da quadra e a linha em que as letras se apoiam).
> Base: briefing v1.0 e a adaptação de dois estudos completos, FC88 e Kizupi. Levamos a técnica. Marca, textos, fontes, desenhos e código são nossos.
> Valores em `design-system/tokens.json`. Para ver as peças, abra `design-system/preview.html`.

## 0. Ficha

| Item | Decisão proposta |
|---|---|
| Ideia central | **A página é uma quadra.** Lateral na cor da bola, números de placar, faixas separadas por uma rede |
| Fontes | Archivo (título e número, largura variável de 62% a 100%) e Figtree (texto), as do briefing |
| Cores | Petróleo `#0F2A2E`, Mar `#0C7486`, Bola `#E8B422`, Areia clara `#EEF4F3`, mais os tons da seção 2 |
| Botão | Base sólida de 3 px; afunda 2 px |
| Temas | App claro e escuro; landing em faixas |
| Motion | Landing: placar, prancheta e uma cena por rolagem. App: até 240 ms |
| Limites | 360 px de largura mínima, toque de 44 px, contraste AA (RNF-09) |

## 1. O que veio de cada estudo

| Peça | FC88 | Kizupi | Como fica no nosso |
|---|---|---|---|
| Estrutura | Coluna verde fixa | Faixas inteiras de cor | Lateral Bola fixa na landing; à direita, faixas de borda a borda |
| Número | Contagem gigante | — | Placar: dinheiro, vagas, jogos, dias para o torneio |
| Título | Maiúsculas condensadas | Duas frases, a segunda colorida | Condensado em minúsculas, com a virada colorida |
| Comentário | Rabisco de torcedor | — | **Prancheta do professor:** seta, risco e círculo |
| Prova | — | Aula que funciona na página | "Um Pix, três telas": aluno paga, gestor recebe, comissão libera |
| Botão | Contorno irregular | Base sólida que afunda | Base sólida |
| Emenda | Linha com tesoura | Padrão de pixels | **Rede da quadra** |
| Objeção | Frase riscada, resposta seca | FAQ na voz do cliente | As duas: riscada no começo, FAQ no fim |
| Escolha | — | Botões de resposta de 56 px | "Vou" e "Não vou" do aluno |
| Faixa inclinada | Compartilhar | — | Uma só, para torneio com inscrição aberta |
| Preço | — | Junto do botão | Mensalidade e cancelamento sob o botão |

**Ficou de fora de propósito:** loader com contador, tremor contínuo, letra à mão, tesoura, pixel art, mascote, verde das duas marcas, foco invisível.

**Por que minúsculas:** com entrelinha de 0,94, acento e cedilha maiúsculos encostam na linha vizinha. Apareceu ao testar a escala do FC88 com texto em português.

## 2. Cor

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| bg | `#EEF4F3` | `#0F2A2E` | Fundo |
| bg-warm (novo) | `#F4EAD5` | `#17393E` | Faixa alternada da landing: a areia |
| surface | `#FFFFFF` | `#17393E` | Cartão |
| text | `#0F2A2E` | `#EEF4F3` | Título e texto forte |
| text-soft (novo) | `#3F5A5E` | `#A9C2C2` | Texto corrido |
| text-muted (novo) | `#58706F` | `#A9C2C2` | Rótulo |
| border (novo) | `#CFDCDA` | `#2C5157` | Linha |
| brand | `#0C7486` | `#7FD0DC` | Link, seleção, gráfico, foco |
| brand-deep (novo) | `#0A4F5C` | `#0A4F5C` | Faixa, jogo, base do botão Mar |
| accent | `#E8B422` | `#E8B422` | Ação principal, placar |
| accent-deep (novo) | `#A87C06` | `#A87C06` | Base do botão Bola |
| paid (novo) | `#1B7A4B` | `#6FD8A0` | Pago, presente, liberado |
| late (novo) | `#B23A1E` | `#FF9A7A` | Atrasado, bloqueado, erro |

**Contraste calculado**

| Par | Razão | Par | Razão |
|---|---|---|---|
| Petróleo / Areia | 13,57 | Bola / Petróleo | 7,90 |
| Petróleo / Bola | 7,90 | Bola / faixa Mar escura | 4,80 |
| Texto corrido / Areia | 6,66 | Texto claro / Petróleo | 8,04 |
| Mar / Areia | 4,89 | Branco / Mar | 5,44 |
| Mar / Areia quente | 4,56 | Pago / fundo pago | 4,52 |
| Rótulo / Areia | 4,76 | Atrasado / fundo atrasado | 4,90 |

**Regras**

1. Bola nunca é texto no claro (1,72:1) e nunca é status. "A vencer" é neutro, com relógio.
2. Status sempre com ícone e palavra.
3. Rótulo `text-muted` não entra sobre a Areia quente (4,44:1).
4. Uma ação Bola por tela. As demais são Mar ou contorno.
5. Texto sobre Bola é sempre Petróleo.

## 3. Tipografia

Um arquivo de Archivo com largura variável faz três vozes. Equivale às três fontes do FC88 com um só download.

| Papel | Tamanho | Largura / peso | Entrelinha |
|---|---|---|---|
| Placar da landing | `clamp(88px, 13vw, 240px)` | 62% / 800 | 0,84 |
| Título do topo | `clamp(46px, 7vw, 128px)` | 68% / 800 | 0,94 |
| Título de seção | `clamp(36px, 4.6vw, 84px)` | 75% / 800 | 0,98 |
| Número do app | `clamp(32px, 3vw, 44px)` | 75% / 800 | 1 |
| Título de cartão | 20 px | 90% / 700 | 1,2 |
| Abertura | `clamp(18px, 1.5vw, 24px)` | Figtree 400 | 1,5 |
| Texto | 17 px (app: 16 px) | Figtree 400 | 1,55 |
| Botão | 17 px | Figtree 700 | 1 |
| Rótulo | 14 px | Figtree 700 | 1,4 |

- Dinheiro e placar com `font-variant-numeric: tabular-nums`.
- `text-wrap: balance` nos títulos.
- Fontes servidas pelo próprio site, com `font-display: swap`.
- Campo de formulário com 16 px ou mais, para o iPhone não dar zoom.

## 4. Layout

### Landing

- **Lateral fixa** à esquerda: `clamp(220px, 21vw, 420px)`, fundo Bola, texto Petróleo. Leva logo, 4 links em Archivo condensada, botão "Ver minha arena" e preço inicial.
- **Conteúdo sem largura máxima**, com borda de `clamp(16px, 4vw, 80px)`. Só o texto corrido tem limite, de 60 caracteres.
- **Assimetria:** colunas de 7/5 e 4/8 alternadas. Nenhuma seção centralizada, exceto a final.
- **Densidade:** cada faixa tem título, texto e uma prova. Grade de cartões 2×2 no máximo uma vez.
- **Abaixo de 1024 px:** a lateral vira barra de 56 px no alto, com logo, botão e menu.

### App

| Perfil | Celular | Computador |
|---|---|---|
| Gestor | 4 abas embaixo e "Mais" | Lateral Petróleo de 248 px, em grupos: Hoje, Pessoas, Quadra, Dinheiro, Torneios |
| Professor | 5 abas: turmas, confirmações, treinos, avaliar, ganhos | Mesmas abas na lateral |
| Aluno | 5 abas: aulas, torneios, avisos, plano, evolução | Coluna de até 720 px |
| Sócio | 3 abas: carteirinha, torneios, planos | Coluna de até 720 px |

- Tela inteira no celular, sem janela por cima. No computador, painel lateral.
- Login, cadastro, senha e erro usam a mesma lateral Bola e o mesmo título condensado da landing.

## 5. Forma

- **Raios:** 10 px botão, 14 px cartão, 20 px painel, pílula só em status.
- **Sombra sólida:** `0 3px 0` no botão, `0 2px 0` no cartão. `6px 6px 0` só no plano recomendado e no jogo ao vivo: em Petróleo sobre fundo claro (`shadow.pop`), em Bola sobre Petróleo ou Mar escuro (`shadow.pop-night`).
- **Foco:** contorno de 3 px, na cor que aparece em cada fundo. Mar no claro, Bola sobre Petróleo e Mar escuro, Petróleo sobre Bola, branco sobre `late` (grupo `focus`).
- **Rede:** emenda entre faixas, 32 px de altura, na cor da faixa de cima. Entre duas faixas claras, em Petróleo, senão ela some. Desenho nosso: fita sólida em cima e malha embaixo.

```css
.rede { height: 32px; background: currentColor;
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='32'%3E%3Cpath d='M0 0h16v7H0z'/%3E%3Cpath d='M0 15h16M0 23h16M0 31h16M8 7v25' stroke='%23000' stroke-width='1.5' fill='none'/%3E%3C/svg%3E") repeat-x; }
```

- **Linhas da quadra:** traço de 2 px que divide listas e contorna a demonstração.

## 6. Imagem

- **Principal:** quadra de areia vista de cima, foto real de uma arena cliente, com autorização.
- **Pessoas:** jogo de verdade, luz do dia, corte assimétrico. Sem banco de imagem.
- **Imagem gerada**: fundos, texturas, quadra de areia genérica e peças da landing podem sair da skill `gemini-image`. Nunca apresentar imagem gerada como sendo uma arena real, nem criar depoimento ou cliente que não existe.
- **Interface:** telas reais do app com dados fictícios e a etiqueta "Exemplo".
- **Prancheta:** traço de 3 px, ponta redonda. X, O, seta e círculo, como o professor desenha. No máximo um por seção.
- **Ícones:** uma família só, traço de 2 px, 24 px.

## 7. Componentes

| Componente | Anatomia | Estados |
|---|---|---|
| **Botão** | 50 px, raio 10, base de 3 px | hover clareia; toque afunda 2 px; foco de 3 px na cor do fundo (seção 5); carregando mantém a largura |
| **Resposta** (Vou / Não vou) | 56 px, borda de 2 px, base de 3 px | escolhida: fundo Petróleo e "certo"; encerrada: cinza com o motivo |
| **Placar** | Número Bola sobre Petróleo, rótulo em cima | vazio: "R$ 0" e próximo passo; carregando: bloco parado |
| **Status** | Ícone, palavra, pílula | Pago, Vence dia N, Atrasado N dias, Estornado, Cancelado |
| **Cobrança** | Nome, plano, valor, status, ação | ação muda: Copiar Pix, Dar baixa, Ver recibo |
| **Aula** | Hora em placar, turma, quadra, professor, resposta | próxima em destaque; passadas recolhidas |
| **Carteirinha** | Cartão inteiro na cor do estado, nome, validade, check-in | Bola: liberado; `late`: bloqueado, com botão para pagar |
| **Jogo** | Duas duplas, games, quadra e hora | agendado, ao vivo (sombra dura, em Bola sobre Petróleo), encerrado (vencedor em Bola) |
| **Fechamento** | Lista por aluno e total em placar | comissão aguardando em cinza, com o motivo |
| **Plano** | Nome, preço, o que inclui, o que não inclui | recomendado com borda de 2 px e sombra dura |
| **Pergunta** | `details` nativo, número e sinal | abre sem animar altura |
| **Campo** | Rótulo em cima, 50 px, borda de 1,5 px | erro com texto e ícone; ajuda embaixo |

Toda lista tem estado vazio com a próxima ação, carregando e erro com "Tentar de novo".

## 8. Motion

**Frase-guia:** a bola cruza a rede. Alguém age de um lado e o resultado aparece do outro.

| Token | Valor | Onde |
|---|---|---|
| press | 80 ms | Toque |
| fast | 150 ms | Cor e estado |
| enter | 240 ms | Conteúdo novo. **Teto do app** |
| draw | 500 ms | Traço da prancheta, landing |
| scene | 700 ms | Menu e acordeão, landing |
| score | 1,6 s | Placar girando, landing |

Curvas: saída `cubic-bezier(.22,.8,.3,1)`, ida e volta `cubic-bezier(.65,0,.35,1)`, bola `cubic-bezier(.34,1.4,.64,1)`.

| Animação | Gatilho | Como | Superfície |
|---|---|---|---|
| Afundar | Toque | `translateY(2px)` e base de 1 px, 80 ms | Todas |
| Confirmar | Pagamento ou presença confirmada | Opacidade e 4 px, 240 ms | App |
| Placar girando | Entra na tela, uma vez | Coluna de algarismos, 0,12 s entre casas | Landing |
| Prancheta | Alvo a 80% da tela | `clip-path`, 500 ms | Landing |
| Bola | Botão "Pagar" da demonstração | Arco sobre a rede, 600 ms | Landing |
| Ponto ao vivo | Jogo em andamento | Pulso de 2 s | Torneio |
| Placar mudou | Novo resultado | Número troca em 240 ms e a linha realça | Torneio |
| **Cena principal** | Rolagem | Filme quadro a quadro: a quadra vista de cima vira a agenda do app | Landing, uma vez |

```css
[data-traco] { clip-path: inset(0 100% 0 0) }
[data-traco].visto { clip-path: inset(0); transition: clip-path .5s cubic-bezier(.65,0,.35,1) }
@media (prefers-reduced-motion: reduce) {
  [data-traco] { clip-path: none; transition: none }
  *, ::before, ::after { animation: none !important; transition-duration: .01ms !important }
}
```

Regras: CSS e `IntersectionObserver` bastam para quase tudo. GSAP e Lenis só entram com a cena principal. Nada treme ou flutua em laço. No app, nada depende da rolagem.

## 9. Landing, faixa a faixa

| # | Fundo | Título (rascunho) | Prova |
|---|---|---|---|
| 1 | Foto da quadra | "O mês inteiro *numa tela.*" | Placar de recebidos (exemplo), preço sob o botão |
| 2 | Areia | ~~"Manda o comprovante no grupo."~~ *Não precisa.* | Frase riscada e lista do que sai da rotina |
| 3 | Petróleo | "Um Pix, *três telas.*" | Demonstração que funciona |
| 4 | Areia quente | "Atraso aparece *no dia, não no fim do mês.*" | Lista de cobranças |
| 5 | Mar escuro | "O professor sabe *quem vem e quanto recebe.*" | Confirmações e fechamento |
| 6 | Areia | "Sócio em dia *entra. Atrasado, regulariza.*" | Carteirinha nos dois estados |
| 7 | Petróleo | "Torneio sem planilha, *do link à final.*" | Jogos em bloco e a faixa inclinada |
| 8 | Areia quente | "Como começa" | 3 passos numerados |
| 9 | Areia | "Quanto custa" | Pro, Premium "Em breve" e a conta inteira com a tarifa do Asaas |
| 10 | Areia | "O que o dono pergunta primeiro" | FAQ com título fixo |
| 11 | Bola | "Traga a sua arena." | Formulário de demonstração, preço e aviso de privacidade |
| 12 | Petróleo | — | Rodapé, termos e privacidade |

**Promessa:** "O mês inteiro numa tela." É a única frase de marca em uso.

## 10. Telas do app que definem o padrão

1. **Hoje (gestor):** recebido, a receber e atrasado em placar; aulas do dia por quadra; quem cobrar.
2. **Minhas aulas (aluno):** próxima aula em destaque, "Vou" e "Não vou" ao alcance do polegar.
3. **Confirmações (professor):** próximas 4 aulas com vão, não vão e sem resposta.
4. **Carteirinha (sócio):** estado legível a dois metros.
5. **Torneio público:** jogos ao vivo e "meus jogos", sem login.

## 11. Aceite visual

- [ ] 360, 390, 768, 1024, 1280, 1440 e 1920 px sem rolagem lateral.
- [ ] Contraste AA nos dois temas; foco visível em tudo.
- [ ] Movimento reduzido testado.
- [ ] Login e erro reconhecíveis como a mesma marca da landing.
- [ ] Nenhum número inventado sem a etiqueta "Exemplo".
- [ ] Nada que lembre a marca FC88 ou Kizupi lado a lado.

## 12. Fontes

- **Estudos de técnica:** [FC88](https://www.thisisfc88.com/) e [Kizupi](https://kizupi.com/). Nenhum arquivo, texto ou código deles está aqui.
- **Apoio do One Page Love:** [Sóller Tennis Club](https://onepagelove.com/soller-tennis-club) (quadra de cima), [World Cup Next](https://onepagelove.com/world-cup-next) (bloco de jogo), [Texthyper](https://onepagelove.com/texthyper) (amarelo em área grande).
- **Skills para quem construir:** `product-proof-saas` (demonstração), `design-md-library` com `sites/wise` (cores de status), `editorial-tech` (grade assimétrica), `scroll-scrubbed-visual-sequence` (cena principal), `mobile-native` (PWA).

## 13. Situação

- [x] Direção: lateral na cor da bola, areia quente e cores de status.
- [x] Símbolo (`public/logo.svg`), versão com o nome escrito e versão para fundo escuro.
- [ ] Cena por rolagem: roteiro pronto; renderizar depois do piloto.
- [ ] Fotos reais de arena cliente.
