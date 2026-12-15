# Spec — Retirar a migração do Grok Bot

Mudança 2026-12-15-14 (remoção), no contexto Interface e desktop; toca Integrações e serviços auxiliares. Decisão: [decisions.md#grok-bot-sai](../../../changes/decisions.md#grok-bot-sai). O grilling são as perguntas e as decisões registradas nela. Plano: [2026-12-15-retirar-grok-bot.md](../plans/2026-12-15-retirar-grok-bot.md). Antecedentes:
- a [spec da 2026-12-09-10](../../integracoes-e-servicos/specs/2026-12-10-retirar-servicos-openmausbot.md), que retirou o serviço de apps conectados de que o conector dependia;
- a [spec da 2026-12-14-26](../../servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md), cujo passo 4a.5 retira `setup-import`.

Base: `main` em `3cbfe8d2`.

## Objetivo e experiência

Quem abre o app pela primeira vez deixa de ver o aviso "Migrar do Grok Bot". Configurações → Importar e exportar deixa de oferecer a migração e o conector "DmzBot MCP". A função veio do OpenMausBot e serve a quem usava o Grok Bot, que não é público deste produto. O conector está inerte desde a 2026-12-09-10: sem o serviço de apps conectados, a linha dele fica parada e diz que não há como ligar.

**Resultado observável:**
- Numa primeira abertura, depois das boas-vindas, nenhum aviso de migração aparece. A fila de avisos segue com os demais.
- Em Configurações → Importar e exportar:
  - "Trazer para cá" mostra só "Dos seus apps de IA";
  - a seção MCP não tem a linha "DmzBot MCP";
  - a busca por "grok bot" não leva a nenhuma dessas linhas.
- A página Anúncios não lista o item "Migrar do Grok Bot".
- `GET /api/setup-import/grok` e as demais rotas `grok*` deixam de existir: o pedido segue ao próximo handler, como qualquer caminho desconhecido sob `/api/setup-import`.
- A página `move-from-grok-bot` some do site de documentação, e `docs/analytics.md` deixa de listar `grok_move_popup`.

## Escopo

**Sai:**

| Área | O que sai |
| --- | --- |
| Aviso e anúncio | `GrokMovePopup`, o ramo `grok*` de `AppNotices`, `GROK_MOVE_NOTICE` em `src/lib/notices.ts` (constante e item de `NOTICES`), `GROK_MOVE_POPUP` em `notice-dialogs.ts`, a entrada do Grok em `BUILT_IN_ANNOUNCEMENTS`, a variante `modal` de `BuiltInAnnouncement` (`HistoryModal`, que só reabria esse aviso) e a marca `grok` (`HistoryMark`, `BUILT_IN_MARK`) |
| Importação | `GrokMoveDialog` (e a entrada dele em `lazy-screens.tsx` e `src/lib/crash-area.ts`), `GrokImportSection` em `ImportSettings.tsx`, `src/lib/grok-move.ts`, `shared/grok-import.ts`, `GrokBotMark` (com a reexportação em `ProviderIcons.tsx`) |
| Conector "DmzBot MCP" | `GrokConnector.tsx` (`GrokConnectorPart` em `ImportExportPage.tsx`), `server/grok-link.ts`, `server/grok-move-mcp.ts`, `shared/grok-link.ts`, `server/host/grok-handoff.ts` e a ligação dele no `server/index.ts` (`createGrokHandoff`, `grokHost`, `grokAssets`) |
| Rotas | `GET /api/setup-import/grok`, `GET`/`POST`/`DELETE /api/setup-import/grok/connector`, `POST /api/setup-import/grok/history` e `POST /api/setup-import/grok/assets` em `server/routes/setup-import.ts`, com a exceção de `GET /api/setup-import/grok` em `server/request-auth.ts` |
| Leitura do computador | `server/grok-local.ts` (inclusive `removeOldCursorSignIn`, por decisão), `server/grok-history.ts`, `server/grok-assets.ts`, `server/testing/grok-cache.ts` |
| Busca nas Configurações | as entradas `grok-move` e `dmzbot-mcp` de `settings-index.ts`, os sinônimos "grok" e "grok bot" de `page:transfer`, e a regeneração de `shared/settings-places.ts` |
| Desktop e scripts | `NO_MOVE_POPUP` em `electron/clean-workspace.mjs`; `NSDownloadsFolderUsageDescription` em `electron-builder.yml`; a chave do aviso no `STORAGE` de `scripts/bench-desktop.ts` e `scripts/bench-launch.mjs`, e nas prévias `rail-`, `threads-`, `sidebar-groups-` e `lend-automatically-preview.tsx`; o modo `grokMovePopup` de `threads-preview.tsx`; o `localStorage` de `scripts/testing/web-app-ui.e2e.test.ts` |
| Textos | as 94 chaves `grokMove.*` e as 4 `settings.import.grokTitle`, `grokSubtitle`, `grokLineChats` e `moveAction`, em `en.json`, `pt-br.json` e `source-hashes.json`; as menções a elas em `everyday-words.test.ts` e `pt-br-voice.test.ts` |
| Documentação | `apps/docs/content/docs/getting-started/move-from-grok-bot.mdx` e as entradas em `meta.json` e `index.mdx`; a linha `grok_move_popup` de `docs/analytics.md` e de `apps/docs/.../security/analytics.mdx`; as menções em `docs/announcements.md`; a exceção em `docs/contexts/provedores-e-ferramentas/context.md:88`; o parágrafo de `third_party/openmausbot/NOTICE` |
| Testes | os testes dos arquivos que saem e os casos que só cobrem o que sai nos testes que ficam |

**Fica, por decisão** ([#grok-bot-sai](../../../changes/decisions.md#grok-bot-sai)):
- **a rota genérica `/api/setup-import`** (GET e POST de "Dos seus apps de IA") e a linha `off("/api/setup-import/*")` da tabela de permissões: saem no passo 4a.5 da 2026-12-14-26;
- **a regra de backup de `grok-connector-key`** (`server/workspace-backup-policy.ts:73-74`) e os testes dela: o arquivo pode existir em dados antigos, e tirar a regra faria um segredo velho entrar em backups e envios. Apagar o arquivo é outra mudança;
- **o id `grok-move-2026-11` em `DESKTOP_NOTICES`** (`electron/desktop-prefs.mjs`), como retirado, como o `boat-credit-2026-11`. Uma página antiga que ainda grave o id continua aceita, e o teste dessa lista não muda;
- **os dados que a importação gravou nos bots**: bots, `memory/grok-bot-handover.md` e as conversas com a nota "From Grok Bot". São dados comuns deles;
- **a leitura da nota "From <app>, an app the person connected"** em `src/lib/webhook-message.ts` e o teste dela: as conversas antigas continuam mostrando de onde veio a tarefa.

**Fora do escopo:**
- apagar `grok-connector-key`, os ids de "visto" gravados (preferências do desktop, `localStorage`, registro de anúncios da conta) ou qualquer outro dado;
- a rota genérica de importação;
- o motor Grok, o Grok Build e as demais menções ao provedor xAI, que não são desta função;
- o histórico: `announcements/releases.json`, `docs/superpowers/`, `docs/plans/`, `docs/changes/` e ledgers ficam como estão.

**Restrições:** nenhuma dependência nova, nenhuma migração e nenhum dado lido, gravado ou apagado.

## Design

- **Retirada pura, sem comportamento novo.** Cada peça sai com quem a chama. A fila de avisos (`nextNotice`) só perde um candidato; os demais avisos mantêm a ordem e as condições de hoje.
- **Anúncios embutidos.** `BUILT_IN_ANNOUNCEMENTS` fica vazia. O tipo `BuiltInAnnouncement` e a variante de botões ficam, e a página continua lendo a lista. Saem a variante `modal` e a marca, que só existiam para reabrir este aviso. O feed de anúncios não muda.
- **Rotas.** `createSetupImportRoutes` deixa de reconhecer os caminhos `grok*`, que passam ao próximo handler como qualquer outro caminho que ela não conhece. A rota genérica e as recusas dela (só o dono, só no próprio computador) não mudam. A linha `off("/api/setup-import/*")` continua cobrindo a rota genérica, e a catraca de rotas não muda.
- **Servidor.** `server/index.ts` perde o import e os três argumentos do conector. `server/request-auth.ts` perde a exceção da leitura de Downloads. Nenhuma outra rota muda.
- **Configurações.** `ImportSettings` mantém "Dos seus apps de IA" e o bloco "Trazer para cá". `ImportExportPage` perde a seção MCP do conector. `shared/settings-places.ts` é regenerado, porque `settings-places.test` compara os dois.
- **Desktop.** Um workspace limpo deixa de marcar como visto um aviso que não existe mais (`hintsSeen` só com `met-chief-v1`). `DESKTOP_NOTICES` não muda.
- **Guarda da retirada.** Um teste novo, `scripts/testing/grok-bot-retired.test.ts`, no molde de `model-catalog-retired.test.ts` (2026-12-15-09), falha enquanto um nome da função existir fora das exceções. As exceções são: `docs/` (histórico e registro), `.superpowers/`, `announcements/releases.json`, as regras de backup do `grok-connector-key` e o id retirado em `desktop-prefs`. Ele cresce um caso por commit do plano.

## Interfaces e UX

- **Contratos que saem:**
  - as seis rotas `/api/setup-import/grok*`;
  - as ferramentas MCP do conector (`move_status`, `send_export`, `send_page`, `send_file`, `hand_off_task`, `task_status`) e o fio dele com o serviço (`/v1/grok-link`, `x-dmz-link-secret`, `/mcp/move/<id>`). O serviço do outro lado já não existe;
  - o formato de texto do `GROK_EXPORT_PROMPT`, lido só em memória;
  - o evento de analytics `grok_move_popup`.
- **Sem contrato novo, sem IPC novo.** O aviso usava o `desktop.seen` genérico, que fica.
- **Estados visuais:** Configurações → Importar e exportar fica sem a linha "Migrar do Grok Bot" e sem a seção "DmzBot MCP", e as demais linhas não mudam de lugar. A busca nas Configurações não acha os dois itens. Acessibilidade e tamanhos de tela não mudam.

## Segurança e operação

- **Superfície menor:**
  - sai a leitura da pasta Downloads e de um pedaço do cache do app Grok Bot (`grok-local.ts`), que o servidor fazia para o dono no próprio computador;
  - sai o MCP aberto a agentes de fora (`grok-move-mcp.ts`), que recebia texto não confiável;
  - sai a entrada de tarefas por handoff (`grok-handoff.ts`).
- **Backup:** a regra que deixa `grok-connector-key` fora de backups e envios fica. Sem ela, um segredo antigo poderia sair num backup.
- **Logs e métricas:** sai o evento `grok_move_popup`; nenhum outro evento muda.
- **Recuperação:** a mudança é só de código. Reverter o merge devolve a função, sem dado a restaurar.

## Verificação e mudança

- **Testes:**
  - a guarda da retirada, vermelha antes de cada commit e verde depois;
  - os casos de comportamento que o plano nomeia, na fila de avisos, na busca das Configurações e nas rotas de importação;
  - os testes do que fica passam sem edição, salvo imports, fixtures e os casos que só cobriam o que saiu.
- **Gate inteiro** (remoção): `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, `pnpm check:electron`, os testes tocados, `test:electron` e as catracas; PR com `full-ci`.
- **Conferência na tela:** primeira abertura sem o aviso; Configurações → Importar e exportar e a busca por "grok bot"; Anúncios sem o item.
- **Sem migração.** Funciona com dados antigos: um id de visto que sobrar é ignorado, e um `grok-connector-key` que exista fica intacto e fora dos backups.
- **Critérios de aceite:** os seis resultados observáveis acima; `git grep` por `GrokMove`, `GROK_MOVE_NOTICE`, `grokMove.`, `settings.import.grok`, `grok-link`, `grok-move-mcp`, `grok-handoff`, `grok-local`, `grok-history`, `grok-assets` e `grok-import` sem resultado fora das exceções da guarda.
- **Charters e registro:**
  - `docs/contexts/provedores-e-ferramentas/context.md` perde a exceção da linha 88;
  - o `context.md` de Interface e desktop não cita a função e não muda;
  - a linha da 2026-12-15-14 em `docs/changes/README.md` passa a `entregue` no fim.
  - Nenhuma ADR muda.
