# Plano — Tabelas de dados por pessoa e por sala no modo servidor (2026-12-14-13)

> Execução por um executor do canvas, uma tarefa por vez, na ordem abaixo. O orquestrador revisa cada commit e devolve as correções ao mesmo executor antes da tarefa seguinte. Sem subagentes. Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** no modo servidor, o banco DuckDB e a folha da aba Dados de um bot passam a existir um por pessoa e um por sala, pela audiência da conversa. Nenhum caminho (aba, turno, página, atualização, export) alcança a camada de outra conversa. O modo local fica como está.

**Arquitetura aprovada:** [ADR 0011](../../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md), emendada na Tarefa 1, e a [spec](../specs/2026-12-14-dados-por-camada.md). Fonte das decisões: [grilling](../../../../.superpowers/sdd/2026-12-14-13-dados-por-camada/grilling.md), Q126 a Q139.

**Stack:** Node 24, TypeScript, DuckDB (`@duckdb/node-api`, já no lockfile), zod, React, Vitest e Oxlint. Nenhuma dependência nova.

**Quando:** depois do merge da 2026-12-13-05 e antes da 2026-12-14-02 (Q137).

## Restrições globais

- **Escopo:** só o da spec. Sem teto de bancos abertos (fica para a 2026-12-14-02), sem migração do banco antigo e sem mudança visual.
- **Modo local intacto:** sem `DMZ_MODE`, nenhum comportamento, arquivo ou rota muda. Os testes atuais de `server/data/` e `src/components/data/` passam. Só mudam a assinatura de `DATA_ROUTES` e as chamadas dela.
- **TDD em toda tarefa de produto:** o teste vermelho é escrito e rodado antes da implementação, e o corpo do commit diz qual teste falhou antes.
- **Depois de cada tarefa:** `pnpm lint`, `pnpm typecheck` e `pnpm vitest run <testes da tarefa>`. Cada commit compila e passa. `pnpm test` inteiro não roda na máquina.
- **`server/index.ts` não cresce** além do número da catraca (`scripts/testing/file-size-ratchet.test.ts`). A lógica nova vai para `server/data/` e `server/host/`, e o `index.ts` só liga as peças.
- **Catraca de rotas:** toda linha mudada em `server/identity/route-permissions.ts` passa em `scripts/testing/route-permission-ratchet.test.ts` e em `server/identity/route-gate.test.ts`.
- **Segredos:** nenhum teste, log ou commit tem dado real. Pessoas sintéticas em `@acme.test`.
- **Greps:** `git grep`, porque os worktrees em `.claude/worktrees/` têm cópias antigas.
- **Commits:** locais, ao fim de cada tarefa, `tipo(contexto): resumo (2026-12-14-13)`, com autoria de Isaque Gonsalves <isaquegonsalves00@gmail.com> e **sem coautoria** (nada de `Co-Authored-By`). O executor não faz push nem mexe no PR antes da Tarefa 12.
- **Dúvida fora do plano:** o executor para e descreve a dúvida ao orquestrador, com evidência. Não escolhe alternativa.

## Detalhes que o plano fixa

Cumprem a spec sem mudá-la. Se algum não se sustentar no código, a execução para e volta ao orquestrador.

1. **Fonte da audiência:** o `audienceOf(threadId)` do modo servidor é o de `server/host/conversation-person.ts` (sobre `serverThreadAudience`), o mesmo que a memória usa por `server/host/cloud-team-host.ts`. A camada de dados não tem regra própria de audiência.
2. **Módulo da camada:** `server/data/layer.ts` exporta `createDataLayer({ perPerson, audienceOf })`, com `layer(botId, threadId): string` e `scope(botId, threadId): string`. `scope` vale `""` no modo local, `"member"` na camada pessoal (inclusive a de ninguém) e `"room:<sala>"` na de sala.
3. **Pasta:** a camada usa `botFolder(camada)`, ou seja, `bots/<bot>--member-<chave>/` e `bots/<bot>--room-<sala>/`, fora da pasta de trabalho. `DataEngine.forBot` e `DataSheetRegistry.for` recebem a camada sem mudar de nome.
4. **Conversa na rota:** a query `thread`. A rota confere, nesta ordem: o bot existe; no modo servidor há `thread`, senão `400`; a conversa é do bot da rota e a pessoa pode vê-la (a regra de `threadVisible`), senão `404`.
5. **Entrega das atualizações:** a camada pessoal usa `broadcast(..., { person })` com a chave da camada. A camada de sala reusa a checagem de sala que já filtra os quadros `group` por cliente em `streamJson`/`memberPayload` (`server/index.ts`). Se essa checagem não puder ser reusada sem regra nova, o executor para.
6. **Apagar camadas:** uma função `deleteDataLayers(match)` em `server/data/layers-cleanup.ts` fecha as instâncias e apaga as pastas `bots/<bot>--member-<pessoa>`, `bots/<bot>--room-<sala>` ou `bots/<bot>--*`. Falha vai ao log e é repetida na subida seguinte.

