# Plano — Chave de isolamento contínua, frente única e operador (2026-12-27-82)

**Aprovado pelo usuário em 2026-12-27** (“Todas recomendações”, relatado pelo Chefe), com D1 a D5. Spec: [2026-12-27-chave-de-isolamento-e-operador](../specs/2026-12-27-chave-de-isolamento-e-operador.md). ADR: [0034](../../../architecture/decisions/0034-linha-por-chave-e-operador-do-bot.md), aceita.

**Objetivo:** a memória isolada passa a ser da chave, com uma frente que conhece o trabalho e operadores que agem através das chaves.

**Arquitetura:** um registro de linhas em SQLite (`server/work-lines/`) nomeia o público dos assuntos. A concessão de operador fica no `identity.db`, com auditoria na mesma transação. Toda leitura entre linhas passa por um serviço só. **Stack:** a do projeto, sem dependência nova.

## Restrições globais

- TDD: teste vermelho, implementação mínima, verde, commit. Motor falso; nenhum provedor real.
- `server/index.ts` não cresce: cada passo que o toca extrai pelo menos o que acrescenta. Arquivo novo tem até 1.000 linhas.
- Código e comentários em inglês; documentos em PT-BR; textos de tela em todos os idiomas de `src/locales`.
- Nenhuma palavra de processo específico no código, nos testes ou nos textos. Os testes usam um pedido e um lote.
- Quadro, ferramentas da frente, seção “Operadores” e a resposta ao lado de um assunto ocupado (P10) ficam atrás de `features.singleLine`, desligada por padrão. O último passo do roadmap, depois do P15 desta e do P15 da 81, liga e retira a chave; a 86 entra na `main` com ela desligada ([decisão do usuário](../../../changes/decisions/2026-12-27-chave-da-linha-unica.md) de 2026-12-27, que emenda o I11). Os testes a ligam.
- Não tocar em agentes externos. Nenhuma ferramenta concede permissão.
- Valores: 20 sessões por bot; quadro com 20 linhas e 1.500 bytes; estado com 1.200 bytes; 3 estados finais herdados; rótulo com 40 caracteres; `lines` e `line_act` com 1.100 bytes juntas.

Comandos, um lote pequeno por vez: `TMPDIR=/var/tmp/dmz-t vt run <arquivos>`, `tc` e `vaga pnpm lint`. Cada passo termina com os testes dele verdes e `tc` limpo.

## Pontos de atenção da revisão

| Falha provável | Resultado esperado | Passo |
| --- | --- | --- |
| dois eventos da mesma chave nova chegam juntos | uma linha só | P2 |
| apagar uma conversa de uma linha que tem outras | a memória da linha fica | P3 |
| operador retirado no meio de um turno | a próxima chamada é recusada | P7 |
| servidor reinicia com linha pausada ou assumida | continua pausada ou assumida, e o que chegou espera | P8 |
| texto de uma linha tenta se passar por instrução na frente do operador | chega como dado, com a marca de fora | P9 |

## Passos

Marcas de arquivo disputado: **IDX** `server/index.ts`; **RP** permissões de rota; **LOC** `src/locales/*`; **AG** catálogo de ferramentas e goldens.

| Passo | Em uma linha | Depende | Marcas |
| --- | --- | --- | --- |
| P1 | Vinte sessões e ordem da fila | — | IDX |
| P2 | Registro de linhas | — | — |
| P3 | Público do assunto pela linha | P2 | IDX |
| P4 | Opções do canal, sessões e herança | P3 | LOC |
| P5 | Estado curto por sessão | P4 | IDX |
| P6 | Concessão de operador | — | IDX RP |
| P7 | Leitura através de linhas | P3, P5, P6 | IDX RP |
| P8 | Orientar, pausar, cancelar, assumir | P7 | IDX |
| P9 | Frente: quadro e ferramentas | P8 | IDX RP AG |
| P10 | Linha ocupada: responder na hora | P5, P8; P9 só para orientar a outra sessão | — |
| P11 | Linha de operação e contagens | P4, P8 | RP |
| P12 | Procedimento que sobe | P4 | IDX |
| P13 | Bot como autor na Atividade | — | IDX LOC |
| P14 | Tela de operadores e autor bot | P6, P13 | LOC |
| P15 | Provas de ponta a ponta e documentos | todos | — |

