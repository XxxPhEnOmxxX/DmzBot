# 2026-12-27-91 — relatório

**2027-01-01: a mudança segue em andamento.** Faltam o gate e a prova do usuário. O detalhe de cada passo está no `ledger.md`.

## O que já está na branch da mudança

| Parte | O que ficou |
| --- | --- |
| Ferramenta `studio` (T1 a T4) | o DmzBot de cada pessoa acha, pausa e bloqueia, com recibo que se desfaz; o que dá acesso espera o sim num cartão |
| Seleção junto da mensagem (T5, T6) | a mensagem guarda ids; a etiqueta é resolvida para cada leitor |
| Marca no mapa (T7 a T9) | contorno, “Mudou agora”, aviso por pedido com a frase do Histórico, “Desfazer” e “Ver no mapa” |
| Desfazer pela conversa (T13) | lista as últimas mudanças e desfaz uma, com o sim quando dá ou tira acesso |
| Retirar e liberar recurso pelo bot (T11a) | pelo executor, com histórico e desfazer — PARCIAL |
| “Desfazer” no cartão aceito; etiqueta da seleção em linhas; contorno no nó aberto | o cartão respondido com sim se desfaz pela mesma autoridade do recibo |
| Pedido do bot no mapa (T10) | o cartão que espera o sim (ferramenta `studio`, grupo e liberação do `mcp_server`) aparece no mapa, só a quem pode responder, com a resposta do próprio cartão |
| Montar equipe (91.7 e decisão 8) | a autoridade da tela no pedir e no aprovar; a mudança da lista de servidores entra no Histórico e se desfaz |
| Campos da ficha do bot (T12, parte b2) | pelo `app_settings`; envio em seu nome, pesquisa paga e “sempre permitido” só restringem |
| Quem usa o bot pela conversa (T12, b1) | só tira acesso; um alvo na hora, vários ou `@domínio` com sim; diz o acesso que sobra, e recusa quando a pessoa não desceria ao pedido |
| Aviso da marca | é contado de novo, só pelo id, à tela cujo stream foi encerrado e não retomou; a tela não repete o que já recebeu |
| Cartão que reflete o desfazer | o cartão da ferramenta `studio` e o de grupo passam a “Desfeito” por qualquer caminho |

## Rodada no Chrome (31/12, sobre `16c1e8e902` com o conserto da marca)

Servidor isolado com motor falso, três papéis (quem administra, quem responde por um grupo, membro) em pt-BR e inglês: marca e aviso, pedido no mapa, conversa com “Desfazer”, desfazer pelo Histórico, seleção na barra e etiqueta na mensagem; larga e estreita; marca e pedido juntos em claro e escuro. O membro tem os pedidos recusados. “Quem usa” fica para a T12 b1. Nenhum modelo real.

“Quem usa”, em 01/01, em pt-BR e inglês, por quem administra. A origem de cada leitura:

- **No Chrome:** tirar uma pessoa, várias com o sim, “Desfazer” pela conversa, e a marca com a barra em duas abas.
- **Na resposta do servidor isolado, durante a rodada** (a recusa é o que o bot recebe, em inglês; o motor falso não a repete na conversa, então não há tela dela): a tentativa de dar acesso e a de tirar de quem continuaria com acesso por o bot ser aberto a todos, as duas com nada gravado.
- **Só no e2e** (`server/identity/studio-tool.e2e.test.ts`): quem continuaria com acesso pelo grupo; quem continuaria podendo configurar, por responder pelo grupo ou por administrar os bots.

Dois ajustes de tela da mesma noite: a palavra da marca cabe no bot escrito numa linha, e o cartão do pedido desce para baixo da barra quando os dois não cabem lado a lado.

Consertado depois da rodada: uma mudança do bot que altera quem vê o quê encerrava o stream de quem pediu antes de a marca ser avisada, e em “quem usa” o aviso se perdia. Tirar do grupo e mover bot já avisavam.

Visto e não consertado:

- A linha “DmzBot hasn't heard back from Fixture yet.” aparece em inglês na interface em português. O conserto é da mudança `2026-12-31-03`, que não está nesta branch.
- Um pedido que ainda espera o sim, depois de o que ele pede já ter voltado pelo Histórico, segue no mapa com a prévia vazia e “Isto não se desfaz por aqui.”, com “Sim, fazer”.

