# Ledger 2026-12-23-49, autoria e dados guardados do canal

[Registro](../../../docs/changes/registro/2026-12-23-49.md) · [relatório](report.md)

Branch: `dev/2026-12-23-49-canal-autoria`, sobre a integração do canal. Executora `exec-memoria`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| Autor na gravação, com a regra das automações | `server/event-channels/store.test.ts`, `server/host/event-channel-host.test.ts`, `server/routes/event-channels.test.ts` |
| Aviso ao autor anterior | `server/host/event-channel-news.test.ts` |
| Resposta e perguntas fora da lista de execuções | `server/routine-events.test.ts` |
| Conferência ao voltar da pausa | `server/host/event-channel-host.test.ts`, `server/host/automation-authority.test.ts` |
| Segredos guardados na exportação | `server/routes/event-channel-files.test.ts`, `server/event-channels/store.test.ts` |
| Servidor inteiro | `server/event-channel-wake.e2e.test.ts` |

A parte da ferramenta do bot é da 2026-12-23-41.
