# Plano — Demanda com ciclo de vida, despertar pelo servidor e quadros (2026-12-27-81)

**Aprovado pelo Chefe em 2026-12-27, por delegação do usuário** ([decisão](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md)). A U1 da spec foi decidida no mesmo dia, depois da resposta do usuário, e nenhum passo fica bloqueado por ela. Todos os passos estão liberados, conforme as dependências entre eles, da 82 e da 85. O P9 foi liberado pelo Chefe em 2026-12-28: esperava o corte nas automações criadas ou alteradas pelo mensageiro, que entrou no #892 e foi provado regra a regra no #912.

Mudança [2026-12-27-81](../../../changes/registro/2026-12-27-81.md). Spec: [2026-12-27-demandas-e-despertar](../specs/2026-12-27-demandas-e-despertar.md). ADR: [0036](../../../architecture/decisions/0036-demanda-retomada-pelo-servidor.md), aceita. Segue as decisões U1 a U5 da spec; o fim deste plano diz quais passos mudam se uma delas for revista.

**Objetivo:** todo pedido vira uma demanda que o servidor faz o bot retomar, com quadros que são visões de um registro só.

**Arquitetura:** `server/demands/` guarda o registro, as regras, o relógio e os comandos, em tabelas novas do `runtime.db`, na transação do ciclo que já existe. Linhas, sessões, fila, pausa e contagens vêm da 82; a operação do grupo entra no executor da 85. **Stack:** a do projeto, sem dependência nova.

## Restrições globais

- TDD: teste vermelho com a saída lida, implementação mínima, verde, commit. Motor falso e relógio falso; nenhum provedor real.
- `server/index.ts` não cresce: cada passo que o toca extrai pelo menos o que acrescenta. `server/runtime/runtime.ts` está em 987 linhas e também não cresce. Arquivo novo tem até 1.000 linhas.
- `Assignment` e o esquema dele não mudam. Migração só acrescenta.
- Tudo atrás de `features.singleLine`, da 82. Desligada: nenhuma demanda gravada, prompt e catálogo idênticos aos de hoje. Os testes a ligam. Ela fica desligada até o último passo do roadmap, depois do P15 da 82 e do P15 desta ([decisão do usuário](../../../changes/decisions/2026-12-27-chave-da-linha-unica.md), 2026-12-27).
- Código e comentários em inglês; documentos em PT-BR; textos em todos os idiomas de `src/locales`.
- Nenhuma palavra de processo específico. Os testes usam um pedido e um lote.
- Não tocar em agentes externos. Nenhuma ferramenta autoriza nem concede.
- Valores: título 120 caracteres; “o que falta” 400; origem 400; evidência 200; verificação padrão 24 h; perguntas 3, com 1, 3 e 3 dias; 3 despertares sem mudança; 10 demandas por turno; quadro 30 linhas e 3.000 bytes; ferramenta 1.500 bytes; página 50; poda das fechadas em 30 dias.

Comandos, um lote pequeno por vez: `TMPDIR=/var/tmp/dmz-t vt run <arquivos>`, `tc` e `vaga pnpm lint`. Commits `feat(servidor-e-conversas): … (2026-12-27-81)`.

## O que precisa existir antes

| De | Contrato consumido | Passos |
| --- | --- | --- |
| 82 P1 | `takesPlace`, `compareWaiting`, `Waiting` | P5 |
| 82 P2 a P5 | `lineFor`, `lineOfThread`, `openSession`, `endSession`, `SessionState`, `closeState` | P3, P5, P9 |
| 82 P7 e P8 | `reachLine`, `heldLine` | P5, P10 |
| 82 P9 | `boardFor`, `registerRoute`, `replyRoute`, `features.singleLine` | P3, P11, P13 |
| 82 P11 | `recordLine`, `countsOf` | P10 |
| 82 P12 | `mentionsKey` | P8 |
| 85 F9 e F10 | versão do `identity.db` depois da dela, rota de operação | P7 |