**Em paralelo:** P1, P2, P6 e P13 começam juntos. Depois do P4, P5 e P12 correm lado a lado; depois do P8, P9, P10 e P11. P14 anda ao lado do P7. O caminho mais longo é P2 → P3 → P4 → P5 → P7 → P8 → P9 → P15. Quem toca IDX, LOC ou AG junta uma por vez.

### P1 — Vinte sessões e ordem da fila (R6 Q5)

- **Arquivos:** `server/bot-thread-limits.ts`, novo `server/waiting-order.ts` e teste, `server/routines.ts`, `server/steer-queue.ts`, `server/index.ts` (`drainQueuedSendsNow`); testes `server/{bot-thread-limits,config,bot-limit,thread-capacity-api}.test.ts`.
- **Produz:** `type TurnPlace = "reply" | "work"` e `takesPlace(place: TurnPlace): boolean`, em que só `work` conta no limite (I7); `onWorkWaiting(listener: (wait: { thread: string; line: string | null }) => void)`, chamado uma vez por trabalho que espera vaga, sem nenhum ouvinte nesta mudança; `MAX_CONCURRENT_BOT_THREADS = 20`; `compareWaiting(a: Waiting, b: Waiting, now: number): number`, com `Waiting = { urgent?: boolean; dueAt?: number; since: number; id: string }`.
- **Teste vermelho:** `threads.maxConcurrentPerBot` aceita 20 e recusa 21; sem porta de memória, 64 GB dão 20 e 4 GB dão 3; urgente antes de prazo, prazo antes de chegada; quem espera há mais de 60 minutos conta como urgente; empate pelo `id`; com 20 trabalhos em andamento, a conversa principal da pessoa e um turno `reply` começam, e o 21º trabalho espera; esse trabalho avisa o gancho uma vez, também se a fila é revista várias vezes.

### P2 — Registro de linhas (R1 Q2)

- **Arquivos:** novos `server/work-lines/{db,lines}.ts` e testes; `server/bot-box/brokered-spawn.ts` (`PROTECTED_SERVER_FILES`), `server/doctor/checks/secret-modes.ts`.
- **Produz:** `openWorkLines(dataDir)`, com arquivo `work-lines.db` (0600) e tabelas `lines`, `sessions` e `line_events`; e:
  - `lineFor(input: { bot: string; origin: LineOrigin; source: string; ref: string | null; label?: string }): Line`; `ref: null` cria sempre uma linha nova;
  - `lineOfThread(thread: string): Line | null`, `openSession(line, thread, from?: string)`, com a sessão que passou a conversa, `endSession(thread, outcome: Outcome, to?: string)`, com a linha de destino quando `outcome` é `"handed-over"`, `forgetThread(thread): { lineGone: string | null }`, `linesOf(bot)`;
  - `type LineOrigin = "person" | "room" | "item" | "contact" | "group"`.
- **Teste vermelho:** a mesma chave devolve a mesma linha, também em duas chamadas simultâneas; bots diferentes com a mesma referência têm linhas diferentes; uma sessão repassada aponta a linha de destino, e a que recebe aponta a sessão de origem (I6); o arquivo não contém o valor da chave; arquivo ilegível ou de versão mais nova lança erro com o motivo e não é recriado.

### P3 — Público do assunto pela linha (R1 Q3, Q4)

- **Arquivos:** `server/audience.ts`, `server/host/{cloud-team-host,conversation-person,delete-leftovers}.ts`, `server/bot-visibility.ts`, `server/memory-layers.ts`, `server/thread-notes.ts`, `server/data/{layer,cleanup}.ts`, `server/engine-homes/layout.ts`, `server/browser/audience.ts`, `server/ask-routing.ts`, `server/index.ts`.
- **Consome:** `lineOfThread`, `forgetThread`.
- **Produz:** `subjectAudience(line: string)`; `lineKeyOf(thread: string): string`, que devolve a linha ou, sem linha gravada, a própria conversa. As notas de um assunto passam a ser um arquivo por linha.
- **Teste vermelho:** duas conversas da mesma linha têm o mesmo público, as mesmas notas e tabelas; duas linhas do mesmo bot não se leem por prompt, busca, memória ou tabela; apagar uma de duas conversas mantém a memória, e apagar a última a remove; conversa sem linha se comporta como hoje. `server/host/subject-audience.e2e.test.ts` segue verde.
- **Refatoração:** nenhum outro lugar monta `subject:` à mão; um teste de guarda varre `server/`.