## O que falta

- A T11b (a lista de servidores do cartão de equipe no Histórico) ficou coberta pela 91.7 e pela decisão 8.
- Nenhum gate, suíte inteira, typecheck ou lint inteiros rodou sobre a mudança; só testes focados, tipos e lint dos arquivos tocados.

## Com o usuário

1. **Prova com modelo real (T14, U1), com você presente:** servidor isolado, organização inventada, nenhum canal. Os 12 pedidos estão no [plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-27-configurar-a-estrutura-por-linguagem-natural.md). Até lá, nenhum modelo real usou a ferramenta.
2. **Ver as telas no ambiente funcional** (marca, aviso, pedido no mapa, cartão com “Desfazer”) e marcar a mudança como verificada. As capturas foram lidas pelo Chefe, não por você.
3. **Rever ou desfazer** as decisões tomadas por delegação e as de “Para confirmar”.

## Decisões

### Do usuário, 31/12

“Todas recomendações”, às decisões que estavam em aberto:

- Tirar acesso pela conversa vale na hora para um alvo, e pede o sim quando atinge várias pessoas ou bots (91.4, com emenda da spec).
- Retirar um recurso de “todos” faz o mesmo que a tela (91.6).
- Permissão no cartão de “montar equipe” (91.7): provar com teste e, confirmando, exigir o que a tela exige.
- O aviso do mapa diz o que mudou e junta só o mesmo pedido (91.11).
- Ligações entre bots e conexões do bot ficam nas ferramentas próprias (91.14).
- A prova com modelo real fica para o fim (91.15).

### Do Chefe, por delegação de 31/12

“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”.

- **91.7, defeito de permissão na `main`, confirmado por teste:** quem não tem “gerenciar conexões” consegue ligar servidor MCP a um bot pelo “montar equipe” na conversa. Conserta já, na 91, com revisora: a regra da tela no pedir e no aprovar; nome não liberado não é gravado; turno sem pessoa não amplia. Desfazer uma montagem que devolve servidores ou conexões também pede essa permissão.
- **91.9, marca:** liberada pelas capturas, com o contorno no cartão do nó aberto, o aviso fora do título e a palavra alinhada.
- **91.10 e 91.12:** sem aviso do que a pessoa não vê; a palavra fica dentro do nó e desfazer no mapa marca o cartão.
- **91.11:** com uma mudança, a linha do Histórico; cartão aplicado na hora, “Seu DmzBot mudou {nome}.”; pedido novo toma o lugar do aviso. Ao desfazer várias: “{done} de {total} desfeitas. O restante não se desfaz por aqui.”.
- **91.13:** cartão respondido com sim tem “Desfazer”, com a autoridade do recibo; a etiqueta da seleção quebra em linhas.
- **T10:** protótipo liberado; não há rota nova para responder pelo mapa, a resposta é a do cartão da conversa.
- **T11a:** retirar de todos é uma retirada por nó; passa a exigir “gerenciar conexões” (91.5); com bot que quem pede não vê e que continua com o recurso, a resposta diz “Outros bots, que você não pode ver, podem continuar com ele.”, sem nomear nem contar.

### Do Chefe, em 01/01 (mesma delegação)

- Dar acesso pelo bot responde 409 com o motivo (limite do caminho, não falta de permissão); quem não tem `bots.manage` segue com 403 e a frase genérica.
- Quando o que resta vem só de administrar os bots ou de responder pelo grupo, a recusa diz que a pessoa continuaria podendo configurar o bot.
- A marca perdida se conserta na 91: o último aviso de cada pessoa é contado de novo, pelo tempo da marca (10 min), a quem volta com cursor e não retoma.

### Para confirmar

Tomadas por delegação antes de 31/12 e sem resposta sua; seguem como estão.