P1, P2 e P4 não dependem de nenhuma das duas e podem começar já. No P4, enquanto `registerRoute` não existe, o único canal aceito é a web. Se `features.singleLine` ainda não estiver na `main` quando o P3 começar, o P3 a cria com esse nome, avisando o Chefe, e a 82 a reaproveita.

## Pontos de atenção da revisão

| Falha provável | Resultado esperado | Passo |
| --- | --- | --- |
| o servidor cai entre decidir despertar e começar o turno | desperta uma vez ao voltar | P5 |
| a pessoa responde enquanto o despertar da mesma demanda começa | um turno só, com a resposta | P5 |
| o sim chega depois de a ação mudar de argumentos | a ação nova pede de novo | P6 |
| rotina que falha a cada cinco minutos | uma filha só no bot de recurso, com contagem | P8 |
| membro do grupo pede a demanda de uma chave isolada por id | recebe tipo, estado e dono, sem título, em toda rota e ferramenta | P10 |
| texto de fora com cara de compromisso | nenhuma demanda da pessoa | P12 |

## Passos

Marcas de arquivo disputado: **IDX** `server/index.ts`; **RP** permissões de rota; **LOC** `src/locales/*`; **AG** catálogo de ferramentas e goldens; **DB** `server/identity/db.ts`; **RT** `server/runtime-coordinator.ts`; **CTX** `server/turn-context.ts`.

| Passo | Em uma linha | Depende | Marcas |
| --- | --- | --- | --- |
| P1 | Registro e invariantes | — | — |
| P2 | Regras de estado, vínculo e tempo | — | — |
| P3 | Abrir e fechar com a execução | P1, P2, 82 | IDX RT |
| P4 | Preferências da pessoa e silêncio | — | IDX LOC |
| P5 | Despertar | P3, 82 | IDX RT |
| P6 | Retomar sem cartão | P5 | IDX |
| P7 | Bot de recurso e regra do grupo | 85 F10 | DB LOC |
| P8 | Perguntar, parar e subir | P4, P5, P6, P7 | LOC |
| P9 | Rotinas e canais | P5 | IDX |
| P10 | Comandos, leitura e rotas | P3, P6 | IDX RP |
| P11 | Quadro no prompt e ferramenta | P10 | IDX RP AG CTX |
| P12 | Compromisso e promessa | P10 | IDX LOC |
| P13 | Demanda de grupo e quadro da pessoa | P7, P10, P11 | — |
| P14 | Um relógio só para `check_back` e lembretes | P5, P11 | IDX RT |
| P15 | Provas de ponta a ponta, medidas e documentos | todos | — |

**Em paralelo:** P1, P2 e P4 começam juntos, sem arquivo em comum. O P7 corre ao lado de qualquer um, assim que a 85 liberar o banco. Depois do P5, P6 e P9 andam juntos. Depois do P6, P8 e P10 andam juntos. Depois do P11, P12, P13 e P14 andam juntos: só P12 e P14 dividem um arquivo, o IDX. O caminho mais longo é P1 → P3 → P5 → P6 → P10 → P11 → P13 → P15. Quem toca IDX, RT, RP, LOC ou AG junta uma por vez, também com a 82, a 84 e a 85.

### P1 — Registro e invariantes (R3 Q2, Q4; R4 Q1)

- **Arquivos:** novos `shared/demands.ts`, `server/demands/{store,invariants}.ts` e testes; `server/runtime/store.ts`, só para entregar a conexão e a transação a quem compartilha o banco.
- **Produz:**
  - `interface Demand { id; line: string | null; owner: string | null; unit: string | null; requester: DemandRequester; origin: Origin; owes: "bot" | "person" | "outside"; person: string | null; title: string; need: string; label: string; status: DemandStatus; reason: DemandReason | null; urgent: boolean; dueAt: number | null; nextCheckAt: number | null; asked: number; askedAt: number | null; idleWakes: number; quote: string; evidence: string; version: number; createdAt; updatedAt; closedAt: number | null }`;
  - `DemandStatus = "unassigned" | "active" | "waiting" | "authorization" | "stalled" | "done" | "unconfirmed" | "cancelled"`; `DemandReason = "question" | "no-answer" | "failure" | "limit" | "depends" | "accept"`; `DemandRequester = { kind: "person" | "bot" | "channel" | "routine" | "outside"; ref: string }`;
  - `openDemands(runtimeStore)`, com `insert`, `update(id, version, patch, event)`, `get`, `list(filter, page)`, `link`, `linksOf`, `addRun(demand, root)`, `demandsOfRun(root)`, `prune(before)`, `forgetLine(line)`, `forgetBot(bot)`; tabelas `demands`, `demand_events`, `demand_links` e `demand_runs`;
  - `checkDemands(store)`, usada por todos os testes seguintes.
