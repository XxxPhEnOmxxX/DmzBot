# Relatório — 2026-12-14-12

## Resultado

`thread-starters.json` não tem mais limite: passando de 50.000 conversas, a mais antiga continua com a sua pessoa, e o dono atual do bot não passa a lê-la (ADR 0011). A entrada sai quando a conversa é excluída: `ThreadStarters.forget` é chamado no `thread.deleted` do store (`server/index.ts`). Toda exclusão de conversa passa por `Store.deleteThreadRecord`, que emite esse evento: exclusão direta e em lote, conversas de sala e a sala inteira, bot excluído, saída de pessoa, conversas preparadas descartadas e os rollbacks de repasse. O formato do arquivo não mudou e não há migração.

[Plano curto](../../../docs/changes/decisions.md#trilhas-da-14-12-e-14-13) · [Ledger](ledger.md) · [PR #46](https://github.com/XxxPhEnOmxxX/DmzBot/pull/46)

| # | Critério | Evidência |
| --- | --- | --- |
| 1 | Depois de 50.001 conversas, a primeira ainda tem a pessoa | `server/thread-starters.test.ts`, “keeps the person of the oldest conversation past 50,000 conversations” |
| 2 | `forget` remove e grava | `thread-starters.test.ts`, “forgets a deleted conversation's person and saves the rest” |
| 3 | Excluir uma conversa no servidor remove a entrada | `server/identity/per-person.e2e.test.ts`, “forgets whose it was once it is deleted” (`DELETE /api/bots/:id/tasks/:threadId`) |
| 4 | Uma exclusão em lote grava uma vez (B1) | `thread-starters.test.ts`: 500 `forget` num tick, uma gravação; `store.deleteTasks` de 5 conversas com a inscrição do servidor, uma gravação |

## Code Review: B1 de disponibilidade

Reprovado em `b1dd539bea`: cada `forget` gravava o arquivo inteiro, síncrono, e uma exclusão em lote de 500 conversas, com 50.000 entradas, parava o servidor por 18 a 31 s neste Windows. A correção (`a644a74de9`) junta os `forget` de um tick numa gravação só, e o mesmo lote leva cerca de 151 ms. Os números estão no [ledger](ledger.md#code-review-b1-de-disponibilidade).

## Riscos que ficam

- `thread-starters.json` é regravado inteiro a cada conversa nova (desempenho, não privacidade), como registra o charter de Servidor e conversas.
- Uma gravação agendada por `forget` que se perde, porque o processo saiu antes do fim do tick ou porque a gravação falhou, deixa só a entrada de um id que nunca é reusado.
- O arquivo ilegível e o `set` que falha antes de um reinício ficam com a 2026-12-14-16.
