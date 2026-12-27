# Ledger 2026-12-27-82, chave de isolamento contínua, frente única e operador

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-27-chave-de-isolamento-e-operador.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-27-chave-de-isolamento-e-operador.md) · [ADR 0034](../../../docs/architecture/decisions/0034-linha-por-chave-e-operador-do-bot.md) · [registro](../../../docs/changes/registro/2026-12-27-82.md)

## Passos da exec-82a (P2, P3, P4, P5)

Branch `dev/2026-12-27-82-linhas`.

| Passo | Estado | Teste que falhou primeiro |
| --- | --- | --- |
| P2 | feito | `server/work-lines/lines.test.ts` (módulo ausente), `server/bot-box/credential-ratchet.test.ts` e `server/doctor/checks/secret-modes.test.ts` (arquivo novo fora das listas) |
| P3 | feito | `server/audience.test.ts`, `server/host/subject-audience.test.ts`, `server/thread-notes-person.test.ts`, `server/host/delete-leftovers.test.ts`, `server/routes/bot-memory.test.ts`, `server/host/work-lines-host.test.ts` e a guarda `server/work-lines/subject-key.guard.test.ts` |
| P4 | feito | `server/event-channels/line-key.test.ts`, `server/event-channels/diff.test.ts`, `server/host/event-channel-{thread,prompt}.test.ts`, `server/work-lines/{lines,line-intro}.test.ts` e `server/event-channel-wake.e2e.test.ts` (assunto que volta; registro ilegível) |
| P5 | feito | `server/work-lines/session-state.test.ts`, `server/side-jobs.test.ts`, `server/routine-events.test.ts` e `server/event-channel-cycle.e2e.test.ts` (estado na passagem). `server/host/line-states-host.test.ts` foi escrito depois do código dele |

### Decisões dentro do plano

- P2: a linha de item, contato ou grupo só aceita a referência já calculada com chave secreta (43 caracteres); outra coisa é recusada sem repetir o valor no erro.
- P2: o arquivo nasce inteiro ao lado e é movido para o lugar, então um arquivo vazio ou sem tabelas é dano, e não uma primeira partida.
- P2: `line_events` nasce sem uso; quem grava nela é o P11.
- P3: `lineKeyOf` do plano ficou em `server/host/work-lines-host.ts` como `keyOf`, e devolve `null` quando o registro não pode ser lido. Nesse caso a conversa de canal é de ninguém, nenhum turno começa nela, o que o canal traz espera (como com o bot pausado) e nada é apagado.
- P3: as notas ficam em `memory/threads/<linha>.md` da camada da linha. O arquivo é um por camada, então o trabalho que um assunto abre em outra conversa do mesmo bot lê e escreve as notas do assunto, também sem linha gravada. Antes, cada conversa dessas tinha um arquivo próprio.
- P3: `ask-routing.ts`, `browser/audience.ts`, `memory-layers.ts` e `engine-homes/layout.ts` não precisaram mudar: já seguem o público.
- P3: apagar uma conversa com o registro ilegível deixa a memória da linha no disco e a sessão no registro.
- P4: `onBusy` tem os valores `answer` e `wait`, não `queue`: a guarda de vocabulário dos canais proíbe a palavra. Decidido com o Chefe em 2026-12-27. A opção é gravada, mas só muda algo no P10.
- P4: `lineIntro` não repete as notas, que já entram no prompt a cada turno (`thread-notes.ts`). Leva só como as sessões anteriores terminaram, no primeiro aviso da conversa (`event-channel-prompt.ts`), e não em `turn-context.ts`: ali a mensagem fica gravada e sobrevive à troca de motor.
- P4: trocar `about` de contato ou grupo para item pede confirmação ("protege menos"), porque passa a ser lido por quem usa o bot (D4). As outras três opções valem na hora.
- P4: `startSession` abre linha e sessão numa gravação só, para uma parada no meio não deixar linha descartável sem sessão.
- P4: com o registro ilegível, nenhuma conversa de canal abre nem fecha; o fechamento é retomado depois do reparo.
- P4: num assunto com uma conversa por evento, quem recebe de outro bot não sabe de qual sessão veio, porque a anterior já encerrou com o próprio turno. Recebe só os campos do evento, como hoje.
- P5: as regras de texto do estado são as funções puras `shortState(palavras, max)` e `stateText(palavras)` de `server/work-lines/session-state.ts`; a 84 as usa no resumo da transferência.
- P5: `closeState` do plano ficou dentro de `endSession`, na mesma gravação que encerra a sessão. Uma chamada que chega depois troca só o texto.
- P5: quem para numa pergunta, autorização, limite ou falha não chama o modelo; o texto anterior fica marcado como atrasado, se o turno trouxe algo novo.
- P5: quando o assunto passa a outro bot, a vez dele espera o estado da sessão anterior ficar pronto, no máximo 30 s contados do início da chamada, porque esse estado é o resumo da passagem. Vale só entre bots diferentes. Sem acordar a fila ao terminar, cada passagem perdia cerca de 10 s (medido: 12 a 13 s contra 2,4 s sem espera); por isso existe `RoutineManager.poke`.
- P5: a chamada usa só motor com texto avulso, sem ferramentas, porque lê conteúdo de fora. Bot do Codex sem modelo auxiliar configurado fica com situação e bloqueio, sem texto.
- P5: `queued` e `paused` existem no tipo, mas ninguém os grava ainda: a fila é lida no P9 e a pausa vem no P8. Entre turnos, uma sessão aberta fica `waiting` sem bloqueio.
- P5: a tabela `states` entra sem mudar a versão do arquivo, só como acréscimo.
