# Plano — Tabelas de dados por pessoa e por sala (2026-12-14-13)

> Execução inline, uma tarefa por vez, na ordem. O orquestrador revisa cada commit. Sem subagentes.

**Objetivo:** cumprir a [spec](../specs/2026-12-14-dados-por-camada.md): um banco e uma folha por camada, e nenhum caminho que alcance a camada de outra conversa.

**Decisões:** [registro da mudança](../../../changes/registro/2026-12-14-13.md) e [grilling](../../../../.superpowers/sdd/2026-12-14-13-dados-por-camada/grilling.md). **Arquitetura:** [ADR 0011](../../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md), emendada na Tarefa 1.

**Stack:** a do projeto. Nenhuma dependência nova.

**Aprovação:** Q485, em 2026-12-22, com o desvio da Q138 nas pastas de carga e de export.

**Quando:** depois do merge da 2026-12-22-03, com o aviso do orquestrador. A Tarefa 0 confere.

## Restrições globais

- **Escopo:** só o da spec. Teto de memória, aba na sala, download, limpeza e tabelas comuns têm mudança própria.
- **TDD:** o teste vermelho é visto antes de cada implementação, e o corpo do commit diz qual falhou.
- **Depois de cada tarefa:** `pnpm lint`, `pnpm typecheck` e `pnpm exec vitest run <testes da tarefa>`. Cada commit compila e passa.
- **`server/index.ts`** só recebe ligações; a catraca de tamanho não sobe.
- **Dados de teste:** pessoas em `@example.test` ou `@acme.test` e rótulos neutros (pessoa A, pessoa B). Nunca `/srv/dmzbot-teste`, nunca modelo real.
- **Commits:** `tipo(contexto): resumo (2026-12-14-13)`, autoria de Isaque Gonsalves, sem coautoria.
- **Desvio relevante** da spec para a execução e volta ao orquestrador.

## Detalhes que o plano fixa

1. **Módulo da camada:** `server/data/layer.ts` exporta `createDataLayer({ audienceOf, nobody })`, com `of(botId, threadId): { id, audience, scope }`.
2. **Chaves:** `DataEngine.forBot` e `DataSheetRegistry.for` recebem o id da camada. A folha recebe também `botId` e `scope`, para que `sheet.botId` continue sendo o do bot.
3. **Entrega:** `broadcast(payload, { audience })`; o `ReplayFrame` guarda `audience`; `streamJson` pergunta a um método novo de `VisibleSet`, `seesAudience(botId, audience)`, extraído de `audienceShows` sem mudar a regra das conversas.
4. **Rota:** `DataRouteDeps` ganha `conversation(auth, botId, threadId)`, que devolve a camada ou `null`; `null` é sempre o mesmo 404.
5. **Pastas** (Q485): `server/data/folders.ts` devolve as pastas de carga e de export de uma conversa. A carga usa o que a 2026-12-22-03 criou em `server/data/files.ts`, sem a pasta comum do bot.

## Tarefas

### Tarefa 0: base

- [ ] Conferir a 2026-12-22-03 na `main`, trazer a `main` para a branch e reler `server/data/`. Se as interfaces citadas aqui mudaram, ajustar o plano no ledger.
- [ ] Refazer no código entregue as provas de 22/12: os casos de arquivo passam, inclusive por VIEW gravada, e os de camada continuam vermelhos. Um caso de arquivo vermelho para a execução.
- [ ] Registro `em andamento`; `ledger.md` criado. Commit `docs(changes): 2026-12-14-13 em andamento (2026-12-14-13)`.

### Tarefa 1: emenda da ADR 0011

- [ ] Na seção 2, item novo: as tabelas de dados de um bot seguem a audiência da conversa, uma camada por pessoa e uma por sala; aba, turno, páginas, atualizações, carga e export resolvem a camada pela conversa; o banco comum anterior não é lido nem migrado. Em Riscos: cada camada aberta é uma instância DuckDB, com teto na 2026-12-22-06.
- [ ] Commit `docs(servidor): emenda da ADR 0011 com as tabelas de dados (2026-12-14-13)`.

### Tarefa 2: camada

