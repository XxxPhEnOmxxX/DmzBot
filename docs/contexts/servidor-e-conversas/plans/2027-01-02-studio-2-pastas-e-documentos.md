# 2027-01-02-09 — Plano: pastas por setor e base de documentos

**Situação:** aprovada pelo usuário em 2027-01-02.

[Spec](../specs/2027-01-02-studio-2-pastas-e-documentos.md). Fase 6, depois da 03 e da 05. Sem dependência nova; só tabelas novas. TDD; testes focados, `pnpm typecheck`, `pnpm lint`, `pnpm i18n:check` e guardas de `src/`. Duas entregas, cada uma com PR; a B vira mudança própria se o usuário aprovar.

## Entrega A: pastas

**A1. Pasta por setor** (R1, R4)
- `server/host/team-files.ts`: `TeamFilesOptions { root: string; activityPath: string; cap?: number; uploadMax?: number }`; `team-files-host.ts` ajusta a chamada.
- `server/host/unit-files.ts` (novo): `createUnitFiles({ dataDir, reach }): { of(unitId: string): TeamFiles; forBot(botId: string): { unitId: string; name: string; source: string }[]; mayRead(auth, unitId): boolean; mayWrite(auth, unitId): boolean; archive(unitId, path, actor): string; restore(unitId, id, actor): void }`. `reach(botId): string[]` vem da 05.
- Testes: `server/host/unit-files.test.ts` › "outro setor não lê", "atalho e .. recusados", "arquivar e restaurar", "substituir guarda a versão anterior", "membro não substitui o de outro", "teto".

**A2. Rotas** (R2)
- `server/routes/team-files.ts`: extrair os handlers para receber a pasta; `server/routes/unit-files.ts` (novo); `shared/team-files.ts` (`indexState?: "ready" | "partial" | "unsupported" | "failed" | "pending"`).
- `server/identity/route-permissions.ts`, `server/index.ts`.
- Testes: `server/routes/unit-files.test.ts` › "404 para quem não é do setor", "membro arquiva só o que enviou", "script não grava".

**A3. Caixa e prompt** (R1, R3)
- `server/bot-box/plan.ts`: `BoxAudience.sectorFiles?: { unitId: string; source: string }[]`, sempre `ro`; `SECTOR_FILES_IN_BOX = "/sector-files"`.
- `server/host/team-box-scope.ts`, `server/host/cloud-team-host.ts`, linha de prompt em `server/index.ts`.
- Encerrar o processo ocioso em mudança de setor ou alcance, pelo mesmo caminho que hoje recicla por configuração do bot.
- Testes: `server/bot-box/plan.test.ts` › "monta só leitura"; `server/host/unit-files-box.linux.test.ts` › "bot movido não vê a pasta antiga", "não grava". Caixa real pede árvore fora de `/var/tmp` com `node_modules` próprio.

**A4. Tela** (R1)
- `src/components/team-files/TeamFilesPage.tsx`: extrair `FileBrowser({ base: string; canWrite: boolean })`.
- `src/components/studio/nodes/SectorFiles.tsx`, no nó Informações da 03; aviso na prévia de mover (`PreviewBody.tsx`); `src/locales/*`.
- Testes: `src/components/studio/nodes/SectorFiles.dom.test.ts` › "sem escrita não envia", "arquivar com desfazer".

**A5. Envio pela conversa** (R8)
- Ações `send`, `read`, `archive` e `replace` de Informações em `server/host/person-sector-host.ts` (da 14), a partir do anexo da própria mensagem da pessoa.
- Testes: `server/person-sector.e2e.test.ts` › "an attached file goes to the sector under the person's name".

## Entrega B: base de documentos

**B1. Extração** (R6)
- `server/documents/extract.ts` e `extract.worker.ts`: `extractText(path: string): Promise<{ state: "ready" | "partial" | "unsupported" | "failed"; reason?: string; chunks: { page: number | null; text: string }[] }>`.
- Testes: `server/documents/extract.test.ts` › "pdf com páginas", "docx", "corrompido", "grande é parcial", "prazo".

**B2. Índice** (R4, R5)
- `server/message-db-documents.ts`: `ensureDocumentIndex(db)`, `indexDocument(unitId, path, sha256, chunks)`, `removeDocument(unitId, path)`, `searchDocuments(unitIds: string[], query, limit): { hit: string; unitId; path; page; snippet }[]`.
- `server/message-db.ts`, `server/message-db-forget.ts`; `server/documents/indexer.ts` (fila de um e conferência na partida).
- Testes: `server/message-db-documents.test.ts` › "acha sem acento", "arquivado não volta"; `server/documents/indexer.test.ts` › "partida refaz o que difere".

**B3. Ferramenta** (R5, R7)
- `server/drivers/agents-catalog.ts` e goldens: `document_search { query: string; limit?: number; hit?: string }`.
- `server/identity/internal-route-permissions.ts`, rota em `server/routes/internal-documents.ts`; `server/turn-taint.ts` (tipo `document`).
- Testes: `server/routes/internal-documents.test.ts` › "alcance vem do bot", "marca a conversa", "instrução no texto volta como dado"; `agents-catalog` goldens › "sem documento, sem ferramenta".

**B4. Estado na tela** (R6): selo por arquivo em `FileBrowser`. Teste no DOM › "mostra sem busca e não lido".

**Fecho** (cada entrega): ADR, charters, `DESIGN.md` 18, registro, ledger, relatório, capturas Midnight e Daylight, larga e estreita; conferência com a fixture de `docs/verification/`.

## Ordem e paralelo

A1 → A2 e A3 em paralelo → A4 e A5. B1 e B2 podem andar junto de A. B3 depois de A1 e B2. B4 depois de A4 e B2.

## Disputa com outras mudanças do Studio 2

| Arquivo | Com |
| --- | --- |
| `server/index.ts`, `route-permissions.ts`, `src/locales/*` | todas, inclusive 07 |
| alcance por setor (`reach`), `cloud-team-host.ts` | 05 (dona) |
| `agents-catalog.ts` e goldens | 04, 05, 14 |
| `PreviewBody.tsx`, nó Informações, painel do setor | 03, 04, 05 |
| uso de disco na engrenagem | 06 |

## Efeitos

Pasta `unit-files/`, duas tabelas e seus índices. Nada é apagado. Commits e PR conforme `AGENTS.md`.