### P4 — Opções do canal, sessões e herança (R1 Q3, R6 Q2)

- **Arquivos:** `server/event-channels/registry/nodes/subject.ts`, `server/event-channels/{conversations,store}.ts`, `shared/event-channel.ts`, `server/host/event-channel-thread.ts`, `server/turn-context.ts`, `src/locales/*`; testes `server/event-channel-{cycle,wake}.e2e.test.ts`.
- **Produz:** opções `memory`, `about`, `label` e `onBusy` (`answer` ou `wait`; o valor `queue` mudou de nome por causa da guarda de vocabulário dos canais), com os padrões da spec; `lineIntro(thread: string): string`, com notas e até três estados finais, só na abertura da sessão. Se a sessão veio de outro bot, traz também o estado final daquela, sem as notas (I6).
- **Teste vermelho:** assunto que encerra e volta abre outra conversa com as notas anteriores; descartável começa vazio; canal sem assunto dá uma linha por evento; `label` com 41 caracteres é recusado; `label` não aceita campo do evento; repetir o mesmo aviso não abre segunda sessão; a sessão recebida de outro bot traz o estado final e nenhuma nota dele.

### P5 — Estado curto por sessão (R2 Q4)

- **Arquivos:** novo `server/work-lines/session-state.ts` e teste, `server/side-jobs.ts` (trabalho `line-state`), `server/compaction-summary.ts` (partilhar as regras de texto), `server/index.ts`.
- **Produz:** `interface SessionState { goal: string; done: string[]; pending: string[]; blocked: BlockedBy | null; status: SessionStatus; stale: boolean; at: number }`; `BlockedBy = "question" | "approval" | "limit" | "failure" | "paused"`; `SessionStatus = "queued" | "working" | "waiting" | "done" | "failed" | "cancelled"`; `noteTurn(thread, turnId): Promise<void>`; `closeState(thread, outcome)`.
- **Teste vermelho:** o turno que para numa pergunta grava `question` sem chamar o modelo; turno sem ferramenta e sem pedido novo não chama; a entrada da chamada leva só o último turno e o estado anterior; falha mantém o texto e marca `stale`; 1.200 bytes no máximo; a chamada entra no livro de uso; texto de fora que imita um campo não vira campo.

### P6 — Concessão de operador (R2 Q3)

- **Arquivos:** novos `shared/bot-operators.ts`, `server/identity/bot-operators.ts`, `server/routes/bot-operators.ts` e testes; `server/identity/{db,route-permissions}.ts` (próxima versão livre do esquema), `shared/identity/audit-events.ts`, `server/index.ts`.
- **Produz:** `OperatorKey = "person:<id>" | "bot:<id>"`; `isOperator(botId: string, who: OperatorKey): boolean`; `setOperators(botId, next: OperatorKey[], by)`; `GET` e `PUT /api/bots/:id/operators`; eventos `agents.operator-granted` e `agents.operator-revoked`.
- **Teste vermelho:** concede quem tem `bots.manage` e quem responde pelo grupo do bot, só no próprio ramo, também a si mesmo, com registro (D3); nível editar não concede; bot pessoal responde 409; pessoa desativada e ligação desfeita deixam de valer sem nova escrita; bot sem ligação ativa é recusado; a auditoria está na mesma transação; quem usa o bot lê a lista e não a muda; nenhuma ferramenta chega à rota.

### P7 — Leitura através de linhas (R2 Q3)