| nº | o que está feito |
| --- | --- |
| 1 | A spec e o plano aprovados pelo Chefe em 28/12 valem |
| 2 | Pedindo ao bot, “quem usa” um bot só se reduz |
| 3 | Conversa que leu conteúdo de fora espera o sim em toda mudança de estrutura, inclusive criar e mover bots |
| 8 | O cartão de equipe passa pelo histórico por uma operação interna nova (entrou com a 91.7) |
| 16 | Só o DmzBot de cada pessoa recebe a ferramenta; trabalho repassado só lê e restringe; duas pessoas no mesmo turno são recusadas |
| 17 | Bot que opera outro responde só com o que os leitores da conversa do operador também veem; fechada em grupo de mensageiro |
| 18 | Envio em seu nome, pesquisa paga e “sempre permitido” só restringem pela conversa |

## Achados

- **Texto difícil de ler:** “Concedido: vem do grupo, também para quem entrar depois” (`studio.meaning.granted`) aparece em cinco telas. Não foi trocado; sugestão: reescrever nas cinco, em mudança à parte.
- **Marca e pedido no mesmo nó (achado na rodada no Chrome):** as duas palavras se sobrepunham. Consertado: no lugar do pedido, a marca não se desenha.
- **Desfazer do “montar equipe” difere da tela:** na tela, quem pediu volta o que acabou de fazer; aqui, desfazer que amplia pede “gerenciar conexões”.
- **Microfone do compositor** aparece em cores diferentes entre capturas. Não foi investigado.

## Anotados da revisão do “Desfazer” no cartão aceito

1. O cartão da ferramenta `studio` mantém um “Desfazer” que só recusa depois do prazo para desfazer o que devolve acesso (“Undo it on the Studio”). A regra da 88 que tira o botão vale só para o cartão de grupo. Vai para a exec-88c.
2. Desfazer pelo Histórico não atualizava o cartão: o botão ficava até ser clicado. Consertado: `identity.db` 21 (`org_changes.origin`, só os ids da conversa e do pedido) e o cartão passa a “Desfeito” por qualquer caminho, sem dizer quem desfez, no cartão da ferramenta `studio` e no de grupo. Mudança feita antes da versão 21 não marca o cartão.
3. Duas conferências do desfazer pelo cartão são redundantes (retirá-las não derruba teste). Nada a fazer.

## Decisões conferidas contra a ponta `76c832ed12` (31/12)

As linhas de “quem usa” foram atualizadas em 01/01.

Lidas no commit, sem rodar os testes citados. `P` = linha da tabela de `preparo-91.md`; `D` = decisão do Chefe por delegação de 31/12 (“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”). `S/` = `server/`, `C/` = `src/components/studio/`.

