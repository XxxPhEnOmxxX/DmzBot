# Plano — Retirar o modo local

Mudança 2026-12-14-26 (remoção). [Spec](../specs/2026-12-14-retirar-modo-local.md) aprovada em 2026-12-14 ([decisions.md#spec-da-14-26-aprovada](../../../changes/decisions.md#spec-da-14-26-aprovada)); [ADR 0016](../../../architecture/decisions/0016-somente-modo-servidor.md) aceita; [grilling](../../../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/grilling.md) Q295 a Q336.

**Objetivo:** um modo só, o servidor da empresa; o desktop sai (decisão de 2026-12-18, passo 6); testes, desenvolvimento e CI no modo servidor.

**Arquitetura aprovada:** a da spec, sem decisão nova aqui. Um desvio volta à spec antes de continuar.

**Insumos com arquivos e linhas** (scratch local, fora do Git pelo AGENTS.md; abra no checkout principal, `.superpowers/sdd/2026-12-14-26-retirar-modo-local/`) (base `a21b1ae96b`; as linhas deslocam depois da 05 e da 13-06, então servem para achar, não para editar às cegas):
- mapa dos passos 2 a 5 (`.superpowers/sdd/2026-12-14-26-retirar-modo-local/mapa-passos-2-a-5.md`) (citado como **M1 §n**);
- mapa dos passos 6a, 6b e 7, que o passo 6 novo usa como insumo (`.superpowers/sdd/2026-12-14-26-retirar-modo-local/mapa-passos-6a-6b-7.md`) (**M2 §n**);
- experimento da Q313 (`.superpowers/sdd/2026-12-14-26-retirar-modo-local/experimento-q313.md`) (**EXP**);
- os inventários na mesma pasta.

## Restrições globais

- **Ordem:** começa depois do merge da 2026-12-13-05 e da 2026-12-13-06 (Q329), salvo o passo 2, que começa logo depois do merge da 05, em paralelo com a 13-06 (Q337). Na divisão com a 13-06, a fixture, `scripts/control-dmz*` (inclusive `control-dmz.ts:225-234`) e `scripts/testing/preview-fixture.ts` são do passo 2; o mapa de conflitos fica no scratch local `.superpowers/sdd/2026-12-14-26-retirar-modo-local/mapa-conflitos-1306-x-passo2.md`. Antes da primeira tarefa de cada passo, `git ls-files` confere o que a 13-06 já levou, e a lista “fica (modo local, 14-26)” do ledger dela entra no ledger desta mudança.
- **Git:** um PR por passo, na ordem 1, 2, 3, 4a, 4b, 6, 5, 7; o passo 3 tem quatro PRs.
  - Branch `dev/2026-12-14-26-p<passo>-<slug>`, saída da `main` depois do merge do passo anterior. O passo 1 pode correr junto com o 2, porque os arquivos são outros.
  - Commits `tipo(contexto): resumo (2026-12-14-26)`, autoria Isaque Gonsalves <isaquegonsalves00@gmail.com>, sem coautoria.
  - `gh` sempre com `--repo XxxPhEnOmxxX/DmzBot`.
  - Merge pela ADR 0006, com o APROVADO do #8.
- **Máquina:** no máximo três executores rodando testes ao mesmo tempo ([decisions.md#tres-executores-com-testes](../../../changes/decisions.md#tres-executores-com-testes)), com `--maxWorkers=2`; um servidor por vez por executor; sem subagentes. A suíte inteira roda no GitHub Actions; na máquina, os testes focados do que foi tocado.
- **Sem:** dependência nova, migração, leitura de dado antigo, serviço real, segredo real. Dados sintéticos `@acme.test`, motor falso, portas temporárias.
- **Ledger:** `.superpowers/sdd/2026-12-14-26-retirar-modo-local/ledger.md`, uma seção por passo, com:
  - o que saiu (lista conferida com `git ls-files`);
  - os vermelhos vistos antes;
  - os verdes;
  - os desvios;
  - o equivalente no modo servidor de cada invariante de segurança cujo teste saiu (Q318).
- **Correções do inventário da 13-06 (Q341 a Q348):** os e2e `cloud-computer-*`, `hosted-desktop.e2e.test.ts`, `scripts/verify-cloud-preview.ts` e `scripts/testing/cloud-preview*` são do Boat e ficam; M1 e M2 os contavam na 13-06 por engano. A lista “fica (modo local, 14-26)” do ledger da 13-06 (§7) entra no ledger desta mudança e soma-se aos mapas: a mudança de casa para o servidor próprio (`cloud-send*`, `cloud-connections*`, `own-home.ts` e afins) e o empréstimo são desta mudança.
- **TDD:** vale onde há comportamento novo ou mudado. Uma retirada pura não ganha teste de ausência.
- **Catraca de tamanho:** só desce. Se um arquivo crescer, o executor para e pergunta.

## Passo 1 — ADRs e charters (PR 1, só documentação)

### Tarefa 1.1: emendas das ADRs
- **Arquivos:** ADRs 0005, 0009, 0010, 0011, 0012 e 0014, em `docs/architecture/decisions/`.
- **Mudança:** em cada uma, uma nota no topo “Emendada pela ADR 0016” e a troca dos trechos que a ADR 0016 lista. Por exemplo, “o modo local não muda” vira referência à ADR 0016. O texto original fica onde é história.
- **Conferência:** `pnpm vitest run scripts/testing/verification-docs.test.ts --maxWorkers=2` e a busca de links quebrados do repositório, se houver.
- **Commit:** `docs(plataforma): emendas da ADR 0016 nas ADRs anteriores (2026-12-14-26)`.

### Tarefa 1.2: charters
- **Arquivos:** `docs/contexts/*/context.md` de Servidor e conversas, Identidade e acesso, Interface e desktop, Distribuição e operação, Integrações e serviços auxiliares e Provedores e ferramentas; o `ROADMAP` só se citar o modo local.
- **Mudança:** um modo só, o desktop como cliente e o que saiu. Não muda a descrição do shell (ponte e capabilities): isso saiu com o desktop (passo 6).
- **Conferência:** `git grep -niE "modo local|servidor local|loopback|pareamento|embutid" docs/contexts/*/context.md` só com menções históricas ou do que o passo 6 ainda trata.
- **Commit:** `docs(plataforma): charters com um modo só (2026-12-14-26)`.

## Passo 2 — fixture e desenvolvimento (PR 2)

Ordem e arquivos: M1 §2.1 e §2.2, com os ajustes de EXP (“O que muda na proposta de Tarefas 0 e 1”). Não toca `request-auth.ts`, `index.ts` nem a tabela de rotas.

### Tarefa 2.1: semente extraída
- **Arquivos:**
  - novo `server/testing/server-fixture.ts`: `seedIdentity({ dataDir, people })` devolve `{ person, cookie, token }` por pessoa;
  - `server/testing/identity-server.ts` passa a usá-lo, com a API pública igual.
  - O token sai de `createScriptTokens` (`server/identity/script-tokens.ts`) com um contexto de teste; se não houver como sem duplicar SQL, o executor para e pergunta.
- **Teste vermelho:** `server/testing/server-fixture.test.ts` com dois casos:
  - a semente dá cookie e token da mesma pessoa;
  - o token não tem permissão administrativa.
- **Verde:** esse teste e os seis que usam `startIdentityServer`.
- **Commit:** `test(servidor): semente de identidade única da fixture (2026-12-14-26)`.

### Tarefa 2.2: pontos de entrada com `serverMode`
- **Arquivos:**
  - `scripts/control-dmz.ts`: `verificationServerEnvironment`, `launchVerificationServer`, o handle com `auth { cookie, token, env }` e `api()`;
  - `server/testing/index-fixture.ts` (`useIndexServer`);
  - `server/testing/restartable-server.ts`;
  - novo `server/testing/fixture-fetch.ts`: `api(method, path, body, { as })` em `node:http`, com `host`, `origin` e `x-forwarded-proto` reescritos e o cookie da pessoa.
- **Com `serverMode`:**
  - `DMZ_MODE=server`, `DMZ_PUBLIC_URL=https://dmz.example.test`, `DMZ_SIGNIN_SMTP_URL=smtp://127.0.0.1:9`, sem `DMZ_DEV_TRUST_LOCAL_BROWSER`;
  - o ambiente do pai não decide o modo;
  - o ambiente fica aberto para a chave do gancho de caixa da 05, sem ligá-la.
- **Teste vermelho:** `scripts/control-dmz.test.ts` com dois casos:
  - com `serverMode`, sem credencial, `GET /api/config` dá 401 ou 403, e `POST /api/bots` dá 403;
  - com `api()` do dono, 200.
- **Commit:** `test(servidor): fixture no modo servidor nos pontos de entrada (2026-12-14-26)`.

### Tarefa 2.3: verbos e MCP
- **Arquivos:** `scripts/control-dmz.ts` (`runControlDmz`) e `scripts/mcp-server.ts`.
- **Limite:** `scripts/mcp-server.ts` está no teto da catraca de tamanho (1295 linhas); a 2.3 não o faz crescer.
- **Mudança:**
  - os verbos do dia a dia recebem `DMZBOT_TOKEN` do handle;
  - os administrativos (`ui flag`, bot com `instance`, configurações) chamam `api()` com a sessão;
  - o cliente headless de produção não muda.
- **Teste vermelho:** em `control-dmz.test.ts`, no modo servidor:
  - `new-bot`, `send`, `wait` e `messages` passam com o token;
  - `ui flag` passa pela sessão.
- **Commit:** `test(servidor): verbos da fixture com token e sessão (2026-12-14-26)`.

### Tarefa 2.4: catraca da fixture
- **Arquivo:** novo `scripts/testing/fixture-mode-ratchet.test.ts`. A lista inicial não conta `server/cloud-home.test.ts`, que sai na 13-06 (falso positivo do mapa de conflitos).
- **Mudança:** lista congelada, gerada por script e não à mão, dos arquivos de teste que sobem servidor sem `serverMode`. O teste falha se um arquivo novo entrar na lista ou se um que migrou continuar nela.
- **Antes de fixar a lista:** conferir os cerca de 19 arquivos de `scripts/` e `src/` que o M1 §3.1 dá como prováveis falsos positivos.
- **Commit:** `test(servidor): catraca dos testes ainda no modo local (2026-12-14-26)`.

### Tarefa 2.5: desenvolvimento
- **Arquivos:**
  - `server/dev-server.ts`: `--server-mode`, que não põe `DMZ_DEV_TRUST_LOCAL_BROWSER`;
  - novo `scripts/dev-seed.ts`;
  - `package.json`: `dev:seed`;
  - `vite.config.ts`: com o arquivo de sessão da pasta de dev, o proxy de `/api` (com `ws`) e o do descritor reescrevem `host`, `origin`, `x-forwarded-proto` e `cookie`; sem o arquivo, o proxy é o de hoje.
  - `control-dmz ui` com `serverMode` sobe o Vite com o proxy.
  - O rascunho de EXP (`vite.server-mode.config.ts`) é o molde.
- **Teste vermelho:** um teste da função que monta os cabeçalhos do proxy: reescreve os quatro e não vaza o cookie para fora de `/api`.
- **Verificação real:**
  - `pnpm dev:server --server-mode`, `pnpm dev:seed` e `pnpm dev` mostram a interface logada como dono e como pessoa, no navegador do canvas ou por `control-dmz ui`;
  - uma mudança de configuração e uma mensagem com resposta pelo SSE;
  - `pnpm dev:desktop` com `ELECTRON_START_URL` apontando para o Vite.
- **Commit:** `feat(servidor): desenvolvimento no modo servidor com sessão semeada (2026-12-14-26)`.

### Tarefa 2.6: documentação da verificação
- **Arquivos:** `docs/verification/README.md` (fixture no modo servidor, pessoas sintéticas, `auth`) e `.claude/skills/verify-dmz/SKILL.md`.
- **Conferência:** `verification-docs.test.ts`.
- **Commit:** `docs(servidor): verificação no modo servidor (2026-12-14-26)`.

### Tarefa 2.7: três pilotos
- **Arquivos:** `server/bot-setup.e2e.test.ts`, `server/delete-bot-memory.e2e.test.ts` (os de EXP) e um e2e por `launchRestartableServer` que a 13-06 não toque, escolhido e registrado no ledger (fora dos `index*.test.ts`, que são o lote L1, não há teste por `useIndexServer`).
- **Mudança:** passam ao modo servidor; a catraca cai em três.
- **Commit:** `test(servidor): três pilotos no modo servidor (2026-12-14-26)`.

**Gate do passo 2:** lint, typecheck, os testes tocados; PR com `full-ci`; no CI, o job da caixa real do `docker.yml` ganha `-e DMZ_MODE=server -e DMZ_PUBLIC_URL=https://dmz.example.test` nos quatro `docker run` (EXP item 6).

## Passo 3 — migração dos testes (PRs 3a a 3d)

Lotes de M1 §3.3. Cada lote é um commit `test(<contexto>): lote Ln no modo servidor (2026-12-14-26)`; a catraca desce no mesmo commit.

| PR | Lotes | Observação |
| --- | --- | --- |
| 3a | L1 (os 16 `server/index*.test.ts`, por `useIndexServer`) | primeiro e sozinho: troca a fixture compartilhada |
| 3b | L2, L3 e L4 | dois executores, cada um no seu lote, em branches auxiliares só locais |
| 3c | L5, L6, L7 e L8 | idem |
| 3d | L9, L10 e a virada | a virada: o padrão dos pontos de entrada passa a `serverMode: true`, e os que ficam no modo local passam a `serverMode: false` explícito |

Por arquivo:
1. `serverMode: true`, com `api()` no lugar do `fetch` cru.
2. Os que pareiam (26) e os que usam `DMZ_DESKTOP_PARENT` (10) são reescritos com a pessoa da fixture.
3. A asserção que só valia para o dono implícito sai, ou passa a uma pessoa com o perfil certo.
4. Os testes que só existem para o que sai (M1 §3.2) não migram.

Antes de cada PR, o ledger lista os arquivos do lote e as invariantes de segurança tocadas.

**Equivalentes que faltam (Q318):** pareamento → sessão, `DMZ_LOOPBACK_TRUST=service` e o token de mutação do desktop. Cada um vira um teste do modo servidor no lote em que o teste local é tocado, ou no 3d.

## Passo 4a — turno, módulos que mudam de pasta e folhas (PR 4a)

Conferido com o código em 2026-12-17 (`main` `d575a969` junto da branch do 3c). As listas de imports saíram dos imports relativos dessa árvore; o executor refaz a conta na hora. `server/index.ts`, `server/identity/route-permissions.ts`, `scripts/bundle-server.mjs` e as catracas mudam em quase todas as tarefas e não se repetem nas listas.

**Critério do 4a:** nada do que o modo servidor faz hoje se perde. Um arquivo que o M1 lista como folha e que o modo servidor usa fica, ou é reduzido.

### Lotes, ordem e cruzamentos

| Lote | Tarefas | Tamanho (produto / teste, arquivos inteiros) | Espera |
| --- | --- | --- | --- |
| L0 | 4a.1 e 4a.2 (em paralelo; em comum só `cli.ts`, se o compilador pedir) | ~3 mil / ~3 mil | 4a.1 depois da 2026-12-17-32 (`request-auth.ts`) |
| A | 4a.3 meetbot e extensão | ~2,3 mil / ~1,1 mil | L0 |
| B | 4a.5, depois o backup da 4a.3 | ~10 mil / ~14 mil | L0 |
| C | 4a.4 e 4a.7 | ~7 mil / ~11 mil | L0; a 4a.7 depois da 2026-12-17-21 (drivers, `surface-pins.e2e`) |
| D | 4a.6 | ~14 mil / ~16 mil | C (`routes/bot-patch.ts`, `host/secret-cards.ts`); a 2026-12-17-32 mexe em `app-settings/host.ts` |
| E | 4a.3 frota, 4a.8 e 4a.9, nesta ordem (`cli.ts`) | ~4 mil / ~4,4 mil | todos; a 4a.8 depois da 2026-12-17-21 (`user-errors.ts`, testes novos dela) |

A, B e C correm em paralelo. Ficam em comum, na junção: `routes/computers.ts` e `memory-dream.test.ts` (B e C); `request-auth.test.ts` (B e D), que sai do caminho porque o `desktopMainMover` fica até o 4b. A 2026-12-17-29 só cruza nos arquivos de todos e em `user-errors.ts`.

### Tarefa 4a.1: auth do turno
- **Arquivos:**
  - `server/request-auth.ts`: o tipo `RequestAuth` ganha `{ kind: "turn" }` e o ramo da rota de regra `turn` passa a devolvê-lo;
  - os sete pontos do M1 §4.1, `viewerFor` e os consumidores que o compilador apontar;
  - pontos além dos sete, a conferir um a um, porque um `else` pode tratar o turno como outro tipo sem erro de compilação: `live-access.ts:26,49`; `routes/secret-cards.ts:27` (o turno cairia no ramo seguinte); `routes/update-check.ts:59`; `move-back.ts:66` (o `desktopMainMover` fica até o 4b); `index.ts` (as funções que leem `auth.trust`, perto das linhas 812 a 1080).
- **Teste vermelho:** em `server/request-auth-identity.test.ts` e nos testes de cada ponto, o auth do turno:
  - não é dono;
  - não passa em `may` nem em `ownerOrAdmin`;
  - não vê tudo em `viewerFor`;
  - recebe `nobody` em `place-inbox`.
- Para `github/git-credential.ts`, o executor lê o uso e diz no ledger se o turno recebe a credencial do bot por `mayTurn` ou é recusado. Se for decisão de produto, para e pergunta.
- **Commit:** `feat(identidade): auth próprio do turno (2026-12-14-26)`.

### Tarefa 4a.2: módulos que mudam de pasta e catraca de imports
- **Arquivos:**
  - os quatro módulos de M2 §0 A1 vão para `server/` ou `shared/`, com os testes;
  - os auxiliares de A2 (`server-address.mjs`) e `QUIET_MS` (M2 §2.1, RD3);
  - novo `scripts/testing/electron-import-ratchet.test.ts`, com a lista fechada dos imports `../electron/` vindos de `server/`, `shared/`, `src/` e `scripts/`. A lista inclui `launch-probes.mjs` (usado por `server/perf/launch-probe.ts`, que fica) e `browser-pane-wire.mjs` (usado por `server/browser/pane/` e `server/browser/cookies/requests.ts`; é o painel nativo, perda aceita em C-17, e sai com o 6).
- **Teste vermelho:** a catraca nova com a lista-alvo falha antes da mudança.
- **Commit:** `refactor(plataforma): módulos usados pelo servidor saem de electron/ (2026-12-14-26)`.

### Tarefas 4a.3 a 4a.9: folhas
Uma tarefa e um commit por folha, `refactor(<contexto>): retirar <folha> (2026-12-14-26)`, cada um com as rotas, as linhas `off`, os testes, os usos no `index.ts` e as catracas que baixam. A ordem de execução é a dos lotes acima.

Para todas as folhas:
- a interface (`src/`) que chama as rotas retiradas fica até o 6 ou o 7;
- testes de `src/` que quebrarem por import saem com o que cobrem;
- **prova de que nada se perde:** cada lote roda, antes e depois, os testes nomeados nele. Onde nenhum teste cobre a ligação, o executor escreve primeiro um teste do modo servidor, verde antes da retirada. Um e2e novo com `startIdentityServer` entra em `RENDERER_TESTS_ELSEWHERE` de `scripts/ci-scope.mjs`.

### Tarefa 4a.3: meetbot, frota, backup do workspace e extensão do Chrome (M1 §4.2; Q305)
- **Meetbot** (lote A). Sai `server/meetings/` e `host/meetings-host.ts`; a linha de `meetings/meetbot.ts` em `bundle-server.mjs`. O grupo de ferramentas `meetings` de `ToolGroupsCard.tsx` sai no 7. Quebram:
  - produto: `host/meetings-host.ts` (usa meetings/cards, meetings/engine, meetings/manager, meetings/prompt, meetings/routes, meetings/speech).
  - testes e verificação: `turn-prompt-budget.test.ts` (usa meetings/prompt).
- **Extensão do Chrome** (lote A). Saem `routes/extension-login.ts` e `routes/pair-extension.ts`. Ficam `shared/extension-login.ts` (`routes/member-code.ts` e a interface) e `server/browser/extensions.ts` (extensões do navegador dos bots). Quebram:
  - nenhum além do `index.ts`.
- **Backup do workspace** (lote B, depois da 4a.5). Saem os `workspace-backup*`, o worker em `bundle-server.mjs` e o trecho de `scripts/smoke-packaged-server.mjs:268-317` que chama a exportação. **Fica** `workspace-backup-paths.ts`, ou as peças `INSTRUCTION_FILE` e `restorePaths`, porque `moved-paths-repair.ts` fica. `excludedWorkspaceAuthPath` (em `workspace-backup-policy.ts`) é usado por testes que ficam, um deles da 2026-12-17-21: muda de lugar antes. Quebram:
  - produto: `scripts/bench-workspace-maintenance.ts` (usa workspace-backup).
  - testes e verificação: `boat-sign-in.test.ts` (usa workspace-backup-policy); `chatgpt-plan-api.test.ts` (usa workspace-backup-policy); `drivers/claude.test.ts` (usa workspace-backup-policy); `host/team-connections-host.test.ts` (usa workspace-backup-policy); `managed-desktop.test.ts` (usa workspace-backup-policy); `registry-c1-backups.test.ts` (usa workspace-backup); `registry-c1-history.test.ts` (usa workspace-backup-policy, workspace-backup); `registry-c2-recovery.test.ts` (usa workspace-backup-policy); `secret-folder.test.ts` (usa workspace-backup-policy, workspace-backup); `webhook-ingress.test.ts` (usa workspace-backup-maintenance).
  - de outra folha (ajustar se ela ainda não saiu): `cloud-send-files.ts`.
- **Frota** (lote E). Saem `fleet*` e o campo de frota de `routes/status.ts`; a linha `off` de `/api/fleet/*` sai quando `WorkspacesSection` sair (7). Quebram:
  - produto: `browser/egress/registry.ts` (usa fleet); `cli.ts` (usa fleet-agent, fleet-cli, fleet); `routes/status.ts` (usa fleet-client).

### Tarefa 4a.4: empréstimo, MCP emprestado e VM local (lote C; Q305)
- **Empréstimo.** Saem os `lent-*`, `lending-*`, `shared-computer*`, `routes/shared-computers.ts`, `host/shared-vm-control.ts`, `own-server-lending-refusal.ts`, `routine-lending.ts` e `browser/lent-chrome.ts`. **`cloud-lending.ts` é reduzido, não apagado:** `host/acting-person.ts` usa `answeredByPerson`, `host/team-routines.ts` usa `createCloudRoutineAuthors`, `memory-dream.test.ts` usa `ownerOnlyConversation`. Quebram:
  - produto: `computer-asks.ts` (usa lent-computers); `host/browser.ts` (usa browser/lent-chrome); `host/mcp-chat.ts` (usa lent-mcp); `routes/config.ts` (usa shared-computer-control, shared-computers); `routes/routines.ts` (usa routine-lending); `surface.ts` (usa lent-computers).
  - testes e verificação: `computer-asks.test.ts` (usa lent-computers); `host/browser.test.ts` (usa browser/lent-chrome); `person-key.test.ts` (usa shared-computers); `testing/lent-online-clock-hooks.mjs` (usa shared-computers).
  - de outra folha (ajustar se ela ainda não saiu): `device-links.test.ts`, `routes/phones.ts`.
- **VM local.** Saem os `local-vm-*`, `container-mcp.ts` e o que em `container-*` só a VM usa. **Ficam**, reduzidos: `container-computer.ts` (o VPS usa a imagem e o CUA; `pages/bundle.ts`, `published-pages`, `app-hosting`, `native-skills` e `bot-file-save` usam `VM_WORKSPACE_GUEST`; `skill-burger/vm-fallback.test.ts` usa `containerExec`), `container-init.ts` (`server-launcher.ts`, a entrada da imagem), `container-limits.ts` e `container-isolation.ts` (VPS). Saem as linhas de `proxy-paths.ts` e de `bundle-server.mjs` para `container-mcp.ts`. Quebram:
  - produto: `config.ts` (usa local-vm-settings); `desktop-updates.ts` (usa local-vm-inventory, local-vm-profiles); `routes/bot-patch.ts` (usa local-vm-settings); `routes/computers.ts` (usa local-vm-lease, local-vm-profiles).

### Tarefa 4a.5: bot-link, movimentação, lugares e setup-import (lote B; Q305, Q334, ADR 0016 §3)
Antes, a lista da 13-06; o que ela levou não entra.
- **Bot-link.** Sai `server/bot-link/` e `routes/bot-link.ts`. Quebram:
  - produto: `host/bot-link-host.ts` (usa bot-link/dial, bot-link/link-grants, bot-link/link, bot-link/owner-lineage, bot-link/protocol, routes/bot-link); `host/bot-link-rooms.ts` (usa bot-link/owner-lineage, bot-link/protocol); `host/linked-roster.ts` (usa bot-link/protocol); `host/message-person-bots.ts` (usa bot-link/protocol); `host/room-access.ts` (usa bot-link/protocol); `routes/bots-create.ts` (usa bot-link/protocol); `too-long.ts` (usa bot-link/protocol).
  - testes e verificação: `electron/own-places.node-test.mjs` (usa bot-link/protocol); `bot-move-places.e2e.test.ts` (usa bot-link/protocol); `host/linked-roster.test.ts` (usa bot-link/link, bot-link/protocol).
  - de outra folha (ajustar se ela ainda não saiu): `bot-moves-places.test.ts`, `bot-moves.ts`, `routes/pair-extension.test.ts`, `routes/pair-extension.ts`.
- **Movimentação e lugares.** Saem os `cloud-send*`, `cloud-connections*`, `cloud-chat-merge`, `cloud-owner-lines`, `cloud-move-http`, `own-home`, `bot-moves`, `move-*`, `places*` e as rotas deles. **Fica até o 4b** `move-back.ts` (o `desktopMainMover` é o portão de `routes/config-reload.ts`). `launcherOf`, de `cloud-connections.ts`, muda de lugar (`mcp-start-time.ts`). Quebram:
  - produto: `bot-move-size.ts` (usa cloud-send-files); `host/bot-link-host.ts` (usa places-elsewhere); `host/message-person-bots.ts` (usa places-elsewhere); `host/stand-in-guard.ts` (usa bot-moves); `login-handoff.ts` (usa cloud-send-verify); `mcp-start-time.ts` (usa cloud-connections); `routes/bots-create.ts` (usa bot-moves); `routes/computers.ts` (usa routes/cloud-computer-recovery); `routes/table.ts` (usa places/place-proxy).
  - testes e verificação: `bot-move-size.test.ts` (usa cloud-send-files); `default-bot.test.ts` (usa cloud-send-kinds); `host/proactive-dmzbot.test.ts` (usa cloud-send-kinds, cloud-send); `identity/http-guard.test.ts` (usa places/place-proxy); `login-handoff.test.ts` (usa cloud-send-verify); `memory-dream.test.ts` (usa cloud-owner-lines); `memory-upkeep-lifecycle.test.ts` (usa move-freeze); `routine-list.test.ts` (usa cloud-send-kinds); `secret-folder.test.ts` (usa cloud-send-files); `share-computer.test.ts` (usa own-home); `team-move-scope.test.ts` (usa cloud-send-kinds, cloud-send).
- **Setup-import.** Saem `routes/setup-import.ts` (ler a própria máquina; já `off`) e, em `setup-import.ts`, só o que a detecção da máquina usa. **Ficam** `server/setup-import.ts`, `setup-import-upload.ts`, `routes/setup-import-upload.ts` e `shared/setup-import.ts`: a importação por envio (2026-12-17-17) usa `findTools` e `uploadedSkills`, e `drivers/claude-model-access.ts` usa `topLevelJsonMember`. Quebram:
  - nenhum além do `index.ts`.

### Tarefa 4a.6: celular (lote D; M1 §4.3; Q303)
Saem `companion/`, `server/phones/`, `server/phone-*`, `host/phones.ts`, `routes/phone*`, `drivers/phone-proxy.ts`; `packages/phone-protocol` fica. Junto, porque senão o build e o CI quebram: os scripts `companion` e `build:companion` e o passo em `package:prepare` (`package.json`), `tsconfig.companion.build.json`, `electron-builder.yml:84-85`, o smoke `smoke-phone-relay-auth` do `ci.yml` (Q335), a linha do `phone-proxy` em `bundle-server.mjs` e a fixture `server/testing/index-fixture.ts`. `request-auth.ts` importa de `companion/src/routes.ts`. Quebram:
  - produto: `scripts/phone-screen-probe.ts` (usa drivers/phone-proxy, phone-screen/scrcpy-server-file, phone-screen/scrcpy-wire, phone-screen/session); `app-settings/host.ts` (usa host/phones); `drivers/own-mcp-session-budget.ts` (usa phones/tools); `harness-mcp-request.ts` (usa phones/instructions); `host/secret-cards.ts` (usa phone-secret); `own-window-sends.ts` (usa phones/sends); `request-auth.ts` (usa companion/src/routes); `routes/bot-messages.ts` (usa phone-secret); `routes/bot-patch.ts` (usa phones/access); `routes/channels.ts` (usa phone-secret); `routes/secret-cards.ts` (usa phone-secret); `routes/tasks.ts` (usa phone-secret); `typed-sends.ts` (usa phones/sends).
  - testes e verificação: `scripts/testing/secret-card-descriptions.test.ts` (usa phone-secret); `app-settings/host.test.ts` (usa host/phones); `drivers/own-mcp-session-budget.test.ts` (usa phones/tools); `harness-mcp-proxy.test.ts` (usa phones/instructions, phones/jobs); `index-7.test.ts` (usa phone-secret); `request-auth.test.ts` (usa companion/src/session-route); `testing/index-fixture.ts` (usa phone-secret); `testing/scrcpy-video.ts` (usa phone-screen/scrcpy-wire); `themes/tool.test.ts` (usa host/phones); `src/lib/fixed-server-lines.test.ts` (usa phones/access, phones/summary).
  - de outra folha (ajustar se ela ainda não saiu): `shared/pairing-link.test.ts`.

### Tarefa 4a.7: CUA, voz e computador local (lote C; M1 §4.4; Q307)
- **Sai:** `local-computer.ts`, `local-computer-proxy.ts`, `desktop-computer.ts`, `routes/local-computer*`, as rotas `/api/local-computer/*` e `/api/bots/:id/local-computer/*`, as linhas deles em `proxy-paths.ts` e `bundle-server.mjs`, e o que em `local-computer-guidance.ts` é só do computador da pessoa (`surface.ts` usa `PLAIN_WORDS`, que fica).
- **Nos drivers e no `index.ts`, sai só o ramo do computador da pessoa** (`scope === "local-computer"`, `mountHostComputer`, `gatedLocalComputer`). **`integrations.localComputer` fica:** é a vaga de todos os computadores (VPS, computador do time, Boat do bot), injetada como `computer` (`claude.ts`, `codex.ts`, `chat-mcp-tools.ts`). O nome pode mudar em outra mudança, não nesta.
- **Ficam:** `live-codex.ts`, `live-access.ts` e `live-session-wiring.ts` (a chamada pelo Codex só fica parada até a 2026-12-14-27, `decisions.md#planos-de-paridade`, e o plano dela reaproveita esses arquivos); `desktop-viewer-targets.ts` e `routes/desktop-viewer.ts` (servem o visor do VPS; só os alvos da VM local saem, com a 4a.4); `saved-steps/` inteiro (`mcp-bridge.ts`, usado pelo `vps-container-mcp.ts`, importa `journal-tap`; o Skill Burger importa `resolve`, `rules`, `driver-wire`, `journal` e `computer-client`).
- **`claude-sign-in-viewer.ts` sai, mas não sozinho:** `routes/instances.ts` o usa. O campo `claudeSignIn` passa a `"in-app"`, as rotas `auth/terminal` saem, e o caso do teste vai para `routes/instances.test.ts`.
- **O que deixa de gravar** (consequência da Q305 e da Q307, sem perda nova): passos de computador por elemento na VM local e no computador da pessoa. O Boat do bot continua gravando e repetindo (`burgerDesk.cloud`); VPS e computador do time nunca gravaram. Os "passos salvos" já não gravam no modo servidor. Um passo de computador já gravado que não acha o seu computador passa ao bot (`computer-step.ts`), sem falhar a execução.
- Quebram:
  - produto: `drivers/chat-mcp-tools.ts` (usa local-computer); `routes/instances.ts` (usa claude-sign-in-viewer); `surface.ts` (usa local-computer-guidance).
  - testes e verificação: `host-files.e2e.test.ts` (usa local-computer); `host-files.test.ts` (usa local-computer); `mcp-list-front.proxies.test.ts` (usa local-computer); `skill-burger/desk-caller.test.ts` (usa local-computer); `start-failure-text.test.ts` (usa desktop-computer); `surface-pins.e2e.test.ts` (usa local-computer).

### Tarefa 4a.8: pareamento, sessões locais e lista de e-mails (lote E; M1 §4.5; Q303, Q308, Q340)
- O `SessionRecord` vai para `server/identity/` antes.
- `server/identity/sessions.ts` e o teste dele ficam.
- `importExistingPeople` (`server/identity/service.ts`), que importa a lista de e-mails para o `identity.db`, sai junto com ela, com `identity/import.ts`.
- Saem também `server/routes/share-computer.ts` e `server/lan-share.ts`, que abrem pareamento pela rede de casa (tabela do 4b.4, §2.3), `routes/email-sign-in.ts`, `routes/member-code.ts` (rota já `off`) e `pair-cli.ts`.
- **Fica** o multiplexador de `device-links.ts` (`createLinkMux` e tipos), usado por `network-connectors.ts`, `network-route.ts` e `bot-box/egress-gate.ts`: muda de lugar antes.
- Referências que não são import: `bundle-server.mjs` (`pair-cli.ts`), `docker.yml:120` e `npm-package.yml`.
- Só entra depois do merge da 2026-12-12-09, que tira a lista do instalador (Q340). Se a 12-09 atrasar, o 4a sai sem o 4a.8, e o item passa ao 4b, antes do 4b.1. (Em 2026-12-17 a 12-09 não está na `main`.)
- Quebram:
  - produto: `bot-box/egress-gate.ts` (usa device-links); `cli.ts` (usa account-signin, cli-pairing, shared/pairing-link); `host/browser.ts` (usa device-links); `host/cloud-team-host.ts` (usa sessions); `host/mcp-config.ts` (usa sessions); `host/person-names.ts` (usa sessions); `host/team-presence-host.ts` (usa sessions); `identity/service.ts` (usa identity/import, sessions); `identity/sessions.ts` (usa sessions); `network-connectors.ts` (usa device-links); `network-route.ts` (usa device-links); `person-key.ts` (usa sessions); `request-auth.ts` (usa sessions); `routes/bot-patch.ts` (usa sessions); `routes/computers.ts` (usa sessions); `routes/config.ts` (usa sessions); `routes/instances.ts` (usa sessions); `routes/jobs.ts` (usa sessions); `routes/me.ts` (usa sessions); `routes/member-code.ts` (usa sessions); `routes/own-sign-in.ts` (usa sessions); `routes/seats.ts` (usa account-signin, sessions); `routes/team-phone.ts` (usa sessions); `user-errors.ts` (usa shared/pairing-code); `src/components/PhoneSetupFlow.tsx` (usa shared/pairing-link); `src/lib/companion-pairing.ts` (usa shared/pairing-link); `src/lib/companion-types.ts` (usa shared/pairing-link); `src/pair/PairPage.tsx` (usa shared/pairing-code); `src/phone-relay-preview.tsx` (usa shared/pairing-link).
  - testes e verificação: `scripts/testing/analytics-docs.test.ts` (usa account-signin); `admin-activity.e2e.test.ts` (usa sessions); `bot-visibility.e2e.test.ts` (usa sessions); `browser/egress/hostile-pages.e2e.test.ts` (usa device-links); `card-answerers.e2e.test.ts` (usa sessions); `cli-lifecycle.test.ts` (usa cli-pairing); `cli-printed-commands.test.ts` (usa cli-pairing); `cli.test.ts` (usa cli-pairing); `headless/token.test.ts` (usa pairing-request, sessions); `host/github-sign-in-cards.test.ts` (usa sessions); `host/member-uploads.test.ts` (usa sessions); `host/team-presence-host.test.ts` (usa sessions); `identity/server-mode.test.ts` (usa cli-pairing); `live-access.test.ts` (usa sessions); `mcp-sign-in-card.test.ts` (usa sessions); `message-media-links.test.ts` (usa sessions); `person-key.test.ts` (usa sessions); `remote-sessions.test.ts` (usa sessions); `request-auth-identity.test.ts` (usa sessions); `request-auth.test.ts` (usa sessions); `routes/bot-computers.test.ts` (usa sessions); `routes/bot-skills.test.ts` (usa sessions); `routes/github-sign-in.test.ts` (usa sessions); `routes/instances.test.ts` (usa sessions); `routes/me.test.ts` (usa sessions); `routes/notifications-admin.test.ts` (usa sessions); `routes/secret-cards.test.ts` (usa sessions); `routes/team-owners.test.ts` (usa sessions); `routes/team-phone.test.ts` (usa sessions); `share-computer.test.ts` (usa lan-share, routes/share-computer, sessions); `sign-in-mail.test.ts` (usa account-signin); `src/lib/companion-pairing.test.ts` (usa shared/pairing-link).
  - de outra folha (ajustar se ela ainda não saiu): `bot-link/link-dial.test.ts`, `bot-link/link.test.ts`, `bot-link/multi-link.test.ts`, `browser/lent-chrome.test.ts`, `browser/lent-chrome.ts`, `claude-sign-in-viewer.test.ts`, `host/phones-revocation.test.ts`, `host/phones.test.ts`, `host/phones.ts`, `own-home.test.ts`, `own-home.ts`, `routes/desktop-viewer.test.ts`, `routes/extension-login.test.ts`, `routes/extension-login.ts`, `routes/pair-extension.test.ts`, `routes/pair-extension.ts`, `routes/phone-screen.test.ts`, `routes/shared-computers.ts`, `shared-computers.ts`, `workspace-backup-http.test.ts`, `workspace-backup.test.ts`.

### Tarefa 4a.9: Tailscale (lote E; M1 §4.6; Q301)
Saem `tailscale.ts`, `tailnet-listener.ts` e `cli-reach.ts`. Se a 4a.8 passar ao 4b, a 4a.9 muda o `lan-share.ts`. Quebram:
  - produto: `cli.ts` (usa cli-reach, tailscale).
  - testes e verificação: `cli-lifecycle.test.ts` (usa tailscale); `cli-printed-commands.test.ts` (usa cli-reach).
  - de outra folha (ajustar se ela ainda não saiu): `companion/test/tailscale-cli.test.ts`, `cli-pair.test.ts`, `lan-share.ts`.

### Prova de que nada se perde, por lote

Os caminhos são de `server/`. Cada lote roda os seus antes e depois; "novo" é escrito antes da retirada.

| Lote | O que continua | Teste |
| --- | --- | --- |
| L0 | o turno não vira dono; o servidor segue usando os módulos movidos | `request-auth-identity.test.ts`, `host/internal-turn-gate.test.ts`, `identity/route-gate.test.ts`; `scripts/testing/electron-import-ratchet.test.ts` |
| A | navegador dos bots e suas extensões; o prompt do turno | `turn-prompt-budget.test.ts` e `browser/extensions.test.ts` |
| B | importação da 17-17 | `setup-import-upload.test.ts`, `identity/setup-import.e2e.test.ts` |
| B | configurações recarregadas; instruções dos bots com caminhos movidos | `routes/config-reload.test.ts`, `moved-paths-repair.test.ts` |
| C | computador VPS no turno (ferramenta `computer`) | `vps-computer.test.ts`, `vps-computer-rpc.test.ts`, `vps-container-mcp.test.ts`, `vps-routing.test.ts`, `drivers/chat-mcp-tools.test.ts`; **novo** `identity/computer-mount.e2e.test.ts`: o turno de um bot com VPS e o de um bot com computador de nuvem recebem `computer` no motor falso |
| C | visor do VPS | `routes/desktop-viewer.test.ts` (casos `vps/`) |
| C | voz ao vivo | `live-call.e2e.test.ts`, `live-call-people.test.ts`, `live-session-wiring.test.ts`, `live-codex.test.ts`, `routes/live.test.ts` |
| C | login de provedor | `routes/instances.test.ts` (com o caso `claudeSignIn: "in-app"`) |
| C | fluxos salvos (Skill Burger), inclusive gravação na nuvem | `skill-burger/desk.test.ts`, `desk-record.test.ts`, `computer-step.test.ts`, `desk-caller.test.ts`, `routes.test.ts`, `saved-steps/journal*.test.ts`, `mcp-bridge.test.ts` |
| D | cartões de segredo, envio de mensagem, tarefas e canais sem o ramo do celular | `routes/secret-cards.test.ts`, `host/secret-cards.test.ts` e os testes de `routes/` dos arquivos mudados |
| E | login e sessões do modo servidor; conectores de rede e saída da caixa | `identity/sessions.test.ts`, `identity/routes.e2e.test.ts`, `identity/sign-in.test.ts` e `network-connectors.test.ts`, `network-connectors.e2e.test.ts`, `bot-box/egress-gate.test.ts` |

**Gate do 4a:** lint, typecheck, `i18n:check`, os testes tocados, os da tabela acima e as catracas de rota; PR com `full-ci`.

## Passo 4b — núcleo (PR 4b)

> **Revisto em 2026-12-18** (conferido com a `main` `f5fb18a770`, com as branches locais dos lotes B e C do 4a e com [#sem-desktop-e-celular](../../../changes/decisions.md#sem-desktop-e-celular)).
> - Não há desktop: nada do 4b "volta no 6b". O que só existia para o desktop sai de vez neste passo. O que ainda é de `electron/` (a pasta, os testes, o empacotamento, os smokes que não sobem o servidor) fica para o passo 6, e o 4b **não toca `electron/`**.
> - O 4b ganha o **4b.0**, que esvazia os testes locais antes de qualquer código: com a recusa incondicional do 4b.1 todo teste que lança servidor sem `serverMode: true` quebra (hoje, 122 arquivos em `STILL_LOCAL` e 44 em `MIXED_LOCAL`).
> - O "29 arquivos" do `DESKTOP_MANAGED` hoje são **32 de produção e 28 de teste**, e o 4b.2 inclui a porta do pai do desktop, o painel nativo do navegador e os tokens de mutação do desktop, que o plano anterior não listava.
> - `readServerMode` tem 13 leitores de produção, não 7. `SEPARATES` já não existe.
> - Os smokes de `electron/` que o M1 dava como quebrados pelo 4b são só dois (um já saiu no lote B; o outro é o `smoke-approval-modes.cjs`). Os seis testes de `electron/*.node-test.mjs` do M1 §4.8 não sobem servidor e seguem verdes.
> - Dois pré-requisitos de entrada: a 2026-12-12-09 na `main` (o compose de hoje **não** escreve `DMZ_MODE=server`) e os lotes B a E do 4a. O que faltar de 4a vira tarefa do 4b antes do 4b.1 (tabela "O que o 4b herda").

Arquivos: M1 §4.7, refeito com a `main` de 18/12. Um commit por item, compilando, nesta ordem. O 4b.0 vai num PR próprio, só de testes (não muda produto), antes do PR do 4b.

### O que o 4b herda se um lote do 4a atrasar (contagens na `main`)

| O quê | Hoje na `main` | Sai com | Se atrasar, o 4b herda |
| --- | --- | --- | --- |
| `scopes.includes("admin")` em `server/` (produção) | 28 em 19 arquivos (41 com testes); catraca soma 40 com `ownerOrAdmin(` em 26 arquivos | 4a.4/4a.5/4a.6/4a.7/4a.8, passo 5 | o arquivo inteiro: `sessions.ts`, `person-key.ts`, `cli-pairing.ts`, `host/phones.ts`, `host/person-names.ts`, `own-home.ts` (o lote B o manteve, 2 linhas), `routes/{email-sign-in,shared-computers,local-apps}.ts`, `live-access.ts`, `headless/*` |
| `ownerOrAdmin`/`mayOrAdminScope` (usos) | 18 linhas em 14 arquivos de `server/` (a tabela da 05 contava 16 usos; entrou `canManageCommandAllowlist`, `index.ts:925`) | folhas: celular (4a.6), empréstimo (4a.4), `share-computer`/`cli-login` (4a.8) | os 8 vivos da tabela mais o que o lote não levar |
| `DESKTOP_MANAGED`/`desktopManaged`/`DMZ_DESKTOP_PARENT` | 32 arquivos de produção, 212 linhas com testes (197 na branch do lote B) | lotes B a E em parte; o resto é do 4b.2 | `phone-secret.ts` (4a.6), `routes/custom-domain.ts` (passo 5), `boat-sign-in-host.ts`, `update-check.ts` |
| `"loopback"` em produção | 118 linhas em 64 arquivos; `kind: "loopback"` em 279 linhas de 171 arquivos de teste | folhas | o compilador lista; o grosso é auth montado à mão nos testes (4b.3) |
| 4a.8 (pareamento, `sessions.ts`, lista de e-mails) | não começou: lote E sem commit; depende da 12-09 | — | **antes do 4b.1**, como o plano do 4a.8 já diz |
| lotes B, C, D, E | B: 5 commits, 236 arquivos, −30 mil linhas, sem ledger; C: 1 commit de teste; D e E: sem commit | — | ver acima |

### Tarefa 4b.0: testes locais (PR próprio, antes do código)

- **Por quê:** a recusa do 4b.1 é incondicional; um teste que sobe `server/index.ts` sem `serverMode: true`, sem `DMZ_MODE=server` ou sob `DMZ_DESKTOP_PARENT` não sobe mais. O plano anterior só os tirava no 4b.7, com o código já quebrado.
- **Arquivos:** `scripts/testing/fixture-mode-ratchet.test.ts` (`STILL_LOCAL` 122 entradas, `MIXED_LOCAL` 44; 109 na branch do lote B) e os arquivos das duas listas, que o escritor da catraca regenera (`DMZ_FIXTURE_RATCHET_WRITE=1`). Cada um recebe uma de três sentenças, anotada no ledger antes:
  1. o módulo que ele cobre saiu no 4a: apagar (muitos já saem nos lotes; ex.: `bot-link*`, `place*`, `phones*`, `shared-computers*`, `setup-import`, `own-home`, `cli-login`, `sign-in-code`, `tailnet-listener`, `workspace-backup-workflow`);
  2. cobre o que o servidor mantém: migrar para `serverMode: true` com a pessoa da fixture (ex.: `long-running-chief`, `main-thread`, `memory-layer`, `routine-results`, `published-pages`, `postiz`, `usage-attribution`, e os cerca de 40 `scripts/testing/*-ui.e2e.test.ts`);
  3. o que o ledger marca como pendência Q318 antes do 4b: as 4 invariantes de OAuth de MCP (`index-9`), o equivalente de pareamento→sessão e de `DMZ_LOOPBACK_TRUST=service`→401 (que passa a ser "loopback sem sessão recebe 401"), `card-answerers`, `bot-visibility`, `admin-activity`, `mcp-sign-in-card` (só admin entra no provedor) e a recusa de `onBehalfOf` a membro. Nada disso pode ser apagado sem o equivalente escrito.
- **Teste vermelho:** a catraca passa a exigir as duas listas vazias (esse é o vermelho, e a regeneração só tira entradas).
- **Fora:** nenhuma mudança em produto. Os blocos `serverMode: false` dentro de arquivos que migraram saem aqui também.
- **Commit:** `test(servidor): os testes do modo local saem ou passam ao modo servidor (2026-12-14-26)`, em vários commits por pasta, se preciso.

### Tarefa 4b.1: recusa de partida, `PER_PERSON` e desenvolvimento
- **Arquivos:**
  - `server/identity/server-mode.ts` (`readServerMode` sai; `serverModeRefusal` vira recusa incondicional com nome novo em `server/identity/`; as constantes dos cookies ficam). O texto "or remove it to run in local mode" some;
  - leitores de `readServerMode`, que passam a `true` com o braço local apagado: `server/index.ts:688,717`, `request-auth.ts:131,854`, `cli.ts:699,703`, `identity/cli.ts:40`, e os que o M1 não listava: `profile-learned.ts:54`, `bot-box/box.ts`, `bot-box/server-mode-box.ts`, `email/service.ts:110`, `browser/egress/registry.ts:114`, `browser/config.ts`, `drivers/claude.ts:160,1655`, `drivers/codex-background-text.ts`, `safe-fetch.ts:135`. Os parâmetros `serverMode` de `bot-box/box.ts`, `bot-box/sign-in-masks.ts`, `admin-audit-plan.ts`, `host/agent-network.ts` e `bot-box/brokered-spawn.ts` viram constantes junto (dois commits se o diff passar de uns 800 de teste: 4b.1a, entrada e `PER_PERSON`; 4b.1b, as bibliotecas);
  - `PER_PERSON` (69 linhas só no `index.ts`) vira `true` e os ramos se simplificam; `SEPARATES` já não existe. `SERVER_MODE` (11 linhas) idem; `index.ts:12425` (`off` → 404 `server_mode`) fica;
  - `server/dev-server.ts` sobe sempre no modo servidor (a opção `--server-mode` passa a ser aceita e ignorada; fica a recusa sem `DMZ_DATA_DIR`), e `scripts/control-dmz.ts` e `scripts/testing/control-dmz-ui.ts` perdem o padrão local; `docs/verification/README.md`;
  - textos: `server/cli-usage.ts:61-62` ("(DMZ_MODE=server)"), `identity/cli.ts:41`.
- **Teste vermelho** (`identity/server-mode.test.ts` e o e2e de partida):
  - sem `https:` em `DMZ_PUBLIC_URL` recusa; com `DMZ_DESKTOP_PARENT=1` recusa; com `DMZ_LOOPBACK_TRUST` (qualquer valor) recusa;
  - com `DMZ_MODE=local`, ou qualquer valor que não seja `server`, recusa, com a mensagem que manda tirar a variável;
  - com `DMZ_MODE=server` ou sem `DMZ_MODE` e `https:` o servidor sobe (os escritores de `DMZ_MODE: "server"` em `server/testing/*`, `dev-server.ts` e `docker.yml` seguem valendo);
  - `safe-fetch`, a caixa e o navegador respondem como no modo servidor sem variável nenhuma.
- **Fora:** `deploy/*` e o compose (a linha `DMZ_MODE=server` sai no passo 5.2; o compose da 12-09 ainda a escreve); `src/` (`usePerPerson` fica até o 7).

### Tarefa 4b.2: o desktop deixa o servidor (`DESKTOP_MANAGED` e o que dependia dele)
- **Arquivos de produção** (32, com contagem de `DESKTOP_MANAGED|desktopManaged|DMZ_DESKTOP_PARENT`): `index.ts` (42), `routes/update-check.ts` (10), `host/browser.ts` (9), `routes/bot-patch.ts` (7), `routes/bot-messages.ts` (6), `environment.ts` (5), `routes/tasks.ts`, `phone-secret.ts` (4a.6), `routes/channels.ts`, `routes/bots-create.ts`, `request-auth.ts`, `update-check.ts`, `routes/custom-domain.ts`, `move-back.ts`, `daily-checkin.ts`, `boat-sign-in-host.ts`, `credential-env.ts:82`, `cli-probe-cache.ts`, `process-room.ts`, `perf/launch-probe.ts`, `tts/system-voices.ts`, `headless/bot-shell.ts`, `drivers/codex-account-home.ts`, `drivers/chat-mcp-tools.ts`, `cli.ts`, `testing/desktop-parent.mjs`, `scripts/control-dmz.ts`, `scripts/verify-server-recovery.mjs`, `scripts/testing/own-home-fixture.ts` (o lote B o apaga) e os dois `smoke-*.cjs` de desktop.
- **Também sai agora, porque nada mais pode postar nela** (o plano anterior os deixava para o 6): `server/parent-port.ts` e os leitores de `desktopParent` (`index.ts`, `browser/egress/registry.ts:49`; `places/place-proxy.ts` o lote B apaga); `desktopMutationToken`/`companionMutationToken` (`index.ts`, `routes/threads.ts`, `request-auth.ts`); o painel nativo do navegador do lado do servidor (`server/browser/pane/`, `desktopPaneLink` em `host/browser.ts:54,163`, o pedido de cookies de `browser/cookies/requests.ts`; os módulos `cookies/` usados pelo Chrome do servidor ficam; perda aceita C-17 e C-16); `desktopMainMover` e `moveBack` (`move-back.ts`, `environment.ts:148`, `request-auth.test.ts`, `routes/config-reload.test.ts`); `testing/desktop-parent.mjs` e `testing/your-computer.ts` no que o usa.
- **Ficam:** `server/server-launcher.ts` (a imagem o usa); `selfUpdate` do descritor vira constante `"operator"` até o 7 (`src/lib/session.ts` e `src/pair/` o leem).
- **Teste vermelho:** o descritor e o `serverUpdateChecker` respondem sem parâmetro de desktop; uma catraca de texto (em `identity/server-mode.test.ts`) que falha com `DMZ_DESKTOP_PARENT`, `desktopManaged` ou `parent-port` em `server/`, `shared/` e `scripts/`, fora da lista que recusa a variável; `electron-import-ratchet` baixa as importações que saem (`browser-pane-wire.mjs` de `server/browser/pane/` e `cookies/requests.ts`; `launch-probes.mjs` fica).
- **Fora:** `electron/` inteiro e `scripts/desktop-server-entry.mjs` (vira `dist-server/desktop-entry.mjs` pelo `bundle-server.mjs:160`): passo 6.

### Tarefa 4b.3: loopback confiável
- **Arquivos:** `request-auth.ts` (`resolveLoopbackTrust`, `loopbackTrust`, `LOOPBACK_SCOPES`, ramos de `:959-984`, `desktopMain`, `companionDevice`), `index.ts` (`LOOPBACK`, `localBrowserTrust`, `trustLocalBrowser` em `:11564,12233`, `routes/threads.ts:576`), `cli.ts:558`, `dev-server.ts` e `scripts/control-dmz.ts:287` (`DMZ_DEV_TRUST_LOCAL_BROWSER`), `routes/instances.ts`, `app-settings/registry.ts:382` (auth de loopback montado para `app_settings`), `identity/trust-fields.ts`, `department-access.ts`, `decision-log.ts`, `live-access.ts`, e os demais arquivos de `kind: "loopback"` (118 linhas em 64 arquivos hoje; o compilador lista). `bot-box/env.ts` só perde, se couber, os nomes das variáveis: manter `DMZ_LOOPBACK_TRUST`, `DMZ_DESKTOP_PARENT` e `DMZ_CLI_OWNER_STDIN` na lista de variáveis que o bot não herda é inofensivo (M1 §6.2).
- **Teste vermelho:** um servidor sem sessão recebe 401 em qualquer rota fora da lista pública, de `127.0.0.1` e com `Host`/`Origin` de loopback; nenhum `kind: "loopback"` em `server/`. Os testes de unidade que montam `{ kind: "loopback", scopes: ["admin"] }` (279 linhas em 171 arquivos; 17 em `request-auth.test.ts`, 12 em `place-proxy.test.ts`) passam a um auxiliar em `server/testing/` que devolve uma sessão com `principal` e as permissões pedidas (hoje só `team-inbox-fixture.ts` tem `session()` com escopo `client`). Esse auxiliar nasce no primeiro commit deste item.
- **Sai com ele:** `cli-service-trust.e2e.test.ts`, `request-auth.e2e.test.ts` (locais), o caso `DMZ_LOOPBACK_TRUST` de `bot-box/env.test.ts`.

### Tarefa 4b.4: `service`, escopos, `ownerOrAdmin` e as checagens `admin`
- **Arquivos:** `request-auth.ts` (`SERVICE_ALLOW` `:84`, `serviceAllowed`, `SERVICE_SCOPES` `:75`, `CLIENT_ALLOW` `:349`, `requiredScope` `:597`, o tipo `Scope`, `ownerOrAdmin` `:110`, `mayOrAdminScope` `:52`; `may` só pelo `principal`), `admin-audit-plan.ts`, `routes/{instances,secret-cards,saved-steps,sign-in-cards,remote-teammates}.ts` (os que a compilação apontar), `identity/route-permissions.ts` (as três linhas `off` de `messages/guarded`, `requests/:id` e `requests/:id/interrupt`, e as que sobrarem) e `guarded-requests.ts` com as rotas dele em `index.ts:14064` (chamada do `service` do Slack do Cloud; não estava no M1 §4.7: o executor confere e registra).
- **Tabela uso → permissão** (scratch `tabela-4b4-ownerOrAdmin.md`, refeita na hora no ledger antes do código; a de hoje tem as mesmas decisões):
  - `today.ts` com as três (`providers.manage`, `connectors.manage`, `usage.manage`); `app-settings.ts` (`window-prefs`) `server.manage`; `threads.ts:309` (arquivo fora das pastas) e `canManageCommandAllowlist` `bots.trust`; `brief.ts` e a presença `server.manage`; `github-sign-in.ts` `server.manage`;
  - `phones.ts`, `routines.ts`, `bot-patch.ts`, `cli-login.ts` e `share-computer.ts` só entram se o lote que os leva atrasar;
  - as seis permissões existem em `shared/identity/permissions.ts`; permissão que faltar faz o executor parar e perguntar.
- **Os outros pontos do plano anterior seguem** (Q354, Q359, Q360, Q355): revisão do cartão de MCP em `bot-messages.ts:214` (`connectors.manage`, mais `bots.trust` se MCP por comando) e o de equipe (`bots.manage` mais `bots.trust` nos `botFieldsNeedTrust`); `local-apps.ts:53` `bots.manage` barrado pela conversa de origem; `helper-followup.ts:26` `false`; campo `admin` do `streamView` (`index.ts:4502`, `host/stream-authority.ts`, `host/person-bot-order.ts`, `sse-fanout.ts`) sai sem virar permissão; a chave "age como o dono" (`bot-api-host.ts` `actsAsOwner`, rota de marcar, cerca e leitura) sai e o campo gravado é ignorado.
- **Teste vermelho:** `admin-scope-ratchet` exige zero (um arquivo com `scopes.includes("admin")` ou `ownerOrAdmin(` falha); uma sessão sem a permissão recebe 403 em cada uso convertido, e com ela passa; a chave marcada "como o dono" não ganha o poder.
- **`scopes` no fio** (`/api/auth/session`, `identity-me`, `shared/`, `src/`) continua até o 7.3. `LOOPBACK_SCOPES`, `SERVICE_SCOPES`, `requiredScope` e o tipo `Scope` do servidor saem aqui; a catraca sai no último commit deste item.

### Tarefa 4b.5: atalho do CLI do dono
- **Arquivos:** `cli.ts:228-229,558-561` (cabeçalhos `x-dmzbot-cli`, `x-dmzbot-cli-owner`, `DMZ_CLI_OWNER_STDIN`, `serveOwnerToken`), `index.ts:727-739` (`cliOwnerToken`), `:1081` (`adminActorFor` perde o ramo `kind: "cli"` do loopback), `:11564,11640,12233`, `request-auth.ts:770,781,969`, `routes/threads.ts:57,116,576`, `headless/connect.ts:21` (o cabeçalho; o arquivo sai no passo 5).
- **Ficam até o passo 5:** `AdminActor` `{ kind: "cli" }` e `cli.ts:434` (o CLI que grava a configuração direto, sem rota) e o `actor: "cli"` do `identity/cli.ts`.
- **Teste vermelho:** a rota que aceitava o segredo do CLI responde 401 com e sem o cabeçalho; nenhuma variável `DMZ_CLI_OWNER_STDIN` é lida. Saem `cli-lifecycle.test.ts:260-270`, `identity/server-mode.e2e.test.ts:69,125` (o caso do segredo), `request-auth-identity.test.ts:162`, `request-auth.test.ts:949`. Os seis `routes/threads-*.test.ts` perdem a linha `cliOwnerToken: () => undefined` (mecânico).

### Tarefa 4b.6: descritor público
- **Arquivos:** `server/environment.ts` (`remoteSessions`, `install`/`serverInstall`, `extension`, `jobs`; `moveBack` já saiu no 4b.2), `identity/service.ts:186` (o descritor do proxy perde `remoteSessions`; fica `identity: true`), `index.ts:12148,12159,12187,12220,12306` (chamadas de `environmentDescriptor`), `packages/phone-protocol/src/environment.ts:16` (só se o pacote ainda tiver importador), `src/lib/session.ts:12` (tipo), `headless/commands.ts:41` (o `doctor` lê `jobs` para dizer "too old": a checagem sai) e `scripts/smoke-packaged-server.mjs:503`.
- **Teste vermelho:** `environment.test.ts` e `identity/routes.e2e.test.ts:218` (`{ identity: true }`) sem as quatro chaves; o `doctor` sem `jobs` não acusa servidor velho. O descritor **não** ganha `shellApi` ([decisão](../../../changes/decisions.md#sem-desktop-e-celular)).
- **Fora:** `electron/server-status.mjs:49` (lê `install`) e `extension-grants.mjs:284`, do passo 6; `src/pair/PairPage*` e o tipo do `src/`, do 7.

### Tarefa 4b.7: fixture e catraca
- **Arquivos:** `server/testing/index-fixture.ts` (`serverMode` em `useIndexServer`, `:211,510,1413,1421`), `restartable-server.ts`, `fixture-fetch.ts`, `scripts/control-dmz.ts` (`serverMode`, a lista de `DMZ_DEV_TRUST_LOCAL_BROWSER`), `scripts/testing/control-dmz-ui.ts`, `scripts/control-dmz.test.ts`; `scripts/testing/fixture-mode-ratchet.test.ts` sai, e os restos que a 4b.0 não tenha pegado.
- **Teste vermelho:** `control-dmz.test.ts` sem opção de modo (o servidor da verificação é sempre o do modo servidor); um arquivo de teste que lance servidor pelos lançadores sem a pessoa semeada falha o tipo.

### Tarefa 4b.8: CI (sem "volta no 6b")
- **`scripts/smoke-packaged-server.mjs` e o job `packaged-server`** (529 linhas; o lote B já trocou o backup pelo `createBot`):
  - fica só o que se prova sem sessão: partida com `https:`, as recusas do 4b.1 (sem `https:`, `DMZ_DESKTOP_PARENT`, `DMZ_LOOPBACK_TRUST`, `DMZ_MODE=local`), `health` `{"ok":true}` atrás de proxy, descritor, 401/403 em `/api/bots` sem sessão, versão, starters, proxies resolvidos, o launcher da imagem, o `dmzbot` publicado;
  - saem os dois meios do "loopback owner/service" (`ownerTrustReport` 201 e `serviceTrustReport` 403, `:263-333`), a prova do MCP stdio e do `doctor`/`bots` que dependem de sessão, e o bloco do `desktop-entry.mjs` (`:382-`);
  - o job roda só em Linux: sai a perna Windows do `packaged_server_os` (`ci-scope.mjs:600`) e o passo "Packaged server smoke (macOS)" do `electron-smokes`, porque o modo servidor com a caixa (`bot-box/server-mode-box.ts`, a ligar na 14-28) só sobe em Linux; `ci-scope.mjs`, `ci-scope.test.ts`, `ci-workflow.test.ts` e `ci-linux-lanes.mjs` acompanham.
- **`docker.yml`:** os passos "Boot the container" e "never binds a public interface" (que usa o mesmo contêiner `dmz`) ganham `DMZ_PUBLIC_URL`; o "pareia como um navegador" (`:95-160`, `pair-cli.js`, `/api/auth/pair`) vira só o que se prova sem sessão (descritor, `health`, 403 em `/api/bots`, UI, HTTP→HTTPS, SSE exige sessão, reinícios do Compose; Q319). Os `docker run` da caixa já levam `DMZ_MODE=server -e DMZ_PUBLIC_URL` e não mudam.
- **`ci.yml`:** saem `smoke-approval-modes.cjs` (sobe `server/index.ts` em modo local, `:103`) e o passo; `smoke-phone-relay-auth.cjs` sai com o celular (lote D) e `smoke-login-handoff.cjs` já saiu (lote B). **Ficam, verdes, até o passo 6:** `smoke-app-permissions`, `smoke-app-frames`, `windows-cua`, `package-linux` e `pnpm test:electron` (nenhum dos seis testes do M1 §4.8 sobe servidor: testam módulos de `electron/`).
- **Teste vermelho:** `ci-workflow.test.ts` e `ci-scope.test.ts` com a lista nova de jobs e passos.
- **Fora:** `release.yml`, `package-win.yml`, `package-linux.yml`, `windows-cua` e o que chama o smoke com `DMZ_SMOKE_DIST` (passo 6); `deploy/*` e o compose (passo 5.2, que só tira `DMZ_MODE`).

**Gate do 4b:** o de 4a, mais os critérios de aceite da spec que dependem só do servidor, e: nenhum `kind: "loopback"`, `DESKTOP_MANAGED`, `readServerMode`, `ownerOrAdmin` nem `scopes.includes("admin")` em `server/`; as duas catracas (`admin-scope`, `fixture-mode`) removidas.

### O que mudou em relação ao plano anterior

| Item | Antes | Agora | Motivo |
| --- | --- | --- | --- |
| Testes locais | 4b.7 (último) apagava "os testes do modo local que restavam" | 4b.0, PR só de testes, antes do código; cada arquivo migra, sai ou espera um equivalente da Q318 | 4b.1 quebra todo teste que lança servidor local; 122 + 44 arquivos; "nada se perde" |
| `readServerMode` | 7 leitores (index, request-auth, cli, identity/cli) | 13 leitores de produção, e os parâmetros `serverMode` das bibliotecas | busca na `main`: `profile-learned`, `bot-box`, `email`, `browser`, `drivers`, `safe-fetch` |
| `SEPARATES` | virava constante | já não existe | busca na `main` |
| `pnpm dev:server` | não citado no 4b | sobe sempre no modo servidor no 4b.1 | `dev-server.ts` tem o ramo local e o `DMZ_DEV_TRUST_LOCAL_BROWSER` |
| `DESKTOP_MANAGED` | 29 arquivos | 32 de produção e 28 de teste, mais porta do pai, painel nativo, tokens de mutação e `desktopMainMover` | sem desktop nada posta na porta; antes ficava "até o 6" |
| `DMZ_DESKTOP_PARENT` | recusado; seus consumidores iam ao 6a | recusado no 4b.1; os consumidores de servidor saem no 4b.2 | `#sem-desktop-e-celular` |
| `electron/` | 4b.8 tirava do CI/`test:electron` o que sobe o servidor "volta no 6b" | o 4b não toca `electron/`; só sai o que quebra (`smoke-approval-modes`, bloco `desktop-entry` do smoke) | os testes `electron/*.node-test.mjs` não sobem servidor; não há 6b |
| Smoke empacotado | "passa ao modo servidor" | só Linux, sem os meios de loopback e de sessão; Windows e macOS saem do job | a caixa do modo servidor recusa fora do Linux (`server-mode-box.ts`); sem desktop não há servidor no Windows; `ci-scope.mjs:600` |
| Descritor | 4 chaves | 4 chaves, mais o `jobs` do `doctor` e o do smoke; sem `shellApi`; `selfUpdate` constante | consumidores achados; 12-09 sem `shellApi` |
| `service` (4b.4) | `SERVICE_ALLOW`, escopos | também as rotas `guarded` e `requests/:id` e `guarded-requests.ts` | `off` em `route-permissions.ts:436-438` |
| `ownerOrAdmin` | 16 usos | 18 linhas em 14 arquivos; `canManageCommandAllowlist` entra | `index.ts:925` |
| `admin-scope-ratchet` | 41 ocorrências, 9 chegam ao 4b | catraca soma 40 (28 `scopes` e 12 chamadas), 26 arquivos; nenhum saiu com o lote B | contagem na `main` e no lote B |
| 12-09 | "o compose que a 12-09 gera ainda escreve `DMZ_MODE=server`" | pré-requisito: o compose da `main` **não** escreve; sem a 12-09 o 4b.8 muda o job do Compose | `git grep` em `deploy/` |
| 4a.8 | previsto dentro do 4a | se a 12-09 atrasar, é o primeiro item do 4b | plano do 4a.8, já escrito assim |

## Passo 6 — retirar o desktop (PR 6)

> **Decisão de 2026-12-18 ([decisions.md#sem-desktop-e-celular](../../../changes/decisions.md#sem-desktop-e-celular)):** não há desktop nem celular por enquanto. Este passo substitui o 6a e o 6b. O código fica no histórico do git; voltar a ter cliente nativo é outra mudança, com ADR própria.

**Objetivo:** não restar `electron/`, empacotamento, lançamento de instalador, job de CI, skill, ponte `window.ogb` (produtora e tipos importados de `electron/`) nem chave `native.*`. O produto é o servidor com a interface web; a release é o rascunho com as notas e a imagem do servidor.

**Pré-condições (primeira tarefa, registradas no ledger):**
1. 4b na `main`; lotes B, C, D e E do 4a na `main`.
2. A catraca `electron-import-ratchet`: `server/` só com `browser-pane-wire`, `launch-probes` e `server-address` (tabela A.2); `shared/` só em teste; qualquer outro módulo é falha do lote responsável, e o passo para e pergunta.
3. `git grep -nE "DMZ_DESKTOP_PARENT|DESKTOP_MANAGED|desktop-entry" -- server shared` vazio (4b.1/4b.2/4b.8) e `bundle-server.mjs` sem `desktop-entry.mjs`.
4. O que o 4b já tirou do ledger não se repete aqui: testes de `electron/` que sobem servidor embutido (`local-computer-grant`, `server-child-launch`, `server-install-plan`, `server-supervisor`, `system-proxy`), `smoke-approval-modes`, `smoke-login-handoff`, `smoke-phone-relay-auth` e o ramo `electron-smokes` do servidor empacotado. O executor lista no ledger o que faltar.
5. Lista "sai" do ledger: `git ls-files electron electron-builder.yml build rail.html .github/workflows/package-*.yml` e as tabelas A.2 a A.4, conferidas por `git ls-files` na hora (o Code Review confere a mesma lista).

**Ordem dos commits** (`tipo(contexto): resumo (2026-12-14-26)`, um por item, cada um compilando e com a suíte focada verde; a catraca `electron-import-ratchet` é a que encolhe a cada commit, nunca cresce):

1. **6.1** `refactor(plataforma): o que o servidor e a web ainda usam de electron/ muda de lugar`
   - `launch-probes.mjs` (+ teste) para `server/perf/`; `app-link.mjs` e `onboarding-record.mjs` (+ testes) para `shared/`; `color-dot` conforme A.2; `server/headless/connect.ts` passa a `shared/server-origin.mjs`.
   - Teste vermelho: `electron-import-ratchet` com `server`, `shared` e `packages` vazios (falha antes, verde depois).
   - Prova: `perf/launch-probe`, `ThreadRefs`, `lib/onboarding`, `server/themes.ui.e2e` e `shared/local-apps.test` verdes; os testes movidos mantêm as mesmas afirmações (o invariante do id de `app-link` vai com o teste de igualdade com `LOCAL_APP_ID`).
2. **6.2** `refactor(navegador): sai o painel nativo do navegador do desktop`
   - Saem `server/browser/pane/` (`backend`, `endpoint`, `link`, `testing/`, `pane.test`), `cookies/requests.ts` e os testes que leem `main.mjs`/`PANE_PARTITION` (`cookies.test`, `import-flow.test`); `host/browser.ts` perde `paneLink`, `PaneBackend` e `cookieRequests`; `engines.ts` perde `pane`. Perda aceita em C-17.
   - Prova de que nada que fica quebrou: `host/browser.test.ts`, `browser/engines`, `browser/egress/*`, `browser-live.e2e` e o `server/perf/disk-categories` (que cita `pane/backend.ts marksDir`) verdes; o executor nomeia no ledger o equivalente de cada invariante dos testes do painel que saem (Q318).
3. **6.3** `refactor(interface): saem trilho, lugares e servidores salvos` (grupo M2 §2.3)
   - `rail.tsx`, `rail.html`, entrada `rail` do `vite.config.ts`, `ChromeRail*`, `PlacesRail`, `PlaceAddSheet`, `ServerList`, `lib/{places,place-look,other-server,places-together,chrome-rail}`, `PlaceLookCard`, `SwatchRadios` (se só o trilho o usa), `use-tailscale-peers`, prévias e `.html` (`places-`, `one-home-`, `together-`, `devices-`, `lives-on-`), `scripts/testing/rail-preview.tsx`, os testes de `src/` que importam esses módulos; chaves de catálogo das telas, com `node scripts/generate-locale.mjs --record-hashes`.
   - Prova: `Sidebar`, `HomeScreen`, `Settings` e `onboarding` (chamadores) com seus testes; `pnpm build` e `i18n:check`.
4. **6.4** `refactor(interface): saem empréstimo, organização, backups e instalação de servidores`
   - `LendComputerSwitch`, `use-lend-computer`, `ComputerSharingSettings`, `RemoteComputerSection`, `LendingActivity`, `OrganizationSettings`, `CompanyBackupSettings`, `OrganizationIdentity`, `use-organization-branding`, `lib/org-library`, `OrganisationRow`, `devices/ServerSetup`, `SshHostCombobox`, `UpdateAll`, `lib/update-all`, `ServerPairingCard`, `lib/server-setup-request`, `TalkShortcutRow`, partes de `AddDevicePanel`/`DevicesPage`, prévias (`lend-`, `phone-relay-`...) e chaves. `OrganisationRow`, `use-organization-branding` e `org-library`: se a marca da empresa vem do servidor (identidade), **ficam** e perdem só o import de `managed-desktop`; decidir pelo uso e registrar.
   - Prova: onboarding, Configurações e `DevicesPage` (o que sobrar dele) com testes; a faixa do `docs/organization-branding.md`.
5. **6.5** `refactor(interface): src/ deixa de importar electron/`
   - Os módulos restantes da tabela A.2 (`home-window`, `desktop-prefs`, `cloud-operation`, `desktop-notifications`...). `ogb.d.ts` perde todo `import` de `electron/` (tipos inline ou saem com o leitor) e as chaves das telas retiradas; **as leituras `window.ogb?.x` das telas que ficam permanecem até o passo 7** (A.6).
   - Teste vermelho: a catraca com `src`, `scripts` e `packages` esperados vazios, exceto `scripts` (lista do 6.7).
6. **6.6** `chore(distribuicao): CI e workflows sem desktop`
   - `ci.yml`, `ci-scope.mjs`, `docs/ci.md`, `package-win.yml`, `package-linux.yml`, `windows-defender-check.yml`, `browser-vendor-windows.yml`, `shared-terminal-smoke.yml`: itens e jobs da A.4. Vem **antes** de `electron/` sair para o CI nunca apontar para arquivo apagado.
   - Testes vermelhos (a expectativa muda primeiro): `scripts/ci-workflow.test.ts` (`requiredRuntimeJobs` sem `windows-cua` e `electron-smokes`; o job de macOS e o gate; `buildRuns` sem `check:electron`; o teste de paridade de `package-win` e do defender; o do `shared-terminal-smoke`) e `scripts/ci-scope.test.ts` (as linhas de `electron/`, `build/`, `electron-builder.yml`, `rail.html`).
   - O que o CI deixa de provar: instalador e empacotamento (sem desktop não há o que empacotar), ver riscos.
7. **6.7** `chore(distribuicao): release sem instalador`
   - `release.yml` perde o job `windows` e tudo que o `assemble` faz com o instalador; o rascunho passa a ter as notas (`docs/releases/<versão>.md`) e a referência à imagem. `docs/releasing.md` reescrito sem Windows, SmartScreen e `SHA256SUMS`; skill `windows-release` apagada.
   - Teste vermelho: `ci-workflow.test.ts` (jobs de `release.yml` = `assemble`, `ci`, `image`, `prepare`; `assemble.needs` sem `windows`; sem `upload` do `.exe`); `release-ci.test.ts` fica verde sem mudar.
8. **6.8** `refactor(plataforma): scripts e testes que dependiam de electron/ saem`
   - Scripts e testes de A.4 que importam `electron/` ou o empacotamento (`smoke-*`, `verify-*`, `bench-*`, `cua-*`, `prepare-*` conferidos, `check-electron.mjs`, `deploy/e2e/ssh-install*.mjs`, `own-server-link-ssh.mjs`, `scripts/testing/{dictation-preview,own-home-fixture,...}`), e as linhas de `package.json` que os chamam (`test:electron` já sem `electron/*.node-test.mjs`: se `shared/` ainda tiver `*.node-test.mjs` o script vira `test:node` com só `shared/`).
9. **6.9** `refactor(plataforma): sai electron/ inteiro`
   - `git rm -r electron/ electron-builder.yml build/`, `scripts/{after-pack,...}` restantes, o catálogo `native.*` inteiro (461 chaves, `--record-hashes`) e `src/locales/native-keys.test.ts`, no **mesmo commit**: a catraca exige chave usada por `electron/`, então chaves e código não saem em commits separados. `sent-keys.test.ts` (que lê `native-text.cjs`), `pt-br-voice.test.ts` e `vocabulary.test.ts` perdem as referências a `native.*`.
   - `package.json`: sem `main`, `desktopName`, scripts `dev:desktop`, `test:electron`, `check:electron`, `bench:desktop`, `build:{speech,cua,cua:win,cua:linux,cua:linux:offline,android-tools,cloudflared,browser,updater}`, `smoke:{browser,cua-win,cua-win-lend,deb-command,linux-update,linux-package,cua-x11-input}`, `package*`, `test:cua*`; `test` fica `vitest run && pnpm test:packaged-server` (conferir o 4b.8); `typecheck` e `build` já sem companion/electron. `pnpm-workspace.yaml` perde `electron` de `allowBuilds`/`onlyBuiltDependencies`. Dependências que saem: `electron`, `electron-builder`, `electron-updater`, `@trycua/cua-driver` (cada uma conferida com `git grep` e `pnpm why`; **nenhuma dependência nova**). `pnpm-lock.yaml` regenerado com `pnpm install --lockfile-only` e o diff do lockfile só remove.
   - `.gitignore`, `.dockerignore`, `.oxlintrc.json`, `scripts/clean.mjs`, `vite.config.ts`, `.github/ISSUE_TEMPLATE/*`, `.oss-scanner/*` sem as linhas de `electron/`.
   - Prova de que nada que fica quebrou: `pnpm typecheck`, `pnpm build`, `pnpm build:server`, `pnpm test:packaged-server`, `docker build` focado se o `Dockerfile` ou `bundle-server.mjs` mudaram, e `scripts/docker-image.test.ts`.
10. **6.10** `test(plataforma): catracas sem desktop`
    - `electron-import-ratchet.test.ts` vira `no-desktop-ratchet.test.ts` (ver "Catracas"). `check-layer-imports.mjs` perde a camada `electron`; `file-size-ratchet` perde `electron/main.mjs` e `data-dir-lease.node-test.mjs`; `upstream-ref-ratchet` perde `electron` e `electron-builder.yml` de `ROOTS`; `comment-history`, `analytics-docs` e `grok-bot-retired` deixam de ler `electron/`; `pre-push-check.test.ts` troca o exemplo.
11. **6.11** `docs(servidor): ADRs, charters e guias descrevem o servidor sem desktop`
    - ADRs 0009, 0016, 0005, 0012, 0002 (e notas em 0001, 0007, 0008) e o README das ADRs; charters de Interface e desktop, Distribuição e operação, Identidade e Provedores (A.5); `README.md`, `CONTRIBUTING.md`, `pull-requests.md`, `docs/ci.md`, `docs/releasing.md`, `SECURITY.md`, `ROADMAP.md`. O restante de `docs/` e `apps/docs` fica no 7.6 e 7.7. `AGENTS.md` (tirar "Electron" da "Stack oficial", uma linha): **pendente de aprovação do usuário**, levada a ele perto deste passo; sem ela o commit não a inclui. O contexto "Interface e desktop" mantém nome e slug, e a release fica como rascunho só com as notas e a imagem (decisões do Chefe, 2026-12-18).

**Catracas.**
- **Nova, no 6.10:** `scripts/testing/no-desktop-ratchet.test.ts`, que substitui `electron-import-ratchet`: (a) `git ls-files electron electron-builder.yml build rail.html` vazio; (b) nenhum arquivo rastreado fora de `docs/` e `.superpowers/` importa `electron/` nem `electron`, e `package.json` não tem `electron*`, `main`, `package:*` nem `@trycua/cua-driver`; (c) nenhum workflow cita `electron-builder`, `package-win`, `NSIS`, `windows-cua` ou `electron-smokes`; (d) `en.json` e `pt-br.json` sem chave `native.*`; (e) `window.ogb` só nas leituras que o 7 ainda não varreu: lista fechada, que só diminui (o 7 a zera). É retirada, mas a catraca impede o retorno em silêncio, e o teste de (e) é o contrato com o passo 7.
- **Ajustadas:** `check-layer-imports` (sem camada), `file-size-ratchet`, `upstream-ref-ratchet`, `store-read-ratchet` (só se um arquivo mudar), `fixture-mode-ratchet` (já saiu no 4b.7).
- **Apagadas:** `electron-import-ratchet` (vira a nova), `native-keys.test.ts`; do `ci-workflow.test.ts` os blocos de `package-win`, defender, `shared-terminal-smoke` e do job `windows` do release.

**Gate e verificação do passo 6:**
- `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, `pnpm check:layers`, `pnpm build`, `pnpm build:server`, `pnpm test:packaged-server`, as catracas, os testes focados de cada commit com `--maxWorkers=2`; `full-ci` e CI verde.
- Prova da web: `scripts/ui-smoke`/`ui-smoke` do CI (renderer sem `window.ogb`); `verify-dmz` com a fixture do modo servidor: abrir o login, entrar como dono e como uma pessoa, uma conversa, Configurações, Computadores, a barra lateral, em Marinho e Marfim, larga e estreita (as telas que o passo toca).
- O instalador não existe mais: não há verificação no Windows para o produto. O desenvolvimento no Windows segue por `windows-fora-do-ci`.
- Code Review (#8) confere a lista "sai" contra `git ls-files` e a lista "fica" (A.3) contra `git grep`.

**Riscos.**
- O CI deixa de provar o empacotamento, o instalador e a ponte (`window.ogb`), por não existirem mais. Não há perda de função do servidor: as provas que o desktop dava ao servidor (`packaged-server`, `bundle-server`) ficam, no modo servidor, do 4b.8.
- A release passa a ter só notas e imagem (rascunho sem arquivos). O `docker.yml` ainda só publica com o repositório privado (ADR 0009 item 5).
- `src/` ainda tem 231 arquivos de produto e ~499 de teste que citam `ogb`. Tirar tudo neste PR dobraria uma revisão de 570+ arquivos removidos; a web já roda com `window.ogb` indefinido, então os ramos são inertes. O 6 corta o produtor, os tipos importados e as telas; o 7 varre as leituras. **Desvio de leitura da decisão** (que cita "a ponte do desktop em `src/`" no passo 6): a catraca (e) torna a divisão explícita.
- Deixar um módulo de `electron/` que o servidor ainda use (surpresa tipo A1 do M2): pré-condição 2 e a catraca pegam antes do `git rm`.
- Perda aceita (já registrada): painel nativo, cookies importados do painel, atalho de fala, backup da empresa no desktop, instalação de servidor por SSH do desktop.

## Passo 5 — CLI e `deploy/` (PR 5)

Depois das tarefas de `deploy/` da 2026-12-12-09 (Q336). Arquivos: M1 §5. Depois do passo 6: `server/headless/connect.ts` já usa `shared/server-origin.mjs` e some com `connect --code`; `deploy/e2e/ssh-install*.mjs` e `own-server-link-ssh.mjs` saíram no 6.8 (não no 5); `scripts/doctor.mjs` perde Tailscale ou sai com o lote E; o 5.4 soma os testes que o 6 apagou.

1. **5.1:** CLI.
   - Saem `dmzbot`/`start`/`setup`, `service`, `login` e `connect --code` do headless, `cli-usage`, `caddy*`, `custom-domain*` e `cli-reach`.
   - `serve` encolhe.
   - `token create`, `token list` e `token revoke` saem, com mensagem que aponta “Minha conta” ([decisão](../../../changes/decisions.md#cli-e-avisos-do-chief), que revê a versão anterior deste item). O 403 do cliente headless (`server/headless/client.ts`) deixa de aconselhar `dmzbot token create`, e `docs/headless-cli.md` acompanha.
   - `team apply` e `team export` ficam para a 2026-12-17-42.
   - Teste vermelho em `cli-program.test.ts`: os comandos retirados dão “unknown command”, e `serve` não aceita `--lan`, `--tailscale`, `--domain` nem `--no-pair`.
2. **5.2:** `deploy/`.
   - Saem `deploy/podman/`, `deploy/local/`, o `compose.yaml` da raiz, `deploy/e2e/podman.sh` e `podman-service.yml`, com os testes deles.
   - O ramo Podman do `update.sh` e os testes dele saem.
   - A linha `DMZ_MODE=server` sai do compose gerado (`install.sh`, `update.sh`, `docker-compose.yml`) e do teste que a afirma; a recusa do 4b.1 passa a recusar `DMZ_MODE` com qualquer valor.
   - `deploy/fly/` não existe mais: saiu na 13-06 (Q342, que revê a Q333 nesse ponto).
   - `install.sh`, `update.sh`, `.env.example` e `docker-compose.yml` perdem a lista de e-mails, `access add` e o texto de pareamento, sobre o que a 12-09 deixou.
   - Os testes do instalador acompanham.
3. **5.3:** pacote npm. Saem `npm-package.yml`, `scripts/build-npm-package.mjs` e `deploy/update-npm.sh`.
4. **5.4:** catracas e `vitest-shard-weights.json`.

## Passo 7 — interface e documentação (PR 7)

Arquivos: M2 §4, na ordem de §4.7.

1. **7.1:** todas as leituras de `window.ogb`, `remoteClient` e `localDesktopPage` saem; `ogb.d.ts`, `src/lib/desktop.ts`, `remote-desktop.ts` e `askResetBridge` somem; `windowChrome` e `dictation` deixam de vir de `platform`. Um commit por pasta, compilando.
2. **7.2:** as leituras de `window.ogb` que restarem perdem o ramo; a lista fechada da catraca (e) do `no-desktop-ratchet` (passo 6) chega a zero e a linha sai.
3. **7.3:** o campo `scopes` sai do fio (`/api/auth/session`, `identity-me`, `shared/`) e do cliente (`SessionState`, `isOwnerOrAdmin`, `useOwnerOrAdmin` e seus leitores passam a permissões), no mesmo commit. Saem as telas que sobraram: CUA e Android do desktop, celular, pareamento (inclusive a chamada a `/api/auth/cli-login`), aba App, extensão, meetbot, frota, bot-link e backup.
4. **7.4:** prévias e testes.
5. **7.5:** catálogo.
   - Uma busca de uso por chave, com uma lista revisada das chaves montadas dinamicamente (M2 §0 A8).
   - Depois `--record-hashes`, `i18n:check` e os testes do catálogo.
6. **7.6:** `apps/docs`, com `pnpm docs:build`.
7. **7.7:** `docs/` e receitas de verificação.
8. **7.8:** sobra dos charters e skills.
9. **7.9:** conferência na tela no modo servidor, com o dono e uma pessoa, em Marinho e Marfim, larga e estreita: Configurações, Computadores, onboarding, avisos e barra lateral.

## Efeitos e segurança

- **Dados:** nenhum dado é lido, gravado ou apagado fora das pastas temporárias de teste. A limpeza da máquina do usuário é o tempo 2, só a pedido, com alvo nomeado e backup conferido; isso inclui a pasta `userData` do desktop (estado de janela, `environments.json`), que fica na máquina da pessoa.
- **Dependências:** nenhuma nova. Pacote sem uso sai do `package.json` e do lockfile no passo que o deixar sem uso (por exemplo, os do celular no 4a e os do desktop e do empacotamento no 6: `electron`, `electron-builder`, `electron-updater` e `@trycua/cua-driver`).
- **Serviços:** nenhum serviço real. O SMTP aponta para uma porta fechada, e o motor é o falso.
- **Segredos:** nenhum em teste, log, commit ou argumento de processo. Os testes de catraca de credenciais seguem verdes em todo passo. O app empacotado deixa de guardar chaves (`SECURITY.md` muda no 6.11).
- **Git:** sem push na `main`, sem force push, sem apagar branch ou worktree sem pedido e sem rodar workflow de novo sem pedido, salvo a re-execução única da ADR 0006, item 7.
- **Subagentes:** nenhum.

## Verificação e entrega

- Cada PR cumpre:
  - lint, typecheck e `i18n:check`;
  - os testes focados com `--maxWorkers=2`;
  - as catracas;
  - `full-ci`, CI verde;
  - ledger da seção e relatório parcial na branch;
  - Code Review do #8;
  - merge pela ADR 0006.
- O executor marca o PR pronto uma vez, com Auto-fix ligado, como em `docs/changes/pull-requests.md`.
- No último PR (passo 7):
  - os critérios de aceite da spec, conferidos e colados no relatório;
  - o relatório final (`docs/contexts/_templates/report.md`);
  - a linha da 2026-12-14-26 vira `entregue`.
- A saída é o teste do usuário na VM da 2026-12-12-09: pela web.
