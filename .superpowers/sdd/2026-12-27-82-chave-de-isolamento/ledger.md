# Ledger 2026-12-27-82, chave de isolamento contínua, frente única e operador

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-27-chave-de-isolamento-e-operador.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-27-chave-de-isolamento-e-operador.md) · [ADR 0034](../../../docs/architecture/decisions/0034-linha-por-chave-e-operador-do-bot.md) · [registro](../../../docs/changes/registro/2026-12-27-82.md)

## Passos da exec-82a (P2, P3, P4, P5)

Branch `dev/2026-12-27-82-linhas`.

| Passo | Estado | Teste que falhou primeiro |
| --- | --- | --- |
| P2 | feito | `server/work-lines/lines.test.ts` (módulo ausente), `server/bot-box/credential-ratchet.test.ts` e `server/doctor/checks/secret-modes.test.ts` (arquivo novo fora das listas) |
| P3 | feito | `server/audience.test.ts`, `server/host/subject-audience.test.ts`, `server/thread-notes-person.test.ts`, `server/host/delete-leftovers.test.ts`, `server/routes/bot-memory.test.ts`, `server/host/work-lines-host.test.ts` e a guarda `server/work-lines/subject-key.guard.test.ts` |

### Decisões dentro do plano

- P2: a linha de item, contato ou grupo só aceita a referência já calculada com chave secreta (43 caracteres); outra coisa é recusada sem repetir o valor no erro.
- P2: o arquivo nasce inteiro ao lado e é movido para o lugar, então um arquivo vazio ou sem tabelas é dano, e não uma primeira partida.
- P2: `line_events` nasce sem uso; quem grava nela é o P11.
- P3: `lineKeyOf` do plano ficou em `server/host/work-lines-host.ts` como `keyOf`, e devolve `null` quando o registro não pode ser lido. Nesse caso a conversa de canal é de ninguém, nenhum turno começa nela, o que o canal traz espera (como com o bot pausado) e nada é apagado.
- P3: as notas ficam em `memory/threads/<linha>.md` da camada da linha. O arquivo é um por camada, então o trabalho que um assunto abre em outra conversa do mesmo bot lê e escreve as notas do assunto, também sem linha gravada. Antes, cada conversa dessas tinha um arquivo próprio.
- P3: `ask-routing.ts`, `browser/audience.ts`, `memory-layers.ts` e `engine-homes/layout.ts` não precisaram mudar: já seguem o público.
- P3: apagar uma conversa com o registro ilegível deixa a memória da linha no disco e a sessão no registro.
