# Ledger — 2026-12-15-14, retirar a migração do Grok Bot

Plano: docs/contexts/interface-e-desktop/plans/2026-12-15-retirar-grok-bot.md
Base: 3cbfe8d2. Sessão executora; o orquestrador é `exec-16-01`.

## Andamento

- Tarefa 1: c92061b9. Tarefa 2: f5807a81. O merge anterior da main é d3c56818.
- 2026-12-16, merge da origin/main (1827e013) em a98c4a3f: sem conflito, `git show --remerge-diff` vazio. A main mudou, entre os arquivos da tabela "Sai", server/index.ts, en.json, pt-br.json, source-hashes.json e everyday-words.test.ts (14-18 e 14-20), sem tocar no que sai e sem linha com "grok" fora de docs/. A guarda passou 2/2 depois do merge. Relatado e conferido pelo orquestrador, que liberou a tarefa 3.
- 2026-12-16, tarefa 3: baad6cfc, revista e aprovada pelo orquestrador.
  - Desvio aceito: a guarda também deixa `grok-move-2026-11` em src/lib/notices.test.ts, que afirma que o id fica em DESKTOP_NOTICES e fora de NOTICES e MUST_ACT, como a spec manda (o plano só previa desktop-prefs e o teste dele).
  - Falha de ambiente aceita, anterior à mudança: electron/use-my-mac.node-test.mjs:286 (HOME_OR_ROOT). Suíte `node --test --test-concurrency=2`: 2578 testes, 2565 passam, 1 falha, 12 pulados. Arquivo isolado: 21/22. Isolado com TMPDIR numa subpasta: 22/22. Causa: o teste empresta tmpdir() e o /tmp desta VM é um tmpfs montado. Teste e módulo iguais aos da origin/main; sem correção aqui.
- 2026-12-16, tarefa 4: 21197a34, revista e aprovada.
  - Observação fora do escopo, aceita: settings.pinnedCircles.subtitle (en e pt-br) ainda compara a aparência com o "Grok Bot", e o glossário de docs/localization-pt-br.md:213 lista o nome. A busca por "grok bot" pode achar essa opção; a spec só exige que não leve às linhas retiradas.
  - O build do site (apps/docs) não rodou aqui; fica para o .github/workflows/docs.yml no PR.
- 2026-12-16, tarefa 5, conferência na tela (antes: origin/main 1827e013; depois: branch 21197a34). Cópias por `git archive` em /var/tmp/dmz-1514-tela, cada uma com `pnpm install --frozen-lockfile --offline --ignore-scripts` (o node_modules deste worktree é um link para o do worktree 13-06), DMZ_DATA_DIR e HOME temporários, portas 18799/15199, anúncios do feed desligados, um servidor por vez, navegador agent-browser 0.45.0 do harness. Prints em /var/tmp/dmz-1514-tela/shots; as cópias e os dados foram apagados.
  - Primeira abertura depois das boas-vindas (servidor e local): antes, o aviso "Move from Grok Bot"; depois, nenhum aviso, também numa segunda abertura no modo servidor.
  - Configurações → Importar e exportar: depois, sem "DmzBot MCP" e sem "Move from Grok Bot"; "From your AI apps", "Import backup" e "Export full backup" continuam.
  - Busca "grok bot": depois, "Nothing matches". "dmzbot mcp": nada. "grok": só "xAI API key" (motor, fora do escopo). "move from": "Bring things in" e "Import & export".
  - Anúncios: antes, o item "Move from Grok Bot"; depois, "Nothing has been announced here yet."
  - Midnight e Daylight, 1440×900 e 390×844, para o que mudou.
  - Desvio do plano: a página Importar e exportar não existe no modo servidor (settings-index.ts, `when: ctx.identity !== true`), antes e depois. Ela e a busca foram conferidas no modo local (`pnpm dev:server` sem --server-mode, o padrão do `control-dmz ui`), com dados temporários.
- 2026-12-16, tarefa 5 revista e aprovada pelo orquestrador (abriu os prints after-01 a after-04).
  - Desvio aceito: Importar e exportar não existe no modo servidor; vale a conferência no modo local.
  - Correção da observação da tarefa 4: na tela, a busca "grok bot" não achou a opção de círculos fixados ("Nothing matches").
  - Achado fora do escopo, sem mudança nova: duas setas de voltar em Anúncios a 390px. O orquestrador leva ao usuário.
  - O node_modules deste worktree é um link para o do worktree 13-06; o pnpm-lock.yaml é idêntico nos dois (conferido pelo orquestrador com cmp). O vitest desta sessão escreveu cache em node_modules/.vite de lá.

## O que saiu

