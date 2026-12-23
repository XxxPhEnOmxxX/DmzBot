# Ledger 2026-12-23-14, conversa e notas por assunto

[Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md) · [Plano, F5](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md) · [registro](../../../docs/changes/registro/2026-12-23-14.md) · [relatório](report.md)

Branch: `dev/2026-12-23-14-canal-conversa-b`, sobre a `main`. Refeita sem a última fatia da 2026-12-22-01, que ainda não entrou.

## Estado

Implementada, à espera do PR. Executora `exec-fila`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| Conversas no banco do canal e fim na mesma transação | `server/event-channels/store.test.ts` |
| Achar, abrir e encerrar | `server/host/event-channel-thread.test.ts` |
| Notas do assunto e frase no prompt | `server/thread-notes-person.test.ts`, `server/host/cloud-team-host.test.ts` |
| Perguntas ao autor do canal | `server/ask-routing.test.ts`, `server/host/team-owners.test.ts` |
| Apagar camada, tabelas e casa de motor | `server/host/delete-leftovers.test.ts` |
| Login renovado volta ao servidor | `server/host/delete-leftovers.test.ts`, `server/engine-homes/engine-homes.test.ts` |

## Para a 2026-12-23-16 ligar

- `createThreadScope` e `createThreadNotesHome`: `subject`.
- `createTeamOwners`: `channelAuthor`, com `authorOf`.
- `createDeleteLeftovers`: `closeData` (planilhas em memória e banco da camada) e `keepSignIns` (`engineHomes.keepSignIns`, com os ambientes dos motores).
- `settle` na partida e depois de cada evento, varredura ou exclusão; `deleted` quando uma conversa é apagada; `turnEnded` no fim do turno.
- Apagar o histórico: `conversations.of` dá as conversas a apagar antes de `delete`.
- **Política da memória, da 2026-12-22-01:** nenhum canal liga antes de ela entrar. Com ela, volta a `server/thread-notes-person.test.ts` a conferência de que a política aceita a nota do assunto (`createMemoryWritePolicy` com `closed`).
