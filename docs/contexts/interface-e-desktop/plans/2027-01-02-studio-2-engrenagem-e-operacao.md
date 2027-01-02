# 2027-01-02-06 — Plano: engrenagem, observabilidade e continuidade

**Situação:** proposta, espera a aprovação do usuário.

[Spec](../specs/2027-01-02-studio-2-engrenagem-e-operacao.md). Depende de 02, 03, 04 e 14, todas antes dela na `main`. TDD, testes focados, guardas de `src/` e catracas. Texto novo em `src/locales/en.json` e `pt-br` (`pnpm i18n:check`). Lógica em módulos novos; rota nova pede linha em `server/identity/route-permissions.ts`. Sem dependência, migração de tabela, provider real ou dado apagado por este plano.

## Tarefas

**Servidor**

- **T1** Fila. `shared/operations.ts`: `OperationKind = "channel"|"connection"|"automation-failed"|"automation-held"|"demand-overdue"|"demand-stalled"|"waiting"|"incomplete"|"tests"|"proposal"|"call-exhausted"`; `OperationLine { id: string; kind: OperationKind; why: string; name: string; since: number|null; severity: "problem"|"incomplete"; nodes: string[]; open: { page?: SettingsPageId; node?: string; thread?: string } }`; `OperationsView { lines: OperationLine[]; unavailable: OperationKind[] }`. `server/operations/queue.ts`: `OperationSource { kind; lines(viewer): OperationLine[] }`, `readOperations(viewer, sources): OperationsView`. Teste: `queue.test.ts`, “a source that fails is said, not emptied”.
- **T2** `server/operations/sources-channels.ts` (canais, incompletos), sobre `shared/channel-standing.ts`, `messengers.mayManage` e os `warnings` da leitura do Studio. Teste: `sources-channels.test.ts`, “only who may change it”.
- **T3** Conexões: `server/index.ts` troca `dataDir: null` por `DATA_DIR` em `createConnectionHealthHost` (sem `start()`); `server/host/connection-health-host.ts` expõe `broken(person?)`; `server/operations/sources-connections.ts`. Teste: `sources-connections.test.ts`, “a personal one shows to nobody else”, “a success clears it”.
- **T4** `server/operations/sources-automations.ts`: `routineHealthOf`, `automationView`, `pausedReason`, `mandates.pendings()`. Teste: `sources-automations.test.ts`, “a summary reader gets the name only”.
- **T5** `server/operations/sources-waiting.ts`: demandas (`demands/view.ts` `seen`), chamadas esgotadas da 14, caixa de entrada do leitor e `asks`; `sources-bots.ts`: rascunhos, testes e propostas da 04. Teste: `sources-waiting.test.ts`, “overdue only to a full reader”, “nothing with the single line off”.
- **T6** `server/routes/operations.ts`: `GET /api/operations` com ETag; `route-permissions.ts`; registro em `server/index.ts`. Teste: `operations.e2e.test.ts`, “per profile, and never a script token”.
- **T7** Resultados. `server/demands/store.ts`: `outcomes(since): { owner: string|null; unit: string|null; status: DemandStatus; createdAt: number; closedAt: number|null; reopened: boolean; toPerson: boolean }[]`. `server/operations/results.ts`; `shared/operations.ts`: `TeamResults { unit: string|null; name: string; done: number; returned: number; toPerson: number; medianMs: number|null }`, `ResultsView { off?: true; teams: TeamResults[] }`. Rota em `routes/operations.ts`. Testes: `results.test.ts`, “counts from events, nothing of a person”, “off says off”; `store.test.ts`.
- **T8** Suplente. `server/automation-alternates.ts`: `createAlternates(file) → { get(id): string|null; set(id, person|null, by): void; forget(id): void; awayUntil(person): number|null; setAway(person, until|null, by): void }`; `server/host/automation-alternate-host.ts`: `candidates(id): string[]`, `called(item): string|null`,  `authority.onRemoved` → `forget`. Teste: `automation-alternate-host.test.ts`, “gives no authority”, “a takeover clears it”, “no candidate for another’s private routine”.
- **T9** `server/routes/automation-alternate.ts` (`GET /api/automations/:id/alternate` → `{ person, candidates, can }`); operações `set_alternate` e `set_away` em `server/studio/apply.ts`, que serve a tela e a conversa; Auditoria. Teste: `automation-alternate.test.ts`, “who may set it”; `operations.test.ts`.
- **T10** `chain()` da 14 (`server/identity/person-links.ts`) ganha `skipped: "away"`. `server/host/automation-notices.ts`: avisa o suplente na pausa por autoridade e, ausente o responsável, na pendência (`server/host/mandate-host.ts`). Teste: `automation-notices.test.ts`, “the alternate hears the name only”.