## Tarefas

### Tarefa 0: base

- [ ] Worktree `.claude/worktrees/2026-12-14-13-dados-por-camada`, branch `dev/2026-12-14-13-dados-por-camada`, a partir da `main` com a 05.
- [ ] Linha da 2026-12-14-13 em `em andamento`, com os links do grilling, da spec e do plano. Ledger em `.superpowers/sdd/2026-12-14-13-dados-por-camada/ledger.md`.
- [ ] Commit `docs(changes): 2026-12-14-13 em andamento (2026-12-14-13)`.

### Tarefa 1: emenda da ADR 0011

- [ ] Em `docs/architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md`, seção 2, acrescentar o item:
  > 8. As tabelas de dados de um bot (o banco DuckDB e a folha da aba Dados) seguem a audiência: uma camada por pessoa e uma por sala. A aba Dados, o turno, as páginas, as atualizações e o export resolvem a camada pela conversa. O banco comum anterior não é lido nem migrado no modo servidor (2026-12-14-13).
- [ ] Em "Consequências → Riscos", acrescentar: cada camada aberta é uma instância DuckDB; o teto de instâncias abertas fica com a 2026-12-14-02.
- [ ] Commit `docs(servidor): emenda da ADR 0011 com as tabelas de dados por camada (2026-12-14-13)`.

### Tarefa 2: camada de dados

- **Arquivos:** `server/data/layer.ts` (novo) e `server/data/layer.test.ts` (novo).
- **Consome:** `layerId`, `audienceRoom` e `audienceMember` de `server/audience.ts`.
- **Produz:** `createDataLayer` (detalhe 2).
- [ ] **Vermelho:** modo local devolve o bot e `""`; servidor com pessoa devolve `<bot>--member-<chave>` e `"member"`; com sala, `<bot>--room-<sala>` e `"room:<sala>"`; com ninguém, a camada de ninguém e `"member"`; nunca devolve o bot puro no servidor.
- [ ] Implementar e passar.
- [ ] Commit `feat(servidor): camada de dados pela audiência da conversa (2026-12-14-13)`.

### Tarefa 3: contrato e rotas da aba Dados

- **Arquivos:** `packages/phone-protocol/src/data-surface.ts`, `server/data/routes.ts`, `server/data/routes.test.ts`, a ligação em `server/index.ts` (só deps), `src/components/data/DataPanel.tsx`, `DataGrid.tsx`, `DataChart.tsx`, `DataCard.tsx`, `src/state/store.tsx` e os testes deles.
- **Produz:** `DATA_ROUTES.*(botId, threadId, ...)` com `thread=` na query; `DataRouteDeps` com `layer`, `threadOfBot` e `threadVisible`.
- [ ] **Vermelho em `routes.test.ts`:**
  - no servidor, sem `thread` é `400`;
  - com conversa de outro bot ou que a pessoa não vê é `404`;
  - cada rota (`sheet`, `page`, `run`, `cancel`, `card`, `stats`, `histogram`, `export`, `image`) abre `forBot` e `sheets.for` com a camada da conversa;
  - no modo local, `thread` é ignorado e a camada é o bot.
- [ ] Implementar as rotas (detalhe 4) e trocar as chamadas do cliente para passar `bot.threadId`.
- [ ] Commit `feat(servidor): rotas da aba Dados pela conversa (2026-12-14-13)`.