- **Teste vermelho:** gravar e o histórico são uma transação, e o erro no segundo desfaz o primeiro; `update` com versão velha é recusado; demanda aberta sem data é recusada pela gravação; o histórico não aceita título nem texto; a poda leva fechada com mais de 30 dias e nunca aberta; apagar a linha leva só as dela; um `runtime.db` de hoje abre e mantém as execuções; o ciclo de hoje abre um banco que já tem as tabelas novas.

### P2 — Regras de estado, vínculo e tempo (R3 Q1, Q4, Q5; R4 Q1, Q2; R5 Q5)

- **Arquivos:** novos `server/demands/{rules,links}.ts` e testes. Funções puras, sem banco.
- **Produz:** `afterTurn(demand, end: TurnEnd, now): DemandPatch`, com `TurnEnd = { kind: "answered" | "asked" | "handed-on" | "refused" | "failed"; declared?: Declared; pending?: boolean }`; `close(demand, by: "bot" | "person" | "outside" | "server", evidence?): DemandPatch | Refusal`; `canLink(links, from, to, kind): boolean`; `onClosed(demand, links): Wake[]`; `byUrgency(a, b): number`; `isQuiet(demand): boolean`, verdadeiro para a que fechou no próprio turno.
- **Teste vermelho:** a tabela “Ao fim do turno” da spec, linha a linha; item pendente mantém em andamento; quem não deve o passo não fecha; sem evidência dá `unconfirmed`; segunda falha seguida dá `stalled` com `failure`, e um turno bom no meio zera; ciclo em `part` e em `depends` é recusado; a última parte acorda a mãe; dependência cancelada também acorda; urgente antes de prazo, prazo antes de chegada.

### P3 — Abrir e fechar com a execução (R3 Q1, R6 Q2) [IDX] [RT]

- **Arquivos:** novo `server/demands/lifecycle.ts` e teste; `server/runtime-coordinator.ts` (`beginTurn`, `endTurn`, `enqueue`); `server/index.ts` (montagem).
- **Consome:** P1, P2; `lineOfThread`, `lineFor`, `endSession`, `SessionState.pending` da 82.
- **Produz:** `onBegin(root: Assignment, hint?: { continues?: string }): string[]`, dentro da transação da execução; `onEnd(root, end)`; `demandsOfTurn(thread): string[]`.
- **Teste vermelho:** mensagem respondida no turno fecha e não sai em `list({ open: true })`; pergunta aberta espera a pessoa; a resposta do cartão continua a mesma demanda; repasse a outro bot abre filha com vínculo `part`, e a mãe espera; se a transação da execução falha, não há demanda; execução que vence em 72 h deixa a filha aberta; a etapa de uma meta de sala não abre demanda própria, porque a meta é uma só; fechar a última da sessão de trabalho a encerra, e a conversa principal nunca; chave de recurso desligada não grava nada.

### P4 — Preferências da pessoa e silêncio (L6, N1 a N4) [IDX] [LOC]