**Tela**

- **T11** `src/lib/studio/operations.ts`, `use-operations.ts`: `signalPlaces(tree, drawn, lines): Map<string, { own?: Severity; inside: number }>`. Teste: `operations.test.ts`, “a closed unit tells what is inside”.
- **T12** Marcas em `src/components/studio/StudioNodeFrame.tsx`, `UnitNode.tsx`, `StudioList.tsx` e no canvas da 03. Teste: `StudioPage.signals.dom.test.ts`, “words, not colour alone”.
- **T13** `settings-pages.ts`, `settings-index.ts` (páginas `queue`, `results`; `gearPages(ctx)`, `accountPages(ctx)`), `SettingsNav.tsx`, `SettingsWindow.tsx`, `src/state/store.tsx`. Teste: `settings-permissions.test.ts`, “no page is lost for any profile” (A1).
- **T14** Engrenagem em `src/components/studio/StudioTopBar.tsx`; `SidebarProfileMenu.tsx` abre a conta; “Gerenciar setores” no nó; linhas das páginas divididas (`OverviewPage.tsx`, `BotsPage.tsx`, `DataPages.tsx`, `AccountPages.tsx`). Teste: `StudioTopBar.gear.dom.test.ts`.
- **T15** `src/components/settings/pages/QueuePage.tsx`, `ResultsPage.tsx` e o quadro no painel do setor. Teste: `QueuePage.dom.test.ts`, `ResultsPage.dom.test.ts`.
- **T16** Campos “Suplente” no painel da automação e “Ausente até” na pessoa, com “Responde por”. Teste: `AlternateField.dom.test.ts`.
- **T17** Gerar `shared/settings-places.ts` (`scripts/gen-settings-places.ts`); ADR 0021, `DESIGN.md` 2 e 18, charters; ledger e relatório.

## Ordem e paralelo

1. T1; depois T2 a T5 em paralelo; T6.
2. Em paralelo com o passo 1: T7; e T8 → T9, T10.
3. T11 → T12. T13 → T14. T15 e T16 depois das rotas.
4. T17 por último.

Cobertura: R1/A1 T13, T14 · R2/A2 T6, T14 · R3/A3, A4 T1 a T6, T15 · R4/A5 T11, T12 · R5/A6, A7 T7, T15 · R6/A8 T8 a T10, T16 · R7/A9 T13, T14.

## Arquivos que disputam com o Studio 2

| Arquivo | Com |
| --- | --- |
| `settings-index.ts`, `SettingsWindow.tsx`, `SidebarProfileMenu.tsx` | 02, 04, 08 |
| `StudioTopBar.tsx`, `StudioNodeFrame.tsx`, `UnitNode.tsx`, `StudioList.tsx` | 02, 03, 08, 14 |
| `server/studio/apply.ts`, `shared/studio.ts` | 03, 04, 05, 09, 14 |
| `server/demands/store.ts`, `host/automation-notices.ts` | 14 |
| `server/index.ts`, `route-permissions.ts`, locales, `DESIGN.md`, charters | todas |

## Entrega e efeitos

Um PR para a `main`, conforme `AGENTS.md`, com telas em Marinho e Marfim, larga e estreita, e dados de teste. Efeitos: dois arquivos no diretório de dados (`automation-alternates.json` novo; `connection-health.json` passa a ser gravado). A saída é o teste do usuário no ambiente de testes.