**Arquivos:** `server/data/layer.ts` e `layer.test.ts` (novos).

- [ ] **Vermelho:** pessoa, sala, `BOT_MANAGERS_KEY` e ninguém dão a camada e o `scope` da tabela da spec; nunca sai o id puro do bot; o `scope` não contém a chave da pessoa.
- [ ] Implementar. Commit `feat(servidor): camada de dados pela audiência da conversa (2026-12-14-13)`.

**Prova:** a regra da camada, isolada.

### Tarefa 3: folha e entrega

**Arquivos:** `server/data/sheet.ts`, `server/bot-visibility.ts`, `server/host/sse-replay.ts`, a opção de `broadcast` em `server/index.ts`, `packages/phone-protocol/src/data-surface.ts` (`scope`) e os testes.

- [ ] **Vermelho:** duas camadas do mesmo bot não dividem cartões nem contador; a folha traz o id do bot e o `scope`; `seesAudience` para pessoa, sala, quem gerencia bots e ninguém; quem deixou de ler o bot não recebe nem a própria; a repetição do stream aplica a mesma regra; a audiência não aparece no quadro.
- [ ] Implementar, mantendo verdes os testes de visibilidade das conversas. Commit `feat(servidor): folha de dados por camada e entregue só à audiência (2026-12-14-13)`.

**Prova:** o critério 1 no stream e o 7.

### Tarefa 4: turno, páginas e prompt

**Arquivos:** a rota interna de dados e o `dropResult` em `server/index.ts`, `server/routes/bot-page-rpc.ts`, `server/data-prompt.ts`, `server/data/instructions.ts`, `server/data/tools.ts` (descrições) e os testes, inclusive o golden `server/drivers/agents-catalog-goldens/`, se mudar.

- [ ] **Vermelho:** a rota interna abre a camada da conversa da capacidade; `dmzbot.data.query` abre a de `call.threadId`; `dropResult` apaga na camada certa; com dados só na camada de A, a conversa de B sem pedido de dados recebe a linha curta (158 bytes) e a de A, o guia.
- [ ] Implementar. O guia e as instruções não crescem em bytes. Commit `feat(servidor): turno, páginas e prompt de dados pela conversa (2026-12-14-13)`.

**Prova:** o critério 1 no turno e na página, o 4 e o 8.

### Tarefa 5: rotas e cliente

**Arquivos:** `packages/phone-protocol/src/data-surface.ts` (`DATA_ROUTES`), `server/data/routes.ts`, a ligação em `server/index.ts`; `src/state/store.tsx`, `src/components/data/DataPanel.tsx`, `DataGrid.tsx`, `DataChart.tsx`, `DataCard.tsx`, `InlineDataChart.tsx`, `src/components/DataResultChip.tsx`, `ChatView.tsx`, `GroupView.tsx`; os testes deles, `server/data/data.e2e.test.ts` e `scripts/verify-data.ts`.

- [ ] **Vermelho no servidor:** 400 sem conversa; o mesmo 404 para conversa de outro bot, de sala sem o bot e que a pessoa não vê; nenhuma recusa abre banco; cada rota, inclusive a da imagem, usa a camada da conversa.
- [ ] **Vermelho no cliente:** duas folhas do mesmo bot com `scope` diferente convivem; um quadro de outra camada não muda a aba aberta; trocar de conversa carrega a folha certa; o gráfico na mensagem usa a conversa dela, e uma falha numa conversa não marca a outra; em sala o chip não mostra “Abrir em Dados” e mantém título, SQL e gráfico.
- [ ] Implementar servidor e cliente no mesmo commit, porque `DATA_ROUTES` é um só. Commit `feat(servidor): aba Dados pela conversa aberta (2026-12-14-13)`.

**Prova:** os critérios 1 e 3 na aba.

### Tarefa 6: permissões das rotas

**Arquivos:** `server/identity/route-permissions.ts`, `server/identity/route-gate.test.ts` e a catraca `scripts/testing/route-permission-ratchet.test.ts`.

