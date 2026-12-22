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

## Decisões de execução

- **Rota interna e `dropResult` na Tarefa 3**, e não na 4: a folha e o banco de um turno têm de mudar de camada juntos, porque o cartão aponta para um resultado do banco.
- **Entre as Tarefas 3 e 5**, as rotas da aba usam a camada da conversa principal do bot. É provisório: a Tarefa 5 põe a conversa do pedido.
- **Textos:** instruções de 1.885 para 1.883 bytes e guia de 910 para 908, já dizendo de quem são as tabelas. O texto do `data_export` muda na Tarefa 7.
- **Aba vazia (Tarefa 5):** abrir a aba de uma camada sem dados criava o banco, e o guia passava a ser enviado nela. `listTables` responde vazio, sem abrir nada, quando a camada não tem banco (critério 8). Os dois testes da 22-03 que usavam essa lista só para abrir o banco passaram a abri-lo com `SELECT 1`.
- **Nível de acesso ao bot:** sem mudança. Quem só pode ver o bot lê a folha e as linhas; executar, editar e exportar pedem o nível “conversar” (`levelNeeded`).