- **Arquivos:** novos `server/person-preferences.ts` e `server/app-settings/registry-preferences.ts` e testes; `server/app-settings/{registry,permissions}.ts`; `server/store.ts` e `server/app-settings/registry-bots.ts` (perguntas por bot); `src/locales/*`.
- **Produz:** `people/<pessoa>/preferences.json` (0600) com `{ quiet?: { from; to } | "off"; channel?: string }`; `quietUntil(person: string, at: number): number | null`, que a 97 também usa; entradas `profile.quietHours` e `profile.preferredChannel` em `SELF_SETTINGS`; `bots.settings` ganha `followUps: { max: 0..5; days: number[] }`.
- **Teste vermelho:** sem escolha, 23h está em silêncio e 8h não (U5); intervalo que passa da meia-noite; mudança de horário de verão; `off` nunca silencia; fuso da última visita e, sem ele, o do servidor; só a própria pessoa muda, na conversa privada dela; turno que leu conteúdo de fora é recusado; canal não cadastrado é recusado, com os nomes dos que há; arquivo ilegível vale como sem escolha, avisa e não é sobrescrito.

### P5 — Despertar (R3 Q4) [IDX] [RT]

- **Arquivos:** novos `server/demands/{clock,wake-prompt}.ts` e testes; `server/runtime-coordinator.ts`; `server/index.ts` (montagem).
- **Consome:** `startDueTimer`, `heldLine`, `BotHolds`, `openSession`, `takesPlace("work")`, `compareWaiting`.
- **Produz:** `createDemandClock(deps): { poke(): void; stop(): void }`; `wakeNow(demandId, why: "answer" | "dependency" | "edited" | "authorized" | "resumed")`; `wakePrompt(demands: Demand[]): string`.
- **Teste vermelho:** vence e começa um turno; cinco vencidas da mesma linha, pessoa e origem dão um turno, e doze dão dois; pessoa ou origem diferentes na mesma linha dão turnos separados, porque um turno age por uma pessoa só e juntar daria a um pedido a autoridade de outra ou a marca de fora; duas linhas, dois turnos; bot pausado, linha pausada e linha assumida esperam e despertam depois; execução viva não desperta; a queda antes da transação desperta uma vez ao voltar, e depois dela não repete; dez dias desligado dão um despertar por demanda; sem data declarada, 24 h; terceiro despertar sem mudança dá `stalled` com `limit`; a resposta que chega junto entra no mesmo turno; com 20 trabalhos ocupados, espera na ordem de urgência e prazo; pessoa desativada para a demanda; texto de fora vai cercado e o turno fica marcado.

### P6 — Retomar sem cartão (R3 Q6; U1 e U2 da spec) [IDX]

- **Arquivos:** novo `server/demands/authority.ts` e teste; `shared/mandate.ts` e `server/host/{mandate,mandate-store}.ts` (assunto `demand`); `server/{mandate-gate,mandate-requests}.ts` só se o teste mostrar porta sem cobertura; `server/index.ts`.
- **Consome:** `unattended`, `ask`, `PendingAction`, a impressão da ação de `mandate-action.ts`.
- **Produz:** `subject.kind: "demand"`, com a autoridade calculada na hora (pessoa ∩ dono ∩ bot) e “esperar” sem prazo; `authorize(demandId, by: string, answer: "yes" | "no"): Result`.
- **Teste vermelho:** nos níveis perguntar, edições, automático e total, um turno despertado nunca cria cartão, também para as rotas que têm cartão próprio; o que o nível permite acontece; o resto vira `authorization` com o resumo e sem argumentos em disco; o sim abre um turno em que só aquela ação passa, uma vez, e com argumentos diferentes pede de novo; o não segue sem ela; o sim do humano do bot de recurso que não é a pessoa nem o responsável é recusado; permissão retirada antes do despertar vale; demanda de automação usa o mandato dela; pedido de pessoa presente continua abrindo cartão; a pendência resiste ao reinício.
- **Vizinhança:** a [74](../../../changes/registro/2026-12-27-74.md) trata o sim tardio das automações. Se entrar antes, este passo reutiliza o turno dela.

### P7 — Bot de recurso e regra do grupo (R6 Q3b, R5 Q2; U3 da spec) [DB] [LOC]

