# Ledger — 2026-12-14-12 Pessoa da conversa sem limite

[Plano curto](../../../docs/changes/decisions.md#trilhas-da-14-12-e-14-13) · [ADR 0011](../../../docs/architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md) · [Relatório](report.md)

Correção sem ledger obrigatório; este existe por pedido do orquestrador, depois do Code Review.

Branch: `dev/2026-12-14-12-pessoa-da-conversa` · PR: [#46](https://github.com/XxxPhEnOmxxX/DmzBot/pull/46) · CI: [execução 49370694689](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49370694689) verde em `b1dd539bea`; a da correção do B1, no PR

| Passo | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| Registro em andamento | `4413a8d95e` | — |
| Sem limite, `forget` na exclusão | `18d2ae12f5` | `server/thread-starters.test.ts`: 4 vermelhos (a primeira de 50.001 conversas perdia a pessoa; `forget` não existia). `server/identity/per-person.e2e.test.ts`, “forgets whose it was once it is deleted”: a entrada ficava depois do `DELETE`. |
| Entregue | `b1dd539bea` | — |
| Code Review: B1 de disponibilidade | `a644a74de9` | `thread-starters.test.ts`: 3 vermelhos. 500 `forget` no mesmo tick gravavam 500 vezes (esperado 0 antes do fim do tick e 1 depois); um `set` depois de um `forget` gravava 2 vezes (esperado 1); `store.deleteTasks` de 5 conversas, com a inscrição do servidor, gravava 5 vezes (esperado 1). |
| Main atual | `f495e50423` | — |
| e2e espera a gravação | `8f68e76c97` | O e2e da exclusão lia o arquivo antes da gravação do fim do tick; passou a esperá-la (`vi.waitFor`). |

## Code Review: B1 de disponibilidade

Reprovado em `b1dd539bea`. `forget` gravava o arquivo inteiro, síncrono e com fsync, uma vez por conversa, e o store emite `thread.deleted` uma vez por conversa num lote. Com 50.000 entradas, a exclusão de 500 conversas (o máximo da rota em lote) parava o servidor por dezenas de segundos. Além disso, o charter tinha estendido o risco aceito para “e a cada exclusão”.

Correção decidida pelo orquestrador: `forget` tira a entrada e agenda uma gravação no fim do tick (`setImmediate`), que junta todos os `forget` do tick. `set` continua gravando na hora e leva as remoções pendentes, cancelando a gravação agendada. `reassign` e `handTo` fazem o mesmo. O charter volta ao texto da decisão e diz que a exclusão grava uma vez por lote.

Medição neste Windows, com 50.000 entradas e `store.deleteTasks` de 500 conversas, com a inscrição do servidor (tempo total do lote, com a gravação):

| | Execução 1 | Execução 2 | Execução 3 |
| --- | --- | --- | --- |
| Antes (`b1dd539bea`) | 18.151 ms | 30.753 ms | 21.973 ms |
| Depois (`a644a74de9`) | 152 ms | 151 ms | 151 ms |

Depois, cerca de 115 ms são o próprio `deleteTasks` e cerca de 37 ms a única gravação.
