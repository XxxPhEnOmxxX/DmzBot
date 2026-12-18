# 2026-12-17-39: rotina, webhook e gatilho de app rodam na conversa de quem os criou

## Entregue
- Regra única em `server/host/automation-person.ts`: DmzBot próprio → a pessoa dele; senão o autor (`createdBy`); sem autor → ninguém. Vale para o chat da execução, o destino reaproveitado, o destino escolhido e o post de webhook.
- Execução num chat aberto para o autor é só dele (`server/routine-home.ts`): resumo do dia e "Hoje" não mostram execução alheia; responder no chat de resultados não muda a casa da rotina.
- Falha: o autor que não é dono recebe um aviso só, com o nome, sem o texto do erro (regra da 17-07).
- ADR 0011 (2.7), spec dados-por-pessoa e context.md emendados.

## Ponto de encaixe do PR 3 da 17-21 (conta de quem criou)
`runPersonOf(botId, item)` em server/index.ts (= `createAutomationPerson`) responde "para quem esta automação roda"; `automationAuthority.item(id)` acha rotina, webhook ou gatilho por id. O ator do turno já é o autor (`authorOfRun`), e o chat da execução é dele.

## Consequências
- Dono do bot que não é o autor: não lê a conversa, não vê as execuções, não responde os cartões (nem quem só tem bots.manage) e deixa de receber o aviso de falha.
- Lista: a rotina alheia continua listada como do bot (nome, prompt, agenda, contadores de falha, `warning`/`checkTrouble`) a quem usa o bot. Antes, depois do primeiro relatório no chat principal do dono, ela passava a aparecer só ao dono (nem o autor a via).
- Quem assume passa a ser o autor: a próxima execução abre chat da pessoa que assumiu.

## Testes
Novos `it(`: 16 (`server/identity/automation-chat.e2e.test.ts` 10, `server/host/automation-person.test.ts` 6).
Alterados: `routine-failure-author.e2e.test.ts` (o dono não é mais avisado; nada alheio no resumo), `automation-destinations.test.ts` (assinatura de `home`).
typecheck e lint limpos; unitários/rotas 39 arquivos e e2e de identidade 6 arquivos passam, salvo `automations-lifecycle.e2e` ("past the schedule's time"), que falha igual na base nesta máquina.
Um lote passou de 15 min (e2e lentos com a máquina cheia); foi encerrado e refeito em lotes.

## Não provado
- Navegador: só pelo código (a sessão segue a audiência do chat); navegador logado real não foi exercitado.
- Gatilho de app de ponta a ponta com serviço real (testado com o gerenciador real e corretor falso).
- Arquivos da camada: provado pelo caminho da pasta no turno, não lendo arquivos.
- Relatório de incidente (`reportIncident`) de execução alheia: destino não conferido.
- Suíte ampla: fica para o CI.