| Decisão | Onde está no código e no teste |
| --- | --- |
| P1 spec e plano valem | sem código |
| P2 quem usa um bot: pela conversa só tirar | `S/studio/audience-operations.ts`; `audience-operations.test.ts`, `S/identity/studio-tool.e2e.test.ts` |
| P3 conversa que leu de fora: tudo espera o sim | `S/studio/requests.ts:271`; `requests.test.ts:338`, `:550` |
| P4 na hora para um alvo, sim quando atinge várias pessoas ou bots, com emenda da spec | `S/studio/audience-operations.ts` (`confirm`); `audience-operations.test.ts`; linha de “Quem pode” da spec |
| P5 retirar recurso pede gerenciar conexões e recusa bot que não se vê | `S/studio/resource-operations.ts:261`; `resource-operations.test.ts:94`; `internal-mcp-release.test.ts:453` |
| P6 e D 91.6: “de todos” igual à tela, nó a nó | `S/routes/internal-mcp-release.ts`; `internal-mcp-release.test.ts:391` |
| P7 e D 91.7: montar equipe com a autoridade da tela, no pedir e no aprovar; turno sem pessoa não amplia; nome não liberado não é gravado | `S/host/team-setup-reach.ts`, `S/team-setup-requests.ts` (`releasedOf`); `team-setup-reach.test.ts`, `S/identity/team-setup-connections.e2e.test.ts` |
| P8 operação interna para a lista de servidores do cartão de equipe passar pelo histórico | `S/studio/history.ts` (`set_bot_server_list`), `S/studio/resource-operations.ts`; `team-setup-reach.test.ts` |
| P9 telas da marca e do pedido no mapa | liberadas (D 91.9 e D 91 T10); sem código |
| P10 mudança que a pessoa não vê não gera aviso | `C/use-change-marks.ts:45`; `use-change-marks.dom.test.ts:49` |
| P11 e D 91.11: o aviso diz o que mudou, um por pedido | `C/use-change-marks.ts:102-104`; `use-change-marks.dom.test.ts:112`, `:117` |
| P12 palavra dentro do cartão; desfazer no mapa marca o cartão | `C/ChangeMark.tsx`; `S/studio/requests.ts:450` |
| P13 “Desfazer” no cartão aceito; etiqueta em linhas | `ApprovalCard.tsx`, `RichMessageRow.tsx` e os testes deles |
| P14 ligações e conexões ficam nas ferramentas próprias, motivo na tabela | `S/studio/bot-tools.ts` (`own`); a lista PENDING fechou; `bot-tools.test.ts` |
| P15 prova com modelo real no fim | **FALTA** (com o usuário presente) |
| P16 só o DmzBot de cada pessoa; trabalho repassado só lê e restringe; duas pessoas no mesmo turno recusadas | `S/team-powers.ts:71`; `S/studio/requests.ts:268`; `S/host/turn-actor.ts:256`; `requests.test.ts:192`, `turn-actor.test.ts:502` |
| P17 bot operado; fechada em grupo de mensageiro | `S/studio/thread-readers.ts:28`, `thread-readers.test.ts:25`; `S/drivers/agents-catalog.ts:941` |
| P18 envio em seu nome, pesquisa paga e “sempre permitido” só restringem; liberar e desbloquear com sim | liberar e desbloquear: `resource-operations.test.ts:258`, `:292`. Os três campos: T12 b2; `scripts/testing/bot-config-tools.test.ts`, `S/app-settings/host.test.ts` |
| D 91.4 cartão de “sim quando atinge várias” | igual a P4 |
| D 91.9 três ajustes da marca | commits `2caa8b5ce9`, `7a7f199e06`; `StudioPage.marks` e testes de `OpenNode` |
| D desfazer de várias marcas: “{done} de {total} desfeitas” | `src/locales/pt-br.json:13014`; `use-change-marks.dom.test.ts:75` |
| D 91 T10 tela do pedido no mapa, com os três ajustes de texto e do celular | `C/BotAsk.tsx`, `src/lib/studio/asks.ts`; `BotAsk.dom.test.ts` |
| D 91 T10 sem rota nova de resposta | `S/routes/studio.ts` só lê os pedidos (`GET /api/studio/asks`) |
| D 91.7 desfazer que devolve pede gerenciar conexões | `team-setup-connections.e2e.test.ts` (“is undone, when it narrowed…”) |
| D 91 “retirar de todos” e a correção da frase | `server.studio.resource.unseenKeeps`; `internal-mcp-release.test.ts:422` |
| D 91.7 o resultado diz ao bot quais servidores ficaram de fora e por quê | `S/team-setup-requests.ts` (`serversLeftOut`); `team-setup-requests.test.ts:95`, `:113` |
| D cartão reflete o desfazer (coluna de origem) | `S/studio/undone-cards.ts`, `S/studio/changes.ts`; `undone-cards.test.ts`, `S/identity/studio-tool.e2e.test.ts` (entregue a seguir à ponta) |
| D 88 T16 botão “Abrir no histórico” no cartão da ferramenta `studio` | **FALTA** na ponta (exec-88c) |

## Limites conhecidos

- Desfazer pela conversa não acende destaque no mapa; canal, conexões e ligações só se desfazem no Studio.
- Em conversa com mais leitores, a lista de mudanças pode dizer que há mais sem haver outra que todos leiam.
- Prévia nova trocada no cartão não repassa pela checagem de parte escondida na janela entre a prévia e a gravação.
- Mensagem na fila só mostra a etiqueta depois de recarregar; uma aba já aberta mantém a etiqueta que recebeu.
- A marca vive 10 minutos na memória: reiniciar o servidor tira o destaque e o aviso guardado.
- Só o aviso mais novo de cada pessoa é contado de novo: se um mesmo pedido perder dois, chega o último.
- “Quem usa”: quem é membro do grupo do bot e também responde por um grupo acima ouve a frase de configurar; a entrada de quem ainda usa por outro caminho só se limpa pela tela; pedidos um a um não pedem o sim.
