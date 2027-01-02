# 2027-01-02-04 — Plano: catálogo, Biblioteca, teste e aprendizagem

**Situação:** proposta, espera a aprovação do usuário.

[Spec](../specs/2027-01-02-studio-2-catalogo-e-biblioteca.md). Stack oficial, sem dependência nova. TDD com drivers falsos; migração só aditiva; nenhum serviço real, salvo a prova de U5 com o sim do usuário. Depende da 02 e da 03 na `main`. Quatro entregas, cada uma com branch `dev/2027-01-02-04-<parte>`, PR, gate e ledger próprios.

Toda tarefa de tela inclui `src/locales/{en,pt-br,source-hashes}.json`, `pnpm i18n:check`, guardas de `src/` e capturas em Marinho e Marfim, larga e estreita. Toda rota nova ganha linha em `server/identity/route-permissions.ts` e passa nas catracas.

## E1 — “+” e estado incompleto

**T1. Bot incompleto** (R2, A2). `server/store.ts`, `server/host/bot-holds.ts`, `server/server-lines.ts`, `server/routes/bots-create.ts`, `shared/wire.ts`. Interface: `BotRecord.draft?: true`; `BotHolds.draftOf(botId): boolean`. Testes: `server/host/bot-holds.draft.test.ts`, `server/bot-draft.e2e.test.ts` (conversa, rotina, canal, repasse, sala).

**T2. Rascunhos** (R2, A3). `server/studio/drafts.ts`, `server/routes/studio-drafts.ts`. Interface: `StudioDraft = { id: string; kind: "mcp"|"app"|"channel"|"automation"|"skill"|"info"; name: string; node: string; by: string; at: number }`. Teste: `server/studio/drafts.test.ts`.

**T3. Prontidão na leitura.** `server/studio/structure.ts`, `server/studio/view.ts`, `server/studio/readiness.ts`, `packages/phone-protocol/src/studio.ts`. Interface: `{ ready: boolean; missing: StudioMissing[] }`, `StudioMissing = "description"|"tests"|"sign-in"|"pairing"|"enable"|"details"`. Teste: `server/studio/readiness.test.ts`.

**T4. Catálogo e ativar** (R1, A1). `server/studio/catalog.ts`, `server/routes/studio.ts`, `server/studio/activate-operations.ts`, `server/studio/operations.ts`. Interface: `StudioCatalogEntry = { group: "structure"|"link"|"capability"|"tool"|"skill"|"info"|"channel"|"automation"|"model"; id: string; name: string; existing: boolean; note?: string }`; operação `activate_bot { bot: string }`, sem a regra de teste até a T9. Testes: `server/studio/catalog.test.ts`, `server/studio/activate-operations.test.ts`.

**T5. Tela.** `src/components/studio/catalog/{CatalogPanel,DraftCard,IncompleteBanner}.tsx`, `src/lib/studio/catalog.ts`, `StudioPage.tsx`, `NodeMenu.tsx`, `StudioList.tsx`; formulários reaproveitados de `PluginsPanel.tsx`, `bot-settings/`, `studio/channels/`. Testes: `catalog/CatalogPanel.dom.test.ts`, `catalog/IncompleteBanner.dom.test.ts`.

Ordem: T1, T2 e T4 em paralelo; T3 depois de T1 e T2; T5 por último.

## E2 — Teste antes de ativar

**T6. Exemplos.** `server/bot-tests/store.ts`, `shared/bot-tests.ts`. Interface: `BotExample = { id: string; input: string; expect: string }`; `BotTestResult = { example: string; verdict: "pass"|"fail"|"inconclusive"; answer: string; reason: string; at: number; stamp: string }`. Teste: `server/bot-tests/store.test.ts`.

**T7. Rodada isolada** (R3, A4). `server/bot-tests/run.ts`, `server/side-jobs.ts` (`"bot-test"` em `SideJob`, `generateText` ou `generateMemoryText`, própria instância), montagem do texto em `server/bot-tests/prompt.ts`. Interface: `runBotTests(botId, by): Promise<BotTestResult[]>`; `stampOf(botId): string`. Teste: `server/bot-tests/run.test.ts` (nenhuma ferramenta, envio ou escrita; juiz ilegível; texto hostil no esperado e na resposta).

**T8. Rotas e rodada após mudança** (R4, A6). `server/routes/bot-tests.ts`, `server/bot-tests/watch.ts`, `server/index.ts`. Interface: `POST /api/bots/:id/tests/run → 202`; `afterImportantChange(botId)`, com agrupamento. Testes: `server/routes/bot-tests.test.ts`, `server/bot-tests/watch.test.ts`.

**T9. Ativar exige teste** (A5, conforme U2). `server/studio/activate-operations.ts`, `readiness.ts`, `src/components/studio/catalog/BotTests.tsx`. Testes: `activate-operations.test.ts`, `BotTests.dom.test.ts`.

