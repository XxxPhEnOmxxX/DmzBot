# Ledger: tabelas de dados por pessoa e por sala (2026-12-14-13)

Plano: [2026-12-14-dados-por-camada](../../../docs/contexts/servidor-e-conversas/plans/2026-12-14-dados-por-camada.md), aprovado pela Q485. Branch `dev/2026-12-14-13-dados-por-camada-exec`, criada da `main` em `1d3242be6f`.

## Tarefa 0: base (2026-12-22)

- A 2026-12-22-03 está na `main` (PR #237).
- Provas de 22/12 refeitas nesse código, na fixture isolada. A prova do servidor passou a carregar o CSV da pasta do bot, porque a 22-03 recusa os outros lugares.
  - Arquivos: verdes. As 4 de página, inclusive por VIEW gravada, e as 2 do servidor (SQL do turno e rota `run`).
  - Camadas: 4 vermelhas, como esperado (tabelas e cartões na aba, linhas, ferramenta do turno, stream).

### Ajustes do plano depois da 22-03

Nenhuma tarefa deixou de valer.

| Tarefa | Ajuste |
| --- | --- |
| 2 e 4 | Toda instância abre em `BotDb.openNow`, que chama `lockBotInstance`; a da camada passa pelo mesmo lugar. Entra um teste: a instância de cada camada recusa arquivo, `SET` e o banco de outra camada. |
| 4 | O texto do `data_load` já não oferece Downloads. Resta o do `data_export`, que muda na Tarefa 7, junto com o comportamento. |
| 7 | A carga recebe `dataFiles(turnFile(…))`. `server/data/folders.ts` entrega as pastas sem a comum do bot, só para os dados: `attach_file` continua como está. O teste da 22-03 que carrega da pasta do bot passa a cobrar a recusa. |
| 8 | A medição inclui a trava e a pasta de passagem, que a de 22/12 não tinha. |

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| 1 | só documento |
| 2 | `server/data/layer.test.ts`: módulo ausente. O caso da trava por camada nasce verde; sem a chamada a `lockBotInstance` ele falha |
| 3 | `bot-visibility.test.ts` (`seesAudience` ausente), `sheet.test.ts` (as folhas de duas camadas eram a mesma) e `per-layer.e2e.test.ts` (a folha da pessoa A chegava aos streams da pessoa B, do dono e de quem gerencia bots, ao vivo e na retomada) |
| 4 | `bot-page-rpc.test.ts` (a página de uma conversa lia a tabela de outra), `data-prompt.test.ts` (guia enviado na conversa de outra pessoa; textos sem dizer de quem são as tabelas). O caso e2e do prompt foi escrito com o código pronto; a Tarefa 8 confere que ele falha na `main` anterior |
| 5 | servidor: `routes.test.ts` (sem conversa não era recusado) e `layer.test.ts` (listar as tabelas de uma camada vazia criava o banco); cliente: `data-sheets.test.ts`, `DataResultChip.test.ts`, `ChatView.data-result.test.ts`, `DataGrid.test.ts` e `DataPanel.test.ts` (31 casos). O caso da aba em `per-layer.e2e.test.ts` foi escrito antes do código, mas só rodou depois; a Tarefa 8 confere que ele falha na `main` anterior |
| 6 | `per-layer.e2e.test.ts` (403 por falta de `bots.manage` na própria conversa) |
| 7 | `folders.test.ts` (módulo ausente) e `per-layer.e2e.test.ts` (4 casos: o arquivo da própria conversa era recusado, e o export caía em Downloads ou na pasta comum) |
| 8 | `per-layer.e2e.test.ts` inteiro, copiado para a `main` de partida (`1d3242be6f`): 15 dos 16 casos falham, inclusive o do prompt e os da aba. Passa só o que lê a própria camada |

## Medições (Tarefa 8)

Motor real, com a trava e a pasta de passagem, 9 amostras em cada uma de 2 rodadas, na VM com carga perto de 10. O critério de parada (500 ms) não foi atingido.

| Caso | Antes, mediana (máx.) | Agora, mediana (máx.) |
| --- | --- | --- |
| Camada nova e um comando | 69 e 82 ms (234) | 85 e 112 ms (138) |
| Reabertura pequena e contagem | 70 e 70 ms (171) | 67 e 71 ms (180) |
| Reabertura com 1 milhão de linhas e contagem | 66 e 87 ms (140) | 63 e 75 ms (174) |

O motor é o mesmo nos dois lados; a diferença está dentro da variação da máquina.

## Decisões de execução

- **Rota interna e `dropResult` na Tarefa 3**, e não na 4: a folha e o banco de um turno têm de mudar de camada juntos, porque o cartão aponta para um resultado do banco.
- **Entre as Tarefas 3 e 5**, as rotas da aba usam a camada da conversa principal do bot. É provisório: a Tarefa 5 põe a conversa do pedido.
- **Textos:** instruções de 1.885 para 1.883 bytes e guia de 910 para 908, já dizendo de quem são as tabelas. O texto do `data_export` muda na Tarefa 7.
- **Aba vazia (Tarefa 5):** abrir a aba de uma camada sem dados criava o banco, e o guia passava a ser enviado nela. `listTables` responde vazio, sem abrir nada, quando a camada não tem banco (critério 8). Os dois testes da 22-03 que usavam essa lista só para abrir o banco passaram a abri-lo com `SELECT 1`.
- **Nível de acesso ao bot:** sem mudança. Quem só pode ver o bot lê a folha e as linhas; executar, editar e exportar pedem o nível “conversar” (`levelNeeded`).
- **Pasta da camada (Tarefa 7):** é `workspaces/<camada>`, que o turno já recebe, e não `bots/<camada>`, onde fica o banco. Nela cai o export de conversa em pasta configurada e o de sala, porque a sala trabalha na pasta comum do bot.
- **Carga pela pasta da camada:** vale nesses mesmos casos. Sem ela, um bot em sala não teria pasta de onde carregar o que ele próprio grava, nem o que exportou.
- **`attach_file`:** passa a aceitar também a pasta de export da própria conversa. O plano dizia que ele não mudaria; sem isso, o arquivo exportado em sala não poderia ser entregue no chat. As outras pastas dele não mudam.
- **Caminho no resultado do export:** nos casos acima ele contém o id da camada, que leva a chave da própria pessoa ou da sala. Só quem está na conversa o recebe.
- **Página em sala:** o servidor já recusava que uma página lesse dados em sala (409). Continua assim; o e2e fixa esse caso.
- **`scripts/verify-data.ts --check`:** a parte do servidor passa. A da tela para em “First receipt did not mount its Data result” porque procura uma guia que a tela atual não tem. Na `main` de partida para no mesmo ponto; fora do escopo.

## Telas (Tarefa 9)

Servidor da fixture com duas pessoas sem permissão administrativa, um bot e uma sala, em Marinho e Marfim, 1440 e 390 px, com motor falso. Fotos em `docs/pr-screenshots/2026-12-14-13-dados-por-camada/`.

- A aba mostra a cada pessoa só as tabelas e o SQL dela.
- Na sala, a pessoa que não carregou os dados vê título e gráfico, sem “Abrir em Dados”.
- Não visto na tela: o fluxo com um modelo real e a conversa sem pessoa, que o e2e cobre pela rota.

## Revisão final (Tarefa 10)

Revisão própria, do autor, sem revisor separado: a execução não usa subagentes.

- **Corrigido:** a rota da aba decidia só pela conversa visível. O código de visibilidade tem um campo `readers`, que daria a alguém a leitura de uma única conversa alheia; ninguém o preenche hoje. Se passasse a ser usado, essa pessoa abriria a camada inteira do dono da conversa. A rota agora exige também que a pessoa seja da audiência da camada (`bot-visibility.test.ts`). Quem usar `readers` tem de olhar também as páginas, que decidem pela conversa.
- **Corrigido:** `per-layer.e2e.test.ts` entrou em `RENDERER_TESTS_ELSEWHERE`, porque a fixture lê arquivos de `src/`; sem isso o CI acusaria.
- **Custo por turno:** a economia medida no fim é de 750 bytes (guia de 908 e linha curta de 158), e não de 752: o guia perdeu 2 bytes na Tarefa 4.

## CI do PR #246

- **Orçamento de bytes** (`own-mcp-session-budget-no-device.test.ts`): o texto das ferramentas de dados perdeu 27 bytes, e a divisão fixa mudou só por isso (total de 42.147 para 42.120). Números do teste atualizados. Orçamentos, goldens e testes que citam dados: 33 arquivos, 948 passam.
- **`HandoffCard.dom.test.ts`:** não é desta mudança. Passa aqui e na `main`.