A guarda scripts/testing/grok-bot-retired.test.ts confere as sobras por caso. Arquivos apagados, nenhum ainda em `git ls-files` (28):

  - apps/docs/content/docs/getting-started/move-from-grok-bot.mdx
  - server/grok-assets.ts
  - server/grok-history.test.ts
  - server/grok-history.ts
  - server/grok-link.test.ts
  - server/grok-link.ts
  - server/grok-local.test.ts
  - server/grok-local.ts
  - server/grok-move-mcp.test.ts
  - server/grok-move-mcp.ts
  - server/grok-move.test.ts
  - server/host/grok-handoff.test.ts
  - server/host/grok-handoff.ts
  - server/testing/grok-cache.ts
  - shared/grok-import.test.ts
  - shared/grok-import.ts
  - shared/grok-link.test.ts
  - shared/grok-link.ts
  - src/components/GrokBotMark.test.ts
  - src/components/GrokBotMark.tsx
  - src/components/GrokConnector.test.ts
  - src/components/GrokConnector.tsx
  - src/components/GrokMoveDialog.test.ts
  - src/components/GrokMoveDialog.tsx
  - src/components/GrokMovePopup.test.ts
  - src/components/GrokMovePopup.tsx
  - src/lib/grok-move.test.ts
  - src/lib/grok-move.ts

## Vermelhos e verdes por commit

- c92061b9. Vermelho: guarda caso 1 (79 achados), notices.test (1), settings-index.test (8), 10 falhas. Verde: typecheck, lint, i18n:check, check:electron, 31 arquivos vitest, node --test de clean-workspace e desktop-prefs 58/58.
- f5807a81. Vermelho: guarda caso 2 (63 achados), setup-import.test "leaves the Grok Bot paths" (GET /grok respondeu 200). Verde: typecheck, lint, i18n:check, 24 arquivos vitest, 602 testes.
- baad6cfc. Vermelho: guarda caso 3 (bench-desktop.ts, bench-launch.mjs, electron-builder.yml), 1 falha, 2 passam. Verde: guarda 3/3, lint, typecheck, i18n:check, check:electron (489 módulos); test:electron como registrado na tarefa 3.
- 21197a34. Vermelho: guarda caso 4 (mdx, meta.json, index.mdx), 1 falha, 3 passam. Verde: guarda, verification-docs e analytics-docs 23/23; lint, typecheck, i18n:check.

## O que ficou, e por quê (spec)

- A rota genérica /api/setup-import: fica para o passo 4a.5 da 2026-12-14-26.
- A regra de backup de grok-connector-key (server/workspace-backup-policy.ts): a chave pode existir numa pasta de dados e não pode entrar no backup.
- O id grok-move-2026-11 em DESKTOP_NOTICES.
- Os dados já importados para os bots e a leitura da nota "From <app>" em src/lib/webhook-message.ts.
- Tudo do motor xAI, do Grok Build e da voz: fora do escopo.

## Gate local (tarefa 6, HEAD 21197a34, 2026-12-16)

- pnpm lint, typecheck, i18n:check, check:electron: exit 0.
- Decisão do usuário (2026-12-16), relatada pelo orquestrador: "Esses testes locais está demorando demais rode eles no github actions". Dispensa a parte "arquivos que importam os módulos mudados" do gate local; a cobertura é o CI do PR com full-ci.
- Rodada incompleta 1, `vitest related` sobre os arquivos mudados, --maxWorkers=2: começou 13:12:15, encerrada depois de cerca de 1 h a pedido do orquestrador. Vista 1 falha: server/browser/service.test.ts, "a failed erase reaches the caller…".
  - Isolado: 1 failed, 46 passed (47). Teste e módulo iguais aos da origin/main (blobs 7081d194 e 9a3eda2f). Causa: o teste faz chmod 500 para o erase falhar; a sessão é uid 0, e rm de arquivo em pasta 500 funciona; o erase apaga a pasta e o chmod final dá ENOENT. Não rodado como usuário sem root.
- Rodada incompleta 2, seleção focada (244 arquivos de teste, src/locales/ e scripts/testing/), --maxWorkers=2: começou 14:13:33, encerrada depois de cerca de 20 min pela decisão acima. Vistas 8 falhas: scripts/testing/update-runner.test.ts (2) e scripts/testing/deploy-update-podman.test.ts (6). Não classificadas na VM; arquivos não tocados pela mudança (mesmo blob em HEAD e origin/main); o CI do PR decide.
- Testes alterados pela branch (.test.ts) e src/locales/, --maxWorkers=2: 31 arquivos passam, 1 pulado; 525 testes passam, 1 pulado, 3 todo; exit 0. O pulado é scripts/testing/web-app-ui.e2e.test.ts, que exige DMZ_UI_E2E=1 e não está na lista do job de tela do ci.yml.
- node --test electron/clean-workspace.node-test.mjs: 30/30.
- test:electron inteiro: não repetido; vale o da tarefa 3 (2578, 2565 passam, 1 falha de ambiente, 12 pulados), porque `git diff baad6cfc HEAD -- electron` é vazio.
- A origin/main avançou para 0fb0049c (16-01) depois do gate começar; não foi trazida aqui, o orquestrador traz na publicação.
