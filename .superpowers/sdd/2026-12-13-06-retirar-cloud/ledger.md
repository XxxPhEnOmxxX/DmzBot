# Ledger — 2026-12-13-06, retirar o Cloud e o workspace hospedado

## Tarefas

| Tarefa | Estado |
| --- | --- |
| 0 | feita: merge da `main` local `bfd394477a` (com a 05) no commit `3fff4151a2`; testes da tarefa verdes (seção “Tarefas 0 e 2”) |
| 1 | inventário feito sobre a `main` local `bb272d3814`, antes do merge da 05 (autorizado pelo usuário em 2026-12-14); dúvidas D1 a D8 respondidas: Q341 a Q348 do grilling (todas pela recomendação) |
| 2 | commit da recusa num módulo, para revisão do orquestrador (seção “Tarefas 0 e 2”) |
| 3 | commit do que só o Team Cloud fazia, para revisão do orquestrador (seção “Tarefa 3”) |
| 4 a 13 | pendentes |

## Tarefa 1: inventário

Feito pelo executor #7, só leitura. Abaixo, o inventário como entregue.


Executor: Claude Code #7, 2026-12-14. Base: ref `main` local em `bb272d3814` (lida com `git grep`, `git show` e uma cópia por `git archive` no scratchpad; nenhum worktree foi usado como fonte). A 2026-12-13-05 ainda não entrou: as linhas mudam, a classificação não. `[05]` marca o que a 05 toca (`server/request-auth.ts`, `server/identity/route-permissions.ts`, rotas `off`).

Método: (1) `git grep -w` das oito palavras do plano fora de testes; (2) `git ls-tree` dos nomes com `cloud`, `hosted`, `team-`, `lend`, `lent` nas pastas do plano (772 arquivos, contando docs e imagens); (3) grafo de imports de produção (com o alias `@/` do Vite) para saber quem importa cada módulo; (4) leitura do ponto em que `server/index.ts`, `electron/main.mjs` ou `src/App.tsx` liga o módulo, para ver se a ligação depende de `CLOUD_HOME`, `CLOUD_TEAM`, `CLOUD_PERSONAL`, `HOSTED_WORKSPACE`, `viewer.cloudHome`, `config.team` ou `cloudAccount` (no desktop, `const cloudAccount = null`, `electron/main.mjs:250`, desde a 09-10). Os testes de cada módulo “sai” foram atribuídos por nome (coluna “Testes”).

Classes: **sai** (só alcançável com o Cloud ou o workspace hospedado); fica (motivo e quem alcança); fica (parcial: ramo sai) = o arquivo fica, os ramos do Cloud saem; **fica (modo local, 14-26)** = alcançável pelo modo local, sai na 14-26 (lista à parte no fim); **dúvida**.

## 0. Resumo

| Área | sai | fica (parcial) | fica | fica (modo local, 14-26) | dúvida |
| --- | --- | --- | --- | --- | --- |
| `server/` e `shared/` (produção) | 71 | 11 | 57 | 25 | 2 arquivos (D1, D3) + 7 do Team Board (D8) |
| `electron/` (produção) | 19 | — | — | 33 | — |
| `src/` (produção) | 31 | — | 28 | 14 | — |
| **Total de arquivos de produção** | **121** | **11** | **85** | **72** | **9** |
| Testes, fakes e fixtures que saem com o módulo | 93 por nome + 11 sem nome do módulo (§2.4) | | | | |

Por tarefa (arquivos “sai”, produção): T2 6, T3 15, T4 39, T5 11, T6 2, T8 18, T9 31, T10 2 (+ scripts, Dockerfile, `deploy/fly/`, docs na §5 e §6). Nenhum pacote do `package.json` fica sem uso (§4.3). Dúvidas: D1 a D8 (§8).

### Correções ao plano que o inventário encontrou (não são dúvidas; mudam o que cada tarefa leva)

1. **Computadores Boat ficam.** `server/cloud-computer-*`, `server/host/cloud-computer-*`, `routes/cloud-computer-recovery.ts`, `shared/cloud-computer*.ts` e os componentes `CloudBackendPicker`, `CloudComputerRecovery`, `CloudScreenPreview`, `ResetCloudComputerButton` são o “computador na nuvem” do bot pelo Boat, provedor vivo com chave própria (charter de Integrações; `boat.ts:880-882`; ligação sem constante do Cloud em `index.ts:5534`). O plano os citava como exemplo da Tarefa 5. Também ficam os e2e `cloud-computer-auto-sleep/lazy/slow-start` e `hosted-desktop.e2e.test.ts` (Boat), e `scripts/verify-cloud-preview.ts` + `scripts/testing/cloud-preview*` (prévia do `ComputerPanel` com transporte Boat). O mapa da 14-26 (§0.2 e §1) contava esses e2e e a prévia como da 13-06: não são.
2. **A mudança de casa para o servidor próprio usa o código “cloud-send”.** `own-home.ts` faz de um `dmzbot serve` da pessoa a casa dela “como o My Cloud”: `cloudSendOwner` aceita `ownHome.owner(auth)` e `desktopMainMover` (`index.ts:12008`) e `routes/cloud-connections.ts:65` aceita `ownHome`. Por isso `cloud-send*.ts`, `routes/cloud-send.ts`, `cloud-connections*.ts` (menos `-prompt` e `-stayed`), `cloud-chat-merge.ts`, `cloud-owner-lines.ts`, `cloud-move-http.ts` e, no desktop, `cloud-send*.mjs`, `cloud-connections.mjs`, `cloud-logins.mjs`, `team-move.mjs` ficam como **fica (modo local, 14-26)**, com as linhas `/api/cloud-send/*`, `/api/cloud-connections/*` e `/api/cloud-move/*`. A spec os listava “a confirmar”.
3. **Módulos do Cloud sem “cloud” no nome:** `browser-remote.ts`, `browser-plan.ts` (motor do navegador no sandbox do Cloud), `host/starter-awake.ts`, `host/starter-caps.ts`, `host/starter-routine-wake.ts`, `routes/starter-awake.ts` (Starter Cloud), `host/routine-holds-host.ts`, `host/computer-asks-host.ts`, `host/refused-lending.ts`, `host/lending-lifts.ts`, `lending-memory*.ts`, `lent-copies.ts`, `lent-clone.ts`, `host/conversation-shares.ts`, `routes/conversation-share.ts`, `host/team-memory-saves.ts`.
4. **O workspace hospedado inclui `hosted-models.ts`** (só com `DMZ_ADMIN_*` completo; ver D4).
5. **Build e imagem:** `scripts/bundle-server.mjs:94` (`cloud-home-start.ts`) e `:52` (`lending-memory.worker.ts`), o estágio `cloud-home` do `Dockerfile` (`:140-235`, com os estágios `edge` e `tunnel`, usados só por ele) e as partes `cloud-home` de `scripts/docker-image.test.ts` acompanham a T2 (o teste importa `cloud-home-start.ts`) e a T10. Ver D2 sobre `deploy/fly/`.

## 1. Usos das oito palavras fora de testes (`git grep -w`, ref `main`)

| Arquivo | Linhas | Destino |
| --- | --- | --- |
| `server/index.ts` | 252 linhas (definições em `:694-699` e `:757`) | T3 a T7 conforme o módulo ligado (quadro §2); as linhas que a 04 marcou “Cloud (06)” saem; as marcadas 10, 11, 12 e 14 ficam com o valor de hoje (detalhe 1 e cuidado da 12: `createTeamConnectionsHost` `:1382`, `createVaultReaders` `:964`, conectores de rede `setNetworkLinks` `:4612` = **fica (12)**) |
| `server/cli.ts` | `:25`, `:430`, `:559` | T2 (`retiredModeRefusal`) e T6 (`hostedWorkspaceConfigured()` vira falso); `resolveLoopbackTrust({ hostedWorkspace })` `[05]` |
| `server/cloud-home.ts`, `cloud-home-start.ts`, `enterprise.ts` | definições | T2 (recusa) + T4/T6 |
| `server/browser/egress/gate.ts`, `claude-sign-in-viewer.ts`, `drivers/acp/opencode-go.ts`, `drivers/chat-mcp-tools.ts`, `drivers/codex-account-home.ts`, `drivers/codex-errors.ts`, `drivers/codex-update.ts`, `hosted-models.ts` | `cloudHomeConfigured()` | ramo sempre falso sai (T4; `hosted-models.ts` T6) |
| `server/host/browser.ts` | 12 | `CLOUD_HOME` como dependência e o `cloudBrowser` (T5) |
| `server/host/team-owners.ts` | 1 | parâmetro `team` (T7) |
| `server/routes/bot-messages.ts`, `bot-patch.ts`, `bot-settings.ts`, `bots-create.ts`, `config.ts`, `groups.ts`, `mcp-servers.ts`, `tasks.ts`, `threads.ts`, `routes/cloud-sync.ts` | 2 a 6 cada | parâmetros/ramos que recebem as constantes (T7; `cloud-sync` sai na T4) |
| `docs/` e `.superpowers/` | ADRs 0005, 0010, 0011, specs e planos de mudanças | docs de mudança ficam (histórico); `docs/contexts/servidor-e-conversas/context.md` e charters: T11 |

Ramos fora de arquivos com nome do Cloud (resolver pelo valor de hoje):
- `server/process-room.ts:227` (`gateHost`: `"cloud"` só com `DMZ_CLOUD_ROLE`) e `server/engine-memory.ts:888` (`host ?? "cloud"`), T4.
- `server/browser-runtime.ts:536` e `server/browser-steps.ts` (o `remote` do motor remoto), T5.
- `server/system-prompt.ts:197` (`syncedFolders`), T4.
- `server/shared-computers.ts:169-178` (4º parâmetro `copies`), T4; o arquivo é 14-26.
- `server/routes/pair-extension.ts` (`readSignedBody` de `cloud-home.ts`), T4; o arquivo é 14-26.
- `server/skill-task-links.ts:4` (tipo de `lending-memory.ts`), T4.

## 2. Quadro por arquivo

### 2.1 Servidor e `shared/`