- **Arquivos:** novo `server/identity/unit-work.ts` e teste; `server/identity/db.ts` (versão seguinte à da 85); `shared/org.ts`, `server/studio/operations.ts`, `server/host/org-host.ts`, `server/org-setup-requests.ts`, `server/drivers/agents-group-tool.ts`, `shared/identity/audit-events.ts`, `server/unit-context.ts`, `src/locales/*`.
- **Produz:** tabela `org_unit_work (unit_id, resource_bot_id, resource_person_id, pick, types)`; operação `set_group_work` por tela e por bot, com desfazer; `resourceOf(unitId): { bot: string; person: string } | null`, com herança do grupo acima; `workLine(botId): string`, a linha das instruções; aviso `no-resource` no resultado das operações que montam a equipe.
- **Teste vermelho:** só quem gerencia o grupo muda; bot de fora do ramo e bot pessoal são recusados; vazio herda do grupo acima; pessoa vazia dá quem responde pelo grupo; bot apagado ou movido deixa o campo sem efeito e o aviso volta; a auditoria está na mesma transação; a linha das instruções muda com o campo e não existe sem ele; `move_bot` e `create_group` avisam sem impedir; desfazer devolve o valor anterior; banco da versão anterior migra sem perder nada.
- **Catálogo:** a ferramenta de grupos muda de bytes; quem fizer o P7 junta os goldens antes ou depois do P11, nunca ao mesmo tempo.

### P8 — Perguntar, parar e subir (R3 Q5; R6 Q3, Q3a; I8; U4 da spec) [LOC]

- **Arquivos:** novos `server/demands/{follow-up,escalate}.ts` e testes; `src/locales/*`.
- **Consome:** `quietUntil`, `resourceOf`, `mentionsKey`, `wakeNow`, `replyRoute`.
- **Produz:** `nextAsk(demand, settings, now): { at: number } | "stop"`; `escalate(demand): string | null`, o id da filha.
- **Teste vermelho:** três perguntas, com 1, 3 e 3 dias, e depois `stalled`; quem cai no silêncio sai no fim dele e o espaço conta dali; a resposta zera; `followUps.max` 0 para sem perguntar; três demandas da mesma pessoa saem numa mensagem; destino de uma pergunta por vez segura as outras sem contar; parada, falha e autorização abrem filha no bot de recurso; a filha traz tipo, estado e motivo; o texto com valor da chave não vai; a resposta da filha desperta a original; a filha sem resposta deixa as duas paradas; a demanda do próprio bot de recurso não sobe; bot pessoal e grupo sem recurso não abrem filha; cinquenta falhas da mesma automação pelo mesmo motivo dão uma filha com contagem 50.

### P9 — Rotinas e canais (R6 Q1, Q2) [IDX]

- **Arquivos:** novo `server/demands/automation-source.ts` e teste; `server/routines.ts`, `server/routine-waits.ts`, `server/host/event-channel-wake.ts`, `server/index.ts`.
- **Teste vermelho:** a execução abre demanda com o responsável como pessoa; terminada, a sessão encerra; a pergunta que vence encerra a execução como hoje e a demanda continua, e a resposta depois disso retoma na mesma sessão; a execução seguinte não fecha a anterior; o evento de um assunto com demanda esperando alguém de fora a continua; o fim do assunto no fluxo a fecha com o evento como evidência; o rótulo vem da configuração, nunca do evento; aviso repetido não abre outra; o registro da execução e os avisos ao responsável não mudam.

### P10 — Comandos, leitura e rotas (R4 Q3, Q6; R5 Q1, Q4, Q7) [IDX] [RP]

- **Arquivos:** novos `server/demands/{commands,view,counts}.ts`, `server/routes/demands.ts` e testes; `server/bot-visibility.ts`, `server/identity/route-permissions.ts`, `shared/identity/audit-events.ts`, `packages/phone-protocol/src/demands.ts` e uma linha existente de `wire.ts`; `server/index.ts`.
- **Produz:** `runDemand(who: Asker, command: DemandCommand): Result`, o único caminho de mudança; `seen(who: Asker, demand): "all" | "outline" | null`, a única porta de leitura; `boardOf(who, scope: { kind: "me" | "bot" | "unit"; id? }, page)`; `demandCounts(botId, since)`; as rotas da spec.
- **Teste vermelho:** tela e bot, pelo mesmo comando, deixam o mesmo registro; matriz de leitura com dono, operador, membro do grupo, responsável, administrador e pessoa sem relação, em cada rota: nenhum título em `outline`, e 404 no nada; demanda de bot pessoal não existe para mais ninguém, nem nas contagens do setor; vínculo entre chaves sem operar é recusado; ler o conteúdo de outra chave grava antes, como na 82; duas mudanças com a mesma versão, uma vence e a outra recebe 409; desfazer volta o estado anterior; o quadro ao vivo só tem `kind`; as contagens batem com o livro de uso; catracas de rota, de efeito em leitura e de tamanho verdes.

