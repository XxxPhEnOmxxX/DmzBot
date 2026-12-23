# Ledger 2026-12-23-33, sondagem do canal por app e por script

[Registro](../../../docs/changes/registro/2026-12-23-33.md) · [relatório](report.md)

Branch: `dev/2026-12-23-33-canal-sondagem`, sobre a integração do canal.

## Estado

Implementada, à espera do marco. Executora `exec-sondagem`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| Chamadas `app` e `script`, só leitura, filas e rodada pulada (`9f283a393c`) | `server/host/event-channel-poll.test.ts`, `server/event-channels/poll-queue.test.ts` |
| Conferência ao ligar | `server/host/event-channel-readiness.test.ts` |
| Relógio de cada fila, falha e pausa no host | `server/host/event-channel-host.test.ts` |
| Avisos ao autor | `server/host/event-channel-news.test.ts` |
| Segredo de saída e canais que dividem a fila | `server/routes/event-channels.test.ts` |

O caso de sondagem de `server/event-channel-wake.e2e.test.ts` foi escrito depois do código. Ele falhou três vezes por erro do próprio teste: supunha que religar antecipa a rodada e, depois, reiniciava o servidor antes de ela terminar.