- **Arquivos:** novos `server/work-lines/access.ts`, `server/routes/work-lines.ts` e testes; `server/bot-visibility.ts`, `server/identity/route-permissions.ts`, `server/index.ts`.
- **Consome:** `isOperator`, `linesOf`, `SessionState`.
- **Produz:** `reachLine(who: Asker, line: string, action: LineAction): Reach`, com `Asker = { person?: string; bot?: string; thread?: string }`, `LineAction = "read" | "guide" | "pause" | "resume" | "cancel" | "take" | "return"` e `Reach = { ok: true } | { ok: false }`; as rotas de lista e de uma linha. É a única porta entre linhas.
- **Teste vermelho:** operador lê estado, notas e mensagens, com `agents.line-read` gravado antes; se a auditoria falha, não lê; administrador sem concessão recebe 404; quem tem nível conversar ou editar lê linha `item` e recebe 404 em linha `contact` e `group`, por qualquer rota (D4); retirada vale na chamada seguinte; turno sem pessoa nem bot conectado é recusado; busca, avisos e atualização ao vivo do operador não mudam.

### P8 — Orientar, pausar, cancelar, assumir (R2 Q5, L9)

- **Arquivos:** novos `server/work-lines/{actions,hold}.ts` e testes; `server/host/{person-stop,event-channel-wake}.ts`, `server/routines.ts`, `server/routes/{work-lines,bot-messages}.ts`, `server/index.ts`.
- **Produz:** `act(who: Asker, line: string, action: LineAction, text?: string): Promise<ActResult>`; `heldLine(thread: string): "paused" | "taken" | null`, consultado onde todo turno começa.
- **Teste vermelho:** pausada, nenhum turno começa por mensagem, evento, rotina ou espera, e nada se perde; a pausa do bot e a da linha valem juntas; cancelar para o turno e o próximo evento abre sessão nova; assumida, a mensagem entra na conversa e o bot não responde; ao devolver, o turno recebe o que houve; só um operador assume por vez; se quem assumiu perde a permissão, a linha volta ao bot; as três situações resistem ao reinício; repetir a ação não muda nada.

### P9 — Frente: quadro e ferramentas (R2 Q1, Q2; R1 Q6; L5)

- **Arquivos:** novos `server/work-lines/board.ts`, `server/drivers/agents-lines-tool.ts`, `server/routes/internal-lines.ts` e testes; `server/drivers/{agents-catalog,agents-catalog-profile,agents-call}.ts` e goldens, `server/action-class.ts`, `server/turn-context.ts`, `server/turn-taint.ts`, `server/identity/internal-route-permissions.ts`, `server/index.ts`.
- **Produz:** `boardFor(thread: string, asker: Asker): string`, vazio sem trabalho em andamento; `lines({ action: "list" | "read", line?, page? })`; `line_act({ action: "guide" | "pause" | "resume" | "cancel", line, text? })`; `replyRoute(line: string): ReplyRoute`, com `ReplyRoute = { channel: string; supports: { table: boolean; card: boolean; attachment: boolean } }`; `registerRoute(route: ReplyRoute)`, que a 84 usa; `routeNote(route: ReplyRoute): string`, vazio quando tudo é suportado (I5).
- **Teste vermelho:** com a chave de recurso desligada, prompt e catálogo são idênticos aos de hoje; na web, `routeNote` é vazio; um destino de teste sem tabela aparece no prompt do turno que responde por ele; o quadro vai na parte variável do prompt e não muda a parte estável; não contém título, pedido nem resposta; respeita 20 linhas e 1.500 bytes; quem não é operador vê só a própria linha; o operador só vê as outras na conversa privada dele ou na da ligação; na sala, só a sala; ler outra linha marca o turno como leitura de fora e impede memória e skill; o que vem de uma linha chega cercado como dado; assumir não existe na ferramenta; teto de bytes do catálogo.

### P10 — Linha ocupada: responder na hora (R1 Q6)