### P11 — Quadro no prompt e ferramenta (R5 Q6, R4 Q4) [IDX] [RP] [AG] [CTX]

- **Arquivos:** novos `server/demands/prompt.ts`, `server/drivers/agents-demands-tool.ts`, `server/routes/internal-demands.ts` e testes; `server/drivers/{agents-catalog,agents-catalog-profile,agents-call}.ts` e goldens; `server/{action-class,turn-context,turn-taint}.ts`; `server/work-lines/board.ts`; `server/identity/internal-route-permissions.ts`; `server/index.ts`.
- **Produz:** `demandBoard(thread, asker): string`; ferramenta `demands({ action: "list" | "read" | "open" | "update" | "close" | "same" | "assign" | "take" | "link" | "undo", … })`.
- **Teste vermelho:** sem demanda, zero byte; chave de recurso desligada, prompt e catálogo idênticos; vai na parte variável; 40 abertas dão 30 linhas, com a conta do resto; 3.000 bytes no máximo; sessão isolada só vê a própria chave; na frente do operador, outra chave sem título; o líder vê as do grupo só na linha do grupo; a sessão que tem demanda não se repete no quadro da 82, e a soma é 30; `same` junta a demanda do turno a outra da mesma linha; `authorize` não existe; ler outra chave marca o turno; a ferramenta cabe em 1.500 bytes.

### P12 — Compromisso e promessa (R3 Q3, I2) [IDX] [LOC]

- **Arquivos:** novo `server/demands/commitments.ts` e teste; `server/memory-capture.ts` (`capturePrompt`, `parseCandidates` e a proteção de hipótese, exportada), `server/memory-upkeep.ts`, `server/index.ts`, `src/locales/*`.
- **Produz:** a leitura devolve também `commitments: { by: "person" | "bot"; quote; what; due? }[]`; `acceptCommitment(item, turn): Demand | null`.
- **Teste vermelho:** “até sexta eu mando a planilha” dá demanda da pessoa, com a frase, prazo e a linha com Desfazer; “se der, eu mando” não dá; frase que não está na mensagem é recusada; frase de contato, grupo ou trecho colado de fora não dá; a promessa do bot reabre a demanda do turno; o que o bot já registrou não duplica; sala não captura; a entrada da chamada cresce no máximo 400 bytes e não há chamada nova.

### P13 — Demanda de grupo e quadro da pessoa (R4 Q4; R5 Q1 a Q3)

- **Arquivos:** novos `server/demands/{assign,group-line}.ts`, `server/host/demand-groups.ts`, `server/demands-group.e2e.test.ts` e testes; `server/demands/{clock,commands,lifecycle,view,wake-prompt}.ts`; `server/host/{demand-board-host,demand-wakes,demands-host,internal-turn-gate}.ts`; `server/index.ts`. `pickBot` ficou onde estava.
- **Por onde o líder recebe o que atribuir** (decisão do Chefe de 2026-12-28): numa sessão própria, fora da sala, de linha com a audiência fechada que contatos e grupos de fora já têm. Spec, seção 9.
- **Consome:** `coordinatorsOf`, `membersOf`, `pickBot`, `reachable`, `org_unit_work`.
- **Teste vermelho:** com líder, ele é despertado e atribui; o líder que não atribui até a verificação perde a vez para a regra; `load`, `order` e `type` escolhem quem a spec diz; pausado ou fora do alcance de quem pediu não recebe; sem apto, fica sem dono e tenta de novo; dois membros que pegam ao mesmo tempo, um consegue; trocar o dono muda a linha e não leva notas; o quadro do setor soma os grupos abaixo; o bot pessoal lista o que a pessoa tem em outros bots, só na conversa privada dela, e nenhuma demanda alheia.

