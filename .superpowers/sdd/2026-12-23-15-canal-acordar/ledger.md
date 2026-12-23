# Ledger 2026-12-23-15, acordar o bot pelo canal

[Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md) · [Plano, F5](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md) · [registro](../../../docs/changes/registro/2026-12-23-15.md) · [relatório](report.md)

Branch: `dev/2026-12-23-15-canal-acordar-b`, sobre a 2026-12-23-14.

## Estado

Implementada, à espera do PR. Executora `exec-fila`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| Lote por execução, partida, tetos e retomada | `server/event-channels/store.test.ts` |
| Relógio, fila e fim da execução | `server/host/event-channel-wake.test.ts` |
| Texto do aviso | `server/host/event-channel-prompt.test.ts` |
| Conferência ao ligar | `server/host/event-channel-readiness.test.ts` |
| Espécie `channel` | `server/host/automation-authority.test.ts` |

## Para a 2026-12-23-16 ligar

- `RoutineManager`: `joinConversation` pergunta antes a `threadOf`; `batchPrompt` é `prompt`; `onRunChanged` chama `runChanged`.
- **`createTask` tem de recusar execução com `batchRef`.** Quando a conversa do assunto não abre, `threadOf` responde nulo e a fila criaria uma conversa comum do bot. Cobrir com teste.
- `check` é `automationAuthority.check("channel", id)`; registrar `source`.
- `conversation`: caminho ativo da conversa e a mesma conferência de `promptSaid`.
- `start` depois de criar a fila; `stop` antes de fechar o banco; `applied` depois de cada evento, pausa ou exclusão; `turnedOn` ao ligar.
- `need`, da conferência: existe a conexão, está liberada sem perguntar, ou só por acesso total (`by-trust`).
- `tell`: frases ao autor para teto atingido e assuntos perdidos.
- Destino do relatório da execução: conferir `eventResultsThread` para canal.
- Mudar a revisão de um canal ligado repete a conferência.
- Aviso ao autor quando o turno para 5 minutos em pergunta ou aprovação.
- Retomar um canal pausado que só observava pede o cartão de ligar (combinado com a tela, 2026-12-23-19). A volta automática da autoridade só alcança o que estava ligado.