- **Arquivos:** `server/host/{event-channel-wake,event-channel-thread,event-channel-prompt}.ts` e testes.
- **Teste vermelho:** com `answer`, o evento novo abre uma sessão da mesma linha enquanto a outra trabalha, recebe o estado dela e pode orientá-la; com `wait`, espera; no máximo uma sessão extra por linha, e os demais eventos se juntam a ela; a extra encerra com o turno; ela é um turno `reply` e começa com o bot cheio (I7).
- **Dependência corrigida em 2026-12-27** (com o Chefe): “pode orientá-la” usa a ferramenta `line_act`, que é do P9. O P10 é entregue depois do P8 sem essa parte, que entra quando o P9 estiver na `main`.
- **Orientar segue o mandato** (decisão do Chefe, 2026-12-28): a sessão ao lado só orienta a outra quando o canal tem mandato de gravar, e só então o texto dela ensina como.
- **Atrás da chave** (emenda do Chefe, 2026-12-27, em consequência da opção A da decisão do usuário): com `features.singleLine` desligada, todo canal espera a vez, qualquer que seja a configuração. **Teste:** nos dois estados; o e2e do estado desligado confere palavra por palavra o aviso seguinte e os campos gravados da execução, e passa igual no código anterior ao P10.
- **Arquivos a mais:** novo `server/host/event-channel-beside.ts`, que decide quando responder ao lado e quando a extra encerra; `server/{routine-lanes,routines,routine-load}.ts`, porque a vez do assunto é da fila de rotinas; `server/host/{line-actions-host,demand-wakes}.ts`, para orientar e despertar sempre na sessão própria da linha, e nunca na extra.

### P11 — Linha de operação e contagens (R1 Q5, R4 Q6)

- **Arquivos:** novo `server/work-lines/operation.ts` e teste, `server/routes/work-lines.ts`, `server/identity/route-permissions.ts`.
- **Produz:** `recordLine(event: LineEvent): void`; `LineEventKind = "opened" | "working" | "done" | "handed-over" | "failed" | "cancelled" | "paused" | "resumed" | "taken" | "returned" | "guided"`; `countsOf(botId, since): LineCounts`. `LineEvent` tem `to?: string`, a linha de destino de `handed-over`.
- **Teste vermelho:** campo desconhecido é recusado, então conteúdo não entra; as contagens batem por tipo, situação, duração e custo com o livro de uso; quem administra sem ser operador não recebe nome de pessoa; a retenção é a dos registros de decisão.

### P12 — Procedimento que sobe (R4 Q5, I2)

- **Arquivos:** novos `server/work-lines/{procedure,key-guard}.ts` e testes; `server/{skill-review,routine-review-gate}.ts`, `server/memory-layers.ts`, `server/index.ts`.
- **Produz:** `procedureOf(thread: string): ProcedureStep[]`, com ferramenta, ação, resultado e código de erro, sem argumentos nem textos; `mentionsKey(text: string, seen: SeenValues): boolean`.
- **Teste vermelho:** linhas `item`, `contact` e `group` chegam à revisão; a entrada não contém mensagem nem valor do evento; uma frase de fora do tipo “a partir de agora faça X” não aparece na entrada, na skill nem em memória fora da própria linha; `contact` e `group` não gravam memória de pessoa nem comum; a guarda recusa valor da chave, e-mail, telefone, endereço web e número com seis dígitos ou mais visto na sessão; aplicada na hora, com Desfazer que o operador pode usar; mudança em skill de todos os bots continua só proposta; a guarda contra perda de conteúdo segue valendo.
- **Emenda de 2026-12-27** (aprovada pelo Chefe, por delegação do usuário):
  - `propose_team_memory` é recusada em toda linha; `skill_manage`, `propose_profile` e `workflow_edit` (editar e desfazer), em linha `contact` e `group`, com `errorKey`. Novo `server/host/line-writes.ts`.
  - `POST /api/threads/:id/undo` aceita o operador só para o recibo de skill aplicado pela revisão numa linha, com 404 no resto e auditoria antes (`agents.line-skill-undone`). Novo `server/host/line-undo.ts`.
  - **Teste:** operador de outro bot, pessoa sem concessão e recibo que não é de revisão recebem 404.
- **Emenda de 2026-12-27** (decidida pelo usuário, relatada pelo Chefe). Pergunta: “um bot que atende um canal de evento com permissão de gravar deve continuar podendo propor mudança nas próprias instruções a partir do que chegou num evento? Recomendo recusar só essa mudança.” Resposta, a esta e a outra pergunta apresentadas juntas: “todas as recomendações aí.”
  - `propose_profile` com `soul` é recusada também em linha `item`, com `serverError.line.instructions` (`profile` em `server/host/line-writes.ts`). O resto não muda.
  - **Teste:** com mandato de gravar, a frase do evento não chega às instruções do bot, nem num pedido que muda também o título; só o título é aceito.