### P14 — Um relógio só (R3 Q4) [IDX] [RT]

- **Arquivos:** `server/host/{check-backs,check-back-host}.ts`, `server/routes/check-backs.ts`, `server/wait-host.ts`, `server/runtime-coordinator.ts` (`remind`), `server/index.ts` e testes.
- **Teste vermelho:** com a chave ligada, `check_back` grava a próxima verificação da demanda do turno e nada no arquivo antigo; os retornos que já estavam nele disparam uma vez; a pessoa recebe um lembrete, não dois; `wait_until` vencida desperta a demanda; com a chave desligada, os testes atuais dos três seguem verdes sem alteração.

### P15 — Provas de ponta a ponta, medidas e documentos

- **Arquivos:** novos `server/demands.e2e.test.ts` e `server/demands-escalation.e2e.test.ts`; charters de Servidor e conversas, Provedores e ferramentas e Identidade e acesso; `docs/runtime-contract.md`, `docs/proactive-routines.md`, `docs/approval-levels.md`; nota de emenda na ADR 0021; registro, ledger e relatório.
- **Prova:** com o mesmo bot, um pedido de pessoa e um lote de rotina. Cada um fica pendente, o servidor reinicia, desperta, pergunta três vezes, para, sobe ao bot de recurso, recebe a resposta e fecha com evidência. Nenhum aparece no conteúdo do outro. Ninguém abre a tela em nenhum momento.
- **Medidas, no relatório:** bytes do quadro com 0, 10 e 30 demandas; bytes da ferramenta; tempo da abertura e do fechamento por turno com 10.000 demandas; despertares por dia num cenário de 200 abertas.

### Passo final do roadmap — ligar `features.singleLine`

Emenda do Chefe de 2026-12-29, revisável pelo usuário. Vale para a 81 e a 82, que dividem a chave. **Nenhum goal nem executora liga a chave:** o passo só começa com o sim do usuário, dado para isto.

- **Depende, nesta ordem:** (a) todo o roadmap na `main`; (b) gate completo com build, verde e lido; (c) o teste do usuário com a chave ligada só no ambiente funcional. Somam-se as duas condições de 2026-12-28 no [registro](../../../changes/registro/2026-12-27-81.md) e as do relatório da mudança.
- **Faz:** liga para todos e retira a chave do código, com os testes do caminho desligado.
- **Teste vermelho:** configuração sem a chave tem quadro, demandas e operadores; a chave antiga gravada é ignorada; não resta leitura de `singleLine` no código.
- **Desfazer:** depois da retirada, só revertendo a entrega.

## Efeitos e segurança

- **Dados:** quatro tabelas novas no `runtime.db`, uma no `identity.db` e um arquivo por pessoa que definir preferência. Só acréscimo; nada existente é migrado ou apagado.
- **Dependências, serviços e plugins:** nenhum novo. **Provedores reais:** nenhum.
- **Git:** commits locais por passo; push e PR conforme o `AGENTS.md`.
- **Se for preciso voltar:** desligar `features.singleLine` para tudo; as tabelas ficam, sem uso.

## O que muda se uma decisão for revista

| Pergunta da spec | Passos afetados |
| --- | --- |
| U1, autoridade ao retomar | P6, e a ADR 0036 é reescrita |
| U2, quem autoriza | P6 |
| U3, humano do bot de recurso | P7 |
| U4, espaço das perguntas | P4 e P8, só os valores |
| U5, silêncio padrão | P4, só o valor |

## Verificação e entrega

Testes focados de cada passo, `tc` e lint. O gate completo só roda quando o usuário pedir. A 81 entra na `main` com a chave desligada, e o teste pelo usuário acontece quando ela for ligada, no último passo do roadmap; as telas do quadro chegam na [87](../../../changes/registro/2026-12-27-87.md). A qualidade com modelo real (declarar o passo, reconhecer promessa e compromisso, não cobrar demais) fica para o ambiente funcional, com as medidas dos riscos da spec.
