# Ledger 2026-12-23-16, ligar o acordar do canal

[Registro](../../../docs/changes/registro/2026-12-23-16.md) · [relatório](report.md)

Branch: `dev/2026-12-23-16-canal-ligar`, sobre a integração do canal.

## Estado

Implementada, à espera do marco. Executora `exec-fila`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| Teto por assunto que vale em cada `wake` | `server/event-channels/diff.test.ts`, `card.test.ts` |
| Execução de canal sem conversa comum nem de resultados | `server/routine-events.test.ts` |
| Relógio só depois da partida; turno parado 5 minutos | `server/host/event-channel-wake.test.ts` |
| Conferência sobre o canal ou o rascunho | `server/host/event-channel-readiness.test.ts` |
| Conexões que o fluxo pede | `server/host/channel-needs.test.ts` |
| Host ligado à fila e às conversas | `server/host/event-channel-host.test.ts` |
| Cancelar, repetir a conferência, apagar conversas | `server/routes/event-channels.test.ts` |

`server/event-channel-wake.e2e.test.ts` foi escrito depois do código e passou na primeira rodada. `server/host/event-channel-news.test.ts` foi escrito antes, mas só rodou depois do módulo.