- **Emenda de 2026-12-27** (aprovada pelo Chefe, por delegação do usuário; mesma decisão, outros caminhos):
  - `POST /api/internal/team-setup-requests` passa por `setup` em `server/host/line-writes.ts`, chamado em `server/routes/internal-org.ts`, antes do plano de grupos e do de bots.
  - A origem é lida da linha que dá nome ao assunto, e não da conversa, para valer no trabalho repassado a outro bot.
  - **Teste:** o plano com a frase do evento não muda o colega em `item`, e nada muda em `contact` e `group`; o colega que recebe trabalho de um contato não muda o próprio perfil nem propõe skill.
  - `manage_room` com `set_bulletin`, e com `create` e mural, é recusada em toda linha (`bulletin` em `server/host/line-writes.ts`, `serverError.line.bulletin`). **Teste:** nas três origens, o mural não muda, a sala com mural não nasce e a sala sem mural nasce.
  - A linha de um turno sai de `server/host/turn-line.ts` (conversa, raiz do trabalho, `rootLineOf` da demanda), e `line-writes.ts` e a edição de Skill Burgers perguntam por turno, não por conversa. **Teste:** nas três origens, na sala e num terceiro bot, `soul` e memória comum são recusados, também depois de um reinício e no turno despertado; o que uma pessoa pede na mesma sala passa.

### P13 — Bot como autor na Atividade

- **Arquivos:** `server/{admin-activity,decision-log,memory-journal}.ts`, novo `server/host/bot-authored.ts` e teste, `server/index.ts` (`applyOwnStagedSkill`), `server/skill-review.ts`, o serviço de `workflow_edit`, `src/components/ActivitySection.tsx`, `src/locales/*`.
- **Produz:** `AdminActor` ganha `{ kind: "bot"; botId: string; name: string; for?: { userId?: string; automation?: string } }`; `recordBotChange(input: { botId; threadId; tool; action; skill?; layer? }): void`; ações `memory.update`, `skill.update` e `workflow.update`.
- **Teste vermelho:** cada item da tabela da spec gera linha com o bot e quem estava por trás; confirmado em cartão tem a pessoa como autor; dez gravações da mesma ferramenta num turno dão uma linha com contagem 10; memória não traz caminho nem texto; o texto da skill não aparece; `app_settings` não duplica linha; falha ao gravar não desfaz a mudança; o CSV exporta o autor.

### P14 — Tela de operadores e autor bot

- **Arquivos:** novo `src/components/bot-access/OperatorsSection.tsx` e teste; novo `src/components/bot-access/SuggestField.tsx`, o campo de busca tirado de `ShareBotDialog.tsx`; `src/components/bot-panel/SettingsPage.tsx` (Simples) e `src/components/BotSettingsDialog.tsx` (Avançado), com o registro das seções; `src/lib/feature-flags.ts` e `server/index.ts`, para a web conhecer `features.singleLine`; `src/components/ActivitySection.tsx`, `src/locales/*`.
- **Lugar da seção:** nas configurações do bot, logo depois do acesso das pessoas, visível a quem usa o bot. O plano a punha no `ShareBotDialog`, mas esse diálogo não abre no modo servidor: só `AccessOverview` o abre, e ali ele não é mostrado.
- **Teste vermelho:** quem pode conceder adiciona e retira pessoa e bot conectado; quem só usa o bot vê a lista sem controles (D2); com `features.singleLine` desligada, a seção não aparece; o bot pessoal não mostra a seção; erro do servidor aparece e a lista volta ao que era; teclado e nome acessível.
- **Conferência:** 1440 e 390 px, claro e escuro.

### P15 — Provas de ponta a ponta e documentos

