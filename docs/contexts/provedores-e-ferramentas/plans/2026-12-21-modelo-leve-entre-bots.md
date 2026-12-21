# Plano — modelo leve para consulta e aviso entre bots (2026-12-21-14)

[Spec](../specs/2026-12-21-modelo-leve-entre-bots.md) · [ADR 0018](../../../architecture/decisions/0018-modelo-leve-por-instancia.md) · [grilling](../../../../.superpowers/sdd/2026-12-21-14-modelo-por-tipo-de-turno/grilling.md) (Q416–Q421, Q442–Q446) · [decisões do plano](../../../changes/decisions.md#plano-da-21-14)

**Objetivo:** consulta e aviso recebidos por um bot com `lightPeerTurns` rodam no `lightModel` da instância dele, numa conversa de consulta própria, com queda para o modelo do bot e aviso. **Arquitetura:** a decisão de rota e a conversa de consulta moram em módulos novos de `server/host/`; `server/index.ts` só os chama em linhas que já existem; a queda reusa `QuickModelFallback`. **Stack:** a oficial; nenhuma dependência nova. **Restrições:** `server/index.ts` não ganha linha (catraca `scripts/testing/file-size-ratchet.test.ts`, e o charter o quer encolhendo); `server/store.ts` está no teto da catraca (2.246) e não cresce; `server/config.ts` tem 1.169 de 1.191; nenhum modelo real; nada liga a função por padrão.

Linhas conferidas na `main` em `011c5dec20`.

## Tarefas

Cada tarefa: teste vermelho primeiro, implementação mínima, testes focados verdes, commit `tipo(contexto): resumo (2026-12-21-14)` e linha no ledger.

### T1 — Contrato: `kind: "consult"` e `lightPeerTurns`

- Arquivos: `packages/phone-protocol/src/task-provenance.ts:9` (`kind?: "pair" | "work" | "consult"`, doc do novo valor); `shared/team-backup.ts:53` (enum); `src/state/store.tsx:263` (tipo espelhado); `packages/phone-protocol/src/wire.ts` (~`:330`, `lightPeerTurns?: boolean` no perfil do bot); `server/bot-profile.ts:43` e `:89` (lista de campos editáveis e `z.boolean().optional()`).
- Teste vermelho: no teste de `server/bot-profile.ts` (ou `server/routes/bot-patch.test.ts`), `PATCH` com `lightPeerTurns: true` grava e devolve; `"sim"` é 400; ausente vale desligado.
- Doc: nenhuma ainda.

### T2 — `lightModel` por instância

- Arquivos: `server/config.ts:221` (`lightModel: z.string().trim().min(1).max(500).optional()` em `instanceConfigSchema`, +1 linha); `server/routes/instances.ts` (no bloco do `PATCH /api/instances/:id`, junto a `replyWaitMinutes` em `:572`: aceitar `lightModel: string | null`, recusar 400 se não está em `registry.get(id).models.options`, limpar a recusa guardada ao salvar); o resumo da instância enviado à tela ganha `lightModel` e `lightModelRefused` (`src/state/store.tsx:470`).
- Autorização: `need("providers.manage", "/api/instances/*")` já cobre a rota (`server/identity/route-permissions.ts:298`); nenhuma linha nova.
- Teste vermelho: `server/routes/instances.test.ts` — grava, limpa com `null`, recusa modelo fora do catálogo, recusa sem `providers.manage` (403).

### T3 — Decisão da rota leve (módulo puro)

- Arquivo novo: `server/host/light-route.ts`, função `lightRouteFor(input)` → `{ selection: ModelSelection; label: string } | null`, sem IO. Entrada: modo (`consult`/`notify`/`work`), `modelTier`, destino em sala, `thread`, `answers`, `post`, resposta a quem pediu, `recipient.lightPeerTurns`, `recipient.modelSelection`, `lightModel` da instância, catálogo, recusados, `blockedUntil`. Esforço do bot só se `offeredEffortLevels` (`packages/phone-protocol/src/effort-levels.ts:10`) do modelo leve o oferece.
- Teste vermelho: `server/host/light-route.test.ts`, tabela com cada condição 1–5 da spec negada uma a uma (todas dão `null`) e o caso positivo para consulta e aviso; `model_tier: "default"` dá `null`.

### T4 — Conversa de consulta

- Arquivo novo: `server/host/consult-thread.ts`, `consultThreadFor(store, { recipientId, sender, fromThreadId, selection, sameAudience })`: acha a conversa viva `kind: "consult"` do remetente na mesma audiência com `modelSelection` igual a `selection`; fecha (`setTaskClosedBy`) a viva que tem outra seleção; senão devolve `undefined` e o chamador cria com `store.createTask(..., { kind: "consult", botId, name, threadId, at }, undefined, selection, folder.cwd, startedFor)` (`server/store.ts:2122`). Usa só métodos existentes do store (sem crescer `store.ts`).
- Conferir que `kind: "consult"` fica fora de `server/host/finished-work.ts:24-58` e `:217-271` (não arquiva com o resultado), de `server/store.ts:1977` (`workThread` só `work`) e de `server/legacy-work-threads.ts:20`; e que o reparo de `pair` (`server/store.ts:595-615`) não o toca.
- Teste vermelho: `server/host/consult-thread.test.ts` com o store em memória — reusa na mesma audiência, separa em outra, fecha e recria ao mudar a seleção, nunca devolve conversa de trabalho.

### T5 — `coordinate_bots` aceita `model_tier`

- Arquivos: `server/drivers/agents-catalog.ts:169-183` (propriedade `model_tier`, `enum`, descrição da spec); `server/drivers/agents-call.ts:255-276` (validar `optional("model_tier", "string")` em `light|default`, repassar `modelTier`, e a mensagem de uso de `:264`); `server/drivers/agents-blank-arguments.ts:11`; `server/coordinator.ts:10` (`modelTier?: "light" | "default"` em `CoordinateBotsCall`); `server/index.ts:11697`, `:11702` e `:11704` (schema zod, desestruturação e repasse, nas linhas existentes).
- Goldens: `server/drivers/agents-catalog-goldens/full.tools-list.json`, `bridged.tools-list.json`, `antigravity-cli.tools-list.json`, `profiles.json`, `bridged.profiles.json`, regravados com `UPDATE_AGENTS_CATALOG_GOLDENS=1` (`server/drivers/agents-catalog-wire.test.ts:3`), com o diff conferido (só a propriedade nova) e o `BUDGET_BASELINE` (`:93`) movido à mão pelo número medido. Conferir o orçamento de bytes do Antigravity (`server/tool-list-budget.ts`, `ANTIGRAVITY_CLI_TOOL_BUDGET`).
- Testes vermelhos: `server/drivers/agents-call.test.ts:665` (aceita `light`/`default`, recusa outro valor, repassa ao corpo); `agents-catalog-wire.test.ts` antes de regravar.
- Fora: `server/host/remote-teammate-handoff.ts` (colega em outro servidor) não repassa `model_tier`; a rota leve é só local.

### T6 — Rota leve no `coordinateHere`

- Arquivo novo: `server/host/light-peer-turns.ts`, `createLightPeerTurns({ store, configs, registry, refused, blockedUntil, audienceOf })` com `route(call, mode, recipient, sender, fromThreadId, room)` → `{ task?, selection, label } | null`, que junta T3 e T4. Construído em `server/index.ts` numa declaração existente (sem linha nova).
- `server/index.ts:11561` (escolha de `standing`) e `:11572-11575` (criação): quando a rota leve vale, `standing` é a conversa de consulta e a criação usa `kind: "consult"` e a seleção leve; `besideBusy` (`:11563`) não se aplica a ela (uma consulta espera a anterior na mesma conversa). O recibo (`:11611`) diz `runs on <label>`.
- Teste vermelho: `server/light-peer-turns.e2e.test.ts`, com o driver em memória de `server/testing/` — critérios 1, 2, 3, 4, 7 e 10 da spec; a regressão do critério 1 compara o corpo entregue com o de hoje.

### T7 — Queda para o modelo do bot

- Arquivo: `server/quick-model-fallback.ts`: `QuickRoute` ganha `reason?: "light"`; com ele, a queda vale também para o limite `model`, dito em `runtime.error` (`limit: "model"`) ou na rejeição do `sendTurn` (`TurnUsageLimitRefusedError`), sem `remember` e só antes de qualquer saída ou ferramenta do turno; a retenção fica em `limitTakeover.holdModel`, e a recusa vai para um conjunto próprio persistido (`refused-light-models.json`, ao lado do `refused-quick-models.json`), lido pela T3.
- `server/index.ts:6950`: o terceiro argumento de `quickFallback.sendTurn` passa a ser `quickModel ? {...} : lightPeer.fallback(threadId, bot, model)` na mesma linha; `onFallback` fecha a conversa de consulta e grava a linha de atividade (chave nova `server.lightModel.fellBack` em `src/locales/en.json` e `pt-br`, com `source-hashes.json` pelo gerador).
- Testes vermelhos: `server/quick-model-fallback.test.ts` (recusa com `reason: "light"`, limite `model`, limite `engine` sem queda, uma queda só); no e2e da T6, critérios 5 e 6 com a CLI falsa do Claude (`server/testing/fake-claude-cli.ts`) recusando o modelo.

### T8 — Tela do motor

- Arquivos: `src/components/EnginesSettings.tsx` (ou o editor de instância que ele abre; localizar o ponto do `displayName`), seletor "Modelo leve" com "Nenhum" e os modelos do catálogo, aviso de recusa; chamada ao `PATCH` da T2 pelo cliente existente; chaves em `src/locales/en.json` e `pt-br`.
- Teste vermelho: teste DOM ao lado (padrão `EnginesSettings.hidden-providers.dom.test.ts`): mostra, salva, limpa, mostra recusa; some para quem não tem `providers.manage`.
- Conferência na tela: Midnight e Daylight, larga e estreita, com Impeccable (DESIGN.md).

### T9 — Configuração do bot

- Arquivos: `src/components/bot-settings/LightPeerTurnsField.tsx` (novo, no padrão de `ReplyStyleField.tsx`) montado ao lado do `ReplyStyleField` em `src/components/bot-settings/SoulSection.tsx` (rótulo também em `src/components/bot-panel/SettingsPage.tsx:29`, se a página resumir o campo); `src/state/bot-patch-queue.ts` se precisar do campo; chaves i18n.
- Teste vermelho: DOM — liga e desliga; desabilitada com a explicação quando a instância do bot não tem `lightModel`.
- Conferência na tela como na T8.

### T10 — Casos de qualidade (depois do merge da 2026-12-21-15)

- Arquivos: `evals/quality/cases.json` (casos `chefe-consulta-leve` e `chefe-aviso-leve`), `evals/quality/profiles.ts` (perfil `chefe` com `lightModel` = Haiku 5.5 na instância e `lightPeerTurns` no Contador e na Redatora, só nesses dois casos; exceção à Q405 pela Q446), `evals/quality/checks.ts` (check `consultThread`: a resposta do Contador saiu de uma conversa `kind: "consult"` no modelo leve).
- Teste vermelho: `evals/quality/quality.test.ts` offline, motor roteirizado: cada caso produz métricas e o check acusa quando a consulta cai na conversa de trabalho.
- Nenhuma rodada com modelo real nesta tarefa; cada rodada pede autorização (Q446).

### T11 — Documentos de entrega

- Charter de Provedores e ferramentas: termo **Modelo leve**, índice da spec, do plano e da ADR 0018. Charter de Servidor e conversas: conversa de consulta em "Linguagem" e em "Não há conversa de equipe". `docs/verification/`: roteiro curto `light-peer-turns.md`. ADR 0018 para `accepted` só com o aceite do usuário. Ledger e relatório em `.superpowers/sdd/2026-12-21-14-modelo-por-tipo-de-turno/`.

## Fronteira com as vizinhas

Arquivos e funções que esta mudança toca: `server/index.ts` (`coordinateHere`, `:11542-11611`; rota `/api/internal/coordinate-bots`, `:11697-11704`; `sendTurn` do turno direto, `:6950`), `server/coordinator.ts` (`CoordinateBotsCall`), `server/host/work-thread.ts` (só leitura; nenhuma mudança prevista), os módulos novos `server/host/light-route.ts`, `consult-thread.ts` e `light-peer-turns.ts`, `server/quick-model-fallback.ts`, `server/drivers/agents-catalog.ts`, `agents-call.ts`, `agents-blank-arguments.ts` e os goldens, `server/config.ts`, `server/routes/instances.ts`, `server/bot-profile.ts`, `packages/phone-protocol/src/task-provenance.ts` e `wire.ts`, `shared/team-backup.ts`, a interface da T8 e T9 e `evals/quality/`.

- **2026-12-21-12 (reaproveitar a conversa nas delegações):** encosta direto. Ela mexe na escolha e na reutilização da conversa de trabalho (`workThreadFor`, `besideBusy`, `server/index.ts:11561-11575`, `store.createTask`) e na sessão nova do motor. Esta mudança põe um desvio antes dessa escolha. **Ordem:** a 14 antes da 12 (Q396 já a põe assim); a 12 rebaseia sobre o desvio e deve manter `kind: "consult"` fora da reutilização de trabalho. Não correm em paralelo.
- **2026-12-21-13 (janela de sala, `server/host/room-transcript.ts`, `room-sessions.ts`):** não encosta. A rota leve nunca vale em sala, e nenhum arquivo de sala é tocado. **Podem correr em paralelo.** Único ponto comum possível: `server/index.ts` em regiões distantes; conflito de texto improvável, resolvido no merge da `main`.
- **2026-12-21-17 (turno efêmero de sala no driver do Claude):** não encosta. Esta mudança não toca `server/drivers/claude.ts`; a conversa leve tem seleção fixa e só a queda relança o processo, uma vez, pelo caminho que já existe (`:875`). Pode tocar `server/testing/fake-claude-cli.ts` se a T7 precisar de um modo de recusa novo: se a 17 também mexer nele, quem entra depois rebaseia. **Podem correr em paralelo.**
- **2026-12-16-03 (catálogo de capacidades):** encosta nos goldens do `tools/list` (`server/drivers/agents-catalog-goldens/`) e no `agents-catalog.ts`. O prompt enxuto de consulta será um perfil dela (Q421), que precisará reconhecer a conversa `kind: "consult"`. **Ordem:** a 14 antes da 16-03 (Q396); a 16-03 regrava os goldens por cima. Não correm em paralelo na T5.

## Custo-benefício e menor corte

Nos quatro eixos do usuário:

- **Economia de tokens:** medido, os turnos de bot sem ferramenta são 18% do custo de bot no funcional, todos no Sonnet. Estimado, uma consulta de três chamadas em conversa nova custa ≈ US$ 0,12 no Sonnet 5.5 e ≈ US$ 0,007 no Haiku 5.5, ~94% a menos por consulta. A conversa própria também tira da conversa de trabalho o cache que consulta e aviso hoje reescrevem. Falta medir que parte dos 18% é consulta e aviso (o registro de uso da 2026-12-21-10 separa por conversa, e `kind: "consult"` passa a identificá-la) e o peso no limite da assinatura.
- **Qualidade:** não medida. O risco é a consulta sem o histórico de trabalho e o modelo menor. Mede-se pelos dois casos novos contra o `chefe-consulta` (Q446), com a função desligada até lá (Q420).
- **Latência:** não medida. Espera-se resposta mais rápida no modelo menor. Pesam contra a partida fria da primeira consulta por audiência e a queda (um turno a mais, raro). O `server/perf/engine-start.ts` já registra partida fria ou quente, e os casos medem a latência.
- **Custo de construir:** onze tarefas. O núcleo de servidor (T1–T7) é o grosso; as telas (T8–T9) são dois controles com i18n e conferência visual; T10–T11 são casos e documentos. Nenhuma dependência nova.

**Menor corte entregável:** T1–T7 e T11, com a T10 assim que a 2026-12-21-15 entrar. Sem as telas, a função continua utilizável pela API: o modelo leve se escolhe no `PATCH /api/instances/:id` (T2) e a chave do bot no `PATCH` do perfil (T1), que é como a referência de qualidade a liga. Como ela nasce desligada e só se liga depois da medida (Q420), as telas não fazem falta até o usuário decidir ligá-la. T8–T9 podem então ir num segundo PR, antes de ligar no funcional. Pelo AGENTS.md ("uma mudança, uma branch, um PR"), isso exige registrar as telas como mudança própria ou uma exceção do usuário. Se nenhuma das duas for aprovada, as onze tarefas vão num PR só.

## Efeitos e segurança

Sem migração, sem dependência, sem provider real, sem ambiente funcional, sem subagentes. Dados novos e opcionais: `instances.<id>.lightModel`, `lightPeerTurns`, `refused-light-models.json`. Git só o liberado pelo AGENTS.md depois do plano aprovado: commits na branch, push, PR em rascunho com `full-ci`, pronto uma vez.

## Verificação e entrega

- **Gate local:** `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` e os testes focados: os das T1–T10 mais `scripts/testing/file-size-ratchet.test.ts`, `index-route-ratchet.test.ts`, `internal-route-ratchet.test.ts`, `route-permission-ratchet.test.ts`, `server/drivers/agents-catalog-wire.test.ts` e `agents-bridge-wire.test.ts`. Testes amplos ficam no CI.
- **Catracas acionadas:** tamanho de arquivo (`server/index.ts` sem linha nova, `server/store.ts` sem crescer, `server/config.ts` dentro de 1.191); goldens do `tools/list`; i18n (`en`, `pt-br`, `source-hashes.json`).
- **Ponta a ponta pela fixture isolada** ([docs/verification/README.md](../../../verification/README.md), skill `verify-dmz`), com motor falso, porta temporária e `DMZ_DATA_DIR` temporário: dois bots no mesmo motor falso, `lightModel` salvo pela API, `lightPeerTurns` ligado no destinatário; `coordinate_bots` com `consult: true` cria a conversa `kind: "consult"` com o modelo leve (visto em `GET` da conversa e no feed); a segunda consulta reusa; com o motor falso recusando o modelo leve, a conversa mostra uma resposta só e a linha de aviso, e a consulta seguinte vai à conversa de trabalho.
- **Medida de qualidade:** depois do merge, uma rodada da 2026-12-21-15 com os dois casos novos e o `chefe-consulta`, só com autorização do usuário (custo previsto pelo runner).
- **Entrega:** ledger e relatório commitados, linha `entregue` na branch, PR pronto conforme [pull-requests.md](../../../changes/pull-requests.md).

## Medida com a referência de qualidade

- Casos que já cobrem consulta entre bots (branch da 2026-12-21-15, ainda sem merge): `chefe-consulta` (a Redatora pergunta ao Contador; o principal), `chefe-outro-departamento` e `chefe-delega` (o Chefe ou a Redatora podem escolher consulta ou trabalho) e `chefe-cadeia` (consulta dentro de delegação). Nenhum cobre aviso (`reply: "none"`) nem a função ligada.
- Falta: `chefe-consulta-leve` (T10), igual ao `chefe-consulta` com a função ligada no Contador, e `chefe-aviso-leve` (o Chefe avisa a Redatora de uma mudança de prazo; check `botSpoke` sem resposta de volta), ambos com o Haiku 5.5 como modelo leve (Q446).
- Comparação: `main` com a função desligada contra a mesma `main` com o perfil ligado; critério objetivo decide; três repetições só nos casos que mudarem (Q404). A função continua desligada em todo padrão até o usuário decidir com o resultado (Q420).
