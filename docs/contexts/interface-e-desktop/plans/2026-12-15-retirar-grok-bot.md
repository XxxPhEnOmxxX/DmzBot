# Plano — Retirar a migração do Grok Bot

> Uma sessão executora, quatro commits em sequência, cada um compilando e passando. O orquestrador revisa cada commit antes do seguinte. Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** tirar o aviso "Migrar do Grok Bot", a importação, o conector "DmzBot MCP" e as rotas `/api/setup-import/grok*`, sem mudar o resto do app e sem tocar em dados.

**Arquitetura aprovada:** a da [spec](../specs/2026-12-15-retirar-grok-bot.md), sem decisão nova aqui. Os pontos que ficam e as decisões vêm de [decisions.md#grok-bot-sai](../../../changes/decisions.md#grok-bot-sai). Um desvio volta à spec antes de continuar.

**Stack:** Node 24, TypeScript, React, Electron, Vitest e Oxlint. Nenhuma dependência nova.

**Base:** branch `dev/2026-12-15-14-retirar-grok-bot`, saída da `main` em `3cbfe8d2`. **Ordem:** antes do passo 4a da 2026-12-14-26, que depois só leva a rota genérica `/api/setup-import` (4a.5).

## Restrições globais

- **Escopo:** só o da spec. Um arquivo fora da tabela "Sai" da spec, ou em dúvida, não é apagado: o executor para e relata ao orquestrador.
- **Fica, com o motivo:**
  - a rota genérica `/api/setup-import` e a linha `off("/api/setup-import/*")`: são da 14-26, passo 4a.5, e servem a "Dos seus apps de IA";
  - a regra de backup de `grok-connector-key` e os testes dela (`server/workspace-backup-policy.ts:73-74`, `workspace-backup*.test.ts`): o arquivo pode existir em dados antigos e não pode ir a um backup;
  - o id `grok-move-2026-11` em `DESKTOP_NOTICES` (`electron/desktop-prefs.mjs`) e o teste dessa lista: um id retirado continua aceito, como o `boat-credit-2026-11`;
  - os dados que a importação gravou nos bots, e a leitura da nota "From <app>" em `src/lib/webhook-message.ts`, com o teste: as conversas antigas continuam legíveis.
- **Nenhum dado tocado:** nenhum arquivo de dados é lido, gravado ou apagado.
- **Teste primeiro:** cada commit começa por um caso da guarda `scripts/testing/grok-bot-retired.test.ts`, que falha enquanto a parte dele existe, e pelos casos de comportamento nomeados na tarefa. Os testes que só cobrem o que sai, saem junto. Os testes do que fica passam sem edição, salvo imports, fixtures e os casos que só cobriam o Grok.
- **Depois de cada commit**, com `--maxWorkers=2` e um servidor por vez:
  - `pnpm lint`, `pnpm typecheck` e `pnpm i18n:check`;
  - `pnpm vitest run <testes tocados>` e a guarda;
  - nos commits que tocam `electron/`, `pnpm check:electron` e `pnpm test:electron`.
- **Catracas:** a de rotas e a de tamanho não mudam (`server/index.ts` só encolhe; a de tamanho só desce, então o número fica até a próxima `tighten-ratchets`). A `fixture-mode-ratchet` não muda: nenhum arquivo da `STILL_LOCAL` sai.
- **Greps:** `git grep`, porque os worktrees em `.claude/worktrees/` têm cópias antigas do código.
- **Commits:** `tipo(contexto): resumo (2026-12-15-14)`, com a autoria do AGENTS.md e sem coautoria. O executor não faz push, não mexe no PR e não usa subagentes.
- **Dúvida fora do plano:** o executor para e a descreve ao orquestrador, com evidência.

## A guarda da retirada

Arquivo novo, `scripts/testing/grok-bot-retired.test.ts`, no molde de `scripts/testing/model-catalog-retired.test.ts` (2026-12-15-09): lê os arquivos rastreados por `git ls-files` e falha listando `arquivo: nome`. Fora da leitura ficam o próprio arquivo, `docs/`, `.superpowers/` e `announcements/releases.json`, que são histórico. Cada commit acrescenta um caso; o caso falha antes da implementação e passa depois.

| Caso (commit) | Falha enquanto |
| --- | --- |
| 1, interface | algum arquivo de `src/`, `scripts/testing/`, `electron/clean-workspace*` ou `src/locales/` nomeia `GrokMovePopup`, `GrokMoveDialog`, `GrokConnector`, `GrokBotMark`, `lib/grok-move`, `GROK_MOVE_NOTICE`, `GROK_MOVE_POPUP`, `grokMove.`, `settings.import.grok`, `grok_move_popup` ou `dmzbot-mcp`, ou se existe um dos arquivos `src/components/Grok*` e `src/lib/grok-move*` |
| 2, servidor | existe um arquivo `server/grok-*`, `server/host/grok-handoff*`, `server/testing/grok-cache*` ou `shared/grok-*`, ou algum arquivo fora das exceções nomeia `/api/setup-import/grok`, `grok-link`, `grok-move-mcp`, `grok-handoff`, `grok-local`, `grok-history`, `grok-assets`, `grok-import` ou `removeOldCursorSignIn` |
| 3, desktop e scripts | `grok-move-2026-11` aparece fora de `electron/desktop-prefs.mjs` e do teste dele, ou `electron-builder.yml` cita o Grok Bot |
| 4, documentação | existe `apps/docs/**/move-from-grok-bot.mdx`, ou algum arquivo de `apps/docs/` nomeia `move-from-grok-bot` ou "Grok Bot" |

`grok-connector-key` não está na lista de nomes, porque a regra de backup fica.

## Tarefas

### Tarefa 0: base e ledger
- [ ] Conferir que a branch parte de `3cbfe8d2` e que `git ls-files` ainda tem os arquivos da tabela "Sai" da spec. Se a `main` tiver mudado algum deles, o executor para e relata.
- [ ] Criar `.superpowers/sdd/2026-12-15-14-retirar-grok-bot/ledger.md` com a lista por arquivo (a da spec, conferida com `git ls-files`) e os vermelhos vistos antes, sem commit até o fim.

### Tarefa 1: a interface (commit 1)
**Arquivos:**
- saem `src/components/GrokMovePopup.tsx`, `GrokMoveDialog.tsx`, `GrokConnector.tsx` e `GrokBotMark.tsx`, e `src/lib/grok-move.ts`, todos com os testes;
- mudam:
  - `src/components/AppNotices.tsx`, `src/lib/notices.ts` e `src/components/notice-dialogs.ts`;
  - `src/lib/announcement-history.ts`, `src/components/announcements/AnnouncementsPage.tsx` e `src/components/ProviderIcons.tsx`;
  - `src/components/ImportSettings.tsx` e `src/components/settings/pages/ImportExportPage.tsx`;
  - `src/components/settings/settings-index.ts`, `src/components/lazy-screens.tsx` e `src/lib/crash-area.ts`;
  - as prévias `scripts/testing/{rail,threads,sidebar-groups,lend-automatically}-preview.tsx` e o `localStorage` de `scripts/testing/web-app-ui.e2e.test.ts`;
  - `electron/clean-workspace.mjs`: `NO_MOVE_POPUP` sai de `hintsSeen`; o caso de `clean-workspace.node-test.mjs:277-282`, que lê `GROK_MOVE_NOTICE` em `notices.ts`, sai com ele;
  - `src/locales/en.json`, `pt-br.json` e `source-hashes.json` (as 98 chaves), `src/locales/everyday-words.test.ts` e `pt-br-voice.test.ts`;
  - `docs/analytics.md` e `apps/docs/content/docs/security/analytics.mdx`, sem a linha `grok_move_popup`: `analytics-docs` exige que as duas páginas listem exatamente os eventos que o app manda;
  - `shared/settings-places.ts`, regenerado de `settings-places.ts` (`settings-places.test` compara os dois);
  - os testes que ficam: `AppNotices`, `ImportSettings`, `SettingsWindow`, `settings-index`, `notices`, `announcement-history`, `AnnouncementsPage` e `lazy-screens`.

**Teste vermelho:**
- o caso 1 da guarda;
- em `src/lib/notices.test.ts`, "the queue offers no Grok Bot move": `NOTICES` não contém `grok-move-2026-11`;
- em `src/components/settings/settings-index.test.ts`, a busca por "grok bot" não acha `grok-move` nem `dmzbot-mcp`.

Esperado antes: FAIL nos três.

**Implementação mínima:**
- tirar as peças e os ramos;
- `BUILT_IN_ANNOUNCEMENTS` fica vazia, e a variante `modal` e a marca `grok` saem do tipo e da página;
- o bloco "Trazer para cá" fica com "Dos seus apps de IA".

**Critérios observáveis:**
- a fila de avisos de `AppNotices.test` passa com os outros avisos na ordem de hoje;
- `SettingsWindow.test` acha o bloco "bring-in" sem `data-import-section="grok"`;
- `AnnouncementsPage.test` lista só os itens do feed.

**Verificação:** `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, os testes tocados, `analytics-docs`, `settings-places.test`, `check:electron` e `test:electron` (`clean-workspace`).

**Commit:** `refactor(interface): o aviso, a importação e o DmzBot MCP do Grok Bot saem da interface (2026-12-15-14)`.

### Tarefa 2: o servidor e `shared/` (commit 2)
**Arquivos:**
- saem `server/grok-link.ts`, `grok-move-mcp.ts`, `grok-local.ts`, `grok-history.ts` e `grok-assets.ts`, `server/host/grok-handoff.ts`, `server/testing/grok-cache.ts`, `shared/grok-import.ts` e `shared/grok-link.ts`, com os testes, inclusive `server/grok-move.test.ts`;
- mudam:
  - `server/routes/setup-import.ts`: sem as constantes `GROK_*_PATH`, os ramos `grok*`, `grokHost`, `grokMove`, `grokAssets` e `removeOldCursorSignIn`;
  - `server/routes/setup-import.test.ts`: saem os 10 casos do Grok e o de `removeOldCursorSignIn` (:162); ficam os 3 da rota genérica (:169, :184, :207);
  - `server/index.ts:232` e `:11880`;
  - `server/request-auth.ts:780-781` e o caso de `server/request-auth.test.ts:213` que lista `GET /api/setup-import/grok`;
  - `third_party/openmausbot/NOTICE`, sem o parágrafo da adaptação.

**Teste vermelho:**
- o caso 2 da guarda;
- em `server/routes/setup-import.test.ts`, "leaves the Grok Bot paths to the next handler": `GET /api/setup-import/grok`, `GET /api/setup-import/grok/connector` e `POST /api/setup-import/grok/history` caem em `PASS`, como o caso de hoje "leaves other paths to the next handler".

Esperado antes: FAIL nos dois.

**Implementação mínima:** tirar os módulos e os ramos. `createSetupImportRoutes` mantém o GET e o POST genéricos, com as mesmas recusas.

**Critérios observáveis:**
- os casos da rota genérica passam sem edição: só o dono no próprio computador, busca por nome, POST só com os tipos pedidos;
- `route-permission-ratchet`, `route-gate.test` e `request-auth*.test` passam;
- `workspace-backup*.test` passa, com a regra do `grok-connector-key`.

**Verificação:** `pnpm lint`, `pnpm typecheck`, os testes tocados, `route-permission-ratchet`, `index-route-ratchet`, `internal-route-ratchet`, `file-size-ratchet` e `layer-import-ratchet`.

**Commit:** `refactor(integracoes): o conector, o handoff e as rotas do Grok Bot saem do servidor (2026-12-15-14)`.

### Tarefa 3: desktop e scripts (commit 3)
**Arquivos:**
- `electron-builder.yml:140`: sai `NSDownloadsFolderUsageDescription`, que só explicava a busca do arquivo do Grok Bot em Downloads;
- `scripts/bench-desktop.ts:52` e `scripts/bench-launch.mjs:102`: sai `"grok-move-2026-11"` do `STORAGE`;
- `electron/desktop-prefs.mjs:16`: só um comentário dizendo que o id está retirado e por que fica; a lista não muda.

**Teste vermelho:** o caso 3 da guarda. Esperado antes: FAIL.

**Critérios observáveis:**
- `desktop-prefs.node-test.mjs` passa sem edição: o id continua aceito e um id desconhecido continua descartado;
- a guarda acha `grok-move-2026-11` só em `desktop-prefs`.

**Verificação:** `pnpm lint`, `pnpm typecheck`, `check:electron`, `test:electron` e a guarda. A conferência do instalador do Windows é do CI.

**Commit:** `chore(plataforma): o Grok Bot sai do instalador e dos scripts de medida (2026-12-15-14)`.

### Tarefa 4: documentação e charters (commit 4)
**Arquivos:**
- sai `apps/docs/content/docs/getting-started/move-from-grok-bot.mdx`;
- mudam:
  - `apps/docs/content/docs/getting-started/meta.json` e `apps/docs/content/docs/index.mdx:47`;
  - `docs/announcements.md:164`, `:168` e `:277`: o Grok Bot sai dos exemplos da fila e da lista do app;
  - `docs/contexts/provedores-e-ferramentas/context.md:88`: sai a exceção do conector;
  - `docs/verification/onboarding.md:108`: só se citar teste que saiu. A receita cita `server/routes/setup-import.test.ts`, que fica.

**Teste vermelho:** o caso 4 da guarda. Esperado antes: FAIL.

**Critérios observáveis:**
- `verification-docs.test.ts` e `analytics-docs.test.ts` passam;
- o build do site (`apps/docs`), se o CI o roda, não acha link quebrado;
- `git grep -n -i "grok bot" -- docs/contexts docs/announcements.md apps/docs` só acha o histórico.

**Commit:** `docs(interface): o Grok Bot sai da documentação e dos charters (2026-12-15-14)`.

### Tarefa 5: conferência na tela
Em `pnpm dev:server --server-mode`, com `DMZ_DATA_DIR` numa pasta temporária, mais `pnpm dev:seed` e `pnpm dev`, ou por `control-dmz ui`, na `main` (antes) e na branch (depois):
- [ ] primeira abertura depois das boas-vindas: antes o aviso aparece; depois nenhum aviso de migração;
- [ ] Configurações → Importar e exportar: depois, sem "Migrar do Grok Bot" e sem "DmzBot MCP", e "Dos seus apps de IA" no lugar;
- [ ] busca nas Configurações por "grok bot": depois, sem esses itens;
- [ ] Anúncios: depois, sem o item do Grok Bot.

Os prints e o que foi visto vão ao ledger. O desktop no Windows fica para o CI e para o teste do usuário.

### Tarefa 6: fechamento
- [ ] Ledger com:
  - o que saiu, conferido com `git ls-files`;
  - os vermelhos vistos antes;
  - os verdes de cada commit;
  - o que ficou, com o motivo;
  - os desvios.
- [ ] Relatório em `.superpowers/sdd/2026-12-15-14-retirar-grok-bot/report.md` pelo modelo `docs/contexts/_templates/report.md`.
- [ ] A linha da 2026-12-15-14 em `docs/changes/README.md` passa a `entregue`, com o commit.
- Ledger, relatório e linha vão num commit `docs(sdd): ledger e relatório da retirada do Grok Bot (2026-12-15-14)`, antes de o PR ficar pronto.

## Efeitos e segurança

- **Dados:** nenhum lido, gravado ou apagado. O que fica gravado continua como está: `grok-connector-key`, os ids de "visto" e o que a importação gravou nos bots. Uma exclusão seria outra mudança, com alvo nomeado e backup conferido (AGENTS.md, "Remoção").
- **Migrações, serviços, dependências e plugins:** nenhum.
- **Contratos que saem:** as seis rotas `/api/setup-import/grok*`, as ferramentas MCP do conector, o fio com o serviço já retirado e o evento `grok_move_popup` (spec, "Interfaces e UX").
- **Segurança:** saem a leitura de Downloads e do cache do app Grok Bot, o MCP aberto a agentes de fora e a entrada de tarefas por handoff. A regra que deixa `grok-connector-key` fora de backups fica.
- **Git:** commits locais na branch; o executor não faz push. Push, PR e merge seguem o AGENTS.md e `docs/changes/pull-requests.md`, pelo orquestrador.
- **Subagentes:** nenhum.

## Verificação e entrega

- **Por commit:** os testes focados e a guarda, como em cada tarefa.
- **Gate local inteiro (remoção):**
  - `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` e `pnpm check:electron`;
  - `pnpm vitest run` dos arquivos tocados e dos que importam os módulos mudados, com `src/locales/`, `scripts/testing/` (catracas, `analytics-docs`, `verification-docs` e a guarda) e `--maxWorkers=2`;
  - `pnpm test:electron` com `--test-concurrency=2`.
  - A suíte inteira roda no GitHub Actions, no PR com `full-ci`.
- **Revisão do diff:** `git diff 3cbfe8d2..HEAD --stat` só com os arquivos da spec. O Code Review confere commit a commit.
- **Entrega:** o PR segue `docs/changes/pull-requests.md` (rascunho, Code Review e fila). O executor não marca pronto nem põe `full-ci`. Ledger, relatório e a linha `entregue` são commitados na branch antes do pronto. A saída é o teste funcional do usuário no ambiente funcional.
