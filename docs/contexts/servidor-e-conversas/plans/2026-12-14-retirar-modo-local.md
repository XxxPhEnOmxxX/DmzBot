# Plano — Retirar o modo local

Mudança 2026-12-14-26 (remoção). [Spec](../specs/2026-12-14-retirar-modo-local.md) aprovada em 2026-12-14 ([decisions.md#spec-da-14-26-aprovada](../../../changes/decisions.md#spec-da-14-26-aprovada)); [ADR 0016](../../../architecture/decisions/0016-somente-modo-servidor.md) aceita; [grilling](../../../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/grilling.md) Q295 a Q336.

**Objetivo:** um modo só, o servidor da empresa; o desktop vira cliente; testes, desenvolvimento e CI no modo servidor.

**Arquitetura aprovada:** a da spec, sem decisão nova aqui. Um desvio volta à spec antes de continuar.

**Insumos com arquivos e linhas** (scratch local, fora do Git pelo AGENTS.md; abra pelo caminho absoluto do checkout principal, `C:/Users/isaqu/Desktop/DmzBot/.superpowers/sdd/2026-12-14-26-retirar-modo-local/`) (base `a21b1ae96b`; as linhas deslocam depois da 05 e da 13-06, então servem para achar, não para editar às cegas):
- [mapa dos passos 2 a 5](file:///C:/Users/isaqu/Desktop/DmzBot/.superpowers/sdd/2026-12-14-26-retirar-modo-local/mapa-passos-2-a-5.md) (citado como **M1 §n**);
- [mapa dos passos 6a, 6b e 7](file:///C:/Users/isaqu/Desktop/DmzBot/.superpowers/sdd/2026-12-14-26-retirar-modo-local/mapa-passos-6a-6b-7.md) (**M2 §n**);
- [experimento da Q313](file:///C:/Users/isaqu/Desktop/DmzBot/.superpowers/sdd/2026-12-14-26-retirar-modo-local/experimento-q313.md) (**EXP**);
- os inventários na mesma pasta.

## Restrições globais

- **Ordem:** começa depois do merge da 2026-12-13-05 e da 2026-12-13-06 (Q329), salvo o passo 2, que começa logo depois do merge da 05, em paralelo com a 13-06 (Q337). Na divisão com a 13-06, a fixture, `scripts/control-dmz*` (inclusive `control-dmz.ts:225-234`) e `scripts/testing/preview-fixture.ts` são do passo 2; o mapa de conflitos fica no scratch local `C:/Users/isaqu/Desktop/DmzBot/.superpowers/sdd/2026-12-14-26-retirar-modo-local/mapa-conflitos-1306-x-passo2.md`. Antes da primeira tarefa de cada passo, `git ls-files` confere o que a 13-06 já levou, e a lista “fica (modo local, 14-26)” do ledger dela entra no ledger desta mudança.
- **Git:** um PR por passo, na ordem 1, 2, 3, 4a, 4b, 6a, 5, 6b, 7; o passo 3 tem quatro PRs.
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
- **Mudança:** um modo só, o desktop como cliente e o que saiu. Não muda a descrição do shell (ponte e capabilities): isso é do 6a e do 6b.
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

### Tarefa 4a.1: auth do turno
- **Arquivos:**
  - `server/request-auth.ts`: o tipo `RequestAuth` ganha `{ kind: "turn" }` e o ramo da rota de regra `turn` passa a devolvê-lo;
  - os sete pontos do M1 §4.1, `viewerFor` e os consumidores que o compilador apontar.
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
  - novo `scripts/testing/electron-import-ratchet.test.ts`, com a lista fechada dos imports `../electron/` vindos de `server/`, `shared/`, `src/` e `scripts/`.
- **Teste vermelho:** a catraca nova com a lista-alvo falha antes da mudança.
- **Commit:** `refactor(plataforma): módulos usados pelo servidor saem de electron/ (2026-12-14-26)`.

### Tarefa 4a.3 a 4a.9: folhas
Uma tarefa e um commit por folha, `refactor(<contexto>): retirar <folha> (2026-12-14-26)`, cada um com as rotas, as linhas `off`, os testes, os usos no `index.ts` e as catracas que baixam. A ordem:
1. **4a.3:** meetbot, frota, backup do workspace e extensão do Chrome (M1 §4.2).
2. **4a.4:** empréstimo e MCP emprestado, e a VM local (M1 §4.2). `vps-*` e `computer-*` ficam.
3. **4a.5:** bot-link, movimentação, lugares e setup-import. Antes, a lista da 13-06; o que ela levou não entra.
4. **4a.6:** celular (M1 §4.3): `companion/` e `server/phones/`; `packages/phone-protocol` fica.
5. **4a.7:** CUA, voz e computador local (M1 §4.4).
   - A injeção da ferramenta `local-computer` nos drivers é apagada, e os testes dos drivers confirmam que as outras ferramentas não mudaram.
   - O `desktop-viewer` é conferido e decidido pelo critério da spec, com registro no ledger.
6. **4a.8:** pareamento, sessões locais e lista de e-mails (M1 §4.5).
   - O `SessionRecord` vai para `server/identity/` antes.
   - `server/identity/sessions.ts` e o teste dele ficam.
   - `importExistingPeople` (`server/identity/service.ts:77`), que importa a lista de e-mails para o `identity.db`, sai junto com ela.
   - Saem também `server/routes/share-computer.ts` e `server/lan-share.ts`, que abrem pareamento pela rede de casa (tabela do 4b.4, §2.3).
   - Só entra depois do merge da 2026-12-12-09, que tira a lista do instalador (Q340). Se a 12-09 atrasar, o 4a sai sem o 4a.8, e o item passa ao 4b, antes do 4b.1.
7. **4a.9:** Tailscale (M1 §4.6).

Para todas as folhas:
- a interface (`src/`) que chama as rotas retiradas fica até o 6a ou o 7;
- testes de `src/` que quebrarem por import saem com o que cobrem.

**Gate do 4a:** lint, typecheck, `i18n:check`, os testes tocados e as catracas de rota; PR com `full-ci`.

## Passo 4b — núcleo (PR 4b)

Arquivos: M1 §4.7. Um commit por item, compilando, nesta ordem:
1. **4b.1:** `readServerMode` sai; a recusa de partida passa a incondicional, com um nome novo em `server/identity/`.
   - Teste vermelho: sem `https:` recusa; com `DMZ_DESKTOP_PARENT` recusa; com `DMZ_LOOPBACK_TRUST` recusa; com `DMZ_MODE=local` (ou qualquer valor que não seja `server`) recusa, com a mensagem que manda tirar a variável.
   - `DMZ_MODE=server` passa a ser aceito e ignorado: o compose que a 12-09 gera ainda o escreve até o 5.2. Teste: com `DMZ_MODE=server` o servidor sobe.
   - `PER_PERSON` e `SEPARATES` passam a verdadeiros, e os ramos se simplificam.
2. **4b.2:** `DESKTOP_MANAGED` sai dos 29 arquivos.
3. **4b.3:** sai o loopback confiável (`resolveLoopbackTrust`, `LOOPBACK`, `localBrowserTrust`, `DMZ_DEV_TRUST_LOCAL_BROWSER`); nenhum `kind: "loopback"` fica em `server/`.
4. **4b.4:** saem a confiança `service` e `SERVICE_ALLOW`, e também os escopos e `requiredScope`.
   - Cada um dos 16 usos de `ownerOrAdmin` e `mayOrAdminScope` vira `may(auth, "<permissão>")`. A tabela uso → permissão já está pronta (scratch local `C:/Users/isaqu/Desktop/DmzBot/.superpowers/sdd/2026-12-14-26-retirar-modo-local/tabela-4b4-ownerOrAdmin.md`) e vai ao ledger antes do código, com as decisões: `today.ts` com as três permissões que a chamada nomeia; `window-prefs` com `server.manage`; o arquivo fora das pastas com `bots.trust` (Q119); o resumo da manhã e a presença com `server.manage` (Q351); o login do GitHub do servidor com `server.manage` (Q352). Uma permissão que não existir em `shared/identity/permissions.ts` faz o executor parar e perguntar.
   - As checagens `admin` da Tarefa 7 da 2026-12-13-05 entram aqui com as permissões já decididas na Q119 e na Q113 (Q354): `canManageCommandAllowlist` com `bots.trust`; a revisão do cartão de MCP em `bot-messages.ts` com `connectors.manage`, e também `bots.trust` quando o MCP é por comando; o cartão de configuração de equipe com `bots.manage`, e também `bots.trust` quando uma operação toca campo de confiança (os de `botFieldsNeedTrust`; Q360, que revê a Q119 só nisso).
   - `local-apps.ts:55`: mudar um app salvo por outra pessoa pede `bots.manage`, ainda barrado pela conversa de onde o app saiu (Q359).
   - `helper-followup.ts:26` passa a `false`; o campo `admin` do quadro do stream (`index.ts:4718`) sai, sem virar permissão (só o servidor o lê).
   - Sai o código da chave “age como o dono” (rota de marcar, cerca, leitura e `actsAsOwner` do `BotApiManager`); o campo gravado passa a ser ignorado (Q355).
   - `admin-scope-ratchet` conta também `scopes.includes("admin")`: 41 ocorrências na ref da 05, das quais 32 saem antes (folhas do 4a, 13-06 e passo 5) e 9 chegam aqui (segunda passada, scratch local `C:/Users/isaqu/Desktop/DmzBot/.superpowers/sdd/2026-12-14-26-retirar-modo-local/segunda-passada-4b4.md`). Se um passo anterior atrasar, o 4b.4 herda o arquivo inteiro, não só a linha. A catraca chega a zero e sai.
   - O campo `scopes` continua no fio até o passo 7, calculado das permissões como já é no modo servidor (`scopesForPermissions`); `LOOPBACK_SCOPES`, `SERVICE_SCOPES`, `requiredScope` e o tipo `Scope` do servidor saem aqui.
5. **4b.5:** sai o atalho do CLI do dono (`cliOwnerToken`, `x-dmzbot-cli*`, `DMZ_CLI_OWNER_STDIN`).
6. **4b.6:** o descritor público perde `remoteSessions`, `install`, `extension` e `jobs`.
7. **4b.7:** a fixture perde `serverMode` e a lista de `DMZ_DEV_TRUST_LOCAL_BROWSER`; `fixture-mode-ratchet` sai, com os testes do modo local que restavam.
8. **4b.8:** CI.
   - `scripts/smoke-packaged-server.mjs` e o job `packaged-server` passam ao modo servidor, só no que se prova sem sessão: partida, recusas, `health`, descritor e 401/403.
   - O job do Compose do `docker.yml` fica no que se prova sem sessão (Q319).
   - Saem do `ci.yml` e do `test:electron` os testes e smokes que sobem o servidor embutido (M2 §0 A5; Q335), com a linha “volta no 6b” no ledger quando for o caso.

**Gate do 4b:** o de 4a, mais os critérios de aceite da spec que dependem só do servidor.

## Passo 6a — desktop sem servidor (PR 6a)

Pré-condições, conferidas na primeira tarefa: a catraca de imports de `electron/` só com a lista permitida; a 13-06 fora; o 4b na `main`. A ordem é a de M2 §2.8, um commit por item:
1. **6a.1:** o início do app.
   - Mudam `start-place.mjs` e `app.whenReady` em `main.mjs`; “Adicionar pelo link” navega para a origem, e `ownEnvironmentId` passa a `null` (M2 §0 A7).
   - Teste vermelho: em `start-place.node-test.mjs`, sem servidor salvo abre a página estática, e com um servidor `https:` salvo abre esse servidor.
   - Teste vermelho: `main-navigation` garante que nada navega para `127.0.0.1`.
2. **6a.2 a 6a.6:** saem os grupos S1 e S9, S2, S3 e S5, S4 e S6, e S7 com o `src/` de M2 §2.3. Saem também, vindos da 13-06: o handler `workspaces:tailscale-peers` (`cloud-rail.mjs`), `tailscalePeers` no `preload.cjs`, `src/components/devices/use-tailscale-peers.ts` e a lista de pares do `PlaceAddSheet.tsx` (Q346), e os ramos de `cloudAccount` em `main.mjs` que a 13-06 deixou (Q347). Junto saem `ogb.d.ts`, a entrada `rail` do `vite.config.ts`, as prévias, os smokes e os `verify-*` de M2 §2.6, e os testes de M2 §2.5.
3. **6a.7:** encolhem `preload.cjs`, `menu.mjs`, `environments.cjs`, `server-address.mjs`, `server-probe.mjs`, `launch-probes.mjs`, `diagnostics.mjs`, `save-file.mjs`, `desktop-prefs.mjs`, `capabilities.cjs`, `updater.mjs` e `error-pages.mjs` (M2 §2.1).
4. **6a.8:** catálogo.
   - Saem as `native.*` órfãs e as chaves das telas retiradas, com `node scripts/generate-locale.mjs --record-hashes`.
   - Passam `native-keys.test.ts` e `sent-keys.test.ts`.
5. **6a.9:** empacotamento (M2 §2.2).
   - Mudam `electron-builder.yml` (só o NSIS), `package.json`, `package-win.yml` e `release.yml`.
   - Saem `after-pack.mjs`, `build/`, `package-linux.yml` e os jobs `windows-cua` e `package-linux`.
   - O job `electron-smokes` perde o servidor empacotado e passa a rodar em Linux com `xvfb-run`.
6. **6a.10:** catracas (`file-size-ratchet` do `main.mjs`, `upstream-ref-ratchet`), o charter de Interface e desktop no que descreve o shell, o de Distribuição e operação, e a skill `windows-release`.

**Verificação do 6a:**
- `pnpm test:electron` e `pnpm check:electron` no Windows;
- `pnpm package:win` sem `resources/server` nem `resources/ui`;
- o instalador abre a página estática;
- “Adicionar pelo link” com uma URL `https:` abre o login, com a VM da 12-09 quando existir; antes dela, o executor registra o que não pôde ver;
- o Code Review confere a lista “sai” contra `git ls-files`.

## Passo 5 — CLI e `deploy/` (PR 5)

Depois das tarefas de `deploy/` da 2026-12-12-09 (Q336). Arquivos: M1 §5.

1. **5.1:** CLI.
   - Saem `dmzbot`/`start`/`setup`, `service`, `login` e `connect --code` do headless, `cli-usage`, `caddy*`, `custom-domain*` e `cli-reach`.
   - `serve` encolhe.
   - `token create` passa a criar o token por `POST /api/identity/me/tokens` (`tokens.create`), sem `--scope`: o token leva as permissões do perfil de quem o cria, menos `tokens.create`. Hoje ele chama `/api/auth/pairing` e `/api/auth/pair`, que o servidor já fecha.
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

## Passo 6b — desktop cliente (PR 6b)

Depois da Tarefa 6 da 2026-12-12-09 (`shellApi`). Arquivos e testes: M2 §3.1 a §3.3, um commit por item.

1. **6b.1:** constante da shell e leitura do `shellApi`.
   - Teste vermelho nos três casos: `min`, `minSecure` e sem `shellApi`.
2. **6b.2:** só `https:`, com `http://localhost` e `http://127.0.0.1` fora do empacotado.
   - Teste vermelho em `server-address.node-test.mjs` e `server-probe.node-test.mjs`.
3. **6b.3:** partição por servidor; esquecer o servidor limpa só a partição dele.
   - Teste vermelho em `main-navigation`.
4. **6b.4:** preload com as 11 chaves, contrato novo e catraca de canais. Saem `local-origin.cjs` e `capabilities.cjs`.
   - Testes vermelhos em `preload.node-test.mjs`, `preload-contract.node-test.mjs` e na catraca nova.
5. **6b.5:** as quatro páginas estáticas e a revisão da tela de partida.
   - Antes do código: mockup de cada página em Marinho e Marfim, larga e estreita, levado ao usuário para aprovação, e Impeccable no que for aprovado.
   - Teste vermelho em `error-pages.node-test.mjs`: CSP fechada, sem script remoto e textos do catálogo.
6. **6b.6:** menu nativo com servidores e preferências.
   - Teste vermelho em `menu.test.mjs`.
7. **6b.7:** downloads, deep links e `openExternal`.
   - Testes vermelhos nos testes de cada módulo.
8. **6b.8:** smoke do cliente com Electron real sobre a fixture no modo servidor, no CI em Linux e no Windows pela verificação local.
9. **6b.9:** catálogo das páginas novas e o charter de Interface e desktop (ponte de 11 chaves, sem capabilities).

**Verificação do 6b:**
- conferência na tela das páginas, em Marinho e Marfim, larga e estreita;
- o instalador conecta à VM da 2026-12-12-09 (Q327);
- o usuário testa o desktop cliente contra a VM.

## Passo 7 — interface e documentação (PR 7)

Arquivos: M2 §4, na ordem de §4.7.

1. **7.1:** `ogb.d.ts` e `src/lib/desktop.ts` ficam com as 11 chaves; `remoteClient` e `localDesktopPage` são resolvidos. Um commit por pasta, compilando.
2. **7.2:** as leituras de chaves fora do conjunto perdem o ramo da ponte.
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

- **Dados:** nenhum dado é lido, gravado ou apagado fora das pastas temporárias de teste. A limpeza da máquina do usuário é o tempo 2, só a pedido, com alvo nomeado e backup conferido.
- **Dependências:** nenhuma nova. Pacote sem uso sai do `package.json` e do lockfile no passo que o deixar sem uso (por exemplo, os do celular no 4a e os do empacotamento de macOS e Linux no 6a).
- **Serviços:** nenhum serviço real. O SMTP aponta para uma porta fechada, e o motor é o falso.
- **Segredos:** nenhum em teste, log, commit ou argumento de processo. Os testes de catraca de credenciais seguem verdes em todo passo.
- **Git:** sem push na `main`, sem force push, sem apagar branch ou worktree sem pedido e sem rodar workflow de novo sem pedido.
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
- A saída é o teste do usuário na VM da 2026-12-12-09: web e app do Windows.
