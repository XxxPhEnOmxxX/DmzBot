# Ledger — 2026-12-14-26 Retirar o modo local

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md) · [Grilling](grilling.md) · [ADR 0016](../../../docs/architecture/decisions/0016-somente-modo-servidor.md)

## Passo 2 — fixture e desenvolvimento

Branch: `dev/2026-12-14-26-p2-fixture` (worktree `.claude/worktrees/2026-12-14-26-p2-fixture`), saída da `main` local `bfd394477a`, com a 2026-12-13-05 mergeada (PR #50, `2d7a35d384`). Corre em paralelo com a 2026-12-13-06 (Q337), com a divisão de arquivos do [mapa de conflitos](../../../docs/changes/decisions.md#mapa-de-conflitos-13-06-e-passo-2).

| Tarefa | Commit | Vermelho / verde / desvios |
| --- | --- | --- |
| 2.1 | `1a9e5257cb` | Ver “Tarefa 2.1” abaixo. Conforme na revisão do orquestrador, com os quatro desvios aceitos. |
| 2.2 | `db402113e9` | Ver “Tarefa 2.2” abaixo. Conforme na revisão do orquestrador, com os quatro desvios aceitos. |
| 2.2, correção | `dc436128da` | Conforme na revisão do orquestrador. |
| 2.3 | `c5419d8dde` | Ver “Tarefa 2.3” abaixo. Conforme na revisão do orquestrador, com os quatro desvios aceitos (o `ui launch` no modo servidor é da 2.5). |
| 2.4 | `916aa30982` | Ver “Tarefa 2.4” abaixo. Conforme na revisão do orquestrador, com os três desvios aceitos. |
| 2.5 | `fdccdf6697` | Ver “Tarefa 2.5” abaixo. Conforme na revisão do orquestrador, com os desvios aceitos; duas pendências anotadas. |
| 2.6 | `39072c55be` | Ver “Tarefa 2.6” abaixo. Conforme na revisão do orquestrador. |
| 2.7 | este commit | Ver “Tarefa 2.7” abaixo. |
| CI do passo 2 | commit seguinte, `ci(servidor)` | `docker.yml`: ver “Tarefa 2.7”. |

### Conferência antes da 2.1

- `git ls-files` na `main` `bfd394477a`: a 2026-12-13-06 não levou nada ainda. Os commits dela na `main` são só de documentação. Arquivos que ela retira continuam presentes, por exemplo `server/cloud-home-start.ts`, `server/team-slack.ts`, `server/cloud-browser/index.ts`, `server/hosted-models.ts`, `electron/cloud-sync.mjs` e `src/components/TeamWelcome.tsx`.
- Lista “fica (modo local, 14-26)” do ledger da 13-06, §7, copiada abaixo sem edição. Origem: `.superpowers/sdd/2026-12-13-06-retirar-cloud/ledger.md` na branch `dev/2026-12-13-06-retirar-cloud` (`3fff4151a2`; o arquivo mudou pela última vez em `218cce0393`). Ela pode mudar durante as tarefas 2 a 7 da 13-06: confira de novo no merge da 13-06 e antes do 4a.

> **Cópia do ledger da 2026-12-13-06, §7**
>
> ## 7. Lista à parte: fica (modo local, 14-26) — insumo do plano da 2026-12-14-26
>
> A 13-06 não retira nada disto; o que for só do Cloud dentro desses arquivos (ramos) sai na 13-06, como dito no quadro.
>
> - **Servidor, mudança de casa para o servidor próprio:** `cloud-send.ts`, `cloud-send-{arrived,chats,files,kinds,lease,manifest,memory,rows,scope,verify}.ts`, `routes/cloud-send.ts`, `cloud-chat-merge.ts`, `cloud-owner-lines.ts`, `cloud-connections.ts`, `cloud-connections-host.ts`, `routes/cloud-connections.ts`, `cloud-move-http.ts`, `own-home.ts`, `bot-moves.ts` e `routes/bot-moves.ts`, `move-*`, `routes/places-elsewhere.ts`, `bot-link/*`. Atenção: `cloud-connections.ts` exporta `launcherOf` para `mcp-start-time.ts` e `addressHere`/`runsHere` para `move-changes.ts`.
> - **Servidor, empréstimo:** `browser/lent-chrome.ts`, `lent-computers.ts`, `lent-mcp.ts`, `lent-screen-guidance.ts`, `own-server-lending-refusal.ts`, `routine-lending.ts`, `shared-computers.ts`, `routes/shared-computers.ts`, `workspace-backup-team-private.ts` (backup do workspace), `cloud-team-policy.ts` (`remoteAccessPaths(false)`, caminhos de pareamento).
> - **Desktop:** `cloud-rail.mjs` (com `workspaces:add`/`probe`), `cloud-home.mjs`, `cloud-list.mjs`, `cloud-operation.mjs`, `cloud-power.mjs`, `cloud-cadence.mjs`, `cloud-send.mjs`, `cloud-send-{main,check,kinds,parts}.mjs`, `cloud-space.mjs`, `cloud-connections.mjs`, `cloud-logins.mjs`, `team-move.mjs`, `lending-{activity,activity-window,dialogs,indicator,target,words}.mjs`, `lent-mcp.mjs`, `lent-screen-{failures,presence,tools}.mjs`, `move-lending.mjs`, `server-lending.mjs`, `home-window.mjs`, `one-home-main.mjs`, `start-place.mjs`, `home-places.mjs`, `two-places-main.mjs`, `bot-link-main.mjs` (e os `.d.mts` e `node-test` de cada um). Em `main.mjs`, os ramos do My Cloud que dependem de `cloudAccount` (`:261,603,1141,1149,1170,1206,1371,1631,1713,2167,2178,2194,2199,2232`) ficam para a 14-26 (ver D7).
> - **Cliente:** `PlaceAddSheet.tsx`, `MoveToMyCloud.tsx`, `AccountMove.tsx`, `CloudSendStrip.tsx`, `CloudKeepHere.tsx`, `lib/cloud-send.ts`, `lib/cloud-work.ts`, `lib/cloud-look.ts`, `lib/cloud-extra.ts`, `cloud-buy/parts.tsx`, `LendComputerSwitch.tsx`, `LendingActivity.tsx`, `lib/use-lend-computer.ts`, `src/cloud-work-preview.tsx`, `HomeScreen.tsx`.
> - **Scripts, CI e docs:** `scripts/verify-cloud-rail.ts`, `verify-lend-automatically.ts`, `verify-windows-lend.ts`, `smoke-cua-win-lend.*`, `smoke-login-handoff.cjs` (e `ci.yml:383,419-421`), `scripts/testing/lend-automatically-preview.tsx`, `deploy/e2e/own-server-link-ssh.mjs`, `apps/docs/.../lend-to-your-server.mdx`, `docs/verification/cloud-rail.md`.
> - **Rotas:** as 13 linhas listadas em §3 (“Ficam (modo local, 14-26)”).
> - **Correção ao mapa da 14-26:** os e2e `cloud-computer-*` e a prévia `cloud-preview` não são da 13-06: são do Boat e ficam (§0, correção 1).

### Tarefa 2.1: semente extraída

- **Arquivos:**
  - novos `server/testing/server-fixture.ts` (`seedIdentity({ dataDir, people })` → `{ person, profileId, sessionId, cookie, token }` por pessoa) e `server/testing/server-fixture.test.ts`;
  - `server/testing/identity-server.ts`: `cookieFor` e `ownerCookie` passam pela semente, com a API pública igual.
- **Vermelho** (antes do módulo): `pnpm exec vitest run server/testing/server-fixture.test.ts --maxWorkers=2` → `FAIL server/testing/server-fixture.test.ts`, `Error: Cannot find module './server-fixture.ts'`, nenhum teste rodou.
- **Verde:**
  - `server-fixture.test.ts`, 2 de 2. Cada pessoa recebe um cookie e um token que o próprio portão do servidor (`createIdentityGate`) atribui à mesma pessoa. O token do dono tem permissões, nenhuma administrativa, e escopo `client`; a sessão do dono tem as administrativas.
  - `pnpm lint` (exit 0) e `pnpm typecheck`.
  - Rodados com `--maxWorkers=2 --no-file-parallelism` (um servidor por vez): 11 arquivos, 91 testes, todos verdes. São `server-fixture.test.ts`, os oito que usam `startIdentityServer` (`get-side-effect-ratchet`, `identity-public-route-ratchet`, `host/session-bearer.e2e`, `identity/authorization.e2e`, `identity/internal-routes.e2e`, `identity/own-dmzbot.e2e`, `identity/per-person.e2e`, `identity/spend-warning.e2e`), `route-permission-ratchet` (importa `clientApiPaths`) e `file-size-ratchet`.
- **Token:** sai de `createScriptTokens(...).create` sobre a sessão da própria pessoa. O contexto de teste vem de `identityContext` e `recordingMail` (`server/identity/test-fixtures.ts`); o e-mail de aviso só fica gravado e não sai. As permissões pedidas são as de `TOKEN_PERMISSIONS` que o perfil tem. Nenhum `INSERT` em `script_tokens` foi duplicado.
- **Desvios:**
  1. Quem usa `startIdentityServer` são oito testes, não os seis que o plano cita. A 05 acrescentou `host/session-bearer.e2e` e `identity/internal-routes.e2e`. Rodei os oito.
  2. A semente tem um único comando SQL: `UPDATE sessions SET reauth_at = ?`. Ele já estava no `ownerCookie` de `identity-server.ts` e só mudou de lugar. Criar o token exige a sessão reautenticada (`requireSensitive`), e o único caminho de produção que reautentica (`createReauth`) pede senha gravada e código por e-mail; não existe função exportada que grave senha sem SQL. O `SELECT` do dono por e-mail virou `findPerson`.
  3. Por usar a semente, `cookieFor` agora dá a cada pessoa uma sessão reautenticada e um token. Antes só o dono tinha a sessão reautenticada, e ninguém tinha token. A API não muda, e nenhum dos oito dependia do comportamento antigo.
  4. Sem e-mail informado, a semente usa endereços `@acme.test`. Já `identity-server.ts` mantém `owner@example.test` e `person<n>@example.test`, que `identity/authorization.e2e.test.ts:168` e `identity/per-person.e2e.test.ts:176` conferem.
- **Invariantes de segurança:** nenhum teste saiu.

### Tarefa 2.2: pontos de entrada com `serverMode`

- **Arquivos:**
  - novo `server/testing/fixture-fetch.ts`, com dois auxiliares:
    - `fixtureApi(url, pessoa)` devolve `api(method, path, body, { as })` em `node:http`. Reescreve `host`, `origin` e `x-forwarded-proto` para `https://dmz.example.test` e leva o cookie da pessoa; `{ as: null }` manda o pedido sem cookie de ninguém;
    - `serverModeEnvironment(pai)` monta o ambiente do modo servidor, comum aos três pontos de entrada.
  - `server/testing/server-fixture.ts`: `seedOwner(dataDir, url)` semeia o dono e devolve `{ auth: { cookie, token, env: { DMZBOT_URL, DMZBOT_TOKEN } }, api }`. Os três pontos de entrada usam essa forma.
  - `scripts/control-dmz.ts`:
    - `verificationServerEnvironment(..., { serverMode })` e `launchVerificationServer(..., { serverMode })` (último parâmetro);
    - o handle ganha `auth` e `api`, só no modo servidor;
    - a lista e a renomeação do bot inicial passam pelo dono no modo servidor.
  - `server/testing/restartable-server.ts`: `launchRestartableServer({ serverMode })` semeia o dono no primeiro `start`, e o `identity.db` o guarda nos reinícios.
  - `server/testing/index-fixture.ts`: `useIndexServer({ serverMode })` semeia o dono, exporta `owner`, e `api()` passa a ir como ele.
  - `request-auth.ts`, `server/index.ts` e a tabela de rotas não foram tocados.
- **Com `serverMode`:**
  - o ambiente recebe `DMZ_MODE=server`, `DMZ_PUBLIC_URL=https://dmz.example.test`, `DMZ_SIGNIN_SMTP_URL=smtp://127.0.0.1:9` e `DMZ_SIGNIN_SMTP_FROM`, e fica sem `DMZ_DEV_TRUST_LOCAL_BROWSER`;
  - o pai não decide o modo: `DMZ_MODE` e `DMZ_PUBLIC_URL` vindos dele não atravessam, nem com nem sem `serverMode`;
  - `DMZ_TEST_BOT_BOX_KEY` (`TEST_BOX_HOOK_ENV` da 05) atravessa só se o chamador passar uma chave bem formada (32 ou mais caracteres em base64url ou hex). O lançador nunca a cria.
- **Vermelho** (antes da implementação): `pnpm exec vitest run scripts/control-dmz.test.ts --maxWorkers=2` → 3 falharam, 11 passaram.
  - ambiente: `expected { …(24) } to match object { DMZ_MODE: 'server', …(2) }`;
  - sem credencial: `expected [ 401, 403 ] to include 200`. Sem modo servidor, a fixture deixa qualquer um entrar;
  - dono: `TypeError: server.api is not a function`.
- **Verde:**
  - `pnpm lint` (exit 0) e `pnpm typecheck` (exit 0);
  - com `--maxWorkers=2 --no-file-parallelism` (um servidor por vez): 7 arquivos, 40 testes verdes e 1 pulado. O pulado é o `skipIf(win32)` que já existia em `index-14`. Os arquivos são:
    - `scripts/control-dmz.test.ts`, 14 de 14: os 11 antigos e os 3 novos (ambiente; sem credencial, recusa direta e pelo proxy; `api()` do dono, `GET /api/config` 200, e `auth.env`);
    - `server/testing/server-fixture.test.ts`;
    - regressão do modo local, um arquivo por ponto de entrada: `tool-permission-audit.e2e` e `skills-library-config.e2e` (`launchVerificationServer`), `transcript-fence-export.e2e` (`launchRestartableServer`) e `index-14` (`useIndexServer`);
    - `scripts/testing/file-size-ratchet.test.ts`.
  - Fumaça temporária, fora do commit: `useIndexServer({ serverMode: true })` e `launchRestartableServer({ serverMode: true })` sobem. O dono recebe 200 em `GET /api/config`, também depois de `stop`/`start`, e o pedido sem cookie recebe 401.
- **Catraca de tamanho:** nenhum arquivo listado cresceu. `scripts/control-dmz.ts` tem 612 linhas (o piso da lista é 1.000), e `index-fixture.ts` é fixture, que a catraca não conta.
- **Desvios:**
  1. **Divergência do plano aceita pelo orquestrador:** o plano espera 403 no `POST /api/bots` sem credencial; hoje dá 401, que é o certo. Medido nesta base: `{"error":"unauthorized: sign in to this server"}` no `GET /api/config` e no `POST /api/bots`, tanto direto quanto pelo proxy. O 403 veio do experimento da Q313, numa base anterior. Chegar ao 403 pediria mudar `request-auth.ts`, que está fora do escopo. O teste aceita 401 ou 403 nos dois, e a decisão fica com o orquestrador.
  2. No modo servidor, o primeiro pedido do dono cria o DmzBot próprio dele (ADR 0011), ao lado do bot inicial. O lançador já exigia "exatamente um bot inicial", então agora descarta, nessa contagem, os bots com `defaultBot.person`. No modo local nenhum bot tem esse campo, e nada muda.
  3. O caso do dono confere `GET /api/config` 200, como o plano manda. Tirei um `POST /api/bots` do dono que eu tinha posto no rascunho do teste, porque uma criação responde 201 e não 200.
  4. Além do plano, o teste confere o ambiente (o pai não decide o modo; a chave do gancho atravessa só bem formada), sem subir servidor. A mensagem de erro do lançador agora traz o status da lista do bot inicial.

### Correção da 2.2: prazos do lançador

- **Problema** (achado na revisão da 2.2): no modo servidor, o `asOwner` de `scripts/control-dmz.ts` não repassava o `AbortSignal` para `owner.api`. Os prazos do lançador (o timeout da lista e o `renameTimeout`) deixavam de valer, e um servidor travado ficava pendurado até o timeout do vitest.
- **Correção:** `FixtureApi` aceita `signal` nas opções, e `fixtureApi` o repassa a `node:http` `request`. `asOwner` passa o mesmo sinal que o ramo local passa ao `fetch`.
- **Vermelho:** um caso novo em `scripts/control-dmz.test.ts` faz um pedido com `fixtureApi` a um servidor que nunca responde, com `AbortSignal.timeout(200)`. Antes da correção: `Error: Test timed out in 10000ms`.
- **Verde:** `scripts/control-dmz.test.ts` 15 de 15 (o pedido desiste em menos de 5 s), `pnpm lint` exit 0 e `pnpm typecheck` exit 0.

### Tarefa 2.3: verbos e MCP

- **Medição antes de mudar** (sonda temporária, fora do commit): com o `auth.env` do handle da 2.2 (`DMZBOT_URL` e `DMZBOT_TOKEN`), `runControlDmz` já faz `new-bot`, `send`, `wait`, `messages`, `set-model --instance` e `models` no modo servidor. O cliente headless de produção já envia `Authorization: Bearer` a partir de `DMZBOT_TOKEN` (`server/headless/client.ts:64,126-129`). Nenhum verbo manda `instance` na criação de bot (`create_bot` em `scripts/mcp-server.ts:745-768` só manda `modelSelection` quando pedido).
- **Arquivos:**
  - `scripts/testing/control-dmz-ui.ts`: o `UiHandle` ganha `cookie?`, a sessão do dono no modo servidor. Com ele, `ui flag` faz o `PATCH /api/config` pela sessão e pelo proxy (`fixtureApi` de `server/testing/fixture-fetch.ts`). Sem ele, nada muda;
  - `scripts/control-dmz.test.ts`: dois casos no modo servidor.
  - `scripts/control-dmz.ts`, `scripts/mcp-server.ts` (1295 linhas, igual) e o cliente headless de produção não mudaram.
- **Vermelho:** `pnpm exec vitest run scripts/control-dmz.test.ts --maxWorkers=2` → 1 falhou e 16 passaram. O `ui flag` com o handle do modo servidor falhou com `Error: PATCH /api/config: {"error":"unauthorized: sign in to this server",...}`. No mesmo caso, o `PATCH /api/config` com o token do dono dá 403, o motivo de a configuração ir pela sessão.
- **Verde:**
  - `scripts/control-dmz.test.ts`, 17 de 17;
  - `pnpm lint` exit 0 e `pnpm typecheck` exit 0;
  - com `--maxWorkers=2 --no-file-parallelism`, `scripts/testing/control-dmz-ui.e2e.test.ts` e `file-size-ratchet` passam. O e2e de `ui` se pula: não há binário do agent-browser nesta máquina (e `DMZ_UI_E2E` não está ligado), como já era.
- **Desvios:**
  1. O caso dos verbos do dia a dia (`new-bot`, `send`, `wait`, `messages` com o token) não ficou vermelho: passou antes de qualquer mudança, porque o token já chega pelo `auth.env` que a 2.2 pôs no handle. Ficou como teste de regressão.
  2. Os arquivos do plano para a 2.3 (`runControlDmz` e `scripts/mcp-server.ts`) não precisaram mudar. O `ui flag` mora em `scripts/testing/control-dmz-ui.ts`, e foi esse o arquivo tocado.
  3. O `cookie` do handle é escrito por quem monta o handle. O teste escreve o `ui.json` na pasta de dados da fixture. `ui launch` (`launchUi`) ainda sobe a fixture no modo local e não grava o cookie: ligar o modo servidor nele não está no plano da 2.3, e a decisão fica com o orquestrador.
  4. "Bot com `instance`" e outras configurações não têm verbo: um teste que precise deles usa `api()` do handle, que vai com a sessão desde a 2.2.

### Tarefa 2.4: catraca da fixture

- **Arquivo:** novo `scripts/testing/fixture-mode-ratchet.test.ts`.
- **Regra** (`startsLocalServer`, exportada e coberta por casos unitários):
  - sobe servidor o arquivo que **chama** um lançador (`launchVerificationServer`, `launchRestartableServer`, `useIndexServer`, `launchOwnHomeFixture`, `launchUi`, `verificationServerArgs`) ou que faz `spawn(process.execPath, [...])` sobre `server/index.ts`, `dist-server/index.js`, `serve` ou `launch`;
  - já migrou o arquivo que diz `serverMode: true`, chama `startIdentityServer` ou põe `DMZ_MODE: "server"`;
  - contam os arquivos de teste rastreados (`git ls-files`, `*.test.{ts,tsx,mts,mjs,js}`); os `.node-test.mjs` do Electron ficam fora.
- **A lista é gerada pelo próprio arquivo:** `DMZ_FIXTURE_RATCHET_WRITE=1 pnpm exec vitest run scripts/testing/fixture-mode-ratchet.test.ts` reescreve `STILL_LOCAL` com o que a regra acha, e o diff é a revisão. Rodar de novo não muda nada.
- **O teste falha:**
  - com arquivo novo que sobe servidor sem `serverMode`;
  - com arquivo listado que migrou ou deixou de existir (a mensagem manda tirá-lo da lista, como recomenda o mapa de conflitos 13-06 × passo 2, I3 (c));
  - com a lista fora de ordem ou repetida;
  - se `server/cloud-home.test.ts` entrar na lista.
- **Vermelho:** com `STILL_LOCAL` vazia, `AssertionError: start these servers with serverMode: true (or startIdentityServer): expected [ …(439) ] to deeply equal []`.
- **Verde:**
  - depois da escrita, a catraca passa 7 de 7. A lista tem 439 arquivos, idêntica à que um script do scratch gerou separadamente;
  - `pnpm lint` exit 0 e `pnpm typecheck` exit 0;
  - com `--maxWorkers=2 --no-file-parallelism`: a catraca, `file-size-ratchet`, `tighten-ratchets`, `ci-scope`, `ci-workflow` e `pre-push-check`, 6 arquivos, 326 testes verdes e 3 pulados.
- **Conferência dos prováveis falsos positivos de `scripts/` e `src/` (M1 §3.1):** a regex larga do inventário pega 26 arquivos ali.
  - **Ficam fora: 17.** Destes, 16 só citam o texto do ponto de entrada: `ci-scope`, `ipe-catalog`, `packaged-native-modules`, `pre-push-check`, `release-ci`, `verify-engines-ui`, as catracas `admin-scope`, `file-size`, `get-side-effect`, `identity-public-route`, `index-route` e `internal-route`, `tighten-ratchets`, `verification-docs`, `src/components/lazy-screens` e `src/locales/server-lines`. O 17º, `scripts/control-dmz.test.ts`, já é do modo servidor.
  - **Ficam na lista: 9,** que sobem servidor de fato (conferido por arquivo): `key-readback.e2e`, `browser-evidence.e2e`, `browser-input.e2e`, `cline-ui.e2e`, `mobile-code-blocks-ui.e2e`, `new-group-chat-ui.e2e`, `team-computers-fixture`, `web-app-ui.e2e` e `automations-journey.ui.e2e`.
- **`server/cloud-home.test.ts`:** a regra não o conta, porque ele só cita `/app/dist-server/index.js` como texto; um caso da catraca confere isso.
- **13-06:** nenhum dos 439 está entre os testes que a 13-06 apaga (`sai`, ledger dela no `3fff4151a2`). A remoção dela não toca a lista.
- **Desvios e limites:**
  1. São 439, não os 387 do M1 §3.1. A regra conta por chamada e não por menção, e soma `launchOwnHomeFixture`, `launchUi`, `serve` e `launch`; a árvore também cresceu desde o inventário. Já estão no modo servidor e ficam fora os 8 de `startIdentityServer` e `server/identity/{authorization,routes,server-mode}.e2e`.
  2. Escapam da contagem os arquivos que sobem servidor por outro caminho. Por exemplo: `server/cloud-home-refused.test.ts` e `hosted-workspace-refused.test.ts` (o ponto de entrada vem numa variável; são testes de partida recusada), testes que sobem um script de prévia (`team-computers-ui.e2e`) e os testes do `companion/`. O inventário já aceitava esse limite.
  3. A granularidade é o arquivo: um arquivo com um lançamento no modo servidor e outro no modo local conta como migrado.
- **No merge (pedido do orquestrador na revisão da 2.4):** entre a 13-06 e o passo 2, quem entrar por último na `main` roda `DMZ_FIXTURE_RATCHET_WRITE=1 pnpm exec vitest run scripts/testing/fixture-mode-ratchet.test.ts` se algum arquivo listado tiver sumido, e confere no diff que a regeneração só tirou arquivos.

### Tarefa 2.5: desenvolvimento

- **Arquivos:**
  - `server/dev-server.ts`: `--server-mode` põe `DMZ_MODE=server`, `DMZ_PUBLIC_URL=https://dmz.example.test` e SMTP falso (`??=`), e tira `DMZ_DEV_TRUST_LOCAL_BROWSER`. Sem a opção, nada muda;
  - novo `scripts/dev-seed.ts` e `package.json` `dev:seed`:
    - semeia o dono (`owner@acme.test`) e uma pessoa com as permissões do dia a dia (`ana@acme.test`) no `identity.db` da pasta de dados de dev (`defaultDataDir()`: `DMZ_DATA_DIR` ou `.dmzbot` na home, como o `pnpm dev:server`);
    - grava `dev-session.json` ao lado, com modo 0600, e imprime quem semeou, nunca a sessão;
  - novo `scripts/dev-proxy.ts`: `devProxy(alvo, pessoa)` e `readDevSession(pasta, env)`:
    - sem sessão, o proxy de hoje;
    - com sessão, `/api` (com `ws`) reescreve `host`, `origin`, `x-forwarded-proto` e `cookie` (e põe `x-forwarded-for: 127.0.0.1`, como o rascunho), e o descritor reescreve os mesmos, sem o cookie;
    - `DMZ_DEV_AS=member` troca o dono pela pessoa;
  - `vite.config.ts`: `proxy: devProxy(...)`. A sessão só é lida fora do vitest (`VITEST`), porque o vitest usa o mesmo arquivo e nunca deve ler a pasta de dev;
  - `scripts/testing/preview-fixture.ts`: `mountPreview` aceita `proxy` e **fixa** o próprio proxy por um plugin (`config`). Antes, o proxy da prévia se fundia com o do `vite.config.ts`; com uma sessão de dev deixada na máquina, os pedidos de uma fixture iriam com o cookie e o host públicos. O `ws: true` de `/api`, que a prévia herdava do `vite.config.ts`, agora é explícito;
  - `scripts/testing/control-dmz-ui.ts`:
    - `ui launch --server-mode` sobe a fixture no modo servidor e a prévia com `devProxy` como o dono;
    - o handle ganha `cookie` e `token` (o desvio 3 da 2.3 fecha aqui);
    - novo `prepareUiFixture` (idioma, boas-vindas, bot semeado);
    - `uiApi` e `wait-settle` vão pela sessão e pelo token quando o handle os tem;
    - `HELP_UI` cita `--server-mode`;
  - `server/testing/server-fixture.ts`: semeada de novo, uma pessoa que já existe mantém o perfil (rodar `pnpm dev:seed` duas vezes não cria perfil órfão).
- **Vermelho:**
  - `scripts/dev-proxy.test.ts` antes do módulo: `Error: Cannot find module './dev-proxy.ts'`;
  - o caso de isolamento da prévia, com o plugin desligado de propósito: o pedido nem chega à fixture, porque vai para o alvo do `vite.config.ts`; com o plugin, verde.
- **Verde:**
  - `pnpm lint` exit 0 e `pnpm typecheck` exit 0;
  - com `--maxWorkers=2 --no-file-parallelism`: `dev-proxy.test` (8: a função reescreve os quatro e não leva o cookie para fora de `/api`; o arquivo de sessão; uma prévia real do Vite com `devProxy` contra um servidor que devolve os cabeçalhos; o isolamento), `dev-seed.test` (2: o portão do servidor admite as duas sessões, o dono com permissões administrativas e a pessoa sem; semeado de novo, as sessões são novas e as contas de pessoas e perfis não mudam), `control-dmz.test` (18, com `prepareUiFixture` no modo servidor), `server-fixture.test`, `fixture-mode-ratchet`, `file-size-ratchet`, `layer-import-ratchet` e `ci-scope`. São 266 testes verdes. Os e2e de interface que montam a prévia (`control-dmz-ui.e2e`, `cloud-preview.e2e` e `mobile-code-blocks-ui.e2e`) se pularam: não há agent-browser nesta máquina.
- **Verificação real:**
  - **Como rodou:** `server/dev-server.ts --server-mode` (o que `pnpm dev:server --server-mode` roda) num home temporário com o motor falso e o PATH selado (ambiente de `verificationServerEnvironment`), para não usar os dados nem os CLIs desta máquina. Depois `DMZ_DATA_DIR=<pasta temporária> pnpm dev:seed` e `pnpm dev --strictPort` duas vezes (dono na porta 19615; pessoa na 19616, com `DMZ_DEV_AS=member`). O log diz `local requests: no trust (server mode)`.
  - **Pela API, só pelo Vite:**
    - dono: sessão `admin`/`client` por cookie, `PATCH /api/config` 200, mensagem 202 e a resposta do motor falso pelo SSE;
    - pessoa: sessão `client` (`ana@acme.test`), `PATCH /api/config` 403 (`providers.manage`), mensagem 202 e a resposta pelo SSE (na primeira tentativa, com o bot frio, a resposta chegou depois de 20 s e foi confirmada pelas mensagens).
  - **No Chrome 150 instalado,** headless e com perfil descartável, por CDP (cópia da sonda do experimento da Q313), porque não há portal no canvas:
    - a interface carrega logada como dono e como pessoa;
    - `PATCH /api/config` da página dá 200 como dono e 403 como pessoa;
    - o SSE que a página abre e um WS em `/api/events` recebem `hello`;
    - o composer envia; nenhuma exceção na página. A captura do dono mostra a conversa;
    - ressalva: a resposta ao texto enviado pela página ainda estava a caminho na captura; a prova da resposta pelo SSE é a da API.
  - **Encerramento:** tudo o que subi foi encerrado pelo próprio id, e a pasta temporária foi apagada.
- **Ficou sem prova:**
  1. O `ui launch --server-mode` de ponta a ponta (abrir o navegador do agent-browser, `wait-settle` com sessão viva), porque o binário não existe aqui. Provados à parte: `prepareUiFixture` no modo servidor, a prévia real do Vite com `devProxy` e o `ui flag` pela sessão (2.3).
  2. `pnpm dev:desktop` com `ELECTRON_START_URL`: não rodei. O `electron .` completo abre o app com o perfil desta máquina e o servidor próprio dele, e não havia isolamento combinado para isso. A decisão fica com o orquestrador.
- **Pendências (anotadas na revisão do orquestrador):**
  1. `ui launch --server-mode` com o agent-browser, de ponta a ponta: provar quando houver o binário.
  2. `pnpm dev:desktop` com `ELECTRON_START_URL`: **não** rodar com o perfil desta máquina. Fica para a 2.7 ou para quando houver isolamento.
- **Efeito a conhecer:** depois de um `pnpm dev:seed`, o `pnpm dev` usa o proxy do modo servidor mesmo com o servidor no modo local. Para voltar, apague `dev-session.json` da pasta de dev. Está também no texto de verificação da 2.6 (`docs/verification/README.md`, “Server mode”).
- **Desvios:**
  1. `scripts/dev-proxy.ts` é um arquivo novo fora da lista do plano: o `vite.config.ts` também é a configuração do vitest, e a função de cabeçalhos ficou num módulo leve e testável, sem os módulos do servidor.
  2. `preview-fixture.ts` e `server-fixture.ts` mudaram pelos motivos acima.
  3. A verificação real usou o ambiente isolado de teste em vez da home da máquina.

### Tarefa 2.6: documentação da verificação

- **Arquivos:**
  - `docs/verification/README.md`: seção nova “Server mode”, entre “Launch” e “Drive”, em três partes:
    - em teste: `serverMode` nos três lançadores, o dono semeado no `identity.db` (pessoas sintéticas `@acme.test`, `seedIdentity`), `auth` (`cookie`, `token`, `env`), `api(method, path, body, { as, signal })` e o motivo de não usar `fetch`, o 401 sem credencial, os verbos com `auth.env`, a configuração pela sessão e o 403 com o token;
    - no renderizador: `ui launch --server-mode`;
    - com `pnpm dev`: `dev:server --server-mode`, `dev:seed`, `DMZ_DEV_AS=member` e o aviso de que, depois do `dev:seed`, o `pnpm dev` usa o proxy do modo servidor até que se apague `dev-session.json`;
    - cita a catraca `fixture-mode-ratchet`;
  - `.claude/skills/verify-dmz/SKILL.md`: um parágrafo que manda as checagens novas para o modo servidor, apontando a seção.
- **Conferência,** na vaga de teste que o orquestrador liberou: `pnpm exec vitest run scripts/testing/verification-docs.test.ts --maxWorkers=2`, 6 de 6 (comandos, arquivos, testes, rotas `/api/config` e `/api/bots`, links e cabeçalhos citados existem), e `pnpm lint` exit 0.

### Tarefa 2.7: três pilotos

- **Pilotos:**
  - `server/bot-setup.e2e.test.ts` e `server/delete-bot-memory.e2e.test.ts` (os do experimento da Q313), por `launchVerificationServer(..., { serverMode: true })`;
  - `server/skill-rename-recovery.e2e.test.ts`, por `launchRestartableServer({ serverMode: true })`.
- **Escolha do terceiro** (aceita pelo orquestrador, desde que a 13-06 não o toque):
  - dos 9 testes que chamam `launchRestartableServer`, nenhum é citado no ledger da 13-06 (worktree `.claude/worktrees/2026-12-13-06-retirar-cloud`, branch no `ed66706f15`), e nenhum está entre os 28 arquivos que a branch dela já mudou desde a base;
  - escolhi este porque muda configuração administrativa (agora pela sessão do dono) e reinicia o servidor duas vezes: prova que a pessoa semeada no primeiro `start` continua valendo depois dos reinícios.
- **Mudança por arquivo:** o lançador recebe `serverMode`, os verbos levam `fixture.auth.env` e o `api()` local passa a chamar `fixture.api` no lugar do `fetch` cru. A mensagem de erro de status inclui o corpo da resposta. As asserções não mudaram.
- **Catraca:**
  - vermelho: com os três migrados, `keeps no file that moved to server mode or is gone` falha listando exatamente os três;
  - `DMZ_FIXTURE_RATCHET_WRITE=1` regenera a `STILL_LOCAL`, e o diff só tira esses três (439 → 436).
- **Verde, na vaga de teste concedida, com `--maxWorkers=2 --no-file-parallelism`:**
  - os três pilotos, 4 testes (o `skill-rename-recovery` roda com a biblioteca ligada e desligada);
  - `ci-workflow`, `fixture-mode-ratchet` e `file-size-ratchet`, 87 verdes e 1 pulado;
  - `pnpm lint` e `pnpm typecheck` exit 0.
- **`docker.yml` (EXP item 6, no commit `ci(servidor)` seguinte):** no passo da caixa real, os quatro `docker run` (`dmz-stock`, `dmz-required`, `dmz-box`, `dmz-checkfail`) ganham `-e DMZ_MODE=server -e DMZ_PUBLIC_URL=https://dmz.example.test`, e o passo, uma linha de comentário. `healthy()` e `engines()` continuam em `/api/health` e `/api/health/engines`, públicos no modo servidor segundo o experimento. Não provado aqui: Linux, Docker e a imagem real; fica para o CI do PR com `full-ci`. `ci-workflow.test.ts` passa com a mudança.
- **O PR do passo 2 não foi aberto:** espera a revisão do orquestrador.