### Tarefa 4: folha e atualizações por camada

- **Arquivos:** `packages/phone-protocol/src/data-surface.ts` (`DataSheet.scope`, `DataBroadcast.scope`), `server/data/sheet.ts`, `server/data/sheet-delivery.ts` (novo, entrega pelo detalhe 5), a ligação em `server/index.ts`, `src/state/store.tsx` (`dataSheets` por bot e `scope`, `openDataResult` com `threadId`), `src/components/DataResultChip.tsx` e os testes.
- [ ] **Vermelho:**
  - folha antiga sem `scope` é lida como `""`;
  - `GET` devolve `scope`;
  - a atualização da camada de A não chega à sessão de B;
  - a de uma sala chega só a quem vê a sala;
  - a de ninguém não chega a ninguém;
  - o store guarda duas folhas do mesmo bot com `scope` diferentes;
  - o atalho do resultado abre o cartão na conversa da mensagem.
- [ ] Implementar e passar.
- [ ] Commit `feat(servidor): folha da aba Dados e atualizações por camada (2026-12-14-13)`.

### Tarefa 5: turno e páginas

- **Arquivos:** o endpoint interno de dados (`DATA_INTERNAL_MCP_PATH` em `server/index.ts`, com a lógica movida para `server/data/` se crescer), `dataIntegration` e `server/data/instructions.ts`, `server/routes/bot-page-rpc.ts`, o `dropResult` do `DataSheetRegistry`, e os testes.
- [ ] **Vermelho:**
  - o endpoint interno abre a camada da conversa da capacidade (`threadId` em `mintInternalCapability`), e não `internalSender.id`;
  - `dmzbot.data.query` abre a camada de `call.threadId`;
  - `dropResult` apaga na camada certa.
- [ ] Implementar e passar.
- [ ] Commit `feat(servidor): turno e páginas leem a camada da conversa (2026-12-14-13)`.

### Tarefa 6: export e carga de arquivos

- **Arquivos:** `dataExportRoots` (sai de `server/index.ts` para `server/data/export-roots.ts`), as rotas e o endpoint interno que o usam, e os testes.
- [ ] **Vermelho:**
  - no servidor, as raízes são só `workspaceDir(camada)`;
  - um caminho na `~/Downloads`, no `bot.cwd` ou na pasta comum do bot é recusado;
  - no modo local, as raízes de hoje continuam.
- [ ] Implementar e passar.
- [ ] Commit `fix(servidor): export e carga de dados só na pasta da camada (2026-12-14-13)`.

### Tarefa 7: apagar camadas

- **Arquivos:** `server/data/layers-cleanup.ts` (novo), `server/host/team-member-left.ts`, a ligação de `group.deleted` e `bot.deleted`, a repetição na subida, e os testes.
- [ ] **Vermelho:**
  - a pessoa que sai leva `bots/<bot>--member-<pessoa>` de cada bot;
  - a sala apagada leva `bots/<bot>--room-<sala>` de cada bot dela;
  - o bot apagado leva `bots/<bot>--*`;
  - uma instância aberta é fechada antes;
  - uma falha é repetida na subida seguinte.
- [ ] Implementar e passar.
- [ ] Commit `feat(servidor): camadas de dados saem com a pessoa, a sala e o bot (2026-12-14-13)`.

### Tarefa 8: permissões das rotas da aba Dados (Q139)

- **Arquivos:** `server/identity/route-permissions.ts`, `server/identity/route-gate.test.ts` e `scripts/testing/route-permission-ratchet.test.ts`.
- [ ] **Vermelho:** uma pessoa sem `bots.manage` chega a `run`, `cancel`, `cards/:id` (PATCH e DELETE), `tables/:table/stats`, `tables/:table/histogram` e `export`.
- [ ] Declarar as rotas como `base` e passar as catracas.
- [ ] Commit `feat(identidade): rotas da aba Dados para quem vê a conversa (2026-12-14-13)`.

### Tarefa 9: e2e de privacidade