Ordem: T6, T7, T8, T9.

## E3 — Biblioteca

**T10. Leitura** (R5, A7). `server/library/list.ts`, `server/routes/library.ts`, `shared/library.ts`. Interface: `LibraryItem = { kind: "tool"|"skill"|"info"|"channel"|"automation"|"model"; id: string; name: string; state: "ok"|"incomplete"|"problem"|"stopped"|"archived"; origin: "here"|"import"|"organisation"|"learned"|"builtin"; usedBy: { id: string; name: string }[]; versions: number; owner: string | null; can: LibraryAction[] }`. Teste: `server/routes/library.test.ts`, comparando com as rotas de hoje por perfil e procurando segredo no corpo.

**T11. Versões** (A8). `server/library/versions.ts` e os pontos de escrita: `server/skills.ts`, `server/skill-library.ts`, `server/routes/mcp-servers.ts`, `server/routes/routines.ts`, `server/routes/event-channels.ts`, `server/routes/messengers.ts`, `server/routes/bot-presets.ts`. Interface: `keepVersion(kind, id, definition, by)`; `restoreVersion(kind, id, version, seen)`. Teste: `server/library/versions.test.ts` (sem segredo; 20 últimas).

**T12. Dono, arquivar, apagar, propor** (A7, A9). `server/library/manage.ts`, `server/library/owners.ts`, `server/routes/library.ts`. Interface: `mayManage(person, item)`; `archive`, `unarchive`, `propose`, `approve`. Teste: `server/library/manage.test.ts`.

**T13. Tela.** `src/components/library/{LibraryDialog,LibraryList,LibraryItemPanel}.tsx`; reaproveita `SkillsSection.tsx`, `TeamLibraryPanel.tsx`, `PluginsPanel.tsx`; entradas em `CompanyNode.tsx`, `StudioSearch.tsx`, `CatalogPanel.tsx`. Teste: `library/LibraryDialog.dom.test.ts`.

Ordem: T10 e T11 em paralelo; T12; T13 (pode começar após T10).

## E4 — Aprendizagem

**T14. Nível** (R6, A10). `server/identity/db.ts` (coluna `org_units.learning`), `server/identity/org.ts`, `server/store.ts`, `server/config.ts`, `server/skill-learning.ts`, `server/studio/learning-operations.ts`. Interface: `LearningLevel = "off"|"propose"|"auto"`; `learningOf(botId): { level: LearningLevel | null; from: "bot"|"unit"|"company"|null }`. Teste: `server/skill-learning.test.ts`.

**T15. Aplicar o nível.** `server/host/skill-review-host.ts`, `server/routine-review-gate.ts`, `server/skill-curator/host.ts`. Testes: `skill-review.e2e.test.ts`, `routine-review-gate.test.ts`, `skill-curator/host.test.ts`.

**T16. Reverter e passar ao setor** (A11). Requer T7 e T12. `server/bot-tests/watch.ts`, `server/skill-learning.ts`, `server/library/manage.ts`. Testes: `server/bot-tests/revert.test.ts`, `server/library/manage.test.ts`.

**T17. Tela.** `src/components/studio/catalog/{LearningControl,LearnedSkill}.tsx`, filtro Aprendidas na Biblioteca; tokens de 7 dias pelo registro de uso (conferir em `server/side-jobs.ts` se o trabalho `skill-review` é separável; se não for, parar e levar a alternativa). Teste: `LearnedSkill.dom.test.ts`.

**T18. Prova e padrão** (U4, U5). Com o sim, prova com o Claude real em ambiente isolado; aprovada, o padrão da U4 e a limpeza ligada em `server/config.ts` e `docs/feature-flags.md`. Teste: `server/config.test.ts`.

Ordem: T14, T15, depois T16 e T17 em paralelo; T18 por último.

## Paralelo e disputa

E1 primeiro. E2 e E3 podem andar juntas depois dela. E4 precisa de T7, T11 e T12.

Disputam com outras mudanças do Studio 2:

- `packages/phone-protocol/src/studio.ts`, `server/studio/{view,structure,operations}.ts`: 03, 05, 14.
- `src/components/studio/{StudioPage,StudioList,NodeMenu,CompanyNode}.tsx`: 02, 03, 05, 06, 08, 14.
- `server/identity/db.ts`, `server/identity/org.ts`: 05, 09, 14.
- `server/index.ts`, `route-permissions.ts`, catálogos de idioma, `DESIGN.md`: todas.

## Fecho de cada entrega

Testes focados e vizinhos, `pnpm lint`, `pnpm typecheck`, gate conforme o `AGENTS.md` e o roadmap, revisão do diff, charter, ADR, ledger e relatório. Nenhuma entrega exclui dado existente.