| Arquivo | Classe | Tarefa | Evidência / quem alcança | Testes do módulo |
| --- | --- | --- | --- | --- |
| `server/cloud-home-start.ts` | **sai** | T2 | supervisor do Cloud home; sem importador de produção; entrada em `scripts/bundle-server.mjs:94` e no estágio `cloud-home` do `Dockerfile` (T10) | — |
| `server/cloud-home.ts` | **reduzido até a T7** (D-T4a) | T2+T4 | `CLOUD_HOME_KEYS`, `CLOUD_MODE_REFUSAL` e `cloudHomeConfigured` vão para `retired-modes.ts` (T2); o resto (configuração, pareamento assinado, volume) só com `CLOUD_HOME` (T4). `readSignedBody` é usado por `routes/pair-extension.ts` (14-26) e `cloudPairingSignature` por `scripts/launch-team-board.ts`: mover/retirar junto. Consumidores de `cloudHomeConfigured` (`browser/egress/gate.ts`, `claude-sign-in-viewer.ts`, `drivers/acp/opencode-go.ts`, `drivers/chat-mcp-tools.ts`, `drivers/codex-account-home.ts`, `drivers/codex-errors.ts`, `drivers/codex-update.ts`, `hosted-models.ts`, `routes/cloud-sync.ts`) perdem o ramo (sempre falso) | `cloud-home-address.test.ts` (saiu na T4), `cloud-home-refused.test.ts`, `cloud-home.test.ts` (só os casos do que ficou) |
| `server/cloud-secrets-boot.ts` | **sai** | T2 | `BOOT_CLOUD_SECRETS` lê o fd de `DMZ_CLOUD_SECRETS_FD`, que só o supervisor do Cloud passa (`index.ts:692`) | — |
| `server/cloud-secrets.ts` | fica (parcial) | T2 | D-T2a ([decisão](../../../docs/changes/decisions.md#d-t2a-da-13-06)): sai o ramo do descritor (`takeCloudSecrets`, `CLOUD_SECRETS_FD_ENV`, `cloudHomeSecrets`, `withoutCloudSecrets`), que só o supervisor usava; fica `CLOUD_HOME_SECRET_KEYS`, porque `index.ts` tira essas variáveis do `process.env` em toda partida, depois de `holdIncludedServices` guardar os tokens dos serviços incluídos (comportamento vivo fora do Cloud) | — |
| `server/cloud-clock-keeper.ts` | **sai** | T2 | só `cloud-home-start.ts` | — |
| `server/cloud-clock.ts` | **sai** | T4 | relógio assinado do Admin; consumidores todos do Cloud, menos `pages/access.ts` (ver dúvida D3) | `cloud-clock-signing.test.ts`, `cloud-clock.test.ts` |
| `server/cloud-power.ts` | **sai** | T4 | `registerCloudPower` só com `CLOUD_HOME` (`index.ts:14740`); `answerAsleep`/`backgroundWhileAsleep`/`cloudPowerNow` em `routes/bot-computers.ts`, `routes/threads.ts` (fica), `routes/bot-link.ts`, `routes/shared-computers.ts` (14-26) e `sharedComputers.wokeAt` (`index.ts:690`) viram o ramo “acordado” | `cloud-power.test.ts` |
| `server/cloud-woke.ts` | **sai** | T4 | só dentro de `if (CLOUD_HOME)` (`index.ts:14740`) | `cloud-woke.test.ts` |
| `server/cloud-credit-provider.ts` | **sai** | T4 | `CLOUD_HOME ? new CloudCreditProvider` (`index.ts:1531`) | `cloud-credit-provider.test.ts` |
| `server/cloud-credit-moves.ts` | **sai** | T4 | `cloudCredit && createCreditMoves` (`index.ts:2782`); `createRoutineHoldsHost` vem do mesmo bloco | `cloud-credit-moves.test.ts` |
| `server/cloud-held-keys.ts` | **sai** | T4 | `cloudCredit && createHeldKeys` (`index.ts:1539`); o parâmetro `heldKeys` de `cloud-connections-host.ts` sai | `cloud-held-keys.test.ts` |
| `server/cloud-home-settle.ts` | **sai** | T4 | `if (CLOUD_HOME && CLOUD_OWNER_KEY && cloudRoutineAuthors)` (`index.ts:8739`) | `cloud-home-settle.test.ts` |
| `server/cloud-owner.ts` | **sai** | T4 | só `cloud-home-settle.ts`, o tipo em `index.ts:961` e o tipo em `cloud-sharing.ts`; entrada `REMAINING` (2) | `cloud-owner.test.ts` |
| `server/cloud-routine-level.ts` | **sai** | T4 | `ownerSpokeOnly` só nos ramos do dono do Cloud (`index.ts:10961`, `13132`, ambos com `cloudRoutineAuthors`/`CLOUD_OWNER_KEY`) | `cloud-routine-level.test.ts` |
| `server/cloud-diagnose.ts` | **sai** | T4 | só `host/cloud-signed-host.ts` e `routes/cloud-signed.ts` | `cloud-diagnose.test.ts` |
| `server/cloud-health.ts` | **sai** | T4 | `deps.cloudHome ? createCloudHealth` (`host/cloud-signed-host.ts:47`) | `cloud-health.test.ts` |
| `server/cloud-speed.ts` | **sai** | T4 | só `cloud-health.ts` | `cloud-speed.test.ts` |
| `server/cloud-backup-stage.ts` | **sai** | T4 | só `cloud-backup-db-snapshot.ts` | `cloud-backup-stage.test.ts` |
| `server/cloud-backup-db-snapshot.ts` | **sai** | T4 | sem importador | — |
| `server/host/cloud-signed-host.ts` | **sai** | T4 | `createCloudSignedHost` devolve nulos sem `cloudHome` (`:44-53`) | — |
| `server/routes/cloud-signed.ts` | **sai** | T4 | rotas assinadas pelo Admin (`/api/cloud/box`, `/plan`, `/installation-removed`, `/team/member-left`, `/team/admin`, `/power`, `/health`, `/pairing`, `/diagnose`) | `cloud-signed-box.test.ts`, `cloud-signed-plan.test.ts`, `cloud-signed-team-admin.test.ts` |
| `server/host/cloud-plan-tier.ts` | **sai** | T4 | `createCloudPlanTier({ cloudHome: Boolean(CLOUD_HOME) })`: sem Cloud, nunca muda de plano | `cloud-plan-tier.test.ts` |
| `server/host/starter-awake.ts` | **sai** | T4 | “Starter Cloud” (sem nome do Cloud); só age com `cloudPlanTier.starter()` | `starter-awake.test.ts` |
| `server/host/starter-caps.ts` | **sai** | T4 | idem | `starter-caps.test.ts` |
| `server/host/starter-routine-wake.ts` | **sai** | T4 | idem | `starter-routine-wake.test.ts` |
| `server/routes/starter-awake.ts` | **sai** | T4 | rota `/api/starter/awake` (linha `need("server.manage", "/api/starter/*")`) | `starter-awake.test.ts` |
| `server/host/cloud-turn-cap.ts` | **sai** | T4 | cap só com `engineMemory` no host `cloud`, que só existe com `DMZ_CLOUD_ROLE` (`process-room.ts:227`); `useCloudTurnCap` vira `memory.useCap(plan)` | `cloud-turn-cap.test.ts` |
| `server/host/routine-holds-host.ts` | **sai** | T4 | `CLOUD_HOME ? createRoutineHoldsHost` (sem nome do Cloud) | `routine-holds-host.test.ts` |
| `server/sign-in-trace.ts` | fica (parcial: ramo sai) | T4 | `CLOUD_HOME ? createSignInTrace` (`index.ts:1369`) sai; `signInMethodOf` fica (usado por `harness/registry.ts`, `provider-auth-sessions.ts`) | ficam: `sign-in-trace.test.ts` |
| `server/host/idle-reclaim.ts` | fica (parcial: ramo sai) | T4 | só o `idleReclaimNote` de `CLOUD_HOME ?` e o `folderCleanup = CLOUD_HOME && …` (`index.ts:11926`) saem; conferir se o resto do módulo tem outro uso. **T4:** sem outro uso; `idle-reclaim.ts`, `orphan-sweep.ts`, `conversation-folder-cleanup.ts` e `transcript-mentions.ts` ficam sem uso em produção (decisão do orquestrador: “decisão do usuário até a T7: religar no modo servidor ou retirar”) | ficam: `idle-reclaim-reinstall.test.ts`, `idle-reclaim.test.ts` |
| `server/lending-memory.ts` | **sai** | T4 | `CLOUD_PERSONAL ? createLendingMemory` (`index.ts:710`); o tipo `HarnessSkillLinks` usado por `skill-task-links.ts` muda de casa | `lending-memory-scan.test.ts`, `lending-memory.test.ts` |
| `server/lending-memory-worker.ts` | **sai** | T4 | só dentro do bloco de `createLendingMemory` | — |
| `server/lending-memory.worker.ts` | **sai** | T4 | sem importador; entrada em `scripts/bundle-server.mjs:52` (T10) | — |
| `server/host/lending-lifts.ts` | **sai** | T4 | `lendingMemory ? createLendingLifts` (`index.ts:2771`); `changedWords` e `handedInSince` vão junto (conferir uso fora do bloco) | `lending-lifts.test.ts` |
| `server/host/refused-lending.ts` | **sai** | T4 | recusa de rotina ao computador emprestado ao My Cloud (cabeçalho); criada sem guarda, mas só age com `cloudLendingRefusal` | `refused-lending.test.ts` |
| `server/host/computer-asks-host.ts` | **sai** | T4 | `CLOUD_PERSONAL ? createComputerAsksHost` (sem nome do Cloud) | `computer-asks-host.test.ts` |
| `server/cloud-sync.ts` | **sai** | T4 | `/api/sync` só com `cloudHome()` (`routes/cloud-sync.ts:37`) | `cloud-sync-concurrent.test.ts`, `cloud-sync-partial-writes.test.ts`, `cloud-sync.test.ts` |
| `server/cloud-sync-store.ts` | **sai** | T4 | idem; `syncedFolders` (reexportado em `system-prompt.ts:197`, usado em `index.ts:407`) só tem dados vindos de `/api/sync` | `cloud-sync-store.test.ts` |
| `server/cloud-sync-paths.ts` | **sai** | T4 | idem | — |
| `server/routes/cloud-sync.ts` | **sai** | T4 | idem; `lentCopies` e `noteSyncBotTurn` (`index.ts:690`, `5093`) saem do `index.ts`; entrada `REMAINING` (1) | `cloud-sync.test.ts` |
| `server/lent-copies.ts` | **sai** | T4 | “A Cloud home's copies of lent folders” (`shared-computers.ts:169`); só alimentado por `/api/sync/lent`; o 4º parâmetro de `SharedComputers` sai | `lent-copies.test.ts` |
| `server/lent-clone.ts` | **sai** | T4 | só `lent-copies.ts` e `routes/cloud-sync.ts` | `lent-clone.test.ts` |
| `server/cloud-browser/index.ts` | **sai** | T5 | `cloudBrowser: CLOUD_PERSONAL ? …` (`index.ts:2370`) e `deps.cloudBrowser && CLOUD_HOME` (`host/browser.ts:343`) | — |
| `server/cloud-browser/companion.ts` | **sai** | T5 | só `cloud-browser/index.ts` | — |
| `server/cloud-browser/door.ts` | **sai** | T5 | idem | — |
| `server/cloud-browser/rails.ts` | **sai** | T5 | idem (+ tipo em `cloud-health.ts`, que sai) | — |
| `server/cloud-browser/remote.ts` | **sai** | T5 | `providerOps` só alimenta o `cloudBrowser` (`host/browser.ts:342-346`) | — |
| `server/cloud-browser/runner.ts` | **sai** | T5 | só `cloud-browser/*`, `browser-remote.ts`, `browser-plan.ts` e um tipo em `host/browser.ts` | `runner.test.ts` |
| `server/cloud-browser/guards.ts` | **sai** | T5 | `addressGuard`/`localSchemeRefusal` só valem com `cloudBrowser?.attached` (`host/browser.ts:281-293`) | — |
| `server/cloud-browser/sign-ins.ts` | **sai** | T5 | só `cloud-browser/*` | — |
| `server/cloud-browser/sync.ts` | **sai** | T5 | idem | — |
| `server/browser-remote.ts` | **sai** | T5 | sem nome do Cloud: motor remoto no sandbox do Cloud; `remoteOf` só devolve algo com `cloudBrowser`; ramos saem de `browser-runtime.ts`, `browser-steps.ts`, `host/browser.ts` | `browser-remote.test.ts` |
| `server/browser-plan.ts` | **sai** | T5 | sem nome do Cloud: só `browser-steps.ts`, para o motor remoto | — |
| `server/hosted-models.ts` | **sai** | T6 | só com o workspace hospedado (`:26-29`); usos em `host/peer-limit-resend.ts`, `host/quota-switch.ts`, `host/secret-cards.ts`, `routes/antigravity-leftovers.ts`, `routes/bot-patch.ts`, `routes/bot-settings.ts`, `routes/bots-create.ts`, `routes/config.ts`, `routes/instances.ts`, `routes/tasks.ts` viram o ramo `null`. Ver dúvida D4 | `hosted-models.test.ts` |
| `server/enterprise.ts` | **sai** | T2+T6 | `hostedWorkspaceConfigured` vai a `retired-modes.ts` (T2); `hostedWorkspaceConfiguration` e `workspaceMembership` (sempre `{ authority: "local", pairingCodes: true }`) saem (T6), com os usos em `index.ts:688,757,871,9122,11593` e `cli.ts:25,430,559` | `enterprise.test.ts` |
| `server/team-move-in.ts` | **sai** | T3 | `CLOUD_TEAM ? createTeamMoveIn` (`index.ts:12008`), `moveInRefusal` só com `CLOUD_TEAM` (`:12524`) | `team-move-in.test.ts` |
| `server/team-slack.ts` | **sai** | T3 | `CLOUD_PERSONAL ? createTeamSlackMessages` (`index.ts:737`) e o host | `team-slack.test.ts` |
| `server/host/team-slack-host.ts` | **sai** | T3 | `createTeamSlackHost({ cloudHome: CLOUD_HOME })` | — |
| `server/routes/team-slack.ts` | **sai** | T3 | rotas `/api/slack/team/*` | — |
| `server/host/team-join-host.ts` | **sai** | T3 | `teamOnboarding` só com `CLOUD_TEAM` (`index.ts:11616`); `teamSignInFor(null)` devolve `{}` | — |
| `server/host/team-member-left.ts` | **sai** | T3 | `CLOUD_TEAM ? createTeamMemberLeft` (`index.ts:12107`); `memoryLayerRecords` só no `folderCleanup` de `CLOUD_HOME` | `team-member-left.test.ts` |
| `server/host/team-away.ts` | **sai** | T3 | `createTeamAwayHost` devolve vazio sem `cloudHome.team` (`team-away-host.ts:42`) | `team-away.test.ts` |
| `server/host/team-away-host.ts` | **sai** | T3 | idem | — |
| `server/host/team-away-events.ts` | **sai** | T3 | idem | `team-away-events.test.ts` |
| `server/host/team-vault-report.ts` | **sai** | T3 | só em `teamAdminHost()`, que devolve `undefined` sem `CLOUD_TEAM` (`index.ts:11632`) | `team-vault-report.test.ts` |
| `server/host/team-memory-saves.ts` | **sai** | T3 | `routes/conversation-share.ts` responde 404 sem `deps.team` (`:93-94`) | — |
| `server/routes/conversation-share.ts` | **sai** | T3 | idem; entrada `REMAINING` (1); linhas `base(... "/api/bots/:id/memory/team")` e `off("/api/bots/:id/tasks/:id/share")` da tabela | `conversation-share.test.ts` |
| `server/host/conversation-shares.ts` | **sai** | T3 | `createConversationShares({ team: Boolean(CLOUD_TEAM) })`; 04: `conversationShares` = Cloud (06); usos em `index.ts` e `host/cloud-team-host.ts` viram “sem compartilhamento” | `conversation-shares.test.ts` |
| `server/team-tiers.ts` | **sai** | T3 | só `cloud-team-policy.ts` define os tiers; o ramo de tier de `host/team-connections-host.ts` sai (ver cuidado da 12 na seção de dúvidas, D5) | `team-tiers.test.ts` |
| `server/cloud-team-roster.ts` | **sai** | T3 | `startCloudTeamRoster` retorna sem `cloudHome.team` (`:120`) | `cloud-team-roster.test.ts` |
| `server/drivers/agents-board-tools.ts` | **sai** | T3 | lado dos bots do quadro (`board_add`, `board_list`, `board_update`), com a flag `board` do catálogo (`agents-catalog-profile.ts`, `agents-catalog.ts`, `agents-call.ts`), `DMZ_TEAM_BOARD` (`agents-turn.ts`, `bot-box/env.ts`, `agents-mcp-env.ts`), os nomes em `agents-tool-groups.ts` e `agent-tool-policy.ts`, as rotas internas `board/*` e `ROOM_SPLIT_PROMPT`; achado na T3, fora da D8 ([decisão](../../../docs/changes/decisions.md#quadro-dos-bots-na-t3)) | os testes de agentes perdem só os perfis e casos do quadro |
| `server/host/member-own-bot.ts` | **sai** | T3 | só servia à saída de membro (`team-member-left.ts` `stopBot`/`deleteBot`); achado na T3, decisão do orquestrador em 2026-12-15 | — |
| `server/cloud-team-policy.ts` | fica (parcial: ramo sai) | T3 | `startCloudTeamPolicy` retorna sem `cloudHome.team` (`:336`): sai; `remoteAccessPaths(false)` é usado pelo modo local (`index.ts:12421`) e fica (14-26), com `TEAM_PHONE_PAIRING_PATH` se ainda servir. Na T3 ficaram `remoteAccessPaths(team)`, com o parâmetro até a T7 (escolha 3), e `CLOUD_TEAM_POLICY_CHANGED_PATH`, que `routes/cloud-signed.ts` importa, até a T4 (escolha 1) | ficam: `cloud-team-policy.test.ts` (só o caso de `remoteAccessPaths`) |
| `server/cloud-team-admin.ts` | fica (parcial: ramo sai) | T3 | `teamAdminSummary` e `CLOUD_TEAM_ADMIN_PATH` saem na T4, não na T3: `routes/cloud-signed.ts` e `cloud-signed-team-admin.test.ts` (T4) ainda os importam (escolha 1 da T3); o `index.ts` deixou de usá-los na T3; os tipos (`ConnectionHealthWord`, `ConnectionStatus`, `PersonConnectionState`, `TeamAdminSummary`) ficam para `host/connection-health-host.ts` | — |
| `server/cloud-team.ts` | fica (parcial: ramo sai) | T3+T7 | tipos `CloudTeam`/`TeamRole` usados pelo modo servidor (`host/team-owners.ts`, `host/team-messages.ts`, `routes/team-owners.ts`, `routes/bot-access.ts` e outros); saem `personalMoveRefusal`, `memberLoginRefusal`, `teamMemberEmail`, `parseMemberClaim`, `teamRoleScopes`, `teamSessionExpiresAt`, `isTeamRole` quando o último consumidor sair (o de `sessions.ts` é 14-26) | ficam: `cloud-team.test.ts` |
| `server/routes/team-phone.ts` | fica (parcial: ramo sai) | T3 | rotas `/api/team/phone-pairing` e `/api/team/phones` devolvem `PASS` sem `team` (`:63,75`): saem; `sessionMember` fica (usado por `routes/github-sign-in.ts`, `routes/mcp-servers.ts`, `routes/team-connections.ts`); entrada `REMAINING` (1) | ficam: `team-phone.test.ts` |
| `server/team-welcome.ts` | fica (parcial: ramo sai) | T3 | ~~o armazenamento atende `GET /api/me` e `PUT /api/me/welcome` (linha `base`, modo servidor)~~ **Corrigido na T7:** não atendia. `PUT /api/me/welcome` já respondia 404 sem `team`, e a cauda do Team de `routes/me.ts` saiu em `dde4ce1f`; o módulo ficou sem chamador de produção (tabela de decisão do usuário); sai o `invited` das rotas assinadas | ficam: `team-welcome.test.ts` |
| `server/cloud-lending.ts` | fica (parcial: ramo sai) | T4 | saem `cloudHomeLendingRefusal`, `cloudHomeOwnTurnRefusal` (só com `CLOUD_HOME`/`CLOUD_PERSONAL`, `index.ts:9542,4651,7606,12840`), `createCloudRoutineAuthors` (`CLOUD_HOME ?`, `:707`), `teamLendingRefusal`; ficam `answeredByPerson` (`host/acting-person.ts`), `requestCheckBack`/`CheckBackWake` (check-backs) e o que `browser/lent-chrome.ts` (14-26) usa. **T4:** saem `teamLendingRefusal` e `answersOwnersLine`; `cloudHomeLendingRefusal`, `cloudHomeOwnTurnRefusal` e `createCloudRoutineAuthors` **ficam**: `host/phones.ts:7,74,104` (prova do dono no desktop) e `host/cloud-lending-turns.ts` os usam fora do Cloud | ficam: `cloud-lending.test.ts` (sai o caso de `teamLendingRefusal`) |
| `server/host/cloud-lending-turns.ts` | fica (parcial: ramo sai) | T4 | criado sempre (`index.ts:2766`) com `cloudHome: CLOUD_HOME !== null, team: CLOUD_TEAM?.name`; `roomRun`, `roomTurnStarted`, `roomTurnEnded` servem às salas; os ramos de Cloud saem | ficam: `cloud-lending-turns.test.ts` |
| `server/cloud-sharing.ts` | fica | — | constantes de audiência (`CLOUD_NOBODY_KEY`, `CLOUD_OUTSIDE_KEY`) usadas pelo modo servidor (`host/person-cards.ts`, `automation-destinations.ts`, `host/team-routines.ts`, `host/cloud-team-host.ts`, `index.ts:1014,1030`); sai `cloudShared` com `cloud-home-settle.ts`. Quem alcança: modo servidor (04) | `cloud-sharing.test.ts` saiu na T4: só cobria `cloudShared` |
| `server/host/cloud-team-host.ts` | fica | — | modo servidor (04 T4/T5: viewer, memória, perfil, caixa); sai `adoptServerProfile` (`if (CLOUD_TEAM)`) e o parâmetro `team` | ficam: `cloud-team-host.test.ts` |
| `server/host/team-box-scope.ts` | fica | — | modo servidor (via `cloud-team-host.ts`, 04 T5) | ficam: `team-box-scope.linux.test.ts`, `team-box-scope.test.ts` |
| `server/host/team-connections-host.ts` | fica | — | 12 (cuidado da 2026-12-13-12, `index.ts:1382`) | ficam: `team-connections-host.test.ts` |
| `server/routes/team-connections.ts` | fica | — | 12 (`/api/team/my-connections/*`, `index.ts:12011`) | ficam: `team-connections.test.ts` |
| `server/team-connections.ts` | fica | — | 12 (`connector-gate.ts`, `managed-policy.ts` e outros) | ficam: `team-connections.test.ts` |
| `server/host/team-owners.ts` | fica | — | modo servidor (04 T7) | ficam: `team-owners.test.ts` |
| `server/routes/team-owners.ts` | fica | — | modo servidor (04 T7); entrada `REMAINING` (1) com motivo de modo local | ficam: `team-owners.test.ts` |
| `server/host/team-messages.ts` | fica | — | modo servidor (04 T9) | ficam: `team-messages-department.test.ts`, `team-messages.test.ts`. **Corrigido na T7:** `team-messages-thread-answer.test.ts` saiu em `b55cd621`, porque só provava a resposta da caixa do Team a uma menção numa thread de sala, ramo que saiu com o `team` do módulo |
| `server/host/team-presence-host.ts` | fica | — | modo servidor (04 T9) | ficam: `team-presence-host.test.ts` |
| `server/team-presence.ts` | fica | — | modo servidor (04 T9) | ficam: `team-presence.test.ts` |
| `server/host/team-private.ts` | fica | — | modo servidor (04 T4) | ficam: `team-private.test.ts` |
| `server/host/team-routines.ts` | fica | — | 10 (04) | ficam: `team-routines.test.ts` |
| `server/host/team-ai-owner.ts` | fica | — | `host/no-ai-notice.ts`; ~~(modo servidor)~~ **Corrigido na T7:** no modo servidor a recusa do `no-ai-notice` é sempre `null`; o `index.ts` passa `team: null` literal e o módulo fica intacto (decisão do orquestrador, T7 B; tabela de decisão do usuário); o uso de `index.ts:11913` (só `CLOUD_TEAM`) sai | ficam: `team-ai-owner.test.ts` |
| `server/host/team-files-host.ts` | fica | — | 12 / modo servidor (`/api/team-files`, linhas `base`) | ficam: `team-files-host.test.ts` |
| `server/host/team-files.ts` | fica | — | idem | ficam: `team-files.test.ts` |
| `server/routes/team-files.ts` | fica | — | idem | — |
| `server/team-memory.ts` | fica | — | modo servidor (`/api/team-memory/*`, `bots.manage`); só os usos de `cloud-send-manifest.ts`/`cloud-send-memory.ts` são da mudança de casa (14-26) | ficam: `team-memory-integrity.e2e.test.ts`, `team-memory-search-cost.test.ts`, `team-memory.test.ts` |
| `server/team-memory-requests.ts` | fica | — | modo servidor | ficam: `team-memory-requests.test.ts` |
| `server/routes/team-context.ts` | fica | — | modo servidor | — |
| `server/team-mentions.ts` | fica | — | modo servidor (`isPeopleOnlyGroupSend`, `index.ts:10675`); os ramos `CLOUD_TEAM ?` (`:11907`, `:12050`, `:11337`) saem | ficam: `team-mentions.test.ts` |
| `server/team-coordination-rules.ts` | fica (parcial: ramo sai) | T3 | 11 (`department-wall.ts`, `section-context.ts`); `setTeamModels` só em `if (CLOUD_TEAM)` (`index.ts:14749`) sai | — |
| `server/team-setup-requests.ts` | fica | — | modo servidor (criado sem guarda, `index.ts:9074`) | ficam: `team-setup-requests.test.ts` |
| `server/team-computers.ts` | fica | — | modo servidor (`/api/team-computers/*`, `bots.trust`) | ficam: `team-computers.test.ts` |
| `server/team-backup.ts` | fica | — | modo servidor (`/api/teams/*`, `server.manage`) | ficam: `team-backup-workflow.test.ts`, `team-backup.test.ts` |
| `server/team-backup-words.ts` | fica | — | idem | — |
| `server/team-library.ts` | fica | — | modo servidor (`/api/team-library/*`) | ficam: `team-library.test.ts` |
| `server/team-library-pictures.ts` | fica | — | idem | ficam: `team-library-pictures.test.ts` |
| `server/team-manifest.ts` | fica | — | idem (pacotes e compartilhamento) | ficam: `team-manifest.test.ts` |
| `server/team-templates.ts` | fica | — | ~~idem (`host/share.ts`, `routes/share.ts`)~~ **Corrigido na T7:** a biblioteca de modelos do time só existia com `CLOUD_TEAM`; no modo servidor `/api/share/library` já respondia 404. Desde `dde4ce1f`, `host/share.ts` passa `library = null` literal e `routes/share.ts` só importa o tipo (tabela de decisão do usuário). As linhas 176 a 178 conferem: `routes/teams.ts` serve `/api/teams/*` e `/api/team-library/*` | — |
| `server/drivers/team-tools.ts` | fica | — | drivers Claude e Codex, sem constante do Cloud | — |
| `server/drivers/agents-team-memory-tool.ts` | fica | — | `drivers/agents-call.ts`, sem constante do Cloud | — |
| `server/headless/team-apply.ts` | fica | — | CLI headless (`headless/main.ts`), sem constante do Cloud | ficam: `team-apply.test.ts` |
| `server/headless/team-file.ts` | fica | — | idem | ficam: `team-file.test.ts` |
| `server/host/person-calendar.ts` | fica | — | modo servidor (`team-messages`, 04) | ficam: `person-calendar.test.ts` |
| `server/calendar-calls.ts` | fica | — | falso positivo (“ca**lend**ar”); `/api/calendar-calls/*` no modo servidor | ficam: `calendar-calls.test.ts` |
| `server/routes/calendar-calls.ts` | fica | — | idem | ficam: `calendar-calls.test.ts` |
| `server/cloud-backend.ts` | fica | — | escolha VPS/Boat do bot (`routes/bot-patch.ts`, `routes/config.ts`, `boat-account-change.ts`); não é o Cloud do OpenMausBot | ficam: `cloud-backend.test.ts` |
| `server/cloud-computer-background.ts` | fica | — | computador Boat do bot (provedor vivo com chave própria, charter de Integrações); `boatConfigured(cfg)` sem constante do Cloud (`index.ts:5534`) | ficam: `cloud-computer-background.test.ts` |
| `server/cloud-computer-counters.ts` | fica | — | idem (`boat-ready.ts`, `boat-recovery.ts`) | ficam: `cloud-computer-counters.test.ts` |
| `server/cloud-computer-disk.ts` | fica | — | idem | ficam: `cloud-computer-disk.test.ts` |
| `server/cloud-computer-files.ts` | fica | — | idem (`cloud-computer-tools.ts`) | ficam: `cloud-computer-files.test.ts` |
| `server/cloud-computer-once.ts` | fica | — | idem | ficam: `cloud-computer-once.test.ts` |
| `server/cloud-computer-tools.ts` | fica | — | idem (`POST /api/internal/computer/mcp`) | ficam: `cloud-computer-tools.test.ts` |
| `server/host/cloud-computer-power.ts` | fica | — | idem (liga/desliga o Boat do bot) | ficam: `cloud-computer-power.test.ts` |
| `server/host/cloud-computer-reset.ts` | fica | — | idem | ficam: `cloud-computer-reset.test.ts` |
| `server/host/cloud-computer-reset-asks.ts` | fica | — | idem | ficam: `cloud-computer-reset-asks.test.ts` |
| `server/host/cloud-computer-run-gate.ts` | fica | — | idem | ficam: `cloud-computer-run-gate.test.ts` |
| `server/host/cloud-computer-run-memory.ts` | fica | — | idem | ficam: `cloud-computer-run-memory.test.ts` |
| `server/host/cloud-computer-users.ts` | fica | — | idem | ficam: `cloud-computer-users.test.ts` |
| `server/routes/cloud-computer-recovery.ts` | fica | — | idem (`routes/computers.ts`) | ficam: `cloud-computer-recovery.test.ts` |
| `server/cloud-connections.ts` | **fica (modo local, 14-26)** | — | mudança de casa para o servidor próprio (`ownHome`, `routes/cloud-connections.ts:40-65`); `launcherOf` também em `mcp-start-time.ts` e `addressHere`/`runsHere` em `move-changes.ts` | ficam: `cloud-connections.test.ts` |
| `server/cloud-connections-host.ts` | **fica (modo local, 14-26)** | T4 | `ownHome`; saem os ramos de `cloudHome` (`prompt`, `stayed`, `personalRefusal`, `heldKeys`) | ficam: `cloud-connections-host.test.ts` |
| `server/routes/cloud-connections.ts` | **fica (modo local, 14-26)** | — | `ownHome` | — |
| `server/cloud-connections-prompt.ts` | **sai** | T4 | só com `deps.cloudHome` (`cloud-connections-host.ts:54`) | `cloud-connections-prompt.test.ts` |
| `server/cloud-connections-stayed.ts` | **sai** | T4 | só com `deps.cloudHome` (`:56`) | `cloud-connections-stayed.test.ts` |
| `server/cloud-send.ts` | **fica (modo local, 14-26)** | — | mudança de casa para o servidor próprio: `cloudSendOwner` aceita `ownHome.owner(auth)` e `desktopMainMover` (`index.ts:12008`) | ficam: `cloud-send-attachments.test.ts`, `cloud-send-big.test.ts`, `cloud-send-file-inventory.test.ts`, `cloud-send-removals.test.ts`, `cloud-send-settings.test.ts`, `cloud-send.test.ts` |
| `server/routes/cloud-send.ts` | **fica (modo local, 14-26)** | — | idem; o ramo `CLOUD_TEAM ? { refusal, scope }` sai (T3) | ficam: `cloud-send.test.ts` |
| `server/cloud-send-arrived.ts` | **fica (modo local, 14-26)** | — | idem (`own-home.ts` usa `movedFrom`) | ficam: `cloud-send-arrived.test.ts` |
| `server/cloud-send-chats.ts` | **fica (modo local, 14-26)** | — | idem | ficam: `cloud-send-chats.test.ts` |
| `server/cloud-send-files.ts` | **fica (modo local, 14-26)** | — | idem (`bot-move-size.ts`) | ficam: `cloud-send-files.test.ts` |
| `server/cloud-send-kinds.ts` | **fica (modo local, 14-26)** | — | idem | ficam: `cloud-send-kinds.test.ts` |
| `server/cloud-send-lease.ts` | **fica (modo local, 14-26)** | — | idem (`host/first-hour-host.ts`) | ficam: `cloud-send-lease.test.ts` |
| `server/cloud-send-manifest.ts` | **fica (modo local, 14-26)** | — | idem | — |
| `server/cloud-send-memory.ts` | **fica (modo local, 14-26)** | — | idem | ficam: `cloud-send-memory.test.ts` |
| `server/cloud-send-rows.ts` | **fica (modo local, 14-26)** | — | idem | — |
| `server/cloud-send-scope.ts` | **fica (modo local, 14-26)** | — | idem | ficam: `cloud-send-scope.test.ts` |
| `server/cloud-send-verify.ts` | **fica (modo local, 14-26)** | — | idem (`login-handoff.ts`) | ficam: `cloud-send-verify.test.ts` |
| `server/cloud-chat-merge.ts` | **fica (modo local, 14-26)** | — | idem | ficam: `cloud-chat-merge-grouping.test.ts`, `cloud-chat-merge.test.ts` |
| `server/cloud-owner-lines.ts` | **fica (modo local, 14-26)** | — | idem (`move-back.ts`) | ficam: `cloud-owner-lines.test.ts` |
| `server/cloud-move-http.ts` | **fica (modo local, 14-26)** | — | `createCloudMoveRoutes()` sem guarda (`index.ts:11892`): recusa a cópia antiga em qualquer modo; rota `off` no modo servidor | ficam: `cloud-move-http.test.ts` |
| `server/browser/lent-chrome.ts` | **fica (modo local, 14-26)** | — | Chrome emprestado do desktop (`host/browser.ts`, `lentChrome`) | ficam: `lent-chrome.test.ts` |
| `server/lent-computers.ts` | **fica (modo local, 14-26)** | — | computadores emprestados (modo local) | ficam: `lent-computers.test.ts` |
| `server/lent-mcp.ts` | **fica (modo local, 14-26)** | — | MCP emprestado (`isLentMcpPath`, `index.ts:12717`) | ficam: `lent-mcp.test.ts` |
| `server/lent-screen-guidance.ts` | **fica (modo local, 14-26)** | — | empréstimo (`index.ts:12976`) | ficam: `lent-screen-guidance.test.ts` |
| `server/own-server-lending-refusal.ts` | **fica (modo local, 14-26)** | — | servidor próprio (`!CLOUD_HOME && … ownHome`, `index.ts:12962`) | — |
| `server/routine-lending.ts` | **fica (modo local, 14-26)** | — | empréstimo em rotinas (`routes/routines.ts`) | ficam: `routine-lending-run.test.ts`, `routine-lending.test.ts` |
| `server/workspace-backup-team-private.ts` | **fica (modo local, 14-26)** | — | backup do workspace (`off` no modo servidor; sai na 14-26); usa `CLOUD_NOBODY_KEY` | ficam: `workspace-backup-team-private.test.ts` |
| `shared/cloud-computer.ts` | fica | — | Boat (`canWorkOnCloud`) | — |
| `shared/cloud-computer-recovery.ts` | fica | — | Boat | ficam: `cloud-computer-recovery.test.ts` |
| `shared/cloud-home.ts` | **sai** | T10 | `cloudHomeOffersPlace`: só `server/cloud-home.ts` e `src/lib/place.ts` (ramo do Cloud); depois da junção | — |
| `shared/cloud-hints.ts` | fica (parcial: ramo sai) | T10 | reexporta `packages/phone-protocol/src/cloud-hints.ts`; as dicas da boas-vindas do Cloud saem com os consumidores (`src/lib/cloud-setup.ts`, `host/team-join-host.ts`); `TEAM_PERSONAL_HINTS` e `TEAM_LEFT_REFUSAL` a conferir na T10 | — |
| `shared/team-backup.ts` | fica | — | modo servidor | — |
| `shared/team-computer.ts` | fica | — | modo servidor | — |
| `shared/team-files.ts` | fica | — | 12 / modo servidor | — |
| `shared/team-presence.ts` | fica | — | modo servidor | — |
| `shared/team-setup.ts` | fica | — | modo servidor | ficam: `team-setup.test.ts` |
| `server/host/outside-lineage.ts` | **dúvida** | — | ver D1 | ficam: `outside-lineage.test.ts` |
| `server/pages/access.ts` | **dúvida** | — | ver D3 | — |

### 2.2 Desktop (`electron/`; o `.d.mts` e os `node-test` acompanham o `.mjs`)

Ramos em `electron/main.mjs` e `preload.cjs` que saem na T8: imports e chamadas de `createCloudFocusWake` (`:83,261,1632`), `installCloudFiles` (`:86,2244`), `installTeamJoin` (`:87`), `createTeamProfileSeeds` (`:92,2195,2205`), e os canais deles em `preload.cjs`; os demais usos de `cloudAccount` ficam para a 14-26 (D7).

| Arquivo | Classe | Tarefa | Evidência / quem alcança | Testes do módulo |
| --- | --- | --- | --- | --- |
| `electron/cloud-focus-wake.mjs` | **sai** | T8 | acorda o My Cloud pelo Admin; `cloudAccount` é `null` desde a 09-10 (`main.mjs:250`) e o módulo é desligado sem `DMZ_CLOUD_FOCUS_WAKE=1`; uso em `main.mjs:83,261,1632` | `cloud-focus-wake.node-test.mjs` |
| `electron/team-join.mjs` | **sai** | T8 | `dmzbot://team/<id>`: abre um time pela sessão verificada do Admin | `team-join.node-test.mjs` |
| `electron/team-join-main.mjs` | **sai** | T8 | `installTeamJoin` (`main.mjs:87`) | — |
| `electron/team-profile-seed.mjs` | **sai** | T8 | perfil no servidor do Team Cloud (`main.mjs:2195,2205`, só com `place.kind === "team"`); `.d.mts` acompanha | `team-profile-seed.node-test.mjs` |
| `electron/team-places.mjs` | **sai** | T8 | times da sessão verificada; `two-places-main.mjs` (14-26) perde o import; `.d.mts` acompanha | `team-places.node-test.mjs` |
| `electron/team-move-main.mjs` | **sai** | T8 | mover bot do My Cloud para um time; `one-home-main.mjs` (14-26) perde o import; `.d.mts` acompanha | — |
| `electron/server-cloud-links.mjs` | **sai** | T8 | servidores próprios ligando o My Cloud; `bot-link-main.mjs` (14-26) perde o import; `.d.mts` acompanha | `server-cloud-links.node-test.mjs` |
| `electron/cloud-sync.mjs` | **sai** | T8 | Arquivos com o My Cloud (`/api/sync`, só no Cloud home); `src/components/FilesView.tsx` e `src/lib/cloud-files.ts` importam tipos (T9); `.d.mts` acompanha | `cloud-sync-name-collisions.node-test.mjs`, `cloud-sync-preload.node-test.mjs`, `cloud-sync-short-reads.node-test.mjs`, `cloud-sync.node-test.mjs` |
| `electron/cloud-sync-main.mjs` | **sai** | T8 | `installCloudFiles` (`main.mjs:86,2244`) | `cloud-sync-main.node-test.mjs` |
| `electron/cloud-sync-client.mjs` | **sai** | T8 | só `cloud-sync*` | `cloud-sync-client.node-test.mjs` |
| `electron/cloud-sync-engine.mjs` | **sai** | T8 | idem | `cloud-sync-engine.node-test.mjs` |
| `electron/cloud-sync-mark.mjs` | **sai** | T8 | idem | — |
| `electron/cloud-sync-plan.mjs` | **sai** | T8 | idem | `cloud-sync-plan.node-test.mjs` |
| `electron/cloud-sync-scan.mjs` | **sai** | T8 | idem (+ `lent-staged.mjs`, que sai) | `cloud-sync-scan.node-test.mjs` |
| `electron/cloud-sync-state.mjs` | **sai** | T8 | idem | `cloud-sync-state.node-test.mjs` |
| `electron/cloud-sync-rules.mjs` | **sai** | T10 | importado por `server/cloud-sync*.ts` e `server/lent-copies.ts` (saem na T4): só sai depois da junção; `.d.mts` acompanha | `cloud-sync-rules.node-test.mjs` |
| `electron/lent-folders.mjs` | **sai** | T8 | pastas emprestadas ao My Cloud, só por `cloud-sync*`; `.d.mts` acompanha | `lent-folders.node-test.mjs` |
| `electron/lent-staged.mjs` | **sai** | T8 | escrita em espera de pasta emprestada (`server/lent-copies.ts`), só por `cloud-sync.mjs` | `lent-staged.node-test.mjs` |
| `electron/lent-git.mjs` | **sai** | T8 | só `cloud-sync.mjs`; `.d.mts` acompanha | `lent-git.node-test.mjs` |
| `electron/cloud-rail.mjs` | **fica (modo local, 14-26)** | T8 (só Q246) | trilho e “Adicionar lugar” (`workspaces:add`/`probe`, `:275-283`) ficam pela resolução do orquestrador; o handler `workspaces:tailscale-peers` (`:284`) e `tailscalePeers` em `preload.cjs:203` saem pela Q246 (ver D6); `.d.mts` acompanha | ficam: `cloud-rail.node-test.mjs` |
| `electron/cloud-home.mjs` | **fica (modo local, 14-26)** | — | mistura o My Cloud com ajudantes que o trilho, os perfis locais e a janela usam (`main.mjs:85`, `cloud-rail.mjs:13`, `home-window.mjs:12`, `cloud-list.mjs:3`); `.d.mts` acompanha | ficam: `cloud-home.node-test.mjs` |
| `electron/cloud-list.mjs` | **fica (modo local, 14-26)** | — | `local-profiles.mjs`, `place-look.mjs`, `home-places.mjs`, `src/lib/places.ts`; `.d.mts` acompanha | ficam: `cloud-list.node-test.mjs` |
| `electron/cloud-operation.mjs` | **fica (modo local, 14-26)** | — | palavras do Admin, mortas com `cloudAccount = null`, mas importadas por `cloud-home.mjs`, `cloud-list.mjs`, `home-window.mjs` (14-26); `.d.mts` acompanha | ficam: `cloud-operation.node-test.mjs` |
| `electron/cloud-power.mjs` | **fica (modo local, 14-26)** | — | portão de energia usado por `computer-sharing.mjs`, `own-server-links.mjs`, `place-*.mjs`, `places-together.mjs`; `.d.mts` acompanha | ficam: `cloud-power.node-test.mjs` |
| `electron/cloud-cadence.mjs` | **fica (modo local, 14-26)** | — | `home-window.mjs` e `move-status.mjs` (14-26) | ficam: `cloud-cadence.node-test.mjs` |
| `electron/cloud-send.mjs` | **fica (modo local, 14-26)** | — | `place-move.mjs` (mover um bot entre os próprios lugares) e `own-home-main.mjs`; `.d.mts` acompanha | ficam: `cloud-send-big.node-test.mjs`, `cloud-send-move.node-test.mjs`, `cloud-send-team.node-test.mjs`, `cloud-send.node-test.mjs` |
| `electron/cloud-send-main.mjs` | **fica (modo local, 14-26)** | — | `one-home-main.mjs` (servidor próprio como casa); `.d.mts` acompanha | — |
| `electron/cloud-send-check.mjs` | **fica (modo local, 14-26)** | — | `cloud-send.mjs` | ficam: `cloud-send-check.node-test.mjs` |
| `electron/cloud-send-kinds.mjs` | **fica (modo local, 14-26)** | — | idem | ficam: `cloud-send-kinds.node-test.mjs` |
| `electron/cloud-send-parts.mjs` | **fica (modo local, 14-26)** | — | `cloud-send.mjs` e `server/cloud-send*.ts` (14-26); `.d.mts` acompanha | — |
| `electron/cloud-space.mjs` | **fica (modo local, 14-26)** | — | `cloud-send-kinds.mjs` | — |
| `electron/cloud-connections.mjs` | **fica (modo local, 14-26)** | — | `cloud-send.mjs`; `.d.mts` acompanha | ficam: `cloud-connections.node-test.mjs` |
| `electron/cloud-logins.mjs` | **fica (modo local, 14-26)** | — | `cloud-send.mjs`, `cloud-send-main.mjs`; `.d.mts` acompanha | ficam: `cloud-logins.node-test.mjs` |
| `electron/team-move.mjs` | **fica (modo local, 14-26)** | — | fases e diário de `place-move.mjs` e `bot-move-main.mjs`; `.d.mts` acompanha | ficam: `team-move-bring.node-test.mjs`, `team-move.node-test.mjs` |
| `electron/lending-activity.mjs` | **fica (modo local, 14-26)** | — | empréstimo do computador | — |
| `electron/lending-activity-window.mjs` | **fica (modo local, 14-26)** | — | idem | — |
| `electron/lending-dialogs.mjs` | **fica (modo local, 14-26)** | — | idem | ficam: `lending-dialogs.node-test.mjs` |
| `electron/lending-indicator.mjs` | **fica (modo local, 14-26)** | — | idem | — |
| `electron/lending-target.mjs` | **fica (modo local, 14-26)** | — | idem; `.d.mts` acompanha | ficam: `lending-target.node-test.mjs` |
| `electron/lending-words.mjs` | **fica (modo local, 14-26)** | — | idem | — |
| `electron/lent-mcp.mjs` | **fica (modo local, 14-26)** | — | idem; `.d.mts` acompanha | ficam: `lent-mcp.node-test.mjs` |
| `electron/lent-screen-failures.mjs` | **fica (modo local, 14-26)** | — | idem; `.d.mts` acompanha | — |
| `electron/lent-screen-presence.mjs` | **fica (modo local, 14-26)** | — | idem; `.d.mts` acompanha | ficam: `lent-screen-presence.node-test.mjs` |
| `electron/lent-screen-tools.mjs` | **fica (modo local, 14-26)** | — | idem; `.d.mts` acompanha | — |
| `electron/move-lending.mjs` | **fica (modo local, 14-26)** | — | idem | ficam: `move-lending.node-test.mjs` |
| `electron/server-lending.mjs` | **fica (modo local, 14-26)** | — | empréstimo a servidor próprio | — |
| `electron/home-window.mjs` | **fica (modo local, 14-26)** | — | fronteira: abre o My Cloud e também a tela de casa deste computador; `.d.mts` acompanha | ficam: `home-window-clean.node-test.mjs`, `home-window-pairing.node-test.mjs`, `home-window-profile.node-test.mjs`, `home-window-recovery.node-test.mjs`, `home-window-states.node-test.mjs`, `home-window.node-test.mjs` |
| `electron/one-home-main.mjs` | **fica (modo local, 14-26)** | — | fronteira: `own-home-main.mjs` (servidor próprio) reusa a mudança única; `cloudPage` fica | ficam: `one-home-main.node-test.mjs` |
| `electron/start-place.mjs` | **fica (modo local, 14-26)** | — | fronteira: cai para My Cloud e depois para This Mac | ficam: `start-place.node-test.mjs` |
| `electron/home-places.mjs` | **fica (modo local, 14-26)** | — | fronteira (lugares) | ficam: `home-places.node-test.mjs` |
| `electron/two-places-main.mjs` | **fica (modo local, 14-26)** | — | fronteira; perde o ramo de times (T8) | — |
| `electron/bot-link-main.mjs` | **fica (modo local, 14-26)** | — | fronteira (bot-link); perde `server-cloud-links` (T8) | ficam: `bot-link-main.node-test.mjs` |

### 2.3 Cliente (`src/`)

Ramos “Cloud (06)” da 04 em arquivos que ficam (T9): `App.tsx`, `AppNotices.tsx`, `Sidebar.tsx` (`TeamSideSwitch` `:1274`, `TeamSettingsDialog` `:1505`, `CloudOwner`), `SidebarFooterNav.tsx`, `DmzBotWelcome.tsx`, `HelperIntro`, `HelperSetup`, `SetupOffer.tsx`, `TemplateCard`, `onboarding/WelcomeFlow.tsx`, `FilesView.tsx` (Arquivos do My Cloud), `lib/usage-meter.ts` (plano), `lib/place.ts` (`cloudHomeOffersPlace`), `ChatMoreMenu.tsx` (compartilhar conversa), `bot-access/{VisibilitySection,ShareBotButton,HeaderShare,AskToChat,ShareBotDialog}` (04: dependem de `config.team`; conferir cada um contra `usePerPerson()`, detalhe 3).

| Arquivo | Classe | Tarefa | Evidência / quem alcança | Testes do módulo |
| --- | --- | --- | --- | --- |
| `src/components/cloud-welcome/CloudWelcome.tsx` | **sai** | T9 | boas-vindas do Cloud: `cloudWelcomeVisible` → `setsUpCloud(viewer)` exige `viewer.cloudHome` (`lib/onboarding.ts:52`), que o servidor só manda com `CLOUD_HOME` (`server/index.ts:12584`) | `CloudWelcome.test.ts` |
| `src/components/cloud-welcome/WelcomeBring.tsx` | **sai** | T9 | só `CloudWelcome` | `WelcomeBring.test.ts` |
| `src/components/cloud-welcome/BringMyCloud.tsx` | **sai** | T9 | só `WelcomeBring` | `BringMyCloud.test.ts` |
| `src/components/cloud-welcome/WelcomeSteps.tsx` | **sai** | T9 | só `CloudWelcome` | — |
| `src/components/cloud-welcome/WelcomeKeeper.tsx` | **sai** | T9 | `App.tsx:568`; mesmo portão | `WelcomeKeeper.test.ts` |
| `src/components/cloud-welcome/parts.tsx` | **sai** | T9 | só a boas-vindas do Cloud e `TeamWelcome` | — |
| `src/lib/cloud-welcome.ts` | **sai** | T9 | idem | `cloud-welcome.test.ts` |
| `src/lib/cloud-setup.ts` | **sai** | T9 | `cloudWelcomeStage` → `setsUpCloud` | `cloud-setup.test.ts` |
| `src/components/CloudSetup.tsx` | **sai** | T9 | `App.tsx:567`; mesmo portão | `CloudSetup.test.ts` |
| `src/components/CloudSetupSteps.tsx` | **sai** | T9 | só `HomeScreen.tsx` (14-26), no ramo do Cloud | — |
| `src/components/CloudIntent.tsx` | **sai** | T9 | `lib/cloud-intent.ts:21` exige `viewer.cloudHome` | `CloudIntent.test.ts` |
| `src/lib/cloud-intent.ts` | **sai** | T9 | idem; usos em `App.tsx`, `AppNotices.tsx` | `cloud-intent.test.ts` |
| `src/components/CloudEngineSignIn.tsx` | **sai** | T9 | aberto pela boas-vindas e pela intenção do Cloud | `CloudEngineSignIn.test.ts` |
| `src/components/CloudTimeZone.tsx` | **sai** | T9 | `due = viewer?.cloudHome && …` (`:30`) | `CloudTimeZone.test.ts` |
| `src/components/CloudAsleepStrip.tsx` | **sai** | T9 | energia do Cloud (servidor `cloud-power.ts` sai na T4) | — |
| `src/lib/cloud-power.ts` | **sai** | T9 | idem; ramos em `live-events.ts`, `api.ts`, `store.tsx`, `LiveConnectionStrip.tsx` | `cloud-power.test.ts` |
| `src/lib/cloud-plan.ts` | **sai** | T9 | plano do Cloud (`PublishedPageCard.tsx`, `usage-meter.ts` no ramo `cloud-home`) | — |
| `src/components/CloudOwner.tsx` | **sai** | T9 | dono do Cloud (`Sidebar.tsx`) | — |
| `src/components/TeamWelcome.tsx` | **sai** | T9 | `teamWelcomeDue({ team, … })` com `team = config?.team` (`App.tsx:265-268`); `config.team` só vem do Cloud (detalhe 3) | `TeamWelcome.test.ts` |
| `src/lib/team-welcome.ts` | **sai** | T9 | idem (`App.tsx`, `DmzBotWelcome.tsx`) | — |
| `src/components/TeamSideSwitch.tsx` | **sai** | T9 | troca de lado do Team (Q5; 04: “saem do modo servidor”) | `TeamSideSwitch.dom.test.ts` |
| `src/state/team-side.ts` | **sai** | T9 | idem; ramos em `bot-panel/Conversations.tsx`, `ChatMoreMenu.tsx`, `SetupOffer.tsx`, `TeamMapPage.tsx`, `lib/new-bot.ts`, `lib/own-team-bot.ts`, `state/thread-navigation.ts` | `team-side.test.ts` |
| `src/components/TeamSettingsDialog.tsx` | **sai** | T9 | configurações do Team (Q5; 04) | — |
| `src/lib/team-bulk-settings.ts` | **sai** | T9 | só `TeamSettingsDialog` | `team-bulk-settings.test.ts` |
| `src/components/TeamPrivateChatsLine.tsx` | **sai** | T9 | 04 (lado privado do Team) | `TeamPrivateChatsLine.test.ts` |
| `src/components/conversation-share/ConversationShareDialogs.tsx` | **sai** | T9 | compartilhamento de conversa do Team (Q5); o servidor responde 404 sem `team` | `ConversationShareDialogs.dom.test.ts` |
| `src/components/conversation-share/ShareRowItems.tsx` | **sai** | T9 | idem | — |
| `src/components/conversation-share/conversation-share.ts` | **sai** | T9 | idem | — |
| `src/components/MoveToTeam.tsx` | **sai** | T9 | mover do My Cloud para um time (`electron/team-move-main.mjs` sai) | `MoveToTeam.test.ts` |
| `src/lib/cloud-files.ts` | **sai** | T9 | Arquivos com o My Cloud (`electron/cloud-sync.mjs`); ramos em `FilesView.tsx`, `SidebarFooterNav.tsx`, `SidebarPhoneBar.tsx`, `SidebarProfileMenu.tsx` | — |
| `src/components/devices/use-tailscale-peers.ts` | **sai** | T9 (Q246) | só `PlaceAddSheet.tsx`; ver D6 | — |
| `src/components/MoveToMyCloud.tsx` | **fica (modo local, 14-26)** | — | também em `devices/DeviceMoveBots.tsx`, `LivesOn.tsx`, `MoveTo.tsx`, `Sidebar.tsx`, `SidebarBotMenu.tsx`; mudança de casa (na dúvida, 14-26) | ficam: `MoveToMyCloud.dom.test.ts` |
| `src/components/AccountMove.tsx` | **fica (modo local, 14-26)** | — | mudança de casa (`lib/cloud-send.ts`) | ficam: `AccountMove.test.ts` |
| `src/components/CloudSendStrip.tsx` | **fica (modo local, 14-26)** | — | idem | ficam: `CloudSendStrip.test.ts` |
| `src/components/CloudKeepHere.tsx` | **fica (modo local, 14-26)** | — | idem (`ImportExportPage.tsx`) | ficam: `CloudKeepHere.test.ts` |
| `src/lib/cloud-send.ts` | **fica (modo local, 14-26)** | — | `MoveToPlace.tsx`, `MoveBack.tsx`, `PlaceGroups.tsx`, `TwoPlacesCard.tsx`, `lib/places.ts` | ficam: `cloud-send.test.ts` |
| `src/lib/cloud-work.ts` | **fica (modo local, 14-26)** | — | estado da janela de casa (`HomeScreen.tsx`, `ChatErrorBanner.tsx`, `LiveConnectionStrip.tsx`, `MediaCard.tsx`) | ficam: `cloud-work.test.ts` |
| `src/lib/cloud-look.ts` | **fica (modo local, 14-26)** | — | aparência dos lugares (`PlaceMark.tsx`, `place-look.ts`, `SettingsNav.tsx`) | — |
| `src/lib/cloud-extra.ts` | **fica (modo local, 14-26)** | — | `PlaceAddSheet.tsx`, `SwatchRadios.tsx` | — |
| `src/components/cloud-buy/parts.tsx` | **fica (modo local, 14-26)** | — | `PlaceAddSheet.tsx`, `DesktopWorkspaceSwitcher.tsx`, `SidebarProfileMenu.tsx`, `whats-new/*` | — |
| `src/components/LendComputerSwitch.tsx` | **fica (modo local, 14-26)** | — | empréstimo | ficam: `LendComputerSwitch.dom.test.ts` |
| `src/components/LendingActivity.tsx` | **fica (modo local, 14-26)** | — | idem | — |
| `src/lib/use-lend-computer.ts` | **fica (modo local, 14-26)** | — | idem | — |
| `src/cloud-work-preview.tsx` | **fica (modo local, 14-26)** | — | prévia da janela de casa (`electron/home-window.mjs`) | — |
| `src/components/PlaceAddSheet.tsx` | **fica (modo local, 14-26)** | — | resolução do orquestrador (passo 6a da 14-26); perde só a lista de pares do Tailscale (Q246) | ficam: `PlaceAddSheet.test.ts` |
| `src/lib/cloud-guest.ts` | fica | — | nome do Cloud; `canWriteIn`/`reactorOf` servem à sessão com várias pessoas (modo servidor) | ficam: `cloud-guest.test.ts` |
| `src/components/CloudBackendPicker.tsx` | fica | — | Boat/VPS do bot | ficam: `CloudBackendPicker.test.ts` |
| `src/components/CloudComputerRecovery.tsx` | fica | — | Boat | ficam: `CloudComputerRecovery.dom.test.ts` |
| `src/components/CloudScreenPreview.tsx` | fica | — | Boat | ficam: `CloudScreenPreview.test.ts` |
| `src/components/ResetCloudComputerButton.tsx` | fica | — | Boat | ficam: `ResetCloudComputerButton.dom.test.ts`, `ResetCloudComputerButton.test.ts` |
| `src/components/HostedMcpIcon.tsx` | fica | — | falso positivo: catálogo de apps MCP de terceiros | — |
| `src/lib/hosted-mcp-apps.ts` | fica | — | idem | ficam: `hosted-mcp-apps.test.ts` |
| `src/components/team-files/TeamFilesPage.tsx` | fica | — | 12 | ficam: `TeamFilesPage.test.ts` |
| `src/state/team-chats.ts` | fica | — | modo servidor (04 T11) | ficam: `team-chats.session.test.ts`, `team-chats.test.ts` |
| `src/state/team-people.ts` | fica | — | modo servidor (04 T11) | ficam: `team-people.test.ts` |
| `src/state/team-presence.ts` | fica | — | modo servidor (04 T11) | ficam: `team-presence.dom.test.ts` |
| `src/lib/team-browser.ts` | fica | — | modo servidor (04 D1) | ficam: `team-browser.test.ts` |
| `src/lib/team-work-queue.ts` | fica | — | modo servidor (caixa) | ficam: `team-work-queue.test.ts` |
| `src/lib/team-canvas.ts` | fica | — | 11 (mapa) | ficam: `team-canvas.test.ts` |
| `src/lib/team-canvas-computers.ts` | fica | — | 11 | ficam: `team-canvas-computers.test.ts` |
| `src/lib/team-canvas-dept-links.ts` | fica | — | 11 | ficam: `team-canvas-dept-links.test.ts` |
| `src/lib/team-canvas-handoffs.ts` | fica | — | 11 | ficam: `team-canvas-handoffs.test.ts` |
| `src/lib/team-map.ts` | fica | — | 11 | ficam: `team-map.test.ts` |
| `src/lib/team-catalog.ts` | fica | — | modo servidor (biblioteca) | — |
| `src/lib/team-news.ts` | fica | — | aviso de novidades | — |
| `src/lib/own-team-bot.ts` | fica | — | perde o ramo de `team-side` (T9) | ficam: `own-team-bot.test.ts` |
| `src/components/RoutineCalendarPage.tsx` | fica | — | falso positivo (“ca**lend**ar”); 10 | ficam: `RoutineCalendarPage.dialogs.test.ts`, `RoutineCalendarPage.ime.test.ts`, `RoutineCalendarPage.simple.test.ts`, `RoutineCalendarPage.test.ts` |
| `src/components/automations/AutomationsCalendar.tsx` | fica | — | falso positivo | — |
| `src/components/routines/CalendarEventCard.tsx` | fica | — | falso positivo | ficam: `CalendarEventCard.test.ts` |
| `src/components/routines/CalendarGrid.tsx` | fica | — | falso positivo | — |
| `src/components/routines/CalendarSidebar.tsx` | fica | — | falso positivo | — |
| `src/lib/calendar-calls.ts` | fica | — | falso positivo | — |
| `src/lib/routine-calendar.ts` | fica | — | falso positivo | ficam: `routine-calendar.test.ts` |

### 2.4 Testes sem o nome do módulo (além da coluna “Testes”)

| Teste ou fixture | Classe | Tarefa |
| --- | --- | --- |
| `server/cloud-browser/cloud-browser.test.ts`, `hardening.test.ts`, `download-disk-failure.test.ts`, `server/cloud-browser/testing/fake-computer.ts` | **sai** | T5 |
| `server/host/browser-cloud-sandbox.test.ts` | **sai** | T5 |
| `server/cloud-installation-removed.test.ts` | **sai** | T4 (`routes/cloud-signed.ts`) |
| `server/testing/lending-memory-reference.ts` | **sai** | T4 |
| `electron/cloud-files-accounts.node-test.mjs` | **sai** | T8 (`cloud-sync-main.mjs`) |
| `electron/team-move-bring.node-test.mjs` | **sai** | T8 (`team-move-main.mjs`) |
| `electron/fixtures/cloud-sync-fake-cloud.mjs` | **sai** | T8 |
| `scripts/testing/cloud-welcome-preview.tsx` | **sai** | T10 |
| `server/cloud-home-refused.test.ts`, `server/hosted-workspace-refused.test.ts` | **fica**: provam a recusa; passam a cobrir `retired-modes.ts` sem mudar o que provam (a coluna “Testes” os lista junto de `cloud-home.ts`/`enterprise.ts`; não saem) | T2 |
| `server/cloud-home-address.test.ts` | sai com `cloud-home.ts` se só cobre o endereço do Cloud; conferir na T2/T4 | T4 |
| `electron/cloud-send-team.node-test.mjs`, `electron/cloud-first-open.node-test.mjs`, `electron/cloud-lending.node-test.mjs`, `electron/cloud-provider-move.node-test.mjs`, `server/team-move-scope.test.ts` | fica (modo local, 14-26) | — |
| `scripts/testing/cloud-preview.e2e.test.ts`, `cloud-preview.tsx` | fica (Boat) | — |

Testes que **ficam e perdem casos** do Cloud (mudar o mínimo, na tarefa do módulo): `scripts/docker-image.test.ts` (T2/T10), `server/bot-box/{box,detect,env,tool-caches}.test.ts`, `server/cache-sweep/sweeper*.test.ts`, `server/claude-sign-in-viewer.test.ts`, `server/config.test.ts`, `server/drivers/acp/opencode-go.test.ts`, `server/drivers/agents-*.test.ts`, `server/drivers/chat-mcp-*.test.ts`, `server/drivers/codex-account-home.test.ts`, `server/drivers/codex-turns-{4,6}.test.ts`, `server/drivers/own-mcp-http.test.ts`, `server/host/browser.test.ts`, `server/live-call.test.ts`, `server/managed-policy.test.ts`, `server/perf/disk-usage.test.ts`, `server/plan-usage.test.ts`, `server/process-room.test.ts`, `server/registry-c1-backups.test.ts`, `server/routes/instances.test.ts`, `server/system-prompt.test.ts`, `server/identity/route-gate.test.ts:75` (`/api/cloud/plan`), `server/group-local-vm.e2e.test.ts`, `server/parallel-threads.e2e.test.ts`, `server/x-research.e2e.test.ts`, `scripts/testing/deploy-update.test.ts`, `scripts/testing/included-hosting-ui.e2e.test.ts`, `src/locales/vocabulary.test.ts`, `electron/updater.test.mjs` (importa `myCloudOrigin`, 14-26).

## 3. Rotas da tabela de permissões (`server/identity/route-permissions.ts`) `[05]`

**Saem na 13-06** (linha da tabela, handler e catraca no mesmo commit):

| Linha | Handler | Tarefa | Evidência |
| --- | --- | --- | --- |
| `off("/api/cloud/*")` `:359` | `routes/cloud-signed.ts`, `cloud-power.ts`, `cloud-woke.ts`, `cloud-team-policy.ts`, `cloud-team-roster.ts`, `cloud-home.ts` (`/health`, `/pairing`), `cloud-diagnose.ts`, `cloud-team-admin.ts`, `host/team-away.ts`, `team-slack.ts` (`/machines/slack`) | T3/T4 | só com `cloudHome`; os caminhos `/api/cloud/pages/token` e `/api/cloud/community/submissions` são chamadas de saída (D3) |
| `off("/api/sync/*")` `:363` | `routes/cloud-sync.ts` | T4 | `cloudHome()` (`:37`) |
| `off("/api/slack/team/*")` `:371` | `routes/team-slack.ts` | T9 (handler saiu na T3; o cliente ainda nomeia a rota) | |
| `off("/api/team-move-in/*")` `:372` | `team-move-in.ts` | T9 (handler saiu na T3; o cliente ainda nomeia a rota) | `CLOUD_TEAM ?` |
| `off("/api/team/phone-pairing")` `:373`, `off("/api/team/phones/*")` `:374` | `routes/team-phone.ts` | T3 | `PASS` sem `team` (`:63,75`) |
| `off("/api/bots/:id/tasks/:id/share")` `:347` | `routes/conversation-share.ts` | T3 | 404 sem `team` (`:93-94`) |
| `base(["GET","POST"], "/api/bots/:id/memory/team")` `:120`, `base(["DELETE"], "/api/bots/:id/memory/team/:id")` `:121` | `routes/conversation-share.ts` | T3 | idem |
| `need("server.manage", "/api/starter/*")` `:313` | `routes/starter-awake.ts` | T4 | Starter Cloud |
| `base(["GET"], "/api/board")` `:90`, `base(["POST"], "/api/board/items")` `:91`, `base(["PATCH","DELETE"], "/api/board/items/:id")` `:92` | `routes/board.ts` (e `routes/board-tools.ts`, rota interna) | T9 (o handler saiu na T3; a linha fica enquanto `src/` chamar a rota: a catraca exige uma linha para todo caminho que o cliente nomeia) | `PASS` sem `on()` = `Boolean(CLOUD_TEAM)` (`routes/board.ts:67`, `board/wiring.ts:63`) |

**Ficam (modo local, 14-26)** apesar do motivo “Cloud, going away in 2026-12-13-06” que a 05 escreveu (o texto do motivo pode passar a citar a 14-26): `/api/cloud-send/*` `:360`, `/api/cloud-connections/*` `:361`, `/api/cloud-move/*` `:362`, `/api/shared-computers/*` `:364`, `/api/bot-link/*` `:365`, `/api/bot-moves/*` `:366`, `/api/move/*` `:367`, `/api/fleet/*` `:370`, `/api/places/*` `:378`, `/api/desktop/*` `:379`, `/api/phones/*` `:375`, `/api/usb-phones/*` `:376`, `/api/setup-import/*` `:377`. `bot-moves` é criado quando `!CLOUD_HOME && !HOSTED_WORKSPACE` (`index.ts:12008`), ou seja, no modo local.

**Ficam (Boat):** `off("/api/boat/*")` `:368` (`boat-sign-in-host.ts`: conta Boat própria) e `off("/api/box/*")` `:369` (sem handler de produção; só `server/testing/fake-boat-oauth.ts`). O motivo “Cloud” da 05 não confere; a linha não é da 13-06.

**Ficam no modo servidor** com nome de time: `/api/team-files*`, `/api/team-map`, `/api/team/people`, `/api/team/my-connections/*` (12), `/api/team-computers/*`, `/api/teams/*`, `/api/team-library/*`, `/api/team/*`, `/api/team/reports-to`, `/api/team-memory/*`, `/api/me/welcome`, `/api/workspace/*`, `/api/workspace/banner`, `/api/calendar-calls/*`.

Catracas de rota: `scripts/testing/route-permission-ratchet.test.ts` não lista rotas do Cloud por nome; acerta-se pela própria tabela. `server/identity/route-gate.test.ts:75` usa `/api/cloud/plan` (T4).

## 4. Catracas, catálogo e pacotes

### 4.1 `REMAINING` (`scripts/testing/admin-scope-ratchet.test.ts`)

| Entrada | Hoje | Depois | Tarefa |
| --- | --- | --- | --- |
| `server/cloud-owner.ts` (2) | motivo genérico de modo local | sai com o arquivo | T4 |
| `server/index.ts` (10) | “Cloud owner and move-in: 2026-12-13-06 (6)” | 4, sem citar a 06 | T3/T4/T7 |
| `server/sessions.ts` (3) | “a personal Cloud's admin-only sessions: 2026-12-13-06 (1)” | 2 (o `if (CLOUD_PERSONAL) sessions.requireAdmin(` do `index.ts` e o ramo em `sessions.ts`) | T4/T7 |
| `server/host/first-hour-host.ts` (1) | “a personal Cloud's first hour: 2026-12-13-06” | sai a entrada (o arquivo fica) | T4 |
| `server/routes/conversation-share.ts` (1) | “a Team Cloud's alone: 2026-12-13-06” | sai com o arquivo | T3 |
| `server/routes/cloud-sync.ts` (1) | motivo genérico | sai com o arquivo | T4 |
| `server/routes/team-phone.ts` (1) | motivo genérico | sai se a checagem estiver nas rotas de telefone (conferir) | T3 |
| `server/routes/team-owners.ts` (1) | motivo genérico | conferir se a checagem está num ramo `team` | T7 |

As demais entradas com “pairing, Cloud, phones, desktop” (`own-home.ts`, `cli-pairing.ts`, `host/phones.ts`, `routes/shared-computers.ts`, `routes/cli-login.ts`, `routes/email-sign-in.ts`, `routes/local-apps.ts`, `routes/pair-extension.ts`, `routes/share-computer.ts`) são do modo local (14-26).

`scripts/testing/file-size-ratchet.test.ts:19` (`server/index.ts`: 14915) baixa na tarefa que encolhe o `index.ts`. `src/components/RoutineCalendarPage.tsx` (`:29`) não muda (falso positivo).

### 4.2 Catálogo (`src/locales/en.json`, 13.780 chaves)

Prefixos candidatos (a T10 apaga só as chaves sem uso depois da junção, por busca de uso):

| Prefixo | Chaves | Destino provável |
| --- | --- | --- |
| `cloudWelcome.*` (`bring`, `files`, `step`, `engine`, `done`, `invite`, `compact`) | ≈50 | sai (boas-vindas do Cloud) |
| `cloudSetup.*`, `cloudIntent.*`, `cloudHowTo.*`, `cloudHome.*` | ≈35 | sai |
| `cloudBuy.*` (`signIn`, `pay`, `setup`, `extra`, `benefit`, `row`, `color`, `card`, `plan`, `timeline`, `one`, `team`, `promise`, `ready`) | ≈130 | parte fica com `cloud-buy/parts.tsx` (14-26); o resto sai por busca de uso |
| `teamSettings.*`, `teamMove.refused`, `native.teamMove`, `server.teamSlack`, `chat.cloudGuest` | ≈25 | sai (conferir `chat.cloudGuest`, usado por `lib/cloud-guest.ts`, que fica) |
| `native.cloud.*` (46), `cloudAccount.keepHere`, `cloudSend.*` (≈120), `botAccess.cloud`, `vm.cloud` | ≈200 | ficam enquanto o código 14-26 os usar; sai o que só a T8/T9 usava |
| `server.cloudComputer`, `server.cloudReset`, `computer.cloud`, `hostedMcp.*` | — | ficam (Boat; apps MCP de terceiros) |

### 4.3 Pacotes

Nenhuma dependência de `package.json` é importada só por arquivos que saem (varredura dos imports de produção em `server/`, `shared/`, `electron/`, `src/`, `scripts/`, `companion/`, `packages/`). A T10 refaz a varredura depois da junção.

## 5. Scripts, workflows, `deploy/`, `packages/` e companion

| Arquivo | Classe | Tarefa | Evidência |
| --- | --- | --- | --- |
| `scripts/bundle-server.mjs` | fica (parcial) | T2/T10 | entradas `cloud-home-start.ts` (`:94`) e `lending-memory.worker.ts` (`:52`) saem |
| `Dockerfile` (estágios `edge`, `tunnel`, `cloud-home`, `:33-47`, `:140-235`) | **sai** (os três estágios) | T10 (o `test -f cloud-home-start.js`, `:214`, quebra na T2) | só o estágio `cloud-home` usa `edge` e `tunnel`; o alvo `server` (`:238`) não |
| `deploy/fly/Caddyfile`, `Caddyfile.tls`, `Caddyfile.tunnel`, `edge-routes.caddy`, `fly.toml` | **dúvida** (D2) | T10 | só o estágio `cloud-home` os copia (`Dockerfile:195`) |
| `scripts/docker-image.test.ts` | fica (parcial) | T2/T10 | importa `cloud-home-start.ts` (`:8`) e `cloudHomeConfiguration` (`:7`) |
| `scripts/launch-team-board.ts` | **sai** | T4 (D-T4b; era T10) | “A throwaway Team Cloud on this computer”; usa `cloudPairingSignature` |
| `scripts/verify-cloud-welcome.ts`, `scripts/testing/cloud-welcome-preview.tsx` | **sai** | T10 | boas-vindas do Cloud |
| `scripts/verify-cloud-preview.ts`, `scripts/testing/cloud-preview.tsx`, `cloud-preview.e2e.test.ts` | fica (Boat) | — | `ComputerPanel` com transporte Boat |
| `scripts/verify-cloud-rail.ts` | fica (modo local, 14-26) | — | trilho |
| `scripts/verify-lend-automatically.ts`, `scripts/verify-windows-lend.ts`, `scripts/smoke-cua-win-lend.{mjs,electron.cjs}`, `scripts/testing/lend-automatically-preview.tsx` | fica (modo local, 14-26) | — | empréstimo |
| `scripts/smoke-login-handoff.cjs` e o passo de `ci.yml:419-421` | fica (modo local, 14-26) | — | caminho do segredo de `cloud-logins.mjs`, que serve também à mudança para o servidor próprio |
| `ci.yml:383` (`smoke:cua-win-lend`), `package.json:66` | fica (modo local, 14-26) | — | |
| `scripts/bench-team-memory-search.ts`, `scripts/verify-team-backup.ts`, `scripts/testing/team-*-ui.e2e.test.ts`, `team-computers-*` | fica (modo servidor) | — | sem variável do Cloud |
| `scripts/prepare-cloudflared.mjs`, `prepare-cloudflared.test.mjs`, `scripts/testing/cloudflared-pins.test.ts` | fica | — | falso positivo (`cloudflared`) |
| `deploy/e2e/own-server-link-ssh.mjs` | fica (modo local, 14-26) | — | bot-link |
| `packages/phone-protocol/src/cloud-hints.ts` | fica (parcial) | T10 | segue `shared/cloud-hints.ts`; `packages/phone-protocol` fica pela 14-26 |
| `packages/phone-protocol/src/team-presence.ts`, `team-setup.ts` | fica | — | modo servidor |
| `companion/` | — | — | nenhum arquivo com o critério |
| `.github/workflows/` | — | — | nenhum job só do Cloud (os achados acima são do modo local) |

## 6. Documentação (Tarefa 11)

**Saem:** `apps/docs/content/docs/getting-started/using-the-desktop-app-with-my-cloud.mdx`, `apps/docs/content/docs/troubleshooting/google-sign-in-cloud-browser.mdx`, `docs/cloud-turn-cap.md`, `docs/team-slack.md`, `docs/verification/team-slack.md`, `docs/team-board.md` e `docs/verification/team-board.md` (se D8 confirmar), as imagens de `docs/screenshots/docs-my-cloud-*.png`, `docs/screenshots/automations-journey/cloud/`, `docs/pr-screenshots/storage-view/storage-team-cloud-*`, `docs/verification/evidence/whats-new/cloud-*` e `docs/verification/evidence/cloud-plan-cards/` (conferir se alguma página viva as cita antes).

**Ajustar (citam o Cloud de passagem):** `docs/files.md` (35 menções), `docs/bot-box.md`, `docs/multi-device.md`, `docs/announcements.md`, `docs/self-hosting.md`, `docs/memory.md`, `docs/browser-packaging.md`, `docs/proactive-routines.md`, `docs/idle-reclaim.md`, `docs/feature-flags.md`, `docs/custom-mcp-servers.md`, `docs/ios-companion.md`, `docs/bitwarden.md`, `docs/routine-schedules.md`, `docs/team-files.md`, `docs/team-incidents.md`, `docs/design/self-hosted-design.md`, `docs/verification/{talk-shortcut,own-home,proactive-routines,live-calls,team-access,question-cards,published-apps,onboarding}.md`, `apps/docs/content/docs/security/permissions-and-secrets.mdx`, `getting-started/move-from-grok-bot.mdx`, `features/automation.mdx`, `troubleshooting/logs.mdx`, `computers/cloud-and-vps.mdx` (Boat fica: só tirar o Cloud do OpenMausBot).

**Ficam (modo local, 14-26):** `apps/docs/.../computers/lend-to-your-server.mdx`, `docs/verification/cloud-rail.md`, `docs/verification/evidence/{lend-automatically,windows-lend,cloud-move-warning,cloud-sidebar-night}/`, `docs/pr-screenshots/{cloud-rail,rail-this-mac,rail-workspaces}/`. **Ficam:** `docs/verification/cloud-preview.md` (Boat), `apps/docs/.../connected-apps/self-hosted-composio.mdx`, `docs/team-sharing.md` e `docs/verification/team-sharing.md` (modelos de bot, não compartilhamento de conversa), os `team-*` de verificação do modo servidor e os falsos positivos de “calendar”.

**Charters (T11):** Integrações e serviços auxiliares (`context.md:16,22,26,34-36,45,53,55,64,68-69,80,83,91`), Servidor e conversas, Interface e desktop, Distribuição e operação (estágio `cloud-home`, `deploy/fly/`). `.oss-scanner/threat_model.md:28,279` cita o estágio `cloud-home` e `deploy/fly/`.

## 7. Lista à parte: fica (modo local, 14-26) — insumo do plano da 2026-12-14-26

A 13-06 não retira nada disto; o que for só do Cloud dentro desses arquivos (ramos) sai na 13-06, como dito no quadro.

- **Servidor, mudança de casa para o servidor próprio:** `cloud-send.ts`, `cloud-send-{arrived,chats,files,kinds,lease,manifest,memory,rows,scope,verify}.ts`, `routes/cloud-send.ts`, `cloud-chat-merge.ts`, `cloud-owner-lines.ts`, `cloud-connections.ts`, `cloud-connections-host.ts`, `routes/cloud-connections.ts`, `cloud-move-http.ts`, `own-home.ts`, `bot-moves.ts` e `routes/bot-moves.ts`, `move-*`, `routes/places-elsewhere.ts`, `bot-link/*`. Atenção: `cloud-connections.ts` exporta `launcherOf` para `mcp-start-time.ts` e `addressHere`/`runsHere` para `move-changes.ts`.
- **Servidor, empréstimo:** `browser/lent-chrome.ts`, `lent-computers.ts`, `lent-mcp.ts`, `lent-screen-guidance.ts`, `own-server-lending-refusal.ts`, `routine-lending.ts`, `shared-computers.ts`, `routes/shared-computers.ts`, `workspace-backup-team-private.ts` (backup do workspace), `cloud-team-policy.ts` (`remoteAccessPaths(false)`, caminhos de pareamento).
- **Desktop:** `cloud-rail.mjs` (com `workspaces:add`/`probe`), `cloud-home.mjs`, `cloud-list.mjs`, `cloud-operation.mjs`, `cloud-power.mjs`, `cloud-cadence.mjs`, `cloud-send.mjs`, `cloud-send-{main,check,kinds,parts}.mjs`, `cloud-space.mjs`, `cloud-connections.mjs`, `cloud-logins.mjs`, `team-move.mjs`, `lending-{activity,activity-window,dialogs,indicator,target,words}.mjs`, `lent-mcp.mjs`, `lent-screen-{failures,presence,tools}.mjs`, `move-lending.mjs`, `server-lending.mjs`, `home-window.mjs`, `one-home-main.mjs`, `start-place.mjs`, `home-places.mjs`, `two-places-main.mjs`, `bot-link-main.mjs` (e os `.d.mts` e `node-test` de cada um). Em `main.mjs`, os ramos do My Cloud que dependem de `cloudAccount` (`:261,603,1141,1149,1170,1206,1371,1631,1713,2167,2178,2194,2199,2232`) ficam para a 14-26 (ver D7).
- **Cliente:** `PlaceAddSheet.tsx`, `MoveToMyCloud.tsx`, `AccountMove.tsx`, `CloudSendStrip.tsx`, `CloudKeepHere.tsx`, `lib/cloud-send.ts`, `lib/cloud-work.ts`, `lib/cloud-look.ts`, `lib/cloud-extra.ts`, `cloud-buy/parts.tsx`, `LendComputerSwitch.tsx`, `LendingActivity.tsx`, `lib/use-lend-computer.ts`, `src/cloud-work-preview.tsx`, `HomeScreen.tsx`.
- **Scripts, CI e docs:** `scripts/verify-cloud-rail.ts`, `verify-lend-automatically.ts`, `verify-windows-lend.ts`, `smoke-cua-win-lend.*`, `smoke-login-handoff.cjs` (e `ci.yml:383,419-421`), `scripts/testing/lend-automatically-preview.tsx`, `deploy/e2e/own-server-link-ssh.mjs`, `apps/docs/.../lend-to-your-server.mdx`, `docs/verification/cloud-rail.md`.
- **Rotas:** as 13 linhas listadas em §3 (“Ficam (modo local, 14-26)”).
- **Correção ao mapa da 14-26:** os e2e `cloud-computer-*` e a prévia `cloud-preview` não são da 13-06: são do Boat e ficam (§0, correção 1).

## 8. Dúvidas, com evidência e recomendação

**D1. Confinamento de trabalho de fora (`server/host/outside-lineage.ts` e afins).** Evidência: o confinamento só liga com `deps.home && deps.team` (`outside-lineage.ts:78`; ramos de time em `:91`, `:106`, `:116`), e o `index.ts` passa `home: Boolean(CLOUD_HOME), team: Boolean(CLOUD_TEAM), solo: () => cloudHome?.solo() === true` (`:2757-2758`): hoje nunca confina. Mas o módulo é criado sempre e responde por regras vivas fora do Cloud: `eventTurn`, `confinedWork` (`index.ts:5073`, `5282`, `5350`), `routineFromOutside` (`:13129`), `mayReach` (`:13709`, `13750`), `guestEngineRefusal`, `outsideWorkStaysHere`. Quem usa: `index.ts`, `bot-link/owner-lineage.ts` (14-26), `host/outside-writes.ts`, `host/work-thread.ts`; afins: `host/outside-fence.ts` (usado por `bot-link/far-side.ts`, `host/team-messages.ts`, `index.ts`), `host/outside-writes.ts`, `outside-file-guard.ts` (sem relação com o Cloud: abrir arquivo fora do workspace). O que quebra se sair: o arquivo inteiro não pode sair (perderia as regras de alcance de hoje); tirar só os ramos de `home`/`team`/`solo` remove o confinamento que a 2026-12-13-14 quer reusar. Opções: (a) **fica (14)**: o módulo fica intacto, e o `index.ts` passa `home: false, team: false, solo: () => false` literais, sem constante do Cloud; (b) tirar os ramos do Cloud, e a 14 reescreve o confinamento. Recomendação: (a).

**D2. `deploy/fly/` e o estágio `cloud-home` do `Dockerfile`.** Evidência: `deploy/fly/*` é a borda (Caddy) de “one DMZ Cloud home machine” (`Caddyfile:1`), copiada só pelo estágio `cloud-home` (`Dockerfile:195`), que também usa os estágios `edge` e `tunnel` (`:166-167`) e sobe `cloud-home-start.js` (`:214,235`). Pelo critério da Q1, tudo isso sai na 13-06. A Q333 da 14-26 disse que `deploy/fly/` “só perde a menção ao Cloud”. Recomendação: os três estágios e `deploy/fly/` saem na 13-06 (T10), e o orquestrador avisa a 14-26. Se o usuário preferir a Q333, fica `deploy/fly/` com o texto ajustado, e só o estágio sai.

**D3. Publicação de páginas e da comunidade pelo Admin (`server/pages/access.ts`, `server/share-publish.ts`).** Evidência: `PagesAccess` tem o tipo `home` (Cloud, assinado com o segredo do Cloud) e o tipo `desktop` (token da conta DmzBot do desktop, que é `null` desde a 09-10). Os dois falam com o Admin (`/api/cloud/pages/token`, `/api/cloud/community/submissions`), retirado na 09-10. O critério da Q1 só leva o tipo `home` e o uso de `cloudSignedTimestamp`. Recomendação: a 13-06 tira o tipo `home` (T4) e deixa o resto para quem cuidar da publicação. A alternativa é tirar tudo agora, como código morto da 09-10.

**D4. `DMZ_HOSTED_MODELS` sem workspace hospedado.** Evidência: hoje, `DMZ_HOSTED_MODELS` ou `DMZ_HOSTED_MODEL_TOKEN` sem `DMZ_ADMIN_*` completo faz `hostedModelPolicy` lançar “Hosted model access requires complete portal-managed configuration” (`hosted-models.ts:25-30`), e o servidor não sobe. Com `hosted-models.ts` fora, essas variáveis passam a ser ignoradas, uma pequena mudança de partida. Recomendação: incluir as duas na recusa de `retired-modes.ts` (T2) com a mensagem do workspace hospedado, para manter o comportamento; alternativa: aceitar que passem a ser ignoradas.

**D5. Tiers do Team e a 2026-12-13-12.** Evidência: `team-tiers.ts` só recebe regras de `cloud-team-policy.ts` (Admin); `host/team-connections-host.ts` (fica, 12) usa `teamTierFor`, `tierAllowsApp` e `tierAllowsModel`. Sem o Cloud, nenhuma regra existe e o ramo deixa tudo passar. Recomendação: `team-tiers.ts` e o ramo de tier saem (T3), porque a 12 religa conexões por pessoa, não planos. Se a 12 quiser limitar apps por perfil, ela usa as permissões.

**D6. Q246 × emenda da Q301 (`workspaces:tailscale-peers`).** Evidência: a Q246 tirava o handler “junto com `cloud-rail.mjs`”; pela resolução do orquestrador, `cloud-rail.mjs` e o `PlaceAddSheet` ficam até a 14-26. O handler (`cloud-rail.mjs:284`), `tailscalePeers` (`preload.cjs:203`), `src/components/devices/use-tailscale-peers.ts` e a lista de pares no `PlaceAddSheet.tsx:134` só servem ao modo local, e a emenda da Q301 diz que a 13-06 não retira nada do modo local. Classifiquei como **sai** (T8/T9), seguindo a instrução da Q246. Recomendação: passar esses quatro pontos à 14-26 (que absorveu o resto do Tailscale), para não mexer no `PlaceAddSheet` duas vezes.

**D7. `cloudAccount = null` no desktop.** Evidência: `electron/main.mjs:250` fixa `const cloudAccount = null` (09-10), o equivalente no desktop a `CLOUD_HOME`; 24 usos em `main.mjs`. Resolver esses ramos pelo valor de hoje deixaria sem uso `cloud-home.mjs`, `cloud-list.mjs`, `cloud-operation.mjs`, `cloud-cadence.mjs` e parte da janela de casa, que o inventário marcou como 14-26 pela regra “na dúvida, 14-26”. Recomendação: a T8 resolve só os ramos que ligam os arquivos marcados **sai**; o resto vai ao passo 6a da 14-26, que tira o desktop local inteiro.

**D8. Team Board (`server/board/` e rotas `/api/board*`), achado fora do critério por nome.** Evidência: `createTeamBoard({ team: Boolean(CLOUD_TEAM) })` (`index.ts:11337`) e `const on = () => deps.team` (`board/wiring.ts:63`); as rotas respondem `PASS` sem `on()` (`routes/board.ts:1-2,67`) e a ferramenta interna responde 404 “Work items exist only on a Team Cloud” (`routes/board-tools.ts:258`). Mas as linhas `base` (`route-permissions.ts:90-92`) estão no modo servidor, e o cliente busca `/api/board` em `src/components/room-feed/use-room-work.ts:29`, hook que a 04 marcou para ligar no modo servidor (T11), hoje recebendo 404. Arquivos: `server/board/{dispatcher,host,state,store,wiring}.ts`, `server/routes/board.ts`, `server/routes/board-tools.ts` e os testes; `shared/board.ts` e `packages/phone-protocol/src/board.ts` (tipos de `src/lib/room-work.ts`); `docs/team-board.md`, `docs/verification/team-board.md`, `scripts/launch-team-board.ts`. Recomendação: sai (T3 no servidor; na T9, a busca de `use-room-work.ts` e o que só ela mostra; os tipos de `shared/` na T10), porque só um Team Cloud liga o quadro. Alternativa: fica para uma mudança que religue o quadro pela pessoa, como a 10, a 11 e a 12.

Pontos a conferir na tarefa, sem dúvida de escopo: `host/idle-reclaim.ts` (o que sobra sem `idleReclaimNote`), `host/lending-lifts.ts` (`changedWords`, `handedInSince` fora do bloco), `shared/cloud-hints.ts` (`TEAM_PERSONAL_HINTS`, `TEAM_LEFT_REFUSAL`), as entradas de `REMAINING` de `routes/team-phone.ts` e `routes/team-owners.ts`, e `server/cloud-home-address.test.ts`.

## Tarefas 0 e 2: execução

Executor: Claude Code #4, 2026-12-15, no worktree da trilha A.

**Tarefa 0.**
- `git merge main` com a `main` local em `bfd394477a`: commit `3fff4151a2`. Dois conflitos, só em índices, resolvidos assim (aceito pelo orquestrador):
  - `docs/architecture/decisions/README.md`: as linhas da `main` (0011 a 0017), com a linha da 0013 desta branch;
  - `docs/changes/README.md`: as linhas 04 e 05 da `main` (entregues); a linha da 06 com o texto da `main` e o estado e os links desta branch.
- `pnpm install --frozen-lockfile`: ok.
- `pnpm vitest run --maxWorkers=2` da tarefa: 44 arquivos, 653 testes passaram e 5 foram pulados.

**Tarefa 2.**
- **Vermelho:** `server/retired-modes.test.ts` antes do módulo: `Error: Cannot find module './retired-modes.ts'` (1 arquivo falhou, nenhum teste rodou).
- **Verde:** `retired-modes.test.ts` (12 casos), `cloud-home-refused.test.ts` (só `index.ts`; o caso de `cloud-home-start.ts` saiu com ele) e `hosted-workspace-refused.test.ts` (com `DMZ_HOSTED_MODELS` e `DMZ_HOSTED_MODEL_TOKEN`, Q344): 18 testes passaram.
- **Módulo:** `server/retired-modes.ts` guarda `CLOUD_HOME_KEYS`, `CLOUD_MODE_REFUSAL`, `cloudHomeConfigured`, `hostedWorkspaceConfigured` e `retiredModeRefusal(env)`. `cloud-home.ts` e `enterprise.ts` reexportam os nomes, e os consumidores não mudam até a T4 e a T6. O `index.ts` chama a função uma vez, no ponto da recusa do Cloud, e o bloco da recusa do workspace hospedado sai.
- **Saem:** `server/cloud-home-start.ts`, `server/cloud-clock-keeper.ts` e `server/cloud-secrets-boot.ts`. Sai também a entrada `cloud-home-start.ts` de `scripts/bundle-server.mjs`.
- **Fica parcial:** `cloud-secrets.ts` (D-T2a). `CLOUD_ENV` passa a ser o `process.env`, e o aviso de segredos “start it with cloud-home-start” sai com o descritor.
- **Testes que perdem casos** (aviso aceito pelo orquestrador; nenhum arquivo de teste apagado):
  - `cloud-home.test.ts`, `cloud-home-address.test.ts` e `cloud-clock.test.ts` perdem os casos do supervisor e do relógio dele;
  - `host/cloud-turn-cap.test.ts` perde a linha de `serverEnvironmentAllowed`;
  - `every-bot-process.test.ts` e `windows-hide.test.ts` perdem as entradas dos dois arquivos;
  - `scripts/docker-image.test.ts` perde o caso que importava `cloudHomeChildEnvironments`;
  - `sign-in-masks.test.ts` troca o import de `edgeCertificateStorage` pelo caminho literal `.dmz-edge/caddy`.
- **Catraca:** `server/index.ts` em `file-size-ratchet` desce de 14915 para 14866.
- **Gate:** `pnpm lint` e `pnpm typecheck` verdes. Os 17 arquivos tocados e as catracas (`admin-scope`, `route-permission`, `file-size`) mais `test-box-hook` e `proxy-paths` (leem `bundle-server.mjs`) tiveram 204 testes passando, 10 pulados e 4 falhas. As 4 falhas são de `sign-in-masks.test.ts` (`linkSharedCodexHome` devolve `false`; links simbólicos no Windows) e **anteriores à mudança**: as mesmas 4 falham com a árvore em `3fff4151a2`, sem as mudanças da tarefa.
- **Fica para a T4/T7:** comentários que citam os arquivos retirados (`bot-box/tool-caches.ts`, `browser/memory-cgroup.ts`, `cache-sweep/units.ts`, `perf/disk-categories.ts`, `cloud-clock.ts`, `host/unattended-turns.ts`, `electron/data-dir-lease.mjs`); os casos de texto do `Dockerfile` e de `deploy/fly/` em `cloud-home.test.ts` e `docker-image.test.ts` ficam até a T10.

## Tarefa 3: execução

Executor: Claude Code #4, 2026-12-15, no worktree da trilha A.

**Vermelho e verde.** A tarefa só retira código; não há teste novo. O vermelho foram as catracas, que pediram cada acerto:
- `admin-scope`: “lower 10 to 9” no `index.ts` (saiu a checagem do cartão de login do Team), e `conversation-share.ts` e `team-phone.ts` para 0;
- `route-permission`: sete caminhos que `src/` ainda nomeia;
- `internal-route`: o prefixo `board/`.
O verde está no gate.

**Saem:**
- **Arquivos das linhas T3:** `team-move-in.ts`, `team-slack.ts`, `host/team-slack-host.ts`, `routes/team-slack.ts`, `host/team-join-host.ts`, `host/team-member-left.ts`, `host/team-away.ts`, `host/team-away-host.ts`, `host/team-away-events.ts`, `host/team-vault-report.ts`, `host/team-memory-saves.ts`, `routes/conversation-share.ts`, `host/conversation-shares.ts`, `team-tiers.ts` e `cloud-team-roster.ts`, com os testes da coluna “Testes”.
- **Quadro (Q348):** `server/board/` inteiro e `routes/board.ts` e `routes/board-tools.ts`, com os testes.
- **Lado dos bots do quadro** ([decisão](../../../docs/changes/decisions.md#quadro-dos-bots-na-t3)): `drivers/agents-board-tools.ts`, a flag `board`, `DMZ_TEAM_BOARD`, os nomes das ferramentas em `agents-tool-groups.ts` e `agent-tool-policy.ts`, as rotas internas `board/*` e `ROOM_SPLIT_PROMPT`.
- **`host/member-own-bot.ts`** (decisão do orquestrador).

**Ficam parciais:**
- `cloud-team-policy.ts` fica com `remoteAccessPaths` e `CLOUD_TEAM_POLICY_CHANGED_PATH`.
- `cloud-team-admin.ts` fica inteiro até a T4 (escolha 1).
- `cloud-team.ts` perde `personalMoveRefusal` e `memberLoginRefusal`.
- `routes/team-phone.ts` fica com `sessionMember` e `TEAM_PHONE_PAIRING_PATH`.
- `team-welcome.ts` perde `invited`.
- `team-coordination-rules.ts` perde `setTeamModels`.
- `routes/cloud-send.ts` perde `refusal` e `scope`.
- O ramo de tier sai de `host/team-connections-host.ts` (Q345), com `conversationPerson`, que só o tier usava, e com o filtro e a recusa de tier em `routes/team-connections.ts`.

**Fiação que ficava em arquivos que ficam:**
- `routes/channels.ts`: `boardReply` e `boardAddressed`;
- `host/team-presence-host.ts`: `sharedWithOne`;
- `host/cloud-team-host.ts`: `shares`;
- `host/team-routines.ts`: o tipo de `TeamMemberLeftDeps`; o `leaving` fica para a 10 (escolha 4);
- `memoryLayerRecords` passa para `host/delete-leftovers.ts` (escolha 2).

**Tabela de rotas:**
- Saem as linhas de `/api/bots/:id/memory/team*`, `/api/bots/:id/tasks/:id/share` e `/api/team/phone-pairing` e `/api/team/phones/*`.
- Ficam até a T9 as de `/api/board*`, `/api/slack/team/*` e `/api/team-move-in/*`: o cliente ainda as nomeia, e a catraca exige uma linha para cada caminho que ele nomeia.

**Catracas:** `REMAINING` (`index.ts` de 10 para 9; saem as entradas de `conversation-share.ts` e `team-phone.ts`), `file-size` (`index.ts` de 14866 para 14851), `internal-route`, os goldens do catálogo (saem os perfis `+board`) e `routine-list.test.ts` (sai a entrada de `team-move-in.ts`).

**Gate:**
- `pnpm lint` e `pnpm typecheck` verdes.
- Os 41 arquivos de teste tocados, com as catracas `admin-scope`, `route-permission`, `file-size` e `internal-route`: 886 testes passaram e nenhum falhou.
- Uma rodada extra, com os testes que leem o texto do `index.ts` e de outros arquivos editados, foi interrompida pelo Claude Code por falta de memória na máquina. Antes disso, ela registrou falhas em dois arquivos não tocados: `drivers/chat-mcp-tools.test.ts` (3: link simbólico no Windows e servidor por `npx`) e `direct-coordination.e2e.test.ts` (1, “peers list cuts the teammate off mid-turn”). Esse e2e entrou porque o vitest filtra os caminhos por substring. Não conferi na base se essas falhas são anteriores à mudança.

**Fica para depois:**
- Comentários que citam arquivos retirados (`host/team-routines.ts:4` e outros);
- os opcionais sem quem os passe, como `readers` em `bot-visibility.ts`;
- a regra de `team-policy.json` em `workspace-backup-policy.ts`;
- as chaves do catálogo (T10).

**Conferência pedida na revisão da T3** (2026-12-15). Cada arquivo rodou com o caminho exato, `--maxWorkers=2` e um servidor por vez:

| Onde | Arquivo | Resultado |
| --- | --- | --- |
| HEAD `5135b8d354`, 1ª | `direct-coordination.e2e.test.ts` | 53 passaram, 3 falharam, 983 s. As três falhas são de tempo: duas `expected 'timed-out' to be 'settled'`/“Test timed out in 45000ms” e uma “verification server did not become ready”. São três casos seguidos, de configurações de provedor, não o caso de `peers list` |
| HEAD, 2ª | idem | 56 de 56, 687 s |
| base `ed66706f15`, 1ª | idem | 56 de 56, 611 s |
| base, 2ª | idem | 56 de 56, 607 s |
| base | `drivers/chat-mcp-tools.test.ts` | 148 passaram e as mesmas 3 da rodada larga falharam (link simbólico no Windows; dois casos de servidor por `npx`): **anteriores à mudança** |
| HEAD, isolado (`-t`), 3 vezes | “withholds direct results when the sender's peers list cuts the teammate off mid-turn” | passou nas 3 (cerca de 10 s cada) |
| HEAD, isolados (`-t`), 2 vezes | os três casos que falharam na 1ª do HEAD | passaram nas 2 (cerca de 33 s os três) |

Conclusão: não houve falha reproduzível no HEAD. As falhas do e2e foram de tempo, com a máquina sob carga. A rodada larga foi interrompida por falta de memória, e na 1ª do HEAD nem o servidor de verificação subiu no prazo. O código também é equivalente:
- sem um Team, `conversationShares` não guardava compartilhamento, então `readers` era nulo e `sharedWithOne` era falso;
- sem um Team, `tierOf` devolvia nulo, então nenhuma recusa de tier.
A T3 não leva correção. As falhas de `chat-mcp-tools.test.ts` são anteriores, do Windows.

## Tarefa 4: execução

Executor: Claude Code #4, 2026-12-15, no worktree da trilha A. Dois commits, cada um compilando: `de3076a0c3` (módulos, `index.ts`, Starter, catracas) e o seguinte (ramos em módulos que ficam, sobras da T3, ledger).

**Decisões do orquestrador dentro do plano:**
- **D-T4a:** `cloud-home.ts` fica reduzido até a T7, só com `cloudHomeConfiguration`, `CloudHomeConfig`, `CLOUD_IGNORED_KEYS`, `cloudHomeOffersPlace`, `cloudHomePlaceRefusal` e `firstCloudTurnPatch`; `cloud-home.test.ts` fica só com os casos deles; `readSignedBody` vai para `routes/pair-extension.ts` (um `readBody` local).
- **D-T4b:** `browser/egress/names.ts` e `names.test.ts` saem (só `gate.ts` importava); `scripts/launch-team-board.ts` sai.
- **`parallel-threads.e2e` e `live-azure-access.e2e`** perdem só o código morto e o import.
- **Plano Starter, opção A:** saem a dep `starter` de `wait-words` e as falas de Starter (com os casos do teste), `oneThreadPerBot` de `bot-thread-limits` (com o caso do `config.test`), `tier` e `BURST_PLAN_LIMITS` do burst (o `cloudHome` do burst fica para a T7), a configuração `bots.awake` (com `AppRoute` `starterAwake`, `paused()` e o id no `permissions.test`), os dois casos “on Starter” do `memory-order.e2e` e o seam de plano de `memory-gate-hooks.mjs`. Conferido na `origin/main`: nenhum teste da 14-26 usa o seam.
- **Limpeza de pastas (opção A):** sai só o ramo do `index.ts` (`idleReclaimNote` de `CLOUD_HOME`, o `folderCleanup`, os dois `if (folderCleanup) start…` e o `folders:` do `deleteTimeCleanup`). `idle-reclaim.ts`, `orphan-sweep.ts` e `conversation-folder-cleanup.ts` ficam, sem uso em produção e com os testes intactos: **decisão do usuário até a T7: religar no modo servidor ou retirar.** `host/transcript-mentions.ts` fica na mesma situação (só o `folderCleanup` o usava).

**Saem:**
- **As 37 linhas T4 do quadro:** `cloud-clock`, `cloud-power`, `cloud-woke`, `cloud-credit-provider`, `cloud-credit-moves`, `cloud-held-keys`, `cloud-home-settle`, `cloud-owner`, `cloud-routine-level`, `cloud-diagnose`, `cloud-health`, `cloud-speed`, `cloud-backup-stage`, `cloud-backup-db-snapshot`, `host/cloud-signed-host`, `routes/cloud-signed`, `host/cloud-plan-tier`, `host/starter-awake`, `host/starter-caps`, `host/starter-routine-wake`, `routes/starter-awake`, `host/cloud-turn-cap`, `host/routine-holds-host`, `lending-memory`, `lending-memory-worker`, `lending-memory.worker`, `host/lending-lifts`, `host/refused-lending`, `host/computer-asks-host`, `cloud-sync`, `cloud-sync-store`, `cloud-sync-paths`, `routes/cloud-sync`, `lent-copies`, `lent-clone`, `cloud-connections-prompt` e `cloud-connections-stayed`, com os testes.
- `cloud-installation-removed.test.ts`, `testing/lending-memory-reference.ts`, `cloud-home-address.test.ts` e `testing/connections-clock-hooks.mjs` (seam do `cloud-connections-prompt`, sem quem o carregue).
- **Sobras da T3:** `CLOUD_TEAM_ADMIN_PATH` e `teamAdminSummary` (ficam os tipos, que `host/connection-health-host.ts` usa), `CLOUD_TEAM_POLICY_CHANGED_PATH` e `teamMemberEmail`.
- **Ramos fora de arquivos com o nome:** `gateHost` perde o `"cloud"` de `DMZ_CLOUD_ROLE`; `engine-memory.ts` passa o host só quando há um (`host ?? "cloud"` virou `...(HOST ? { host: HOST } : {})`, que dá o mesmo `EngineMemory` desligado de antes).
- **`host/cloud-lending-turns.ts`:** saem as deps `cloudHome` e `team` (só recebiam as constantes), com `handsOnLending` (falso sem `cloudHome`), `cloudLendingView` (falso), `checkBackOwnerLine` (indefinido) e a recusa de Team. No `index.ts` cada chamador ficou com o valor de hoje: o ramo não-Cloud de `lends`, `() => true` no filtro de leitura e nenhum `ownerLine` no check-back.
- **Bundle:** saem as entradas `lending-memory.worker.ts` e `cloud-backup-db-snapshot.ts`.
- **Listas que citavam arquivos retirados:** `scripts/ci-scope.mjs` e o teste dele (`lending-lifts.test.ts`), `scripts/testing/ci-retry-list.json` (`lending-memory.test.ts`), `parent-port.test.ts` (o worker), `bot-box/every-bot-process.test.ts` (`lent-clone.ts`), `routine-list.test.ts` (`cloud-home-settle.ts`) e `src/locales/server-lines.test.ts` (`cloud-credit-moves.ts`).

**Desvios do quadro:**
- `cloudHomeLendingRefusal`, `cloudHomeOwnTurnRefusal` e `createCloudRoutineAuthors` **ficam**: `host/phones.ts` (prova do dono no desktop) e `host/cloud-lending-turns.ts` os usam fora do Cloud.
- `cloud-sharing.test.ts` **saiu**: só cobria `cloudShared`, que saiu com `cloud-home-settle.ts`.
- Saíram também `engine-turn-cap.test.ts`, `background-asleep.test.ts` e `sign-in-awake.test.ts`, que só cobriam o Cloud. `useCap` segue coberto por `engine-memory.test.ts`, `engine-memory-turn-ownership.test.ts` e `retry-cancellation.test.ts`.
- Saíram as deps que só alimentavam `routineHolds`: `switched` (`routes/composio-users.ts`), `routineHoldsConnections` (`routes/connectors.ts`) e `connectionsChanged` (`host/mcp-config.ts`), com o caso Cloud de `routes/mcp-servers.test.ts`.
- **Tabela de rotas:** as linhas `/api/starter/*`, `/api/sync/*` e `/api/cloud/*` **ficam**. O cliente (`electron/cloud-sync-client.mjs`, `src/`) ainda nomeia `/api/sync/*` e `/api/starter/awake`, e o servidor ainda nomeia as chamadas de saída `/api/cloud/pages/token` e `/api/cloud/community/submissions` (D3). Saem com o cliente.
- Os testes `claude-sign-in-viewer.test.ts` e `drivers/codex-account-home.test.ts` perderam as linhas com `DMZ_CLOUD_ROLE`: depois da T2 essas chaves recusam a partida, e o ramo saiu do módulo.

**Pendências nomeadas:**
- **T9 (cliente):** os campos de `configStatus` `cloudStarter` (falso) e `pausedBots` (`[]`) e os componentes que os leem (`AwakeBotsPicker`, `ThreadConcurrencySettings`, `Composer`, `BotsPage`, `config-status`); as chaves de locale de Starter; os códigos `planTurns` de `shared/room-wait.ts`; o cartão `smallPlan` do burst; o campo `included` da bot-api (o `index.ts` não passa mais a dep).
- **T7 (constantes):** o `cloudHome` do burst; `if (CLOUD_HOME) readMemoryOnlyFromRegularFiles()`; o `links: CLOUD_HOME ? deviceLinks : null`; o parâmetro `synced` de `cloudHomePrompt`; o tipo `GateHost` `"cloud"` e o que só ele alcança (`busy-start.ts` `cloud`, avisos `chat.notice.cloudBusyStart`/`cloudOutOfCpu`, `EngineMemory` com `host: "cloud"` nos testes); `asleep`/`wokeAt` da saúde das conexões; `paused: () => false` em bots-create; `lentPlatform: () => undefined`; a dep opcional `ready` do lent-mcp; o parâmetro `writesRefused` de `thread-notes.ts`/`workspace.ts`; o `ownerLine` dos check-backs; `wokeAt` e `accept(power?)` em `shared-computers`, `device-links` e `network-connectors`.
- **Sem uso em produção depois da T4, não estão no quadro** (ficam com os testes; **decisão do usuário até a T7**, como a limpeza de pastas, por decisão do orquestrador): `computer-asks.ts` (era de `host/computer-asks-host.ts`), `trial-credit.ts` (era do crédito do Cloud), `perf/diagnose-walk.ts` e `perf/storage-history.ts` (eram de `cloud-diagnose.ts`).
- **Comentários:** o cabeçalho de `memory-order.e2e.test.ts` ainda diz “Starter-sized”; `perf/disk-categories.ts:231` cita a sincronização.
- **Catálogo:** 25 chaves `server.*` ficaram sem uso na T4 (`server.moves.connectorStayed*`, `server.runs.lentComputerUnconfirmed`, `server.memory.starter`, `server.planTurns.still`, `server.botPaused`, `server.starter.*`, `server.queued.capacityStarter`, `server.lendingLift.*`, `server.routines.held.*`), e 18 já estavam sem uso na base `a8f292ad67` (`server.board.*`, `server.share.*`, `server.teamSlack.*`). Por decisão do orquestrador, as 43 saíram de `en.json`, `pt-br.json` e `source-hashes.json` em `6b32ce0f5c`, e `src/locales/server-lines.test.ts` ficou verde. O `6b32ce0f5c` quebrou a compilação de `chat-notices.test.ts`, que pedia `server.routines.held.planCancelled` por nome; o caso saiu em `a0068943b2`. As chaves do cliente ficam para a T9/T10.

**Catracas:**
- `REMAINING`: saem `cloud-owner.ts` e `routes/cloud-sync.ts`; `index.ts` vai de 9 para 8 (dono do Cloud de 6 para 5); `routes/shared-computers.ts` vai de 2 para 1.
- `file-size`: `index.ts` vai de 14851 para 14723.
- O 1º commit deixou `admin-scope` (`shared-computers.ts`) e `route-permission` (as três linhas da tabela) vermelhas; o 2º commit as corrige.

**Gate (2026-12-15)**, com `--maxWorkers=2` e um servidor por vez:
- `pnpm lint` e `pnpm typecheck` verdes.
- **Catracas** (`admin-scope`, `file-size`, `get-side-effect`, `identity-public-route`, `index-route`, `internal-route`, `layer-import`, `route-permission`, `store-read`, `tighten-ratchets`, `upstream-ref` e `bot-box/credential`): verdes depois dos acertos acima.
- **Testes tocados e testes dos módulos de produção alterados** (54 arquivos sem e2e, em duas rodadas, com os dois arquivos corrigidos de novo na 2ª): 1.775 passaram, somando as rodadas. Falharam:
  - 6 por `EPERM` ao criar link simbólico (`cloud-lending.test.ts` 1, `drivers/chat-mcp-tools.test.ts` 3, `share.test.ts` 1, `pages/published-pages.test.ts` 1). A máquina não cria links: `fs.symlinkSync` puro dá `EPERM`. As de `chat-mcp-tools` já estavam registradas na T3.
  - `src/locales/server-lines.test.ts` (catálogo, acima; verde desde `6b32ce0f5c`).
  - Os dois casos de Cloud de `claude-sign-in-viewer` e `codex-account-home` falharam na 1ª rodada, foram corrigidos e passaram na 2ª.
- **E2E, um por vez:**
  - `memory-order.e2e` 2/2;
  - `parallel-threads.e2e` 5 passaram e 2 foram pulados;
  - `live-azure-access.e2e` 9/9;
  - `network-connectors.e2e`: 2 passaram e 1 falhou, duas vezes (`expected 3221226505 to be 1`, o programa do conector encerrado à força pelo Windows, `0xC0000409`). Com os dois arquivos que a T4 mudou nesse teste voltados à base `a8f292ad67`, falha igual: **anterior à mudança**.

## Tarefa 5: execução

Executor: Claude Code #4, 2026-12-15, no worktree da trilha A.

**Histórico local corrigido (autorizado pelo orquestrador, só neste caso).** Por engano, um commit de teste (`17be6f8cdb`) levou junto as deleções da T5 que estavam no stage, sem as edições que as acompanham, e não compilava. Ele não tinha sido publicado. Foi desfeito com `git reset --soft HEAD~1` e refeito em dois commits:
- `a0068943b2`, só o caso de `chat-notices.test.ts`, com `pnpm typecheck` verde nele sozinho;
- o commit da T5.

**Saem:**
- **As 11 linhas T5 do quadro:** `cloud-browser/` inteiro (`index`, `companion`, `door`, `rails`, `remote`, `runner`, `guards`, `sign-ins`, `sync`, com `testing/fake-computer.ts` e os testes `cloud-browser`, `hardening`, `download-disk-failure` e `runner`), `browser-remote.ts` (e o teste dele) e `browser-plan.ts`. Sai também `host/browser-cloud-sandbox.test.ts` (§2.4).
- **Motor remoto (§1):**
  - `browser-runtime.ts` perde a opção `remote` e os ramos dela: a chamada de ferramenta, o plano, `relayTool` e `checkEngine`.
  - `browser-steps.ts` perde `useRemote`, `planned`, `plannedReads`, `plan`, `endPlan`, as fitas (`tapes`/`taped`) e a leitura e a captura remotas. `Probe` fica só com `{ port, connected }`.
  - `browser-relay.ts` perde `untrip`, que só a leitura remota usava.
- **`host/browser.ts`:**
  - saem a dependência `CLOUD_HOME` e a `cloudBrowser`, com `remoteOf`, `sandboxInUse`, `BOT_SESSION`, as guardas da caixa (`addressGuard`, `localSchemeRefusal`, `refusedOpens`) e `cloudBrowserUrl`/`cloudBrowserRefusal`;
  - saem também as notas da caixa, o envio de arquivos para ela, `remoteLoginInput` e o `cloudUrl` de `browserSessionSpec`;
  - saem `cloudBrowserBusy`, `cloudBrowserReport` e `cloudBrowserSweep`;
  - `cleanupEngine` passa a usar só o agent-browser que o DmzBot instalou;
  - o host do Chrome, o da saída e o do aviso de passkey perdem o valor `"cloud"`.
- **`index.ts`:** a dependência `cloudBrowser` e o `CLOUD_HOME` do `createBrowserHost`, `cloudBrowserBusy` no `busy` dos computadores e as opções `{ opening, params }` da segunda chamada a `browserIntegration` no roteador. A chamada fica, para o comportamento de hoje não mudar.
- **`browser-lifecycle-cleanup.ts`:** a opção `cloudHome` de `browserIdleMs` e `CLOUD_HOME_BROWSER_IDLE_MINUTES` (detalhe 2).

**Testes que perderam casos:**
- `browser-runtime.test.ts`, 2 casos: o do motor remoto e o da ação planejada.
- `browser-steps.test.ts`: a fixture `remote` e 5 casos do motor remoto e do plano.
- `browser-lifecycle-cleanup.test.ts`: as 3 linhas de `cloudHome`.
- `host/browser.test.ts`:
  - a fixture perde `CLOUD_HOME` (a opção `cloudHome` dela passa a dizer só “fora do desktop”);
  - saem a linha de Reddit “the Cloud's egress rule still applies”, as linhas de 3 minutos do caso de tempo ocioso e três casos só do Cloud (o agent-browser da imagem e o fechamento de sessões alheias pelo prefixo `bot-`);
  - o caso do apagamento por público passa a usar o agent-browser instalado pelo DmzBot (`engines({ managed: true })`) em vez do PATH da imagem do Cloud, e perde “on a Team Cloud” do título. O que ele prova (cada público do bot apagado) é do modo servidor.

**Pendências e dúvidas para o orquestrador** (nada disto foi tirado):
- As rotas de backup de login (`routes/browser-sign-in-backups.ts`, `signInBackupRoutes`) ficam. Só a caixa do navegador do Cloud criava backups, e agora só uma restauração cria um. O cliente ainda as chama.
- `RuntimeRouter` (`browser/engines.ts`) com `vet` e `failedCall`, e `BrowserRuntime.closeIfLaunchChanged`: sem chamador de produção. Ficam no motor do navegador, que permanece.
- O tipo `EgressHost` `"cloud"` e a recusa do Reddit (`browser/egress/reddit.ts`, `registry.ts`), o `HostKind`/passkey `"cloud"` e `cloudDisplayWanted` não são mais alcançados com o valor `"cloud"`. Ficam para a T7, com o resto dos tipos.
- Os comentários que citam a caixa: `boat.ts:636` e `browser-sites.ts:217`.

**Gate (2026-12-15)**, com `--maxWorkers=2`:
- `pnpm lint` e `pnpm typecheck` verdes.
- As 12 catracas, `server-lines.test.ts`, `chat-notices.test.ts`, `browser-lifecycle-cleanup.test.ts`, `browser-runtime.test.ts`, `browser-steps.test.ts`, `browser-relay.test.ts` e `host/browser.test.ts`: 19 arquivos, 284 testes passaram e 3 foram pulados.
- `file-size` e `upstream-ref` só ficam verdes com as deleções no stage, porque leem `git ls-files`.
- Nenhum e2e tocado.

**Destino das dúvidas da T5 (orquestrador, revisão de `a0068943b2` + `aa6c0ed198`):**
1. As rotas de backup de login (`routes/browser-sign-in-backups.ts`, `signInBackupRoutes`) ficam e entram na lista **decisão do usuário até a T7**, junto com o cliente que as chama (T9).
2. `RuntimeRouter` `vet`/`failedCall` (`browser/engines.ts`) e `BrowserRuntime.closeIfLaunchChanged`, sem chamador de produção, vão para a varredura de órfãos da T7.
3. `EgressHost` `"cloud"`, a recusa do Reddit (`browser/egress/reddit.ts`, `registry.ts`), `HostKind`/passkey `"cloud"` e `cloudDisplayWanted` vão para a T7, com os outros tipos.
4. Os comentários de `boat.ts:636` e `browser-sites.ts:217` entram na T7.

## Tarefa 6: execução

Executor: Claude Code #4, 2026-12-15, no worktree da trilha A.

**Correção da T4 antes da T6:** `dcae30dbcf`, só `routes/instances.test.ts`. O `de3076a0c3` tirou o ramo do Cloud home de `claude-sign-in-viewer.ts`, e o caso “is never the terminal on a Cloud home or a Team Cloud, nor for a phone” ficou vermelho, porque ligava `DMZ_CLOUD_ROLE=home` e `team`. Na T4, tirei os casos de `claude-sign-in-viewer.test.ts`, mas não rodei este. Saem as duas variações do Cloud; ficam a das contas por pessoa (`teamHomes`) e a do telefone. `pnpm typecheck` e o teste passaram nesse commit sozinho.

**Saem (as 2 linhas T6 do quadro):** `server/enterprise.ts` e `server/hosted-models.ts`, com `enterprise.test.ts` e `hosted-models.test.ts`. `hostedWorkspaceConfigured` fica em `retired-modes.ts`, onde a recusa a usa (`cloud-home.ts` também, até a T7). Os demais consumidores perdem o ramo, que era sempre falso, porque o servidor recusa subir com `DMZ_ADMIN_*` ou `DMZ_HOSTED_MODEL*` (Q344): `cli.ts` (`people` e `start`), `drivers/acp/opencode-go.ts` e `drivers/codex-account-home.ts`.

**`index.ts`, todos os ramos de `HOSTED_WORKSPACE` e de `hostedModels`**, cada um com o valor de hoje (`false` e `null`):
- saem a constante, `HOSTED_FULL_ACCESS_REFUSAL` e `setDefaultApprovalMode("ask")`: a aprovação padrão e o acesso total seguem a regra normal;
- `providerConfigs` passa a ser `instanceConfigs(cfg)`, e `registry.load` deixa de receber `decorateHostedProvider`;
- `workspaceMembership()` vira o valor que sempre dava, `{ authority: "local", pairingCodes: true }`, no `/api/status`;
- `hostedWorkspaceConfiguration()` sai das origens públicas (`publicOrigins`, `mcp-servers.ts`) e do `sharedMembership`;
- nas expressões com as constantes do Cloud, sai só a parte do hospedado (`!CLOUD_HOME && !HOSTED_WORKSPACE` → `!CLOUD_HOME`, `Boolean(HOSTED_WORKSPACE || CLOUD_TEAM)` → `Boolean(CLOUD_TEAM)` e afins). O resto fica para a T7.

**Parâmetros só do hospedado (detalhe 2, aplicado a `HOSTED_WORKSPACE` e `hostedModels`):** saem da assinatura, com o ramo, no mesmo commit:
- `hostedWorkspace` e `hostedFullAccessRefusal` de `routes/bot-patch.ts`, `bots-create.ts` e `tasks.ts` (a recusa de acesso total), e `hostedWorkspace` de `routes/threads.ts`;
- `hostedModels` de `routes/bot-patch.ts`, `bot-settings.ts`, `bots-create.ts`, `tasks.ts`, `config.ts`, `instances.ts`, `host/peer-limit-resend.ts` e `host/quota-switch.ts`;
- `hosted` de `routes/antigravity-leftovers.ts` e `routes/extension-login.ts`, e `providerKeysRefused` de `host/secret-cards.ts`;
- `refusal` de `routes/cli-login.ts` e `routes/pair-extension.ts`, que só dava a mensagem do portal;
- `hosted` de `hostWaitRefusal` (`routes/waits.ts`) e de `newBotApproval` (`new-bot-defaults.ts`);
- `hostedWorkspace` de `resolveLoopbackTrust` (`request-auth.ts`, `[05]`) e de `openCodeProviderKeysAllowed`;
- `HOSTED_WORKSPACE` de `createBrowserHost` (`host/browser.ts`).

**Ficam, como pendência para a varredura de órfãos da T7.** São ganchos genéricos e opcionais, que o `index.ts` deixou de passar e que têm testes próprios:
- `SessionRegistry` `portalMembership` (`sessions.ts`);
- `createSideJobs` `modelAllowed` (`side-jobs.ts`), `createEngineHints` `offered` e `threadModelFallback` `allows`;
- `createTestedAi` `hosted`;
- `createQuotaSwitch` `reset` (`quota-switch.ts`) e o `reset` de `store.followBotModel`, que passa a receber `() => ({})`;
- a `refusal` do `imageRouteTurnHost`, que passa a ser `() => null` porque é obrigatória em `image-route-turn.ts`;
- `setDefaultApprovalMode` (`packages/phone-protocol/src/approval-mode.ts`), agora só com teste;
- o código `"extension_login_hosted"` (`shared/extension-login.ts`, T10);
- ~~`here: null` de `createPlacesElsewhere`, que não é mais passado.~~ **Corrigido na T7:** errado. O `index.ts` passa `here: DESKTOP_MANAGED ? "computer" : "server"` (`index.ts:807`), valor vivo nos modos local e servidor; o parâmetro fica. Só o valor `"cloud"` deixou de chegar. O tipo `"cloud"` do `elsewhereSchema` fica, porque vem do arquivo que o app grava (14-26).

**Testes que perderam casos:**
- `antigravity-leftovers.test.ts`: “is refused on a hosted team workspace”.
- `openai-compat-endpoints.test.ts`: “is read-only on a hosted server”, e a linha do hospedado no caso da URL base.
- `instances.test.ts`: a linha do hospedado no caso do Ollama.
- `extension-login.test.ts`: a linha `extension_login_hosted`.
- `request-auth.test.ts`: as linhas de `hostedWorkspace: true`; a do `DMZ_LOOPBACK_TRUST=owner` fica, sem o aviso do hospedado.
- `threads-file-handle.test.ts`: a linha `hostedWorkspace: true`.
- `host/browser.test.ts`: a volta `hosted` do caso dos sites locais; fica o servidor próprio.
- `new-bot-defaults.test.ts`: `full` com `hosted`; os outros perdem o segundo argumento.
- `waits.test.ts`: a linha `hosted`.
- `cloud-home.test.ts`: as duas linhas de `hostedModelPolicy`.
- `opencode-go.test.ts`: `hostedWorkspace` sai de `own` e da fonte esperada.
- Fixtures que citavam deps que saíram: `composio-*`, `bots-create`, `department-new-bot`, `config-*`, `instances*`, `peer-limit-resend`, `secret-cards`, `secret-card-descriptions`, `cli-login`, `pair-extension`, `managed-desktop-cleanup` e `default-model-selection` (o `new Function` perde `hostedModels`).

**Catracas:** `server/index.ts` de 14723 para 14693 em `file-size-ratchet.test.ts`; nenhuma entrada de `REMAINING` ou rota mudou.

**Gate (2026-12-15)**, com `--maxWorkers=2`:
- `pnpm lint` e `pnpm typecheck` verdes.
- Testes dos módulos tocados (os que importam o módulo) e testes editados, mais `retired-modes`, `server-lines`, as 12 catracas e os três que leem o `index.ts` (`opencode-go`, `default-model-selection`, `managed-desktop-cleanup`): 56 arquivos, 1086 testes passaram e 19 foram pulados.
- Um por vez, com `--maxWorkers=1`, os que sobem servidor: `hosted-workspace-refused` (4), `cloud-home-refused` (2), `cli.test` (34 e 1 pulado), `request-auth.e2e` (3) e `full-access-workflows.e2e` (1), todos verdes.
- Nenhum dos 112 testes que leem `server/index.ts` procura um texto que sumiu.
- Testes ainda não rodados nesta trilha que ligam `DMZ_CLOUD_*`, `DMZ_ADMIN_*` ou `DMZ_HOSTED_MODEL*` (26 arquivos, de `bot-box/*` a `workspace-backup-team-private`) ficam como proposta ao orquestrador. Foi por um deles que a falha do `dcae30dbcf` escapou na T4.

**Nota de merge (orquestrador, revisão da T6):** `server/request-auth.ts` (`resolveLoopbackTrust`, que perdeu `hostedWorkspace` na T6) também é tocado pelo passo 4a da 2026-12-14-26. Atenção a ele no merge.

## Testes que ligam o Cloud ou o hospedado, rodados antes da T7

Autorizado pelo orquestrador depois da T6. Executor: Claude Code #4, 2026-12-15. São os arquivos de teste que citam `DMZ_CLOUD_ROLE`, `DMZ_CLOUD_MACHINE_ID`, `DMZ_CLOUD_ADMIN_URL`, `DMZ_CLOUD_BOOTSTRAP_SECRET`, `DMZ_ADMIN_*` ou `DMZ_HOSTED_MODEL*`: 27 arquivos. Quatro já tinham rodado nesta trilha (`cloud-home.test`, `cloud-home-refused`, `hosted-workspace-refused` e `retired-modes`), e os outros 23 rodaram em `aa7a0edf87`, em lotes de até 5 com `--maxWorkers=2`; `cli-probe-env` e `parallel-threads.e2e` rodaram sozinhos, com `--maxWorkers=1`. Cada falha foi rodada também na base `ed66706f15`.

| Arquivo | Resultado em `aa7a0edf87` | Base `ed66706f15` | Causa |
| --- | --- | --- | --- |
| `bot-box/box`, `detect`, `env` e `tool-caches` | verdes (58 passaram, 16 pulados) | — | — |
| `cache-sweep/sweeper.linux` (pulado no Windows), `cache-sweep/sweeper`, `cloud-send-attachments` e `config` | verdes (277 passaram, 25 pulados) | — | — |
| `fleet-agent`, `fleet-cli-filesystem`, `fleet-cli` (pulado) e `fleet` | verdes (31 passaram, 26 pulados) | — | — |
| `registry-c1-backups`, `workspace-backup-team-private` e `src/components/keys/key-catalog` | verdes | — | — |
| `drivers/own-mcp-http` | verde | — | — |
| `cli-probe-env` | verde (2) | — | — |
| `parallel-threads.e2e` | verde (5 passaram, 2 pulados) | — | — |
| `drivers/chat-mcp-tools` | 3 falhas: EPERM ao criar symlink | as mesmas 3 | **anterior**: ambiente desta máquina (EPERM de symlink, já aceito) |
| `drivers/codex-turns-4` | 2 falhas: “signs each added ChatGPT account in on Cloud home / on hosted enterprise with Codex's device code”, com ENOENT no `lstat` de `.dmzbot/providers/chatgpt-plan/<hash>` | as mesmas 2, e também em `3fff4151a2`, antes da T2 | **anterior à trilha**. Os dois casos ligam o Cloud home e o hospedado; a T7 pode tirá-los com os outros ramos. |
| `drivers/chat-mcp-browser-args` | 1 falha: o caso que espera silêncio com `DMZ_CLOUD_ROLE=home` e `DMZ_CLOUD_MACHINE_ID` | verde | **trilha, T4** (`de3076a0c3` tirou `cloudHomeConfigured` de `loopbackNavigationHint`). Corrigido: saem as duas linhas do Cloud. |
| `drivers/codex-turns-6` | 1 falha: a variante “My Cloud” do caso sem login | verde | **trilha, T4** (`de3076a0c3` tirou o ramo do Cloud home do Codex e a frase “Sign-ins don't copy over when you move to My Cloud.”). Corrigido: o `it.each` vira o caso “this computer”. |
| `plan-usage` | 1 falha: “reads each Cloud ChatGPT account's limits from its own Codex home” | verde | **trilha, T4** (`de3076a0c3` tirou `cloudHomeConfigured` de `chatgptAccountSignsInByDevice`). Corrigido: o caso, só do Cloud, sai, com o import de `chatgptAccountHome` que só ele usava. |

Depois da correção, os três arquivos corrigidos passam: 86 testes passaram e 1 foi pulado.

## Tarefa 7: execução

Executor: Claude Code #4, 2026-12-15, no worktree da trilha A. Commits de `32929cd735` a `8199829f50`, todos com `pnpm typecheck` verde, menos dois que o Code Review #8 achou vermelhos e que o commit seguinte corrige: `80de6b1a` (corrigido em `8f7be2c3`) e `b55cd621` (corrigido em `ac7a6c7c`). A história não foi reescrita: isso ficou registrado como exceção (NC-1, `docs/changes/decisions.md#t7-revisao-do-8`).

**Vermelho e verde.** A tarefa só retira código, então não há teste de ausência. O vermelho foram as catracas, que pediram cada acerto: `admin-scope` (`REMAINING`), `file-size` (`server/index.ts` de 14693 para 14504) e `route-permission` (a tabela).

**Correções feitas no próprio quadro nesta tarefa** (as linhas trazem "Corrigido na T7"):
- linha 147, `team-welcome.ts`;
- linha 158, `team-messages.ts`: `team-messages-thread-answer.test.ts` saiu, e não fica (NC-5);
- linha 163, `team-ai-owner.ts` e `no-ai-notice`;
- linha 179, `team-templates.ts`. As linhas 176 a 178 foram conferidas e estão certas;
- a nota do `here` de `createPlacesElsewhere`, na lista de pendências da T6.

**Exclusões fora do quadro (NC-5).**
- De produção. Vão à tabela de decisão do usuário como "confirmar a retirada ou devolver":
  - `server/host/no-terminal.ts` (`80de6b1a`), por decisão do orquestrador nas notas da pausa;
  - `server/host/access-requests.ts` (`b55cd621`), por decisão do orquestrador (T7 B; a 13-04 marcou o AskToChat como "sai do modo servidor");
  - `server/routine-script-place.ts` (`dde4ce1f`), **sem decisão prévia**: o executor não parou para relatar antes de apagar. Era o interruptor `setScriptsRefused`/`scriptsRefused`, que só `host/routine-script-host.ts` ligava, com `team: CLOUD_TEAM !== null`, sempre falso. As três leituras (`host/routine-scripts.ts`, `routine-input.ts` e `team-backup.ts`) eram ramos mortos. Para devolver: o arquivo e as três leituras voltam como em `dde4ce1f^`, com o `index.ts` passando `team: false`, sem mudança de comportamento.
- De testes, só do Team (Q8):
  - `server/host/place-move.test.ts` (`6dda9a02`);
  - `server/host/team-messages-thread-answer.test.ts` (`b55cd621`), com a linha 158 corrigida;
  - `server/routes/team-owner-handoff.test.ts` (`dde4ce1f`), cujo corpo era só `{email}` do Team;
  - `server/workspace-links.test.ts` (`70837e02`).

**Catraca `admin-scope` (NC-2, `31567b39cb`).** `32929cd735` baixou os usos do `index.ts` de 8 para 5, e `dde4ce1f` zerou os de `routes/team-owners.ts`, os dois sem acertar `REMAINING`. Os dois usos de `cloudOwnerSession`/`cloudOwnerDevice` no `index.ts` ficam atribuídos à 2026-12-14-26, e não ao "modo local só". O modo servidor também autentica como `kind: "session"`, e os telefones e o empréstimo os usam fora do Cloud (confirmado pelo orquestrador). Em `036c52e865`, `sessions.ts` ficou com 2 usos ("the paired devices of the session file, which only local mode keeps") e `first-hour-host.ts` com 1, a única entrada que ainda cita a 13-06: a decisão é do usuário (tabela da T7).

**Tabela de rotas (H, `2695dfcd2f` e `8199829f50`).**
- Nenhuma linha diz mais "going away in 2026-12-13-06". Cada motivo diz o destino real: modo local (14-26), Boat, um caminho que só o cliente ainda nomeia (`/api/sync/*`, `/api/fleet/*`), as chamadas de saída ao serviço do DmzBot (`/api/cloud/*`) ou a decisão do usuário (`/api/team-move-in/*`, com `electron/team-move-main.mjs`).
- Saem a linha `off("/api/slack/team/*")` e as duas regras dela no `CLIENT_ALLOW`. O handler saiu na T3, e mais nada a nomeia nesta trilha.
- Quadro (decisão `t9-vermelhos-e-duvidas`): saem as três regras do `CLIENT_ALLOW` e as linhas `POST /api/board/items` e `PATCH,DELETE /api/board/items/:id`. `GET /api/board` fica: nesta trilha `src/components/room-feed/use-room-work.ts` ainda a chama. **Ponto da junção:** com a T9 da trilha B, a catraca "matches some route of the code with each of its lines" acusa `GET /api/board`, e a linha sai lá.
- `off("/api/bots/:id/tasks/:id/share")` voltou em `db122fe4`, porque o cliente ainda o nomeia (`conversation-share.ts:52`), e `per-person.e2e` falhava desde a T3. A linha sai depois da T9 (na T10), quando o cliente deixar de nomeá-la.
- Os `off` de `/api/bots/:id/messages/guarded`, `/requests/:id` e `/requests/:id/interrupt` seguem no `SERVICE_ALLOW` de `request-auth.ts`, para quem chama pelo loopback de serviço (14-26).

**Notas de teste.**
- `scripts/control-dmz.ts`, pelo `memory-gate-hooks`, liga `engineMemory` com `enabled: true` e sem host. Antes de `447d336f`, a fixture mostrava os avisos de busy-start do Cloud; agora não mostra. Só a fixture muda.
- `codex-turns-4`: saiu em `22cd65e0f8` o `it.each` cujas duas linhas eram o Cloud home (`DMZ_CLOUD_ROLE`) e o hospedado (`DMZ_ADMIN_URL`), e que já falhava antes da trilha (ver "Testes que ligam o Cloud…"). A cobertura de integração do driver para o device code por conta acrescentada fica só no nível de `codex-account-home.test`, que prova o login por device code num servidor da própria pessoa. Um caso novo para o modo servidor estaria fora do plano.
- O windows-hide (`server/windows-hide.test.ts:101`, com `electron/cloud-sync-mark.mjs`) sai na junção, porque nesta trilha o arquivo ainda existe (decisão do orquestrador).

**Falhas conhecidas, anteriores ou de outra tarefa** (o CI confirma):
- `service.test` "a failed erase reaches the caller…": ENOENT no `chmod` de `browser/downloads/<id>`. Falha igual na base `447d336f28`, sem mudança; é desta VM.
- `scripts/testing/deploy-update-podman` (6) e `update-runner` (2): só desta VM, que roda os testes como root, e o `deploy/update.sh` recusa root ("run it as that user, without sudo"). As mesmas 8 falham na `main` da VM, sem nada desta trilha.
- `scripts/testing/verification-docs` (3): as receitas de `docs/verification/` citam arquivos que a trilha retirou (`team-board`, `team-slack`, `team-bot-access`, `guarded-messages`, `shared-workspace-trust`, `organization-settings` e `local-computer-launch`). É documentação da T11 (plano, linha 160).
- Os e2e que pedem Chrome real (`passkey-wall`, `hostile-pages` e `stream-v2`) foram pulados aqui e ficam para o CI.

**Achados sem mudança:**
- o `included?` de `bot-api-host.ts:71` não tem produtor (T9, pelo ledger);
- a chave `serverError.cloud.personal` (`user-errors.ts` e locales) ficou sem uso desde `036c52e865`: catálogo da T10, com o `cloud_personal` de `packages/phone-protocol`;
- `server/team-welcome.ts` ficou sem chamador de produção, e `server/host/share-notice.ts` recebe `people: () => []` literal (só avisava quando o roster do Cloud listava a pessoa, então no modo servidor nunca avisou). Os dois vão à tabela de decisão do usuário.

**A ida para o My Cloud** (`electron/bot-move-main.mjs:215`) ficou sem destino no servidor desde `939a606988`. Ela fica como classificada (14-26), e o cliente só a oferece com `cloudAccount`, que é sempre nulo (decisão `t9-vermelhos-e-duvidas`).

## Depois da T7: passos autorizados antes da junção

Executor: Claude Code #4, 2026-12-15, trilha A. Autorizados pelo orquestrador, nesta ordem: a checagem de conflitos com a trilha B, a parte da T11 que só depende da A e a T10 da imagem e da borda (Q342). Depois deles vêm as retiradas da tabela da T7 que o usuário decidiu (`docs/changes/decisions.md#tabela-da-13-06`).

### Checagem da junção (só leitura)

`git merge-tree --write-tree dev/2026-12-13-06-retirar-cloud e949a59c`, com a A em `3c448442b1` e a base comum em `70837e02`. Rodei as catracas, o typecheck e `src/locales/` numa cópia extraída da árvore juntada, com um índice git descartável próprio, fora de qualquer worktree.
- **Conflito de texto:** só `.superpowers/sdd/2026-12-13-06-retirar-cloud/ledger.md`. A B acrescentou 159 linhas no mesmo ponto em que a A acrescentou a seção da T7 ("Trilha B", T8, T9, "Depois da T9" e "para a tabela do usuário"). Resolve-se mantendo as duas, com a A antes. `src/locales/{en,pt-br}.json` e `source-hashes.json` se juntam sem conflito.
- **Typecheck da árvore juntada:** verde.
- **O que fica vermelho depois da junção:**
  - `route-permission-ratchet` ("matches some route…"): só `GET /api/board`, que sai na junção. `/api/sync/*`, `/api/fleet/*` e `/api/team-move-in/*` continuam nomeados, pelo servidor ou pelo `WorkspacesSection`, então não pedem nada agora. O `/api/team-move-in/*` sai na junção com o cliente (tabela, item 17);
  - `verification-docs`: além das receitas da T11 (abaixo), `onboarding.md` cita `src/components/TeamWelcome.test.ts`, que a B apagou: ajuste na junção ou na T11 depois dela;
  - `vocabulary.test`: vinha da A, não da junção (`2695dfcd2f`); corrigido em `62d40af95b`.
- **`server/windows-hide.test.ts`** passa na árvore juntada: a entrada de `electron/cloud-sync-mark.mjs` fica órfã sem acusar. A linha sai na junção, como decidido.
- As demais falhas são as conhecidas desta VM (`deploy-update-podman`, `update-runner`).

### T11, a parte da A (`docs(servidor)`)

- **Saem:**
  - `docs/verification/guarded-messages.md`, `shared-workspace-trust.md`, `organization-settings.md`, `team-slack.md`, `team-board.md` e `team-bot-access.md` (este pela tabela, item 16b);
  - `docs/team-slack.md`, `docs/team-board.md`, `docs/cloud-turn-cap.md` e `docs/idle-reclaim.md` (este pela tabela, item 1).
- **Os links a elas saem:** o índice de `docs/verification/README.md`, a frase do workspace hospedado em `docs/approval-levels.md` e o link de `docs/verification/onboarding.md`.
- **`local-computer-launch.md` fica** (tabela, item 3). Sai só a citação de `server/host/computer-asks-host.test.ts`, que saiu na T4, e o parágrafo sobre esse teste.
- `verification-docs` fica verde na A.
- **Ficam para depois da junção:** o comentário de `packages/phone-protocol/src/board.ts:1` (o arquivo sai na T10, Q348) e o de `src/lib/room-work.ts:5` (trilha B), que citam `docs/team-board.md`.
- **Achado para a T10:** `scripts/verify-organization-settings.mjs` era o roteiro da receita `organization-settings`, que saiu. Conferir se ainda tem uso.

### T10, item novo: o X incluído por variável de ambiente (`decisions.md#achados-da-15-07`)

O plano e o ledger não o cobriam. `server/included-services.ts:44` lê `DMZ_CLOUD_X_URL` e `DMZ_CLOUD_X_TOKEN`, a credencial do X do plano de um Cloud home. Esse caminho já não tem efeito em produção: `holdIncludedServices` (`:71`) fixa `held = includedFrom({})` na partida e apaga `DMZ_CLOUD_X_TOKEN`. Assim, `xCredential` (`:159`) dá só o `desktopX`.

**Sai na T10, com os testes:**
- a linha `x:` de `includedFrom`;
- `DMZ_CLOUD_X_TOKEN` de `INCLUDED_TOKEN_ENV`, se nada mais o apagar;
- o comentário do topo (`:6`);
- o repasse de `DMZ_CLOUD_X_URL` e `DMZ_CLOUD_X_TOKEN` em `scripts/control-dmz.ts:225-228`, com os casos de `control-dmz.test.ts:98-103`;
- o stub do relay por variável em `server/x-research.e2e.test.ts`, que passa a usar a mensagem do desktop;
- `docs/verification/x-connector.md:5` (T11).

**Fica:** o caminho do desktop (`applyIncludedXMessage`, a mensagem `dmzbot:included-x` do login pago), que não é do Cloud.

**Depende da junção:** `electron/diagnostics.mjs:46` lista `DMZ_CLOUD_X_TOKEN` (trilha B).

**Achado:** as outras entradas de `includedFrom` (`DMZ_CLOUD_BOAT_*`, `VOICE`, `DECIDER`, `AI` e `HOSTING`) estão na mesma situação, sem efeito depois de `holdIncludedServices`. Ficam fora deste item, e a decisão é do orquestrador.

### T10, a imagem e a borda (Q342, `refactor(plataforma)`)

- **`Dockerfile`:** saem os estágios `edge`, `tunnel` e `cloud-home`, e o cabeçalho deixa de citar o Cloud Pro e o alvo `cloud-home`. O estágio `cloud-home` já não montava desde a T2 (`test -f /app/dist-server/cloud-home-start.js`). Ficam `build`, `runtime` e `server`, sem mudança nas instruções do `server`. O `chmod -R go-w` do build fica e só muda o comentário dele: é o que o teste "ships the app files once" exige.
- **`deploy/fly/` sai inteiro:** `Caddyfile`, `Caddyfile.tls`, `Caddyfile.tunnel`, `edge-routes.caddy` e `fly.toml`.
- **`scripts/docker-image.test.ts`:**
  - saem os casos só do Cloud home: a borda e o modelo do Fly, e a nova instalação dos motores quando um não sobe;
  - nos casos mistos, sai a metade do `cloud-home`: o papel da imagem, o alvo, as camadas, o Caddy e o `cloudflared`, o contrato de execução, o HOME no volume e a chave dos motores;
  - a lista das pastas descartáveis perde `/tmp/uv-install`, que só o Cloud home criava;
  - 26 testes verdes na VM.
- **Ajustes de passagem:**
  - `.github/workflows/docker.yml`: a varredura das imagens perde `uv-install`;
  - `.gitattributes`: saem as regras de `deploy/fly/`;
  - `.dockerignore`: só o comentário;
  - `.oss-scanner/threat_model.md`: sai o ponto do Cloud home ("runs in three places"), e a lista de alvos perde `deploy/fly/Caddyfile`.
- **Gate:** `pnpm lint` e `pnpm typecheck` verdes. `docker-image`, `ci-scope`, `podman-containerfile`, o teste do catálogo de modelos empacotado (que a 2026-12-15-09 retirou depois) e `container-computer` passam: 5 arquivos, 380 testes.
- **Evidência que só o CI dá:** o build da imagem. Fica para o PR da 13-06; o orquestrador libera o full-ci no rascunho.
- **Achados sem mudança:**
  - `scripts/prepare-cloudflared.mjs` fica: o desktop o usa (`package.json`, `after-pack.mjs` e os workflows);
  - a fixture de `scripts/testing/deploy-update.test.ts:58` ainda tem o campo `cloudHomeImage` no manifesto do canal: conferir na T10 se o manifesto real ainda o lê;
  - o ponto "Hosted or shared workspaces" do modelo de ameaças (T6) e os charters ficam para a T11 depois da junção.

## Retiradas da tabela da T7 (`decisions.md#tabela-da-13-06`)

Executor: Claude Code #4, 2026-12-15, trilha A. O usuário decidiu a tabela; cada item saiu num commit próprio, com typecheck verde. As linhas da tabela de arquivos acima (100, 147, 163 e 179) ficam como estavam: valem as notas abaixo.

| Item | Commit | O que saiu | Testes |
|---|---|---|---|
| 1 | `3fb5230184` | `host/idle-reclaim.ts`, `host/orphan-sweep.ts` e os três testes; a lista do `workspace-backup.ts` fica só com `.removing`; a entrada de `every-bot-process.test.ts` | 15 arquivos, 204 |
| 4, 5 e 6 | `2ae3b70188` | `server/trial-credit.ts` e o teste, `perf/diagnose-walk.ts` e `perf/storage-history.ts`. O caso que cobre `TRIAL_CREDIT_REFUSED` e `trialCreditKind` (ainda usados por `today.ts` e pelo chat) vai para `shared/trial-credit.test.ts` | 24 arquivos, 203 |
| 7 | `9650a6ecc8` | `routes/browser-sign-in-backups.ts` (não tinha teste), a criação e o export em `host/browser.ts` e o registro no `index.ts` | 7 arquivos, 82 |
| 9 | `cad2f0f8c6` | `first-hour*` (host, módulo, palavras e testes), os ganchos no `index.ts` e a entrada `REMAINING` da catraca de admin; o `value-ledger` fica | 13 arquivos, 146; `src/locales` 18 |
| 10 e 11 | `dc431df817` | `host/no-ai-notice.ts`, `host/team-ai-owner.ts`, `host/share-notice.ts` e os testes; os deps `noAiRefusal` (`routes/bot-messages.ts`) e `shared` (`routes/bot-access.ts`); as 6 chaves `server.noAi.*` dos locales (`i18n:check` válido) | 77 |
| 13 | `e97b910028` | `server/team-templates.ts`, o tipo e os ramos `library` de `routes/share.ts` e `host/share.ts`; as ações `list_team_library`, `add_to_team_library` e `import_from_team_library` da ferramenta `share` e o campo `slug`; as linhas de `internal-body-needs`. Goldens do catálogo regravados; a linha de base `default+hosting` de `agents-bridge-wire` baixa para 19321, como o teste pede | 23 arquivos, 461 |
| 12 | `8109ef37ad` | `server/team-welcome.ts` e o teste; o comentário de `request-auth.ts`. A regra de `PUT /api/me/welcome` fica: o cliente ainda pede o caminho e `routes/me.ts` responde 404 | 5 arquivos, 98 |
| 17 (servidor) | `3010a46fa6` | os estados `moving`, `returning`, `moved` e `arrived` e o esquema `team` de `routes/bot-moves.ts`; o ramo de time de `moved()` (`removeForBot`). `back` fica: só traz de volta a linha de um lugar da pessoa | 9 arquivos, 89; e2e de lugares e `cloud-send`, 14 |

**Ficam para a junção (item 17):** a linha `/api/team-move-in/*` da tabela de rotas e o texto do 404 de `routes/bot-moves.ts` ("Bots move into a team from My Cloud."), que saem com o cliente.

**Testes de ausência:** nenhum. Os casos que só provavam o que saiu foram retirados: o 400 dos estados antigos na rota e no e2e de lugares, a compatibilidade com um servidor sem os estados de lugar, a ida a um time e a volta recusada de um time.

**Achados sem mudança (para o orquestrador):**
- `browser-sites.ts`: `signInBackups`, `restoreSignIns`, `backupSignIns` e o tipo `SignInBackup` ficaram sem chamador desde o item 7;
- `routes/bot-messages.ts:149,557`: o `teamAiOwnerName?` não tem mais produtor (item 10); só `helper-followup.test` o usa;
- o `value-ledger` (item 9 manda ficar) não tem mais produtor: só `proactive.ts` importa o tipo;
- `host/conversation-folder-cleanup.ts` (itens 2 e 8, fica para a 2026-12-15-12) ainda cita o `idle-reclaim` nos comentários e tem a opção `ownThread`, que só ele usava;
- `electron/bot-move-main.mjs` (a ida ao My Cloud, 14-26) ainda manda `moving`, `moved` e `back` com `my-cloud`. Os dois primeiros agora são 400. O `back` já era recusado desde `939a606988`. O arquivo importa `createTeamMove` de `electron/team-move.mjs`, que a decisão manda retirar na trilha B;
- `hold()` ainda recusa o bot padrão com "everyone on a team gets their own".

### T10: o X incluído por variável de ambiente, feito

Feito no commit `refactor(servidor): o X incluído por variável de ambiente sai`, logo depois das retiradas da tabela.
- **`included-services.ts`:** saem a linha `x:` de `includedFrom` e a linha `DMZ_CLOUD_X_*` do comentário do topo. `xCredential()` e `xResearchStatus()` perdem o `env`, que só servia ao `x` (detalhe 2), e ficam só com o caminho do desktop (`applyIncludedXMessage`).
- **`scripts/control-dmz.ts`:** sai o repasse de `DMZ_CLOUD_X_URL` e `DMZ_CLOUD_X_TOKEN`. O de `DMZ_TREG_URL` fica, com o comentário dele.
- **Testes:**
  - `included-services.test.ts`: sai o caso do token do Cloud home, e o da credencial de pesquisa passa a usar a mensagem do desktop;
  - `control-dmz.test.ts`: sai a metade do relay;
  - `x-research.e2e.test.ts`: saem a opção `plan`, o stub do relay e as constantes dele. Os dois casos já eram só sem plano.
- **A receita `docs/verification/x-connector.md` e o roteiro `scripts/verify-x-connector.ts`:** sai a metade do plano (incluído, os dois juntos e o mês esgotado). O estado "incluído" só chega por um desktop conectado, e o roteiro não o simula. O roteiro precisa de Chrome real: não rodou na VM.
- **Fica:** `DMZ_CLOUD_X_TOKEN` continua nas listas que apagam ou escondem credenciais: `INCLUDED_TOKEN_ENV`, `credential-env.ts`, `cloud-secrets.ts`, `retired-modes`, o teste de `bot-box/env` e `key-catalog.test` em `src/`. Um token que sobrou numa instalação continua apagado e escondido, e as outras entradas `DMZ_CLOUD_*` estão do mesmo jeito.
- **Gate:** typecheck e lint verdes. `included-services`, `control-dmz`, `x-research`, `routes/x-connector` e `verification-docs` passam: 5 arquivos, 94 testes. `x-research.e2e` passa: 2 testes.

## Trilha B

### Tarefa 8: execução

Executor: Claude Code #3, 2026-12-15, no worktree da trilha B (branch só local). A retirada começou numa sessão anterior, foi pausada como patch e terminou nesta sessão, sobre `70837e02e4`.

**`src/` fica vermelho até a T9** ([decisão](../../../docs/changes/decisions.md#t8-vermelha-ate-t9)): `src/` importa tipos e canais que saíram de `electron/`. Neste commit, `electron/` passa no lint, em `pnpm test:electron` (salvo a falha anterior abaixo) e nos tipos que `server/` e `src/` leem dele. Os 47 erros do `tsc -b` estão em 8 arquivos de `src/`, todos da superfície retirada: `CloudSendStrip.tsx` e o teste (`teamMove` do aviso), `FilesView.tsx`, `SidebarFooterNav.files.test.ts` e `lib/cloud-files.ts` (`cloud-sync.mjs`), `MoveToTeam.tsx` e o teste (`team-move-main.mjs` e os campos de time do `cloudSendPage`) e `cloud-welcome/BringMyCloud.tsx` (`teamBring*`). A T9 os resolve.

**Saem (linhas T8 do §2.2 e do §2.4), 46 arquivos:** `cloud-focus-wake`, `cloud-sync` (com `-main`, `-client`, `-engine`, `-mark`, `-plan`, `-scan` e `-state`), `lent-folders`, `lent-git`, `lent-staged`, `server-cloud-links`, `team-join` e `team-join-main`, `team-move-main`, `team-places` e `team-profile-seed`, com os `.d.mts` e os `node-test` deles, mais `cloud-files-accounts.node-test.mjs`, `cloud-sync-{name-collisions,preload,short-reads}.node-test.mjs`, `team-move-bring.node-test.mjs` e `fixtures/cloud-sync-fake-cloud.mjs`. `cloud-sync-rules.mjs` fica para a T10.

**Fronteiras que ficam (14-26) e só perdem a ligação com o que saiu (Q347):**
- `main.mjs`: saem os imports e as chamadas de `createCloudFocusWake`, `installCloudFiles` (`cloudSync.start` e `close`), `installTeamJoin` (`teamLinks` em `open-url`, `second-instance`, na partida e em `go`) e `createTeamProfileSeeds`, e também `confirmTeamMove`. `installOneHome` perde `confirmMove` e `openTeam`, `installTwoPlacesMain` perde `teamsRemembered` e `createBotLinkMain` perde `cloudLinks`. `createHomePlaces` deixa de receber `synced`. `cloudPower.wanted` perde `cloudSync.running()`, e `links.place` passa só a chave.
- `preload.cjs`: saem de `cloudSendPage` os campos `teams`, `moveToTeam`, `moveToTeamCoded`, `teamRetry`, `openTeam`, `teamBring`, `teamBringMove` e `teamBringStatus`. Do `bridge-contract.json` saem `moveToTeam`, `openTeam`, `teamRetry` e `teams`, os quatro que ele listava, no precedente do `1b977a30e5` (decisão do orquestrador).
- `cloud-send-main.mjs`, `cloud-send.d.mts` e `cloud-send-parts`: saem `teamMove` e `TEAM_MOVE_LINE`.
- `one-home-main`: sai `installTeamMove`, com `openTeam` e `teamJournal`, e `teamMove` em `holding`, `underWay`, `kick` e `close`.
- `two-places-main`: saem `teamPlaces` e `teamsRemembered`.
- `bot-link-main`: sai `createServerCloudLinks`. `placeLink(key)` deixa de dizer `cloud`, e `createPlaceCommands` recebe `cloudOf: () => null`.

**Ficam sem uso, para a 14-26 (não tirei, porque são módulos “fica”):**
- O parâmetro `synced` de `createHomePlaces` (`home-places.mjs`): ninguém mais o passa.
- `place-commands.mjs`: sem o corretor, nenhum servidor diz que liga o My Cloud, e `commands().read()` devolve sempre `[]`. Em produção já não funcionava com `cloudAccount = null`. Fica sem teste: os únicos casos que o exercitavam passavam pelo corretor e saíram.
- `PlaceLink.cloud` (`places-together.d.mts`, lido por `src/lib/place-switches.ts`). `places-together.mjs:526` ainda passa `environmentId` a `links.place`, que o ignora.
- `lentToCloud` de `computer-sharing.mjs`, que `extension-grants.mjs` ainda lê.
- Os arquivos do perfil `team-landing.json`, `team-places.json`, `server-cloud-links.json`, `cloud-focus-wake.json`, `team-move-send.json`, `team-moves.json` e a pasta `cloud-sync/` não são lidos nem apagados (Q4).

**Testes que perderam casos:**
- `cloud-send.node-test`: sai “cloud-send:teams returns empty teams outside My Cloud”, e o caso da ponte perde as linhas de time.
- `one-home-main.node-test`: sai “the team bring handlers receive the same dynamic translator”.
- `own-server-links.node-test`: saem os 5 casos que só cobrem o corretor de `server-cloud-links`. São eles “a server that linked My Cloud as main brokered it is told to end that link…”, “My Cloud not seen for a moment ends nothing a server links…”, “commands between My Cloud and a server…”, “My Cloud's switches are read only once the Admin said…” e “a server that says it links a Cloud other than the My Cloud…”. O caso de Settings perde `cloud: "linked"`, e `placeLink` passa a ser chamado só com a chave. O fake perde `dial`, `grants`, `cloudGrants`, `invite`, `admin` e `unseen`, que só esses casos usavam.
- `together-background.node-test`: a regex do `main.mjs` sem `void teamLinks.ready();`.

**Comentários que citavam arquivos retirados:** em `home-places.mjs`, `own-server-links.mjs` e o teste, `place-commands.mjs`, `computer-sharing.mjs` e o `.d.mts`, e `two-places.mjs` (`team-places.mjs`), o parêntese sai. Em `cloud-send-main.mjs` e `bot-link-main.mjs`, a linha sai.

**Gate (2026-12-15, na VM Linux):**
- `pnpm lint` verde. `tsc -p tsconfig.server.json` e `tsc -p packages/phone-protocol/tsconfig.json` verdes. `tsc -b` com os 47 erros de `src/` acima, e nenhum fora de `src/`.
- `pnpm test:electron` (`--test-concurrency=2`): 2579 testes, 2565 passaram, 13 foram pulados e 1 falhou. A falha, “lends Chrome only in a grant that says so” (`use-my-mac.node-test.mjs`), também acontece na `main` (`02167e8d`) e é **anterior**: o caso empresta `os.tmpdir()`, que na VM é um tmpfs montado, e o validador recusa a raiz de um volume (`HOME_OR_ROOT`).
- Vitest, com `--maxWorkers=2`, nos testes de fora de `electron/` que importam os arquivos mudados: 19 arquivos, 478 testes passaram e 2 falharam, e um arquivo não carregou.
  - **T9:** `src/components/MoveToTeam.test.ts` não carrega (importa `team-move-main.mjs`), e `src/lib/cloud-send.test.ts`, no caso `teamMove.unclicked`, procura no preload a frase “Choose Move to move the bot.”, que saiu.
  - **Anterior:** `server/browser/cookies/cookies.test.ts`, no caso do Safari, também falha na `main`. A VM roda como root, que lê o arquivo mesmo com a permissão negada.
- Um por vez, com `--maxWorkers=2`, os e2e que importam os arquivos mudados: `bot-link-servers`, `own-home`, `place-move-back`, `place-move`, `places-elsewhere`, `shared-computers` e `two-places`, todos verdes (53 testes).
- `pnpm check:electron` verde na VM (ele só faz `node --check`: 489 módulos de `electron/`). **Fica para o CI** só o que exige o binário do Electron (na VM falta `libatk-1.0.so.0`) ou o Windows.

**Fora da trilha B:** `server/windows-hide.test.ts:101` ainda cita `electron/cloud-sync-mark.mjs`, que saiu aqui. A referência é da trilha A (decisão do orquestrador).

### Tarefa 9: execução

Executor: Claude Code #3, 2026-12-15, no worktree da trilha B (branch só local), sobre `6e5ca4e6`.

**Critério:** saem as linhas T9 do §2.3, os pontos “Cloud (06)” do quadro da 04 (os usos de `config.team` em App, AppNotices, Sidebar, SidebarFooterNav, DmzBotWelcome, HelperIntro, HelperSetup, SetupOffer, TemplateCard, WelcomeFlow, devices e settings), a busca de `use-room-work.ts` e o que só ela mostra (Q348) e, pelo detalhe 3, os ramos que dependem só de `config.team`, `config.cloudHome` ou `viewer.cloudHome`, valores que o cliente já não recebe. Um ramo que também serve `usePerPerson()` (modo servidor) ou o dono local (`useOwnerOrAdmin()`) fica, sem a parte do Cloud. Ficam `use-tailscale-peers.ts` e a lista de pares do `PlaceAddSheet` (Q346), e também o que as Tarefas 10, 11 e 12 vão religar: `MemberApps` e `TeamFilesPage` (12), `TeamMapPage` (11) e `RoutineCalendarPage` (10). `src/locales/` não foi tocado.

**Saem, 51 arquivos:**
- Configuração e boas-vindas do Cloud: `CloudAsleepStrip`, `CloudEngineSignIn`, `CloudIntent`, `CloudOwner`, `CloudSetup`, `CloudSetupSteps`, `CloudTimeZone` e `cloud-welcome/` inteira (`BringMyCloud`, `CloudWelcome`, `WelcomeBring`, `WelcomeKeeper`, `WelcomeSteps`, `parts`).
- Do time no Cloud: `MoveToTeam`, `TeamPrivateChatsLine`, `TeamSideSwitch`, `TeamWelcome`, `conversation-share/` inteira (`ConversationShareDialogs`, `ShareRowItems`, `conversation-share.ts`) e `state/team-side`.
- `lib/`: `cloud-files`, `cloud-intent`, `cloud-plan`, `cloud-power`, `cloud-setup`, `cloud-welcome` e `team-welcome`.
- Q348: `room-feed/use-room-work.ts` e `lib/room-work.ts`.
- Os testes de cada um que tinha teste, e `SidebarFooterNav.files.test.ts`.

**Ramos que saem de arquivos que ficam (96 arquivos mudados):**
- `App.tsx`, `AppNotices.tsx` e `lazy-{views,overlays}`: saem as telas acima. Ficam o parâmetro `team` de `useConnectLink`, o portão de `TeamFilesPage`, `MemberApps` e `CloudSendStrip`.
- O sono do Cloud: `api.ts` perde o tratamento de `asleep` e passa a ter `pageHidden`/`pageShown`. O cabeçalho `x-dmz-background` fica, porque `server/places/place-proxy.ts` o repassa ao lugar (14-26). `live-events.ts` perde a fase `asleep` e o quadro de sono, e `LiveConnectionStrip` perde o estado `asleep`. Em `store.tsx`, a nova tentativa dos dados periféricos fica sem `cloud-power`.
- Compartilhar conversa no time: saem os ramos de `ChatMoreMenu`, `ChatHeadPill` (a prop `privacy`), `ChatView`, `message-menu` (salvar no time e `threadId`), `SidebarThreadRow`, `Composer`, `bot-panel/Conversations` e `bot-panel/pages`, e também de `RoomHeader`, `ThreadPanelHeading` e `ForkPanel`. `ResultsDestination` passa a ter os dois ajudantes que lia de `conversation-share.ts`.
- O lado “Só eu / Time”: saem `setTeamSide` (`new-bot.ts`), `teamThreadToOpen` (`thread-navigation.ts`), `ownChatStarted` (`team-chats.ts`) e `cloudOwnerOf` (`session.ts`), e da `Sidebar` saem `useCloudOwner`, `TeamSideSwitch` e `MovedBotRows`.
- Q348: `RoomFeedView`, `RoomFeedRow`, `SidebarBotActivity`, `inbox/FinishedThreads`, `InboxActive` e `InboxPanel` perdem o estado da obra (`work`).
- A tela de arquivos do Cloud: `FilesView` fica só com o cabeçalho e “Unavailable”, e as linhas de arquivos saem de `SidebarFooterNav`, `SidebarPhoneBar` e `SidebarProfileMenu`.
- `usage-meter.ts` fica só com `NEAR_LIMIT_PERCENT`, `MeterBand` e `meterBand`. `PublishedPageCard` lê o rótulo do plano do serviço de páginas num `PLAN_LABEL` local.
- `config.team`: `DmzBotWelcome` (`teamQuiet`), `HelperIntro`, `WelcomeFlow`, `SetupOffer` (o ramo `TeamBotStarter`), `TeamMapPage` (`onTeamMap`), `devices/PairCodePanel` (o cartão do telefone do membro), `PhoneSections` e `DevicesPage`.
- `config.cloudHome`: `onboarding.ts` (`setsUpCloud`, `cloudSignInDue`), `place.ts` (`placeOffered`), `ComputerPanel`, `PlaceChip`, `WorksOnGrid`, `AccessSection` e `HomeScreen` (`CloudSetupSteps`).
- `CloudSendStrip` perde `TeamMoveLine`, e `cloud-send.ts` perde os ajudantes de `teamMove`. `SidebarBotMenu` perde `useMoveToTeam`.
- `own-team-bot.ts` lê `accessFromVisibility` de `shared/bot-access`.
- `MY_CLOUD_TEAM` (aviso do orquestrador, depois do `939a606988` da trilha A): sai de `cloud-send.ts`, com o que só ele usava, a saber `MovedToMyCloudRow` (`MoveToMyCloud.tsx`, `Sidebar`), `useListedOnMyCloud` e `listedOnMyCloud` (`place-rows.ts`) e o ramo do My Cloud em `homeOf` (`lives-on.ts`, `LivesOn.tsx`) e em `livesOnKey` (`place-move.ts`).

**Correção da T8, em commit à parte (`6e5ca4e6`, fora do parecer da T8, que o #8 aprovou em `ed795fa7`; vai à revisão com a T9):** `electron/bot-move-main.mjs` perde `back(account)`, a volta com `team: MY_CLOUD`, e `one-home-main.mjs` perde a chamada em `kick`. `bot-move-main.node-test` perde as asserções da volta, e dois títulos encurtam (“bots already on their way are not moved twice”, “a bot that came back from My Cloud on a move of its own is no longer this move's”).

**Usos de `my-cloud` que ficam (levantamento do #4, classificado pelo §2.2/§2.3):**

| Item | Fica para | Motivo |
| --- | --- | --- |
| `electron/bot-move-main.mjs:10,215` (ida com `MY_CLOUD`) | 14-26 | mudança de casa: `team-move.mjs`, `one-home-main.mjs` e `MoveToMyCloud.tsx` são “fica” (§2.2, §2.3 e §7). **Sem destino no servidor desde `939a606988`** (`personalTeam` não aceita mais `my-cloud`); o cliente só a oferece com `cloudAccount`, que é sempre nulo ([decisão](../../../docs/changes/decisions.md#t9-vermelhos-e-duvidas)) |
| `electron/cloud-send.mjs:40` (`CHAT_REASONS`) | 14-26 | `cloud-send.mjs` é “fica” (§2.2) |
| `electron/one-home-main.mjs:380` e `preload.cjs:656` (`cloud-send:open-my-cloud`) | 14-26 | `one-home-main.mjs` e `cloud-send-main.mjs` são “fica” (§2.2) |
| `electron/places-together.mjs:523` e `.d.mts:21`, `place-move-main.mjs:79,88` | 14-26 | o lugar `my-cloud` nasce de `cloudAccount`, cujos ramos vão à 14-26 (D7); `place-move-main` não está no quadro |
| `electron/menu.mjs:97` (`back-to-my-cloud`) | 14-26 | menu da janela de casa (`home-window.mjs`, §7) |
| `MoveToMyCloud.tsx` (sem `MovedToMyCloudRow`) e `MoveTo.tsx:32` | 14-26 | “fica (modo local, 14-26)” (§2.3, linha de `MoveToMyCloud.tsx`) |
| `LivesOn.tsx`, `lib/lives-on.ts`, `place-rows.ts`, `place-list.ts`, `place-models.ts`, `place-switches.ts`, `place-view.ts` e `PlaceGroups.tsx` | 14-26 | lêem o lugar `my-cloud` que `places-together` ainda dá (D7); só os ramos de `MY_CLOUD_TEAM` saíram |
| as prévias `lives-on-preview.tsx`, `move-preview.tsx` e `places-preview.tsx` | 14-26 | acompanham os componentes acima |
| os testes de `electron/` (`cloud-lending`, `cloud-send`, `cloud-sync-main`, `computer-asks`, `lend-automatically`, `use-my-mac`, `menu.test.mjs`) e de `src/` | 14-26 | cobrem o que fica |
| `server/daily-checkin.ts:17`, `shared/place-view.test.ts` | trilha A e T10 | fora de `electron/` e `src/` |

**Ficam, como dúvida, sem retirar nem mexer:**
- `TeamSettingsDialog.tsx`, `lib/team-bulk-settings` e `lazy-screens.tsx`: é o “Set for all” do departamento (`onSetForAll` na `Sidebar`, com `teamSettingsAllowed` = `useOwnerOrAdmin()`), que abre no modo local. Recomendação: fica.
- `bot-access/` (detalhe 3): `ShareBotButton`, `HeaderShare` e `AskToChat` servem só ao Cloud com `config.team` ou às pessoas do Cloud, então o detalhe 3 os tiraria, mas não estão no quadro. A retirada leva junto `useTeamName`, lido também por `AccessOverview` (12), `BotSettingsDialog`, `ChatMoreMenu`, `VisibilitySection` e `TeamSettingsDialog`. `ShareBotDialog` fica (`AccessOverview`, 12), e `VisibilitySection` fica (modo local), talvez sem o `!teamName`.
- `TeamBotStarter.tsx`: sem referência depois da saída do ramo de `SetupOffer`.
- `FilesView`, `OpenFilesButton`, a ação `showFiles` e `filesSuggest`: nada mais abre a tela.
- A família dos modelos do time (`useTeamTemplatesOwner` em `TemplateCard`, `ShareTemplateDialog`, `ImportDialog` e `publish-template`, mais `addToTeamTemplates`). Tirar de `TemplateCard` quebrava o caso “Team member repo” de `TemplateCard.test`, então voltei o arquivo ao `HEAD`.
- `TeamPhoneCard`: `ServerPairingCard` ainda o usa.
- O `team` de `setupSteps`/`introChips` (`default-bot.ts` e os testes, `HelperSetup`) e o de `settings-context` (predicados de `settings-index` e o teste).
- O encanamento de time de `AppNotices` (`team-news`, anúncios) e a seção de admin do time em `useConnectLink` (`App.tsx`).
- Os demais usos de `cloudHome` em `src/`, fora do escopo da T9; os comentários de `CloudIntent` e `CloudEngineSignIn` em `styles.css`; `[data-team-side]` em `hooks/use-bot-list-drawer`; e as props de dono que ficaram opcionais (14-26).

**Testes que perderam casos ou mudaram de título** (cobriam só o que saiu; nenhum caso novo):
- Perderam casos: `ChatHeadPill`, `ChatMoreMenu` (a `describe` de compartilhar no time), `ChatView.team` (2 casos, 3 execuções), `CloudSendStrip`, `ComputerPanel.browser` (“lists neither on My Cloud”), `DmzBotWelcome.gate`, `MoveBack.dom`, `MoveToMyCloud.dom`, `PlaceChip`, `RoomHeader`, `SetupOffer` (a `describe` “a team bot's first open”), `MemoryPage.team` (a memória do time), `RoomFeedRow.dom` (2), `ThreadPanelHeading.dom`, `send-key` (2), `DevicesPage.dom`, `live-events` (a `describe` do sono e `asleep` no `each`), `place`, `session`, `usage-meter` (o cartão, Upgrade, o teste grátis, as palavras e o uso incluído), `api-background` (3) e `per-person`. Pelo estado “bot guardado como movido para o My Cloud”, que a trilha A tirou do servidor (`939a606988`): `LivesOn.dom` (“a bot that moved to My Cloud lives there”), `MoveToMenu.dom` (2 casos, 4 execuções: a linha de cada bot no My Cloud e a volta pela linha do My Cloud) e `Sidebar.one-list.dom` (“a bot moved to My Cloud keeps today's row…”).
- Mudaram de título: `ChatHeadPill`, `HomeScreen` (sem “with its step”), `LiveConnectionStrip` (2, sem o Cloud dormindo), `PanelShell.dom` (sem “says who can read a team chat”), `finished.dom` (sem “where its work stands”), `lives-on` (“is this page's place”), `onboarding` (3 casos do Cloud viram “never shows the welcome flow there, and shows it anywhere else”) `api-background` (a `describe` vira “api() and background requests”) e `MoveToMenu.dom` (“the bots on My Cloud share one row, with no menu; a bot on a server has its own row” vira “a bot on a server has its own row, with no menu”, e sai a asserção da linha do My Cloud).

**Gate (2026-12-15, na VM Linux):**
- `pnpm lint` verde. `pnpm typecheck` (`tsc -b`, servidor e `phone-protocol`) verde. `pnpm check:electron` verde (`node --check`, 489 módulos).
- Correção da T8: os 9 `node-test` de `electron/` que importam `bot-move-main` ou `one-home-main`, com `--test-concurrency=2`: 168 de 168 passaram.
- Vitest, sempre com `--maxWorkers=2`:
  - `src/` inteiro, numa rodada que começou antes das últimas edições: 1341 arquivos, 14149 testes passaram e 12 falharam. Das falhas, 10 eram casos que cobriam o que saiu e saíram depois (lista acima); `room-work.test` e `use-room-work.dom.test` foram apagados durante a rodada. A falha de `place-chat-live` vinha de eu ter tirado o `x-dmz-background` do `api.ts`; voltou. Fica `native-keys` (abaixo).
  - De novo, os 36 arquivos de teste mudados ou que tinham falhado: 540 de 540 passaram.
  - `vitest related` sobre os módulos mudados: 900 arquivos, 9419 testes passaram e 8 falharam, em `LivesOn.dom`, `MoveToMenu.dom` e `Sidebar.one-list.dom`, todos do bot guardado como movido para o My Cloud. Depois da retirada desses casos, os três passaram (63 de 63).
  - As 11 catracas de `scripts/testing` que leem `src/`: 10 verdes e `analytics-docs` vermelha (abaixo).
- **Fica para o CI:** o que exige o binário do Electron (na VM falta `libatk-1.0.so.0`) ou o Windows.

**Fora da trilha B (para quem é dono):**
- `src/locales/native-keys.test.ts` falha: 10 chaves `native.files.*`, `native.teamMove.*` e `native.teamLink.*` ficaram sem uso desde a T8. O catálogo é da T10.
- `scripts/testing/analytics-docs.test.ts` falha: `docs/analytics.md` ainda tem as linhas de `cloud_setup_started`, `cloud_intent_submitted`, `cloud_intent_skipped`, `cloud_welcome_step` e `cloud_welcome_ended` (e “or a new Cloud's welcome” em `connect_ai`), eventos que o cliente não envia mais. A documentação é da T11.
- T10: `scripts/testing/cloud-welcome-preview.tsx` (sai na T10) importa `src/lib/cloud-welcome`, que saiu. `scripts/testing/lend-automatically-preview.tsx` (fica, 14-26, e é montada por `scripts/verify-lend-automatically.ts`) importa `CLOUD_SETUP_HIDDEN` e `CLOUD_WELCOME_DONE` de `src/lib/cloud-setup`, que saiu. Ela só usava as duas marcas para esconder telas do Cloud que já não existem: basta tirar o import e as duas marcas da linha 69.
- Trilha A: as linhas `/api/board*` da base de permissões de rotas podem sair, porque o cliente não as chama mais.

### Depois da T9: os vermelhos de outras tarefas

Por [decisão do orquestrador](../../../docs/changes/decisions.md#t9-vermelhos-e-duvidas), saem na trilha B, num commit à parte depois de `fdf4554b`, e **deixam de ser da T10 e da T11**:
- **Do catálogo (era da T10):** as 10 chaves `native.files.{newFromCloud,nameNotSupported,gitProtected,changeDamaged}`, `native.teamMove.{sessionLabel,homeNoAnswer,openTeam}` e `native.teamLink.{otherTitle,otherDetail,signIn}`, que ficaram sem uso com a T8. Saem de `en.json`, `pt-br.json` e `source-hashes.json`. `node scripts/generate-locale.mjs --check` passa sem regravar os hashes.
- **Da documentação (era da T11):** os eventos `cloud_setup_started`, `cloud_intent_submitted`, `cloud_intent_skipped`, `cloud_welcome_step` e `cloud_welcome_ended`, e o “or a new Cloud's welcome” de `connect_ai`. Saem de `docs/analytics.md` e também de `apps/docs/content/docs/security/analytics.mdx`, que `analytics-docs.test.ts` (“is the page the docs site shows”) exige igual.

**Continuam para a T10** (`scripts/` não é da trilha B):
- `scripts/testing/cloud-welcome-preview.tsx` (sai na T10) importa `src/lib/cloud-welcome`, que saiu na T9.
- `scripts/testing/lend-automatically-preview.tsx` (fica, 14-26; montada por `scripts/verify-lend-automatically.ts`) importa `CLOUD_SETUP_HIDDEN` e `CLOUD_WELCOME_DONE` de `src/lib/cloud-setup`, que saiu na T9. As duas marcas só escondiam telas do Cloud que já não existem: basta tirar o import e as duas marcas da linha 69.

**Gate (VM Linux):**
- `src/locales/` inteiro e `analytics-docs`: 19 arquivos, 66 testes passaram.
- Os demais testes do Vitest que leem o catálogo ou as docs: 41 arquivos, 837 de 837.
- Os `node-test` de `electron/` que leem o catálogo ou `native-text`: 343 de 343. `menu.test.mjs` (Vitest): 35 de 35.
- `pnpm lint` e `pnpm typecheck` verdes.

## Trilha B: para a tabela do usuário

Itens de `src/` fora do quadro que servem só ao Cloud ou ficaram sem uso. A T9 não os mudou ([decisão](../../../docs/changes/decisions.md#t9-vermelhos-e-duvidas)). Recomendação do executor por item: **retirar** (só serve ao Cloud, sem caminho no modo local nem no modo servidor), **fica** (serve ao modo local ou ao modo servidor) ou **religar** (uma tarefa posterior o reaproveita). `TeamSettingsDialog` (o “Set for all” do departamento, aberto pelo dono local) e `TeamPhoneCard` (usado por `ServerPairingCard`) ficam, por decisão do orquestrador.

| Item | O que é | Quem usa | Recomendação |
| --- | --- | --- | --- |
| `bot-access/ShareBotButton.tsx` (`ShareBotButton`, `useTeamName`) | botão “Share” de um bot num time e o hook que lê `config.team.name` | `ShareBotButton` em `AppGrantPrompt`, `BotSettingsDialog`, `ChatMoreMenu`, `TeamSettingsDialog`, `AccessOverview` e `VisibilitySection`; `useTeamName` nesses mesmos e em `HeaderShare` | **retirar o ramo do time.** Sem `config.team`, `useTeamName` é sempre nulo e o botão nunca aparece. Sai o botão; `useTeamName` sai com os ramos `teamName` dos que o leem (`AccessOverview` é da 12: religar ali) |
| `bot-access/HeaderShare.tsx` | marca de quem lê o bot, no cabeçalho do chat de um time | `ChatView` | **retirar:** volta `null` sem `useTeamName` |
| `bot-access/AskToChat.tsx` | “Ask Ada to chat” de um bot do time que a pessoa só vê | `NewConversationInstead` | **retirar:** lê `useCloudTeamPeople()`, que só tem valor num Team Cloud (`perPerson` falso) |
| `bot-access/ShareBotDialog.tsx` | diálogo de acesso de um bot | `ShareBotButton`, `AccessOverview` | **fica** (religar na 12, com `AccessOverview`) |
| `bot-settings/VisibilitySection.tsx` | visibilidade do bot nas configurações | `BotSettingsDialog` | **fica** (modo local), sem o ramo `!teamName` se `useTeamName` sair |
| `TeamBotStarter.tsx` | sugestões do primeiro uso de um bot do time | ninguém, desde a T9 (o ramo de `SetupOffer` saiu) | **retirar** |
| `FilesView.tsx`, `OpenFilesButton.tsx`, a ação `showFiles` e `filesSuggest` (`store.tsx`), `"FilesView"` em `crash-area.ts` e `lazy-screens.tsx` | a tela de arquivos do Cloud, reduzida na T9 ao cabeçalho e “Unavailable” | `App.tsx` ainda a monta; nada a abre (`OpenFilesButton` sem uso, as linhas da barra lateral saíram) | **retirar**, salvo se a 12 (`TeamFilesPage`) a reaproveitar |
| Modelos do time: `useTeamTemplatesOwner` (`TemplateCard`), `ShareTemplateDialog`, `ImportDialog`, `publish-template`; `addToTeamTemplates` (`lib/template-share.ts`) | publicar e importar modelos para o time do Cloud | os quatro componentes; `TemplateCard.test` tem o caso “Team member repo” | **retirar o ramo do time** (lê `config.team.name`); ajustar o caso de `TemplateCard.test` |
| `team` de `setupSteps`/`introChips` (`lib/default-bot.ts`, `HelperSetup.tsx`) | passos e sugestões do DmzBot para um membro de time | `HelperSetup` (`Boolean(config.team)`) e os testes de `default-bot` | **retirar o ramo do time** |
| `team` de `settings/settings-context.ts` | predicados do índice de configurações num time | `settings-index` e o teste dele | **retirar o ramo do time** |
| `AppNotices.tsx`: `team` em `branded`, `sponsorsHere`, `grokDue` e no `writer` (`team-news`, anúncios) | avisos que mudam num time | `App.tsx` | **retirar o ramo do time**; `use-announcements.ts` também lê `config.team` |
| `App.tsx`: `useConnectLink(dispatch, Boolean(config?.team))` e `const team = config?.team` | seção de admin do time no link de conexão | `App.tsx` | **retirar o ramo do time**; o portão de `TeamFilesPage` fica para a 12 (religar) |
| Os demais `config.team` de `src/` (41 arquivos fora dos testes, entre eles `Sidebar`, `SidebarPeople`, `Composer`, `NewBotDialog`, `InvitePeople`, `DepartmentPeopleDialog`, `AccessSection`, `ResultsDestination`, `RoomFeedView`, `settings-place`, `use-memory-doc`, `browser-logins`, `VaultSettings`, `PluginsPanel`, `McpServersPanel`) | ramos de “membro de um time” | cada componente | **retirar** os que dependem só de `config.team` (detalhe 3), numa varredura própria; **religar** os de `MemberApps`, `TeamFilesPage` (12), `TeamMapPage` (11) e `RoutineCalendarPage` (10) |
| Os demais `cloudHome` de `src/` (66 arquivos fora dos testes) | ramos de “esta página é um Cloud home” | cada componente | **retirar** os que dependem só de `config.cloudHome` ou `viewer.cloudHome`; os de `MoveToMyCloud`, `HomeScreen`, `CloudSendStrip` e lugares ficam para a 14-26 |
| Comentários de `CloudIntent` e `CloudEngineSignIn` em `styles.css` | regras de estilo das telas que saíram | — | **retirar** (as regras, se só elas as usavam) |
| `[data-team-side]` em `hooks/use-bot-list-drawer` | seletor do “Só eu / Time” que saiu | `use-bot-list-drawer` | **retirar** |
| Props de dono que ficaram opcionais | sobras das assinaturas mudadas na T9 | os componentes da T9 | **fica**, para a 14-26 |

### Tabela da 13-06: execução da trilha B

[Decisão](../../../docs/changes/decisions.md#tabela-da-13-06). Commits depois de `e949a59c`, um por bloco. A branch foi reescrita depois da NC-7 e da NC-8 ([decisão](../../../docs/changes/decisions.md#nc-7-e-nc-8-da-13-06)); a ponta antiga está em `refs/backup/13-06-b-antes-nc7` (`9c5dea54`).

| Commit | O que sai |
| --- | --- |
| `63d4a08c` | O botão de `ShareBotButton`, `HeaderShare`, `AskToChat` com `access-card.ts` (tipos do cliente de `access-requests`, item 16b), `TeamBotStarter`, a aba de acesso de `TeamSettingsDialog`, o tipo de acesso de `team-bulk-settings` e o `!teamName` de `VisibilitySection`. |
| `01f02c3d` | A tela de arquivos do Cloud: `FilesView`, `OpenFilesButton`, `showFiles`, `filesSuggest`, a entrada de `crash-area` e `lazy-screens`, e o item Files do menu do perfil. |
| `9ed81e43` | Os modelos do time: `useTeamTemplatesOwner` e o item do `TemplateCard`, os botões do time em `ShareTemplateDialog`, `TeamTemplateList` em `ImportDialog`, `PublishAction` `"team"` e as funções de time de `template-share.ts`. |
| `70ce8156` | O ramo do time de `AppNotices` (`branded`, `sponsorsHere`, `grokDue`, `writer`) e de `use-announcements`. Também saem `TEAM_NEWS_NOTICE` (da fila `NOTICES`), `TeamNewsPopup`, `team-news.ts`, `SPONSOR_CARDS_FOR_TEAM_MEMBERS`, o `team` de `SeenRecord`, `RecordWriter` e `HistoryFacts`, o parâmetro `team` de `announcementPlan` e a escrita em `/api/me/welcome`. Saem também as 16 chaves `teamNews.*` dos catálogos, que só `TeamNewsPopup` lia. |
| `88d24c30` | O `team` de `setupSteps`/`introChips` (`default-bot.ts`, `HelperSetup`, `SimpleHelperIntro`) e de `SettingsContext`. Com ele saem os portões `ctx.team` de `settings-index` (`adminPage`, People, a entrada `office-network`), `AccountPages`, `BotsPage`, `StoragePage`/`StorageView` (o bot privado) e `settings-places`. `OfficeNetworkSection` recebe `team` por prop (`DevicesPage` lê `config.team`), porque o `config.team` dele é da 2026-12-15-13. No mesmo commit, `shared/settings-places.ts` gerado de novo (exigido por `settings-places.test`) e `StoragePage` fora da lista da catraca `per-person-surfaces.dom.test`. |
| `1818a61a` | O `team` de `useConnectLink` com `teamAdminSection` (`?connect=bots` e `?connect=vault` caem nos apps, como qualquer outro id), o `const team` e o ramo `MemberApps` do `App.tsx`, `[data-team-side]` do `use-bot-list-drawer` e o CSS de `CloudEngineSignIn`/`CloudSetup`/`CloudIntent` (`.step-open`, `.progress-fill`, `cloud-intent`). `.check-in` fica: `CopyFeedbackIcon` o usa. |
| `89105367` | Correção do `88d24c30`: o grupo “Bot access” das Pessoas (`AccessOverview`) e a entrada de busca `bot-access` voltam. O portão agora é `config.team`, lido no `PeoplePage`, porque `AccessOverview` fica para a 2026-12-13-12. |

**Ficam:** `ShareBotDialog`, `VisibilitySection`, `AccessOverview` (e `useTeamName`/`UndoToast`, que só ele e `AppGrantPrompt` leem), o portão de `TeamFilesPage` no `App.tsx`, `MemberApps` (ainda lido por `lazy-views` e `github-sign-in-preview.tsx`) e `OfficeNetworkSection`. Os demais `config.team` e `cloudHome` são da 2026-12-15-13.

**Para a T10:** as chaves de locale que só o código retirado lia. Estão nas famílias `files.*`, `template.addToTeam*`, `botAccess.*` (só parte dela: `ShareBotDialog` e `AccessOverview` ainda leem muitas), e as da aba de acesso de `TeamSettingsDialog`. As `teamNews.*` já saíram na trilha B (`70ce8156`). As `teamMove.*` ainda aparecem em `native-text.cjs` e `sent-keys.test`. Também o tipo `accessRequest` e a razão `inbox-reason` de `packages/phone-protocol`.

**Testes:** saíram só os casos que cobriam o que saiu. Casos com as duas partes perderam as linhas do time e foram renomeados. Fixtures ajustadas:
- `ShareBotDialog.dom.test` passa a abrir o diálogo por um `Opener` próprio, no lugar de `ShareBotButton`.
- `OfficeNetworkSection.dom.test` passa `team` por prop.
- Os testes que montavam `SettingsContext`, `SeenRecord`, `RecordWriter` e `HistoryFacts` perdem o campo `team`.
- Lista completa: `git log -p e949a59c..89105367 -- '*.test.*'`.

**Itens 7 e 17 (b):**
- **7:** não há cliente de `/api/bots/<id>/browser-sign-ins/{backups,restore}` em `src/`, `electron/`, `companion/` ou `packages/`, nem no histórico (`git log -S browser-sign-ins`). A nota da T5 (“o cliente ainda as chama”) não confere, e não há o que tirar na B.
- **17:** `team-move-main.mjs` e `team-move-bring.node-test.mjs` já saíram na T8 (`ed795fa7`). `team-move.mjs` é o motor de fases e diário de `place-move.mjs` e `bot-move-main.mjs`, que ficam; este ledger o marca “fica (modo local, 14-26)”. O orquestrador decidiu (2026-12-15) que `team-move.mjs` fica, para a 14-26. Não há mais o que tirar do item 17 na B.

**Gate (2026-12-15)**, com `--maxWorkers=2`:
- `tsc -b`, `pnpm lint` e `pnpm typecheck` verdes depois de cada commit. `generate-locale --check` também verde.
- `vitest related` do bloco 1 (`63d4a08c`): 8430 testes passaram em 776 arquivos.
- `vitest related` dos blocos 2 a 6 (`01f02c3d..a2ecac8b`): 8714 testes passaram, 1 foi pulado e 1 falhou, em 792 arquivos.
  - A falha era a catraca de `per-person-surfaces.dom.test`: `StoragePage` não lê mais as pessoas do time. Ela saiu da lista no mesmo commit que tira a leitura (`88d24c30`), e a catraca passa (25/25).
- Nas duas rodadas, `pdf-viewer.dom.test.ts` não carregou (“Denied ID … pdf.worker”). A falha vem do `node_modules` em link simbólico do worktree temporário onde as rodadas correram. No worktree da branch o arquivo passa (2/2).
- **Depois da reescrita (NC-7 e NC-8), commit a commit de `63d4a08c` a `a9b88083`:** `pnpm typecheck`, `pnpm lint` e `generate-locale --check` verdes em todos. `per-person-surfaces.dom.test`, `server/app-settings/places.test` e `settings-places.test` passam em todos (34 testes até `70ce8156`, 33 a partir de `88d24c30`). Os testes que cada commit muda também passam: 241, 410, 54, 124, 286 e 19 testes nos seis commits de código que mudam testes.
- **Falha anterior, fora do escopo:** `SettingsModal.keys.dom.test.ts`, no caso “lists it by name and section and lands on its row, focused (Advanced: false)”. Já falha em `70837e02`, a base da trilha, antes da T8.
