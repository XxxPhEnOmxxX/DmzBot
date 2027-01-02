# 2027-01-02-07 — Plano: memória em grafo

**Situação:** aprovada pelo usuário em 2027-01-02.

[Spec](../specs/2027-01-02-studio-2-memoria-em-grafo.md). Fase 6, depois da 03, 04 e 05. Sem dependência nova, sem migração. TDD em cada tarefa; só testes focados, `pnpm typecheck`, `pnpm lint`, `pnpm i18n:check` e guardas de `src/`.

## Tarefas

**T1. Contrato e ligações** (R1, R3)
- `shared/memory-graph.ts`: `MemorySource = "bot" | "mine" | "unit"`; `MemoryNoteKind = "index" | "topic" | "log" | "archive" | "person" | "place" | "decision" | "term"`; `MemoryNote { id: string; source: MemorySource; title: string; kind: MemoryNoteKind; updatedAt: number; path?: string; entryId?: string }`; `MemoryLink { from: string; to: string; type: "link" | "mention" }`; `MemoryGraph { notes; links; sources: { source; writable: boolean }[]; truncated: boolean }`; `linkMention(text: string, title: string): string`.
- `server/memory-graph.ts`: `buildMemoryGraph(inputs: { source; id; title; aliases; kind; text; updatedAt }[]): Pick<MemoryGraph, "notes" | "links" | "truncated">`.
- Teste: `server/memory-graph.test.ts` › "resolve por apelido sem acento", "citação fora de colchetes", "nada liga comum a pessoal", "corta em 500".

**T2. Rotas** (R2, R4, A1, A2)
- `server/routes/memory-graph.ts` (novo): `createMemoryGraphRoutes(deps: { bot(id); mayReadCommon(auth, botId): boolean; ownLayer(auth, botId): string | null; teamMemory: Pick<TeamMemory, "list"> })`.
- `server/identity/route-permissions.ts` (linha `base`, antes de `/api/bots/:id/*`) e uma linha em `server/index.ts`.
- Teste: `server/routes/memory-graph.test.ts` › "outra pessoa não conta a camada pessoal", "responsável vê a comum", "sem acesso é 404", "setor com bots.manage ou pelo nível ligado na 14; só cuidar escreve" (`levelOf`, de `server/identity/person-resources.ts`).

**T3. Simulador** (R5, A5)
- `src/lib/memory-graph/sim.ts`: `createSim(nodes: SimNode[], links: SimLink[]): { step(): number; positions(): Float32Array; pin(id: string, x: number, y: number): void; release(id: string): void }`.
- Teste: `src/lib/memory-graph/sim.test.ts` › "esfria e para", "500 notas cabem no passo".

**T4. Janela** (R1, R3, R4)
- `src/components/studio/open/NodeModal.tsx`: propriedade `wide?: boolean`.
- `src/components/studio/memory-graph/MemoryGraphModal.tsx`, `GraphCanvas.tsx`, `NotePane.tsx`, `NoteList.tsx`; `src/lib/memory-graph/fetch.ts`.
- `src/components/studio/nodes/MemoryNode.tsx`: botão "Abrir grafo"; `src/locales/*`.
- Reaproveita `MemoryEditor`, `MemoryChanges` e `MemoryText`.
- Teste: `src/components/studio/memory-graph/MemoryGraph.dom.test.ts` › "clique mostra o texto", "Ligar salva com o hash lido", "fonte de cima não edita", "Lista pelo teclado".

**T5. Ao vivo** (R6, A6)
- `server/memory-journal.ts`: `onBotMemoryChange(listener): () => void`; ajustar `server/host/bot-authored.ts`.
- `server/studio/memory-activity.ts` (novo): emite `{ botId, source, path, action: "read" | "write" }` no evento de recurso da 03; chamado no `session-search` de `server/index.ts`.
- Teste: `server/studio/memory-activity.test.ts` › "camada pessoal só chega à pessoa"; no DOM, "nota lida acende".

**T6. Ligar sozinho** (R7, A7)
- `server/store.ts`: `memoryAutoLink?: boolean`; `server/routes/bot-patch.ts`; `server/workspace.ts` (`memoryRulesPrompt`); `server/memory-organize.ts` (`organizePrompt`); chave em `MemoryNode.tsx`.
- `server/memory-link-report.ts`: `linkReport(botId: string, since: number): { created: number; undone: number; broken: number; sample: { path: string; target: string }[] }`; `scripts/memory-link-report.ts` imprime.
- Teste: `server/workspace.test.ts` › "sem a chave o prompt não muda"; `server/memory-link-report.test.ts` › "conta desfeitas e quebradas".

**T7. Passar ao setor** (R8, A8)
- `server/skill-similar.ts`: `similarLearnedSkills(bots: { id; unitId? }[], manifestOf): { id: string; unitId: string; skills: { botId; name; sha256 }[] }[]`.
- `server/routes/skill-suggestions.ts`: GET, `POST .../share { botId, name, expectSha256 }`, `POST .../dismiss { id }`; `route-permissions.ts`.
- `src/components/studio/memory-graph/` não muda; `src/components/studio/SkillSuggestion.tsx` no painel do setor (da 04).
- Teste: `server/skill-similar.test.ts` › "sugere com 50% dos termos"; `server/routes/skill-suggestions.test.ts` › "membro não aprova", "nome usado é 409".

**T8. Documentos e entrega**
- `DESIGN.md` (10 e 18), charter, registro, ledger, relatório; capturas Midnight e Daylight, larga e estreita.
- Medição real só com o sim do usuário.

## Ordem e paralelo

T1 primeiro. Depois, em paralelo: T2, T3, T6 e T7. T4 depois de T2 e T3. T5 depois de T2 e da 03. T8 por último.

## Disputa com outras mudanças do Studio 2

| Arquivo | Com |
| --- | --- |
| `server/index.ts`, `server/identity/route-permissions.ts`, `src/locales/*` | todas, inclusive 09 |
| `MemoryNode.tsx`, `NodeModal.tsx` | 03, 04 |
| evento de recurso do mapa vivo | 03 (dona) |
| `server/store.ts`, `server/routes/bot-patch.ts` | 04, 05 |
| `server/workspace.ts`, memória de setor | 05 (herança) |
| `server/skill-library.ts`, painel do setor | 04, 05 |

## Efeitos

Arquivo novo de dispensas e um campo opcional no bot. Nenhum dado apagado. Commits e PR conforme `AGENTS.md`.
