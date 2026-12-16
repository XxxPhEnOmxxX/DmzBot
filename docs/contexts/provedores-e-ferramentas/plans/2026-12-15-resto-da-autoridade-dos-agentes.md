# Plano — Resto da autoridade dos agentes

Mudança 2026-12-14-28 (feature), o resto da 2026-12-13-05 ([Q329](../../../changes/decisions.md#q329-divisao-da-05)). Spec: a [da 05](../specs/2026-12-13-autoridade-dos-agentes.md), com a Emenda da Q329 e as emendas da seção seguinte; [ADR 0012](../../../architecture/decisions/0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md); [ADR 0016](../../../architecture/decisions/0016-somente-modo-servidor.md). Decisões: Q354 a Q358 ([decisions.md#q351-a-q358](../../../changes/decisions.md#q351-a-q358)) e Q360 ([#q359-e-q360](../../../changes/decisions.md#q359-e-q360)), no [grilling da 14-26](../../../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/grilling.md). Plano de origem: o [da 05](2026-12-13-autoridade-dos-agentes.md), tarefas 5 a 10, 16 a 22.

**Objetivo:** ligar no servidor o que a 05 reduzida deixou pronto e sem efeito, e terminar o resto dela: recusa e Auditoria por falta de permissão, nível “perguntar”, leitura de conversas pelo agente, runtime externo, rotinas e webhooks com autor, caixa e broker obrigatórios na partida, instâncias sem cobertura recusadas, rotas da rede, telas da trilha B, e2e e documentos. Sem nenhum ramo de modo: depois da 2026-12-14-26, há um modo só.

**Arquitetura aprovada:** a da spec da 05 e da ADR 0012, com as emendas abaixo. Nenhuma decisão nova aqui; um desvio volta à spec antes de continuar.

**Insumo com arquivos e linhas** (scratch local, fora do Git pelo AGENTS.md; abra no checkout principal): insumo-14-28.md (`.superpowers/sdd/2026-12-14-26-retirar-modo-local/insumo-14-28.md`), base `main` `0fde5c7f9b` e a ref da 05 em `147b57d269`. As linhas deslocam depois da 05, da 13-06 e da 14-26: servem para achar, não para editar às cegas.

## Emendas à spec da 05 que este plano aplica

Todas vêm de decisão já tomada. A spec da 05 continua valendo no resto.

| Ponto da spec da 05 | Como fica | Fonte |
| --- | --- | --- |
| Tarefa 7: as quatro checagens `admin` | Entram no 4b.4 da 14-26: `canManageCommandAllowlist` e o arquivo fora das pastas com `bots.trust`; o cartão de MCP com `connectors.manage`, e também `bots.trust` quando o MCP é por comando | Q354 |
| Tarefa 7: o cartão de configuração de equipe | `bots.manage`, e também `bots.trust` quando a operação toca campo de confiança (`botFieldsNeedTrust`). **A Q119 mudou só nesse cartão.** Também no 4b.4 | Q360 |
| Chave “age como o dono” (`actsAsOwner: false`, `mayActAsOwner: false` na leitura, 403 ao marcar) | O código sai no 4b.4: rota de marcar, cerca, leitura e `actsAsOwner` do `BotApiManager`. O campo gravado é ignorado. Não há leitura `false` a entregar; a interface só perde o bloco | Q355 |
| “O modo local não muda” (critério de aceite 9 e os testes “modo local sem mudança” de cada tarefa) | Sem objeto: não há modo local | ADR 0016 |
| Escopo `admin`, `ownerOrAdmin`, `REMAINING` da catraca `admin` | Sem objeto: o 4b.4 converte tudo a `may(auth, "<permissão>")` e tira a catraca | 4b.4 |
| Auth do turno | `RequestAuth` com `kind: "turn"`, sem `scopes` nem `trust`; fecha [#turno-com-trust-service](../../../changes/decisions.md#turno-com-trust-service) | 4a.1 |
| “A versão anterior lê os campos novos” (tarefas 10 e 15) | Sai; os campos seguem aditivos e opcionais | [#05-sem-compatibilidade](../../../changes/decisions.md#05-sem-compatibilidade) |
| Rotina com lar cujo autor perde a permissão | Pausa e continua vista só pelo autor; quem tem `bots.manage` recebe só um aviso sem conteúdo e não a assume; volta sozinha com o autor | [Q221](../../../changes/decisions.md#planos-da-14-15-e-14-16-e-q221) |
| Instâncias por assinatura | Recusadas no servidor até a 2026-12-14-27, que as religa provedor a provedor (falha fechada) | Q357 |
| Verificação do usuário | Na VM da 2026-12-12-09, com release de teste | Q358, Q338 |

## Restrições globais

- **Ordem (Q356):**
  - as trilhas A e C começam depois do merge do PR 4b da 2026-12-14-26 e correm em paralelo com os passos 6a, 5 e 6b dela;
  - a trilha B e a Tarefa 22 (documentos) começam depois do merge do passo 7 da 14-26;
  - a 2026-12-14-27 começa depois desta.
- **Pré-condições,** conferidas na Tarefa 0; se uma falhar, o executor para e reporta:
  - `git grep -n "readServerMode\|SERVER_MODE\|PER_PERSON\|SEPARATES" -- server shared` sem resultado de código;
  - `scripts/testing/admin-scope-ratchet.test.ts` não existe, e `git grep -n "scopes.includes(\"admin\")\|ownerOrAdmin(\|mayOrAdminScope(" -- server` não acha nada;
  - `git grep -n "kind: \"turn\"" -- server/request-auth.ts` acha o auth do turno;
  - `git grep -n "botApiAsOwnerAvailable\|actsAsOwner" -- server shared` não acha código;
  - os módulos da 05 existem com os nomes do insumo: `serverModeBoxRefusal`, `serverModeBoxEnv`, `testBoxHook`, `RELEASE_BUILD_DEFINE`, `serverModeRefusalOf`, `trustTurnBearers`, `agentPermissionRefusal`, `authorOrigin`, `openDestinationsLog`, `decideAgentNetwork`, `parseDestination`.
- **Git:**
  - Branch `dev/2026-12-14-28-resto-da-autoridade-dos-agentes` (trilha A), saída da `main` depois do merge do 4b. Branches auxiliares só locais: `...-caixa` (trilha C) e `...-interface` (trilha B), cada uma num worktree próprio em `.claude/worktrees/`.
  - Dois PRs (Q375): **P1** com as trilhas A e C e a Tarefa 20; **P2** com a trilha B, as tarefas 21 e 22 e o fechamento.
  - Commits `tipo(contexto): resumo (2026-12-14-28)`, autoria Isaque Gonsalves <isaquegonsalves00@gmail.com>, sem coautoria.
  - `gh` sempre com `--repo XxxPhEnOmxxX/DmzBot`. Merge pela ADR 0006, com o APROVADO do #8.
- **Máquina:** no máximo três executores rodando testes ao mesmo tempo ([decisions.md#tres-executores-com-testes](../../../changes/decisions.md#tres-executores-com-testes)), com `--maxWorkers=2`; um servidor por vez por executor; sem subagentes. A suíte inteira roda no GitHub Actions; na máquina, os testes focados do que foi tocado. Os `*.linux.test.ts` só rodam no job `bot-box`.
- **Sem:** dependência nova, migração, leitura de dado antigo, serviço real, segredo real. Dados sintéticos `@acme.test`, motor falso, caixa e broker falsos do gancho, portas temporárias.
- **Um modo só:** nenhum `if` de modo, nenhum teste “o modo local não muda”. A permissão de uma pessoa é `may(auth, "<permissão>")`; a de um turno, `mayTurn(capacidade, permissão)`.
- **`server/index.ts` não cresce:** a catraca de tamanho fixa o valor que a `main` trouxer depois do 4b. A lógica nova vai para módulos em `server/host/`, `server/identity/`, `server/bot-box/` ou `server/routes/`; o `index.ts` só liga as peças. A tarefa que baixa o arquivo baixa o valor da catraca no mesmo commit.
- **Catracas:** toda linha mudada em `server/identity/route-permissions.ts` ou `internal-route-permissions.ts` passa em `route-permission-ratchet` e em `route-gate.test.ts`.
- **Catálogos:** chave nova em `en.json` e `pt-br.json`, depois `node scripts/generate-locale.mjs --record-hashes` e `pnpm i18n:check`.
- **TDD:** o teste vermelho é escrito e rodado antes da implementação, e o commit diz no corpo qual falhou antes. Uma retirada pura não ganha teste de ausência.
- **Greps:** `git grep`, porque os worktrees em `.claude/worktrees/` têm cópias antigas.
- **Dúvida fora do plano:** o executor para e descreve ao orquestrador, com evidência. Não escolhe alternativa.
- **Ledger:** `.superpowers/sdd/2026-12-14-28-resto-da-autoridade-dos-agentes/ledger.md`, uma seção por tarefa, com os vermelhos vistos antes, os verdes, os desvios e a revisão do orquestrador.

## Trilhas e donos de arquivo

| Trilha | Dona de | Tarefas, em ordem |
| --- | --- | --- |
| A, servidor | `server/index.ts`, `server/identity/`, `server/routes/`, `server/host/` (exceto `browser.ts`), `shared/`, `server/routines.ts`, `server/webhooks.ts`, `server/webhook-ingress.ts`, `server/read-and-draft.ts`, `server/drivers/agents-call.ts`, `server/external-runtime.ts`, `server/chat-notices.ts`, `scripts/testing/` (catracas) e, só na Tarefa 5, as chaves `chat.notice.agentPermission` e do grupo `agents` nos catálogos | 0, 5, 9, 8, 10, 6, 17, 16d (quando a C entregar), 20 |
| C, partida e caixa | `server/bot-box/`, `server/credential-declaration.ts`, `server/registry*.ts`, `server/routes/instances.ts`, `server/drivers/local-inject.ts` e os drivers que o chamam, `server/testing/`, `scripts/control-dmz.ts`, `scripts/verify-data.ts`, `server/dev-server.ts`, `scripts/smoke-packaged-server.mjs`, `.github/workflows/` | 16a, 16b, 16c, 20b |
| B, interface | `src/`, `src/locales/`, `DESIGN.md`, `identity-preview.html` | B.1 a B.4, depois do passo 7 da 14-26 |

**Pontos de encontro:**
1. **C → A, cedo.** Com 16a, 16b e 16c aprovados, o orquestrador junta a `...-caixa` na branch da A (`git merge`), e a A faz a 16d no intervalo seguinte, antes da 17 se possível. Mostra o efeito da caixa obrigatória no CI antes do resto.
2. **Rotas da tabela.** As linhas de `route-permissions.ts` que a C precisa (rotas de login por assinatura `off`) a C lista no ledger, e a A as aplica na 16d. A C não toca a tabela.
3. **B → A.** A B junta depois do merge do P1 (tarefas 5, 10, 16 e 17 na `main`), numa branch nova saída da `main`; ver “PR P2”.

## PR P0 — Tarefa 10 antes do 4b da 14-26

**Estado:** proposta, à espera de aprovação. Origem: [#respostas-antes-do-4b](../../../changes/decisions.md#respostas-antes-do-4b). Vale a Tarefa 10 abaixo, com estas diferenças; aprovada, ela sai do P1.

| Ponto | Como fica no P0 |
| --- | --- |
| Pré-condições da Tarefa 0 | Não se aplicam: o modo local ainda existe. Toda regra nova vale só no modo servidor (`identity` presente), e o 4b retira a condição |
| Modo local | Não ganha autor, pausa nem aviso; um teste por tipo de item o confirma |
| Tela | Uma mudança só: “Retomar tudo” pula item com `pausedReason`, para ninguém assumir rotinas sem querer. Motivo da pausa e texto do botão ficam na trilha B. Até a trilha B, a leitura da API responde `enabled: false` num item pausado por autoridade, e o botão de reativar de hoje, que já envia `enabled: true`, é o “Reativar e assumir” |
| Eventos de app | Entram: usam `webhooks.create`, como os webhooks, e hoje também agem sem pessoa |
| Auditoria | Só os ids `agents.work-paused`, `agents.work-resumed` e `agents.work-taken`; o resto do grupo `agents` fica na Tarefa 5 |
| Rotina de meta de sala | Depende da 2026-12-16-07, porque o passo de meta perde a pessoa; fora do P0 |
| Tamanho dos arquivos | A regra vai para um módulo novo em `server/host/`; `server/index.ts` e `server/routines.ts` só ligam as peças |

**Passos,** cada um com teste vermelho antes e commit próprio:
1. `createdBy` na criação, pela pessoa ou pelo agente movido por ela, e `authorOf`; o turno age pelo autor.
2. Pausa antes do disparo e na mudança de perfil ou de estado da pessoa; item sem autor pausado com `no-author`; volta sozinha.
3. Reativar é assumir; rotina privada não é assumida (Q221).
4. Avisos e Auditoria.
5. E2e no modo servidor: a rotina do Diego cria um bot com as permissões dele; sem `routines.create`, pausa; com a permissão de volta, roda.

**Entrega:** branch `dev/2026-12-14-28-autoria-de-rotinas`, saída da `main`, um PR com `full-ci`, ledger e relatório. A linha da 2026-12-14-28 segue `em andamento` depois do merge. Pode correr em paralelo com o 3c e o 3d; entra antes do 4b. Sem migração nem dependência nova: os campos são opcionais.

## PR P1 — servidor e caixa (trilhas A e C)

### Tarefa 0: base e conferência (orquestrador)
- [ ] Criar a branch e os dois worktrees das trilhas A e C a partir da `main` com o 4b.
- [ ] Conferir as pré-condições das “Restrições globais”; o resultado vai ao ledger.
- [ ] Ledger aberto com: a tabela de emendas deste plano; a Tarefa 7 da 05 marcada “absorvida pelo 4b.4 (Q354, Q355, Q360)”, com o commit do 4b.4 que a fez; a lista do que a 14-26 tirou e que as tarefas abaixo não tocam mais.
- [ ] Registro: a linha da 2026-12-14-28 em `docs/changes/README.md` passa a `em andamento`, sem “chave age como o dono” na descrição, com o link deste plano.
- [ ] Commit `docs(changes): 2026-12-14-28 em andamento, com ledger (2026-12-14-28)`.

### Tarefa 5 (A): recusa por falta de permissão e grupo `agents` da Auditoria
Primeira da trilha A: a 10, a 17 e a B dependem dela.

**Arquivos:**
- novos `server/host/agent-denials.ts` e `server/host/agent-denials.test.ts`;
- `shared/identity/audit-events.ts` e o teste: o grupo `agents` em `AUDIT_GROUPS`, com os seis eventos (`agents.denied`, `agents.network-changed`, `agents.network-denied`, `agents.work-paused`, `agents.work-resumed`, `agents.work-taken`), de uma vez;
- `server/identity/audit.ts` e o teste: os eventos na cadeia de hash; `details` nunca leva conteúdo de conversa, chave, e-mail nem caminho de URL;
- `server/chat-notices.ts`: `chat.notice.agentPermission` em `CHAT_NOTICE`, en “This action needs the {permission} permission.”, params `{ permission: "<id>" }` ([#contratos-da-tarefa-19-da-05](../../../changes/decisions.md#contratos-da-tarefa-19-da-05), item 1);
- `src/locales/en.json`, `pt-br.json` e `source-hashes.json`: só essa chave, porque `server/chat-notices.test.ts` exige que as `chat.notice.*` do catálogo sejam exatamente as de `CHAT_NOTICE`; e a do nome do grupo `agents`, se um teste do cliente pedir rótulo para cada grupo;
- `server/index.ts`: a recusa do portão `turn` (`server/host/internal-turn-gate.ts`, `agentPermissionRefusal`) chama o acumulador; o fim do turno, a interrupção e a parada do servidor o descarregam. Só a ligação.

**Produz:**
- `createAgentDenials(deps: { record(event: AgentsAuditEvent): void; notice(threadId: string, notice: { key: "chat.notice.agentPermission"; params: { permission: Permission } }): void }): { deny(turn: { threadId: string; generation: string; botId: string; actor: string | null }, permission: Permission, route: string): void; flush(turn: { threadId: string; generation: string }): void; flushAll(): void }`;
- `agents.denied` com `actor` (a chave `p_` ou `system`) e `details { bot, botName, permission, route, count }`.

- [ ] **Testes vermelhos:**
  - N recusas do mesmo turno: o agente recebe o 403 `agent_permission` com a permissão a cada uma, e a conversa mostra **um** `runtime.notice` a quem pediu;
  - N recusas iguais para a mesma permissão viram uma linha com `count: N`; permissões diferentes, linhas diferentes;
  - a linha é gravada no fim do turno, na interrupção e em `flushAll()`; um turno sem recusa não grava;
  - o evento leva só a chave, o bot, a permissão e o padrão da rota (`/api/internal/...`, sem query nem corpo);
  - o grupo `agents` aparece no filtro, e um evento fora da lista é recusado pelo gravador;
  - sem `actor`, o aviso não vai a ninguém e a linha traz `actor: "system"`;
  - `server/chat-notices.test.ts` verde com a chave nova.
- [ ] **Implementar.**
- [ ] **Catracas:** o `index.ts` não cresce; `pnpm i18n:check`.
- [ ] Commit `feat(identidade): recusa do agente com motivo, aviso e Auditoria (2026-12-14-28)`.

### Tarefa 9 (A): runtime externo
**Arquivos:** `server/index.ts` (`externalRuntimeCapability`, `externalRuntimeMayCall`, perto de `:1636` na ref), `server/external-runtime.ts` e os testes. Se a regra couber num módulo `server/host/external-runtime-gate.ts`, ela sai do `index.ts` e a catraca de tamanho desce.

**Consome:** a origem em cadeia da Tarefa 2 da 05 (`server/host/turn-actor.ts`).

- [ ] **Testes vermelhos:**
  - sem repasse, o bearer do runtime alcança só `assignment-status`; `GET /api/internal/agents` e `POST coordinate-bots` dão 403 (Q205);
  - com uma atribuição ativa, herda a autoridade da origem dela, nunca mais;
  - a atribuição encerrada volta a só `assignment-status`;
  - o token permanente só identifica o runtime: sem turno, `actor` é ninguém.
- [ ] **Implementar.**
- [ ] Commit `feat(servidor): runtime externo com a autoridade do turno que executa (2026-12-14-28)`.

### Tarefa 8 (A): leitura de conversas pelo agente
Mesmo bloco do `index.ts` da Tarefa 9; o mesmo executor, em sequência.

**Arquivos:** `server/read-and-draft.ts`, `server/host/outside-fence.ts`, `server/drivers/agents-call.ts`, o ponto de `recallThreads` no `server/index.ts` (perto de `:1159` na ref; o tipo do segundo parâmetro vinha de `cloudLendingView`, que saiu com a 13-06 e o 4a.4: usar a assinatura da `main`) e os testes.

**Consome:** o `actor` da Tarefa 2 da 05 e o filtro de audiência da 04.

- [ ] **Testes vermelhos** (Ana e Diego, Membros, mesmo bot):
  - o bot, pedido pela Ana, não traz por `session-read`, `session-search` nem `recall` o conteúdo de uma conversa privada do Diego;
  - sem `actor`, as três não devolvem nenhuma conversa;
  - quem está numa sala lê a conversa da sala; quem não está, não;
  - o filtro de audiência da 04 e o `recallThreads` do bot continuam valendo; o filtro novo só restringe.
- [ ] **Implementar.**
- [ ] Commit `feat(servidor): o agente só lê as conversas de quem pediu (2026-12-14-28)`.

### Tarefa 10 (A): rotinas e webhooks com autor
Cedo, porque libera a 2026-12-14-02 (a Tarefa 0 dela exige `createdBy`), a 2026-12-14-15 e a 2026-12-13-10.

**Arquivos:**
- `server/routines.ts`, `server/webhooks.ts`, `server/webhook-ingress.ts` e os esquemas: `createdBy?` (chave `p_`) e `pausedReason?: "no-author" | "author-inactive" | "author-lacks-permission"`, aditivos;
- `server/routes/routines.ts` e `server/routes/webhooks.ts`: gravam `createdBy` na criação, pela pessoa ou pelo agente movido por ela; `PATCH` com `enabled: true` num item com `pausedReason` é “Reativar e assumir”: exige a permissão da área e poder editar o bot, limpa `pausedReason`, grava `createdBy` = quem reativou e responde o item salvo ([#contratos-da-tarefa-19-da-05](../../../changes/decisions.md#contratos-da-tarefa-19-da-05), item 3);
- `server/identity/administration.ts`: o gancho de mudança de perfil ou de estado da pessoa (só a chamada);
- `server/host/team-messages.ts`: o aviso na caixa “Precisa de você”, uma vez por item, a quem tem `bots.manage` efetiva (`managersOfBots()` da 04);
- `server/index.ts`: a ligação do gancho de perfil e do `actor` de rotina e webhook (`authorOrigin`, já em `server/host/turn-actor.ts`);
- os testes de cada um.

**Produz:**
- `authorOf(kind: "routine" | "webhook", id: string): string | null`, que alimenta `authorOrigin`;
- o tipo `AuthorityPause = "no-author" | "author-inactive" | "author-lacks-permission"` num lugar só, que a 2026-12-14-15 estende com `origin-gone`.

- [ ] **Testes vermelhos:**
  - `createdBy` gravado na criação por pessoa e por agente, com a chave `p_`;
  - item sem `createdBy` nasce, ou é carregado, pausado com `no-author`, e quem tem `bots.manage` recebe um aviso, uma vez por item;
  - pausa quando o autor é desativado e quando perde `routines.create` ou `webhooks.create`, nos dois pontos (a mudança e o disparo); um disparo com o autor sem permissão não roda;
  - o autor, se ativo, e quem tem `bots.manage` são avisados;
  - **rotina com lar (Q221):** pausa, continua vista só pelo autor; quem tem `bots.manage` recebe só o aviso sem conteúdo (“uma rotina privada de <pessoa> foi pausada”) e não a assume;
  - assumir passa a autoria, exige a permissão da área e poder editar o bot, e grava `agents.work-taken`;
  - volta sozinho quando o mesmo autor volta a poder (`agents.work-resumed`); `no-author` nunca volta sozinho;
  - a pausa grava `agents.work-paused`;
  - “Retomar tudo” não reativa item pausado por autoridade.
- [ ] **Implementar.**
- [ ] Commit `feat(servidor): rotinas e webhooks com autor e pausa (2026-12-14-28)`.

### Tarefa 6 (A): nível “perguntar”
**Arquivos:** `server/host/spawn-level.ts`, `server/host/delegated-level.ts`, `server/auto-approve.ts` (o ponto das concessões lembradas, como descreve `docs/approval-levels.md`), a ligação no `index.ts` só se precisar, e os testes.

**Consome:** `mayTurn` e o conjunto efetivo da Tarefa 2 da 05; `authorOf` da Tarefa 10.

**Produz:** `turnApprovalLevel(configured: ApprovalLevel, effective: ReadonlySet<Permission>, origin?: ApprovalLevel): ApprovalLevel`, que devolve `"ask"` sem `bots.trust` e nunca um nível acima de `origin`.

- [ ] **Testes vermelhos:**
  - sem `bots.trust` no conjunto efetivo, o turno roda em `ask` num bot em Full e num com aprovação automática;
  - as concessões lembradas do bot não valem nesse turno;
  - com `bots.trust`, o nível do bot vale como hoje;
  - rotina e webhook seguem a regra pelo conjunto do autor;
  - o repasse roda no menor nível entre o do filho e o da origem;
  - quem responde ao cartão segue a 04: quem iniciou, quem pediu e o dono do bot.
- [ ] **Implementar.** Gerir os comandos lembrados (`canManageCommandAllowlist`) já pede `bots.trust` desde o 4b.4; esta tarefa não o toca.
- [ ] Commit `feat(servidor): turno sem bots.trust roda em perguntar (2026-12-14-28)`.

### Tarefa 17 (A): rotas da rede, conectores `off` e Auditoria da rede
**Arquivos:**
- novo `server/routes/agent-network.ts` e o teste: `GET` e `PUT /api/agent-network`, `GET /api/agent-network/destinations`;
- `server/identity/route-permissions.ts`: as três linhas com `agents.network`; `/api/network-connectors/*` passa a `off` (hoje `connectors.manage`); `PATCH /api/bots/:id` com `networkAllow` para `bots.manage` ou `agents.network`;
- `server/routes/bot-patch.ts` e `shared/`: `networkAllow?: string[]` no fio do bot, saindo de `BotWirePrivateKeys` (`server/store.ts`); `null` tira a lista; `[]` é tratado como sem lista;
- `server/host/agent-denials.ts`: `agents.network-changed` e `agents.network-denied`, este acumulado por turno, bot e destino;
- `server/index.ts`: a ligação da rota. Os conectores de rede ficam no código, sem efeito; a 2026-12-14-25 os religa;
- `route-permission-ratchet`, `file-size-ratchet`.

**Consome:** `decideAgentNetwork`, `parseDestination` e `openDestinationsLog` (Tarefa 15 da 05); o acumulador da Tarefa 5. Contratos em [#contratos-da-trilha-b-da-05](../../../changes/decisions.md#contratos-da-trilha-b-da-05).

- [ ] **Testes vermelhos:**
  - `GET` devolve `{ mode, destinations }`; `PUT` com `{ mode, destinations }` valida cada destino e responde 400 com `serverError.agents.invalidDestination` e `errorParams.destination` para um inválido ou fechado pelos bloqueios fixos; só `agents.network` lê e muda;
  - `GET .../destinations?cursor=&limit=` (padrão 50, máximo 200) devolve `{ destinations: [{ host, port, bot, person, count, lastAt }], next? }`, do mais recente ao mais antigo;
  - `networkAllow` só é editável por `bots.manage` ou `agents.network`; `null` tira a lista; `[]` não fecha o bot;
  - um agente que pede para mudar a política precisa de `agents.network` no conjunto efetivo do turno;
  - a mudança da política e da lista do bot vai para a Auditoria sem caminho de URL; negações repetidas do mesmo bot ao mesmo destino viram uma linha com contagem;
  - `/api/network-connectors/*` responde `off`, e os dados gravados ficam intactos;
  - a política muda e vale na conexão seguinte, no gate da caixa e no do navegador.
- [ ] **Medir o registro de destinos** (risco herdado da ligação mínima): um script no scratch grava 500 mil linhas sintéticas em 90 dias e mede `list({ limit: 50 })` da primeira e da última página. O resultado vai ao ledger. Se uma página passar de 500 ms ou um mês passar de 100 MB, o registro passa a agregar em memória por host, porta, bot, pessoa e dia e grava com a contagem, sem mudar o contrato de `list()`, com teste vermelho próprio.
- [ ] **Implementar.**
- [ ] Commit `feat(rede): rotas da política de internet dos agentes e conectores desligados (2026-12-14-28)`.

### Tarefa 16a (C): partida com caixa e gancho nos lançadores
**Arquivos:**
- novo `server/bot-box/server-start.ts` e o teste;
- `server/testing/` (a fixture única do passo 2 da 14-26: `server-fixture.ts`, `index-fixture.ts` com `useIndexServer`, `restartable-server.ts`, `identity-server.ts` com `startIdentityServer`), `scripts/control-dmz.ts` (`launchVerificationServer`), `scripts/verify-data.ts` e `server/dev-server.ts`: cada lançador põe `DMZ_TEST_BOT_BOX_KEY` no ambiente do filho, com um valor novo de 43 caracteres `[A-Za-z0-9_-]` por partida;
- novo `server/testing/box-key.ts`: `testBoxKey(): string`.

**Produz:** `prepareServerBox(opts: { platform: NodeJS.Platform; env: NodeJS.ProcessEnv; argv: readonly string[]; detect(): BoxDetection; selfTest(): Promise<boolean>; openBroker(): Promise<{ close(): Promise<void> }>; log(line: string): void }): Promise<{ ok: true; env: NodeJS.ProcessEnv; fake: { box: FakeBox; broker: FakeBroker } | null } | { ok: false; refusal: ServerModeBoxRefusal }>`. Ordem: o gancho (`testBoxHook(env, { test: isTestBuild() }, log)`), que cumpre as quatro condições; sem gancho, `serverModeBoxRefusal` com a detecção real; `env` é `serverModeBoxEnv(env)`.

- [ ] **Testes vermelhos** (detecção injetada):
  - sem gancho: Windows e macOS recusam `platform`; Linux sem `bwrap` ou com autoteste que falha recusa `detection`; `DMZ_BOT_BOX=0`, `off` e `--no-sandbox` recusam `not-required`; broker que não abre recusa `broker`; Linux com `bwrap` funcionando passa, com `DMZ_BOT_BOX=required` no `env` devolvido;
  - com o gancho e a chave, passa em qualquer plataforma, com `fake` preenchido e a linha de aviso no log;
  - com a marca de release (`RELEASE_BUILD_DEFINE`), a chave é ignorada e a recusa vale;
  - cada lançador põe a chave, e a chave nunca aparece em log nem em argumento de processo.
- [ ] **Implementar.** Nada liga `prepareServerBox` ao `index.ts`: é a 16d. Até lá a chave nos lançadores não tem efeito.
- [ ] Commit `feat(caixa): partida com caixa e gancho de teste nos lançadores (2026-12-14-28)`.

### Tarefa 16b (C): jobs de CI com o servidor empacotado
Depois da 16d, o bundle (com a marca de release) só sobe em Linux com caixa real. Antes do código, o executor confere no `ci.yml` e no `docker.yml` da `main` (depois do 4b.8, do 6a e do que a 12-09 e o passo 5 já tiverem levado) quais jobs sobem o bundle. Na ref da 05 eram: `packaged-server` (matriz de SO), o smoke empacotado dentro da raia Linux do job `static` (que roda numa VM Boat sem `bwrap`: o passo “Remove what Boat installs” o apaga), o macOS de `electron-smokes` (sai no 6a) e o `build-and-smoke` do `docker.yml` (`docker run dmzbot:ci` sem caixa, e o Compose com Caddy). Os que sobem pela fonte (`ui-smoke`, `browser-identity`, as shards) usam o gancho pelos lançadores da 16a.

**Arquivos:** `.github/workflows/ci.yml`, `.github/workflows/docker.yml`, `scripts/smoke-packaged-server.mjs`, `scripts/testing/ci-*.test.ts` que afirmem a lista de jobs.

- **Linux com caixa real:** o smoke empacotado roda num runner `ubuntu-24.04` com o preparo do job `bot-box` (`sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`, `bubblewrap`, `socat`, o perfil `bwrap-userns-restrict` retirado e a linha `bwrap ... true` que falha cedo). Sobe, mostra no log “bot box: on”, e prova o que o 4b.8 já prova sem sessão.
- **Onde não há caixa** (a matriz de Windows, a raia Boat): o smoke prova só a recusa de partida, com o motivo e saída diferente de zero, antes de abrir a porta.
- **`docker.yml`:** o `docker run` sem as opções da caixa passa a provar a recusa de partida; os passos que servem (Compose com Caddy, `dmz-box`) rodam com o host preparado por `deploy/box/prepare-host.sh` e as opções de `compose.box.yaml` da 12-09.
- Se o preparo não couber num job, o executor para: a alternativa (o job só prova a recusa) é decisão do orquestrador.

- [ ] **Teste vermelho:** `scripts/smoke-packaged-server.mjs` ganha o caso “sem caixa, recusa com motivo”, que falha antes da 16d na branch. A prova do resto é o próprio CI.
- [ ] **Implementar.**
- [ ] Commit `ci(caixa): servidor empacotado com caixa real e recusa onde não há caixa (2026-12-14-28)`.

### Tarefa 16c (C): instâncias recusadas e modelo local injetado
**Arquivos:**
- `server/registry*.ts` e `server/routes/instances.ts` (o que o `git grep -n "readyToRun"` apontar): a leitura e a seleção da instância usam `serverModeRefusalOf` com `loginFilePresent` (de `server/bot-box/sign-in-masks.ts`);
- `server/drivers/local-inject.ts` e os drivers que o chamam (Q187: o modelo local injetado nos motores fica fora; Q376);
- os testes.

**Produz:** `serverModeRefusal?: "unbrokered-key" | "subscription-login"` no topo da leitura da instância ([#contratos-da-tarefa-19-da-05](../../../changes/decisions.md#contratos-da-tarefa-19-da-05), item 4), e a lista, no ledger, das rotas de login por assinatura que a A põe em `off` na 16d. Se `serverModeRefusalOf` devolver um valor que não caiba nos dois (`undeclared`, Grok Build, ponte do Codex), o executor para antes de inventar um terceiro.

- [ ] **Testes vermelhos:**
  - o servidor sobe sem as instâncias recusadas, e a leitura mostra `serverModeRefusal` em cada uma;
  - selecionar uma instância recusada para um bot é recusado com o motivo;
  - Claude e Codex por assinatura ficam recusados (Q357);
  - nenhum motor recebe o modelo local injetado nem o endereço de loopback dele; o Ollama como provedor por API, no processo do servidor, continua.
- [ ] **Implementar.**
- [ ] Commit `feat(provedores): instâncias sem cobertura do broker recusadas (2026-12-14-28)`.

### Tarefa 16d (A): ligação da partida, dos bearers e do login
Depois do ponto de encontro 1.

**Arquivos:**
- `server/index.ts`: a partida chama `prepareServerBox` antes de abrir a porta, ao lado da recusa de partida do 4b.1 (em `server/identity/`), e encerra com o motivo; aplica `env` à caixa; com `fake`, usa a caixa e o broker falsos; `botBox.trustTurnBearers(lookup)` com o `lookup` das capacidades internas do turno;
- `server/identity/route-permissions.ts`: as rotas de login por assinatura da lista da 16c passam a `off`;
- `route-permission-ratchet`, `file-size-ratchet`.

- [ ] **Testes vermelhos:**
  - a partida recusa por plataforma, detecção, `required` e broker, com a mensagem, antes de abrir a porta (detecção injetada);
  - a fixture e um e2e sobem o servidor real nesta máquina sem caixa, pelo gancho;
  - as rotas de login por assinatura respondem `off`;
  - o shell de um bot com o bearer do turno passa no proxy da caixa, e sem bearer não passa;
  - uma caixa que cai faz cada novo processo de bot ser recusado (`BoxRequiredError`), e o servidor continua respondendo e mostra o estado em `/api/health/engines`.
- [ ] **Implementar.**
- [ ] **CI:** o PR P1 em rascunho roda o `full-ci` nesta altura, se o orquestrador decidir abrir cedo, para ver os jobs da 16b com a ligação.
- [ ] Commit `feat(servidor): partida só com caixa e broker, e login por assinatura desligado (2026-12-14-28)`.

### Tarefa 20 (A): e2e e catracas finais
**Arquivos:** novo `server/identity/agent-authority.e2e.test.ts`, no padrão de `authorization.e2e.test.ts` e `per-person.e2e.test.ts`, na fixture única com as pessoas sintéticas e a caixa e o broker falsos; `scripts/testing/internal-route-ratchet.test.ts`.

- [ ] **e2e,** com a Ana e o Diego (Membros) e a Carla (Administrador), `@acme.test`:
  - o Diego, sem `publish.create`, pede para publicar e recebe a recusa, com o aviso na conversa e a linha na Auditoria sem o conteúdo; a Carla publica;
  - a Ana, sem `bots.trust`, usa um bot em Full e vê os cartões;
  - o shell de um bot, com o bearer do próprio turno, não alcança as conversas de outra pessoa nem abre conversa em outro bot, e sem bearer não alcança nada;
  - a leitura de conversas pelo agente (Tarefa 8);
  - a Carla muda a política de rede, e a negação aparece na Auditoria;
  - uma rotina cujo autor perde a permissão pausa, e quem a reativa a assume;
  - uma instância por assinatura aparece recusada.
- [ ] **Catracas finais:** a das rotas internas e a de rotas verdes; o `index.ts` não cresceu.
- [ ] Commit `test(servidor): e2e de autoridade e rede dos agentes (2026-12-14-28)`.

### Tarefa 20b (C): ferramentas pelo proxy autenticado, na caixa real
Contrato da Tarefa 15 da 05, item 5 ([#contratos-da-tarefa-15-da-05](../../../changes/decisions.md#contratos-da-tarefa-15-da-05)): só se prova com caixa real.

**Arquivos:** novo `server/bot-box/proxy-tools.linux.test.ts`; `BOX_SUITES` do job `bot-box` no `ci.yml`.

- [ ] **Teste:** dentro da caixa, com `HTTP_PROXY` `http://dmz:<token>@127.0.0.1:3128`, `curl`, `git` e o `fetch` do Node alcançam um destino permitido de um servidor de teste local fora dos bloqueios fixos pela porta do gate, e o gate recusa a mesma conexão sem token. Sem rede externa.
- [ ] Se um motor ou ferramenta ignorar a credencial na URL do proxy, vira achado ao orquestrador (risco aceito na decisão), não correção nesta tarefa.
- [ ] Commit `test(caixa): ferramentas pelo proxy autenticado na caixa real (2026-12-14-28)`.

### Gate e entrega do P1
- [ ] Gate local: `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, os testes focados de todas as tarefas com `--maxWorkers=2` e as catracas.
- [ ] Ledger com as seções das tarefas 0 a 20b; relatório parcial em `report.md`.
- [ ] Branch com a `main` atual; push; PR em rascunho; Auto-fix; label `full-ci`; checagens do Windows se o job `static` pedir; marcar pronto uma vez.
- [ ] CI verde em todos os workflows, incluindo `bot-box`, o smoke empacotado com caixa real e o `docker.yml`; Code Review do #8; merge pela ADR 0006.
- [ ] Depois do merge, o orquestrador avisa as mudanças que esperavam a Tarefa 10 (2026-12-14-02, 2026-12-14-15, 2026-12-13-10) e a 16 (2026-12-14-27).

## PR P2 — interface, documentos e fechamento

Depois do merge do P1 e do passo 7 da 14-26. Branch `dev/2026-12-14-28-resto-da-autoridade-dos-agentes-interface` (nova, saída da `main`), com a `...-interface` antiga só como fonte dos commits.

### Tarefa B.1 e B.2: trazer os commits da trilha B
- [ ] `git cherry-pick -x dcfbd5a4ff` (Tarefa 18) e `git cherry-pick -x ea45ca97ab` (Tarefa 19), com a autoria mantida e o id da mensagem trocado para `(2026-12-14-28)`. O `-x` guarda a origem; os vermelhos de cada commit ficam no histórico da `...-interface`.
- [ ] **Conflitos esperados:**
  - `src/locales/en.json`, `pt-br.json` e `source-hashes.json`: ficam as chaves já na `main` (as seis `serverError.agents.*` da 05 e as da Tarefa 5), entram as outras da B, e os hashes são regenerados com `--record-hashes`;
  - `src/state/store.tsx`: a linha vizinha `ownSignIn` (saiu na 13-06);
  - `settings-index.ts`: as condições `ctx.client` e `desk`, já resolvidas pelo passo 7.
- [ ] Se o passo 7 tiver retirado ou reescrito telas que a B toca a ponto de o conflito não ser de texto, o executor para: a alternativa (refazer a tarefa sobre a `main`) é decisão do orquestrador.
- [ ] Commits: os dois cherry-picks, cada um compilando; uma resolução de conflito vai no próprio cherry-pick.

### Tarefa B.3: adaptar ao modo único e aos contratos reais
**Arquivos:** os da B.

- [ ] **Testes vermelhos** (ajuste dos testes da B ao contrato real antes do código):
  - `BotApiCard`: sem o bloco “agir como o dono” em nenhum caso (Q355); sai a metade “tem o interruptor no modo local” do teste; sai a chave `serverError.agents.actsAsOwner`, órfã, se o passo 7 não a tirou;
  - `BotNetworkAllow`: aparece para `bots.manage` ou `agents.network`, sem a condição de modo (`usePerPerson()`);
  - `IdentityAudit`: o filtro “Agentes” vem de `AUDIT_GROUPS` de `shared/` (Tarefa 5); `src/identity/agent-audit.ts` sai;
  - os tipos do cliente importam de `shared/` o que a A pôs lá (`networkAllow`, `pausedReason`, `createdBy`, `serverModeRefusal`), sem cópia local.
- [ ] **Implementar.** O texto de `serverError.agents.subscriptionLogin` fica como está até a 2026-12-14-27.
- [ ] Commit `refactor(interface): telas da autoridade dos agentes sobre os contratos do servidor (2026-12-14-28)`.

### Tarefa B.4: catálogo e galeria
- [ ] `node scripts/generate-locale.mjs --record-hashes`, `pnpm i18n:check`, os testes do catálogo e o de `chat-notices`.
- [ ] Galeria `identity-preview.html`: a seção de rede e os estados, em Marinho e Marfim, larga e estreita, com `?skin=` e nomes longos; `DESIGN.md` §17 como a B escreveu, sem o interruptor.
- [ ] Commit `chore(interface): catálogo e galeria da autoridade dos agentes (2026-12-14-28)`, se sobrar algo depois da B.3.

### Tarefa 21: conferência na tela
- [ ] **Galeria:** Marinho e Marfim, larga (1440 px) e estreita (390 px), por teclado. Screenshots em `docs/pr-screenshots/2026-12-14-28-resto-da-autoridade-dos-agentes/`.
- [ ] **App:** pela skill `verify-dmz`, na fixture no modo servidor, com a caixa e o broker falsos e duas pessoas sintéticas: a recusa do Diego com o aviso, a seção de rede e “Destinos alcançados”, o campo por bot, a instância recusada, o item pausado com “Reativar e assumir”, o cartão da chave sem o interruptor e a Auditoria “Agentes”.
- [ ] **Registro:** o que foi visto e o que não pôde ser visto vai ao ledger.
- [ ] Commit `docs(interface): screenshots da autoridade e da rede dos agentes (2026-12-14-28)`.

### Tarefa 22: documentos
Sobre o texto já emendado pelo passo 1 e pelo passo 7 da 14-26; só o que é desta mudança.

- [ ] **Charters:**
  - Provedores e ferramentas: autoridade do turno, caixa e broker obrigatórios na partida, política de rede, instâncias recusadas até a 2026-12-14-27;
  - Identidade e acesso: grupo `agents` da Auditoria, `agents.network`, recusa do agente; o cartão de equipe com `bots.manage` e `bots.trust` nos campos de confiança (Q360, que revê a Q119 só nisso);
  - Servidor e conversas: autor de rotinas e webhooks, pausa e assunção, leitura de conversas pelo agente.
- [ ] **ADR 0012:** nota de emenda com a Q354, a Q355 (a chave sai em vez de ficar desligada), a Q357 e a Q360. **ADR 0010:** os riscos da 05 fechados, se o passo 1 não o fez.
- [ ] **`docs/bot-box.md`** (caixa obrigatória, gancho de teste, onde o CI tem caixa real), **`docs/verification/identity.md`** (as jornadas da spec da 05, no modo servidor) e o item de controle de acesso de [asvs-l2.md](../../identidade-e-acesso/asvs-l2.md) que dependia da 05.
- [ ] **Conferência:** `pnpm vitest run scripts/testing/verification-docs.test.ts --maxWorkers=2`.
- [ ] Commit `docs(provedores): charters, ADR e roteiros da autoridade dos agentes (2026-12-14-28)`.

### Tarefa 23: fechamento (orquestrador)
- [ ] Revisão do diff dos dois PRs contra a spec da 05, as emendas deste plano e os critérios de aceite abaixo.
- [ ] `ledger.md` completo e `report.md` no formato de `docs/contexts/_templates/report.md`, com os critérios conferidos e colados.
- [ ] Registro: a linha da 2026-12-14-28 `entregue`, com os links dos PRs, da spec, deste plano e do relatório.
- [ ] Gate local, branch com a `main` atual, e o fluxo do P1 (rascunho, Auto-fix, `full-ci`, pronto uma vez, CI verde, Code Review do #8, merge pela ADR 0006).

## Critérios de aceite

Os da spec da 05, com a numeração dela; o 9 (modo local) sai, pela ADR 0016.
1. Um turno só faz por `/api/internal/*` o que a interseção de quem pediu, do dono do bot e da configuração do bot permite, e a recusa diz a permissão que faltou, com um aviso na conversa e uma linha na Auditoria sem conteúdo.
2. Nenhuma rota interna fica sem declaração (catraca das rotas internas).
3. Nenhuma requisição sem sessão alcança outra rota além das públicas, e a chave que age como o dono não existe mais (4b.4).
4. O servidor não sobe sem Linux, caixa em `required` e broker, e todo processo de bot passa pela caixa.
5. Nenhum processo de bot recebe uma credencial que não seja token do broker, e instâncias sem cobertura ou com login por assinatura são recusadas com o motivo, até a 2026-12-14-27.
6. Os agentes nunca alcançam rede interna, privada, link-local ou metadados, e a política de rede vale no gate da caixa e no do navegador.
7. Rotinas e webhooks têm autor, pausam quando o autor perde a permissão ou é desativado, voltam sozinhos com o mesmo autor, e um item sem autor nasce pausado; a rotina com lar segue a Q221.
8. Quem não tem `bots.trust` roda em “perguntar”.
9. (sai)
10. A fixture e os e2e sobem com a caixa e o broker falsos do gancho, que o bundle de release recusa; o CI prova o bundle com caixa real no Linux e a recusa onde não há caixa.
11. Os conectores de rede não têm efeito, e quem tem `agents.network` vê os destinos alcançados.

## Efeitos e segurança

- **Dados:** nenhum dado é lido, convertido ou apagado. `routines.json` e `webhooks.json` ganham `createdBy` e `pausedReason`, aditivos; o registro do bot expõe `networkAllow` no fio. Os conectores de rede ficam desligados com os dados intactos.
- **Assinaturas (Q357):** entre esta mudança e a 2026-12-14-27, Claude e Codex por assinatura não funcionam no servidor. Não há instalação afetada.
- **Desenvolvimento no Windows:** `pnpm dev:server` e a fixture sobem pelo gancho, com o aviso de caixa falsa no log (ADR 0016 §3.3). O bundle de release não sobe no Windows.
- **Dependências, serviços e segredos:** nenhum novo. A chave do gancho é gerada por partida, nunca gravada em log, commit nem argumento de processo.
- **Riscos aceitos** (spec da 05): o token do broker vale para o shell do próprio bot até o fim do turno; uma recusa acumulada se perde se o processo morrer antes de gravar; o modo Livre alcança qualquer endereço público; o texto de fora que induz uma ação é da 2026-12-13-13.
- **Git:** sem push na `main`, sem force push, sem apagar branch ou worktree sem pedido, sem rodar workflow de novo sem pedido, salvo a re-execução única da ADR 0006, item 7. **Subagentes:** nenhum.

## Verificação e entrega

- Cada PR cumpre: lint, typecheck e `i18n:check`; os testes focados com `--maxWorkers=2`; as catracas; `full-ci` com CI verde, incluindo `bot-box` e o smoke empacotado com caixa real; ledger e relatório na branch; Code Review do #8; merge pela ADR 0006.
- **Verificação do usuário (Q358):** depois do merge do P2, o orquestrador pede ao usuário a release de teste pelo fluxo de rascunho da ADR 0009 (Q338) e a instala na VM da 2026-12-12-09, a única com caixa real. O usuário percorre as jornadas 1 a 4 da spec da 05 (falta de permissão, “perguntar”, rede, rotina de quem perdeu a permissão) com pessoas de teste, a instância por assinatura recusada e as telas do P2. A jornada 5 (servidor sem caixa) fica provada pelo CI. Com o teste, a linha passa a `verificada`.

---

## Decisões da revisão

- **Dois PRs (Q375):** P1 com as trilhas A e C e a Tarefa 20; P2 com a trilha B, as tarefas 21 e 22 e o fechamento. Entre os dois merges, o servidor recusa e pausa sem a tela que explica; não há instalação afetada.
- **Modelo local injetado (Q376):** `server/drivers/local-inject.ts` e as chamadas dele saem na 16c, em vez de ficarem desligados por constante. Antes, o executor confere com `git grep` se a 14-26 já os levou.
- **Ligação da partida (16d):** cedo, assim que a trilha C entregar (decisão do orquestrador).
- **`docker.yml`:** o 4b.8 e o 5.2 da 14-26 e a 12-09 também o mexem; o orquestrador decide a ordem na hora dos merges, e o outro PR traz a `main`.
- **Nomes e limiares** que este plano fixa (`prepareServerBox`, `server/bot-box/server-start.ts`, `testBoxKey`, `AuthorityPause`; registro de destinos medido com 500 ms por página e 100 MB por mês, senão agregado por host, porta, bot, pessoa e dia sem mudar o contrato de `list()`): aceitos.