- **Arquivo:** `server/data/per-layer.e2e.test.ts` (novo), no molde de `server/identity/per-person.e2e.test.ts`.
- [ ] Cenário com duas pessoas sintéticas (A e B), um bot usado pelas duas e uma sala com A e B:
  - A carrega uma planilha na conversa privada. B não a vê no `GET` da aba, no turno, na página nem nas atualizações.
  - Uma tabela carregada na sala aparece para A e B na conversa da sala e não aparece nas conversas privadas.
  - Ninguém com `bots.manage` ou `server.manage` vê a camada pessoal de outra pessoa.
- [ ] Commit `test(servidor): privacidade das tabelas de dados por camada (2026-12-14-13)`.

### Tarefa 10: conferência na tela

- [ ] Pela skill `verify-dmz`, a fixture isolada em modo servidor com duas pessoas sintéticas: refazer o cenário da Tarefa 9 pela interface.
- [ ] Fotos da aba Dados em Marinho e Marfim, larga (1440 px) e estreita (390 px), em `docs/pr-screenshots/2026-12-14-13-dados-por-camada/`.
- [ ] O que foi visto e o que não pôde ser visto vai ao ledger.
- [ ] Commit `docs(interface): conferência da aba Dados por camada (2026-12-14-13)`.

### Tarefa 11: documentos

- [ ] **Charter de Servidor e conversas:**
  - tirar o risco aberto da 2026-12-14-13;
  - acrescentar as camadas de dados à lista do que é por pessoa;
  - registrar o risco de memória com muitas camadas abertas (teto na 2026-12-14-02).
- [ ] **`docs/verification/identity.md`:** o roteiro da aba Dados por pessoa.
- [ ] Commit `docs(servidor): charter e roteiro das tabelas de dados por camada (2026-12-14-13)`.

### Tarefa 12: fechamento (orquestrador e executor)

- [ ] **Revisão** do diff inteiro da branch contra a spec, pelo orquestrador.
- [ ] **Ledger e relatório:** `ledger.md` com as revisões por tarefa e `report.md` no formato de `docs/contexts/_templates/report.md`.
- [ ] **Registro:** a linha da 14-13 `entregue`, com o link do PR, a spec, o plano e o relatório.
- [ ] **Branch atualizada:** `git merge main` (a `main` local) e `git merge origin/main`. Depois, o gate local: `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` e os testes focados de todas as tarefas.
- [ ] **GitHub:** push da branch, PR em rascunho com `--repo XxxPhEnOmxxX/DmzBot`, auto-fix ligado, label `full-ci` e marcar pronto uma vez. Se o job `static` pedir `verify Windows locally`, rodar no Windows as checagens de [`pull-requests.md`](../../../changes/pull-requests.md) antes de marcar pronto.
- [ ] **CI e merge:** CI vermelho, conflito ou revisão são corrigidos com teste até ficar verde. Com todos os requisitos da ADR 0006, `gh pr merge <n> --merge --repo XxxPhEnOmxxX/DmzBot`.

## Efeitos e segurança

- **Migrações:** nenhuma. `sheet.json` ganha `scope`, lido como `""` quando falta.
- **Dados:** pastas novas `bots/<bot>--member-*` e `bots/<bot>--room-*` no modo servidor. O banco antigo do bot não é lido nem apagado. Os testes usam diretórios temporários e recusam o diretório real (`server/data-dir.ts`).
- **Serviços, dependências e plugins:** nenhum.
- **Subagentes:** nenhum.
- **Git:** só o liberado pelo `AGENTS.md` com o plano aprovado (commits locais, push da branch, PR, `full-ci`, pronto uma vez e merge pela ADR 0006).

## Verificação e entrega

- **Testes focados:** `server/data/` (`layer`, `routes`, `sheet`, `sheet-delivery`, `export-roots`, `layers-cleanup`, `per-layer.e2e`), `server/routes/bot-page-rpc`, `server/host/team-member-left`, `server/identity/route-gate`, as catracas de rotas e de tamanho, `src/components/data/` e `src/state/store`.
- **Gate:** `pnpm lint`, `pnpm typecheck` e `pnpm i18n:check`. O CI completo roda com `full-ci`.
- **Na tela:** a Tarefa 10.
- **Saída:** o teste funcional do usuário no ambiente funcional, que marca a mudança como `verificada`.