- **Arquivos:** novos `server/work-lines.e2e.test.ts` e `server/identity/bot-operators.e2e.test.ts`; charters dos quatro contextos tocados; `docs/pausing-bots.md`; registro, ledger e relatório da mudança.
- **Prova:** dois processos sem relação (um pedido e um lote) com o mesmo bot. Cada um encerra, volta e se lembra; nenhum lê o outro; um operador lê, orienta, pausa, assume e devolve; um administrador sem concessão não lê; reinício no meio; a Atividade mostra o bot como autor.

## Efeitos e segurança

- **Dados:** arquivo novo `work-lines.db` e uma tabela no `identity.db`, só acréscimo. Conversas existentes não são migradas.
- **Dependências, serviços e plugins:** nenhum novo. **Provedores reais:** nenhum.
- **Git:** commits locais por passo; push e PR conforme o `AGENTS.md`.
- **O que muda para quem usa:** assunto de canal que volta passa a se lembrar, por padrão. `disposable` mantém o comportamento atual.

## Verificação e entrega

**Ordem de entrega (I11):** a 82 entra na `main` pronta no servidor, com `features.singleLine` desligada. A [86](../../../changes/registro/2026-12-27-86.md) também entra com ela desligada. A linha única aparece ao usuário no último passo do roadmap, depois do P15 desta e do P15 da 81, que liga a chave e a retira do código ([decisão do usuário](../../../changes/decisions/2026-12-27-chave-da-linha-unica.md), 2026-12-27). O teste funcional da linha única pelo usuário acontece nesse momento; antes dele, dá para conferir a memória que continua, as 20 sessões e o bot como autor.

Testes focados de cada passo, `tc` e lint. O gate completo só roda quando o usuário pedir. Conferência na tela do P14 e do autor bot. A prova com modelo real, sobre a qualidade do estado curto e da revisão sem dados, fica para o ambiente funcional.

## Escolhas técnicas da executora

| Escolha | Motivo |
| --- | --- |
| Descartável é uma linha por sessão | reaproveita a limpeza de hoje e não cria um segundo ciclo de vida |
| Registro de linhas em arquivo próprio | o dos canais é recomeçado ao mudar de versão, e a memória contínua não pode depender dele |
| Operador no `identity.db` | concessão e auditoria na mesma transação |
| Operador lê por rota própria, sem ampliar a visibilidade geral | busca, avisos e atualização ao vivo não se abrem por engano, e toda leitura passa pelo registro |
| Situação pelo servidor, texto por modelo auxiliar | o quadro não depende de modelo e não carrega conteúdo |
| Sessão extra quando a linha está ocupada | responde sem interromper o trabalho, em qualquer motor |
| Revisão recebe só passos, sem dados | o dado não vaza porque não entra; a guarda é a segunda barreira |
| Chave de recurso só para frente e operadores | a memória pela chave e a capacidade já ajudam sem tela, e a 86 recebe o servidor provado |
| Limite conta trabalho, não conversa | quem fala com o bot nunca espera por trabalho alheio; a sessão extra é uma só por linha |
| Espera de uma hora vira urgente | sem isso, um fluxo de urgentes deixaria os outros sem vez |
| Atividade mostra só a camada da memória | o caminho de um arquivo pode revelar o assunto de uma pessoa |

## Riscos

- **Mistura de chaves** por erro no público. Resposta: função única, guarda que varre o código e prova com dois processos.
- **Texto de terceiro na frente do operador**, que tem poder de agir. Resposta: dado cercado, marca de fora e as confirmações da ADR 0022.
- **Referência da chave presa ao segredo dos canais.** Se `event-channels-key` se perde, as linhas não são reencontradas e a memória recomeça. A cópia de dados precisa levar os dois.
- **Custo do estado curto:** uma chamada por turno com trabalho. Medir no P5.
- **Memória da máquina com 20 sessões por bot.** Sem a porta de memória, o padrão continua limitado pela RAM.
- **Muitas conversas ao mesmo tempo:** as respostas não têm o teto das 20. Sem a porta de memória ligada, muitos contatos juntos podem pesar na máquina; a 84 precisa medir.
- **Revisão pobre:** só com os passos, pode aprender pouco. Medir com modelo real antes de ampliar a entrada.
- **Colisões:** número da ADR (a 85 corre em paralelo), versão do `identity.db`, `server/index.ts`, catálogo e idiomas.