- [ ] **Vermelho:** sem permissão administrativa, `run`, `cancel`, `cards/:id` (PATCH e DELETE), `stats`, `histogram` e `export` funcionam na própria conversa e dão 404 na de outra pessoa.
- [ ] Declarar como `base`. Só depois da Tarefa 5, que põe a conferência da conversa. Commit `feat(identidade): aba Dados para quem vê a conversa (2026-12-14-13)`.

**Prova:** o critério 5.

### Tarefa 7: pastas de carga e de export

**Arquivos:** `server/data/folders.ts` e teste (novos), `server/data/files.ts` ou a ligação dele, `dataExportRoots` sai de `server/index.ts`.

- [ ] **Vermelho:** carregam o arquivo da pasta da conversa e o anexo dela; não carregam o anexo de outra conversa, a pasta comum do bot nem `bots/<outra camada>/`; o export cai na pasta da conversa, ou na da camada quando a de trabalho é configurada; caminho em Downloads, na pasta configurada ou na comum é recusado.
- [ ] Implementar. Commit `feat(servidor): carga e export de dados nas pastas da conversa (2026-12-14-13)`.

**Prova:** o critério 6.

### Tarefa 8: e2e de privacidade e medição

**Arquivo:** `server/data/per-layer.e2e.test.ts` (novo), sobre `server/testing/identity-server.ts`, a partir da prova de 22/12.

- [ ] Pessoas A e B, dono, alguém com `bots.manage`, um bot e uma sala: os critérios 1 a 7 pelo servidor real, com stream ao vivo e repetido. Conferir que o teste falha na `main` anterior.
- [ ] Medir no motor real a abertura e a reabertura de uma camada, pequena e com 1 milhão de linhas, antes e depois; anotar no ledger. Uma reabertura acima de 500 ms volta ao orquestrador.
- [ ] Commit `test(servidor): privacidade das tabelas de dados por camada (2026-12-14-13)`.

### Tarefa 9: tela e documentos

- [ ] Pela skill `verify-dmz`, com `scripts/verify-data.ts` e a fixture com duas pessoas: a aba nas duas conversas e o resultado em sala sem o botão, em Marinho e Marfim, 1440 e 390 px. Fotos em `docs/pr-screenshots/2026-12-14-13-dados-por-camada/`. O que não pôde ser visto vai ao ledger.
- [ ] Charter de Servidor e conversas: sai o risco das tabelas comuns; entram as camadas de dados nos dados por pessoa e os riscos de memória (2026-12-22-06) e de pastas que sobram (2026-12-22-08). A linha 4.2.1 do `asvs-l2.md` deixa de citar as tabelas. Roteiros em `docs/verification/identity.md` e `data.md`.
- [ ] Commit `docs(servidor): charter e roteiros das tabelas por camada (2026-12-14-13)`.

### Tarefa 10: fechamento

- [ ] Revisão do diff inteiro contra a spec; `ledger.md` e `report.md`; registro `entregue`, com o PR.
- [ ] `main` atual na branch e gate local: `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` e os testes focados de todas as tarefas.
- [ ] PR com `--repo XxxPhEnOmxxX/DmzBot`, `full-ci` e merge conforme o `AGENTS.md` e [`pull-requests.md`](../../../changes/pull-requests.md).

## Efeitos e segurança

- **Dados:** pastas novas `bots/<bot>--member-*` e `bots/<bot>--room-*`. O banco comum antigo não é lido nem apagado. Nenhuma migração e nenhuma exclusão.
- **Custo:** 752 bytes a menos por turno, cerca de 190 tokens, nas conversas sem dados de bots que já têm dados em outra camada. Latência de abertura por camada, medida na Tarefa 8.
- **Serviços, dependências, plugins e subagentes:** nenhum.
- **Git:** só o que o `AGENTS.md` libera com o plano aprovado.

## Verificação e entrega

- **Testes focados:** os citados em cada tarefa, mais `server/data/`, `server/bot-visibility*.test.ts`, `server/data-prompt.test.ts`, `server/routes/bot-page-rpc.test.ts`, `src/components/data/`, `src/components/DataResultChip*.test.ts` e `src/state/data-sheets.test.ts`.
- **Tamanho estimado:** 25 a 30 arquivos, com os testes, num PR.
- **Saída:** o teste do usuário no ambiente funcional, que marca a mudança como `verificada`.
