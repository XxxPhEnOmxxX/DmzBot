# Ledger — 2026-12-14-26 Retirar o modo local

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md) · [Grilling](grilling.md) · [ADR 0016](../../../docs/architecture/decisions/0016-somente-modo-servidor.md)

## Passo 2 — fixture e desenvolvimento

Branch: `dev/2026-12-14-26-p2-fixture` (worktree `.claude/worktrees/2026-12-14-26-p2-fixture`), saída da `main` local `bfd394477a`, com a 2026-12-13-05 mergeada (PR #50, `2d7a35d384`). Corre em paralelo com a 2026-12-13-06 (Q337), com a divisão de arquivos do [mapa de conflitos](../../../docs/changes/decisions.md#mapa-de-conflitos-13-06-e-passo-2).

| Tarefa | Commit | Vermelho / verde / desvios |
| --- | --- | --- |
| 2.1 | este commit | Ver “Tarefa 2.1” abaixo. |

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
