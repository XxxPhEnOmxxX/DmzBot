# Ledger 2026-12-23-25, rotas da pessoa no canal

[Registro](../../../docs/changes/registro/2026-12-23-25.md) · [relatório](report.md)

Branch: `dev/2026-12-23-25-canal-rotas`, sobre a 2026-12-23-15.

## Estado

Implementada, à espera do PR. Executora `exec-fila`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| Rotas, ordem das recusas, rascunho sem efeito, operar o canal | `server/routes/event-channels.test.ts` |
| Registro por página, números do dia, idade da amostra, autor | `server/event-channels/store.test.ts` |
| Trava de acordar e conferência de só observar | `server/host/event-channel-readiness.test.ts` |
| Nomes do cartão | `server/event-channels/card-names.test.ts` |
| Erro no log só com id e nome | `server/event-channels/ingress.test.ts` |

`server/host/event-channel-view.test.ts` e `server/event-channel-routes.e2e.test.ts` foram escritos depois do código.

## Para a 2026-12-23-16

- Passar `wakes: true` ao host e tirar `waking-off`, com a frase da tela.
- `need`, no host, devolve sempre `allowed`: trocar pela conferência real antes de ligar.
- Ao pausar, apagar ou passar a só observar, cancelar as execuções que `setState` e `delete` devolvem; hoje não há fila.
- Mudar a revisão de um canal ligado repete a conferência.
- Apagar o histórico apaga também as conversas.
- Ajuste dos 50 turnos por dia por assunto no documento do fluxo (Q566): mexe em edições e validador; avisar a exec-canaldoc.
- O restante da lista está no [ledger da 2026-12-23-15](../2026-12-23-15-canal-acordar/ledger.md).
