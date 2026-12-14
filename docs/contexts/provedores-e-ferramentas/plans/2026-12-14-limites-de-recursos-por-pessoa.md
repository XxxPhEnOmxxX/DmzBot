# Plano — Limites por pessoa de conexões e upload (2026-12-14-17)

> Execução por um executor do canvas, uma tarefa por vez, numa sessão limpa por tarefa. O orquestrador revisa cada commit antes da tarefa seguinte, e o Code Review aprova o fechamento. Sem subagentes. Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** teto de conexões de eventos e limites diários de upload por pessoa no modo servidor.

**Spec:** [2026-12-14-limites-de-recursos-por-pessoa](../specs/2026-12-14-limites-de-recursos-por-pessoa.md). **Grilling:** [Q250 a Q260](../../../../.superpowers/sdd/2026-12-14-17-limites-de-recursos-por-pessoa/grilling.md).

**Stack:** Node 24, TypeScript, React, Vitest, Oxlint. Nenhuma dependência nova.

**Quando:** depois da 2026-12-14-02 (`usageCaps.profiles`/`people`, `server/person-caps.ts`, cartão “Limites por pessoa”) e antes da 2026-12-13-06 (Q260). A Tarefa 0 confere.

## Restrições globais

- **Escopo:** só o da spec; nada de turnos.
- **`server/index.ts`:** só ligações de uma linha; a catraca de tamanho não sobe.
- **Modo local intacto:** os limites valem só com `DMZ_MODE=server`.
- **Chave da pessoa:** sempre `p_`.
- **Commits** `tipo(contexto): resumo (2026-12-14-17)`, autoria Isaque Gonsalves, sem coautoria. Testes vermelhos vistos antes. Vitest com `--maxWorkers=2`.

## Tarefas

### Tarefa 0: base

- [ ] Conferir que a 2026-12-14-02 está `entregue` (esquema `usageCaps.profiles`/`people`, `effectivePersonCaps`, a rota e o cartão).
- [ ] Worktree `.claude/worktrees/2026-12-14-17-limites-de-recursos-por-pessoa`, branch `dev/2026-12-14-17-limites-de-recursos-por-pessoa`, da `main`; `pnpm install --frozen-lockfile`; linha `em andamento`.
- [ ] Refazer no código atual os pontos do inventário (`/api/events`, `event-feed.ts`, `sse-fanout.ts`, `live-events.ts`, as três rotas de upload, `member-uploads.ts`, `usage-caps-config.ts`) com `arquivo:linha`, no ledger.

### Tarefa 1: configuração

**Arquivos:** `server/usage-caps-config.ts`, `server/person-limits.ts` (novo) e testes; `server/config-permissions.ts` se o tipo pedir.

- [ ] **Testes vermelhos:** `usageCaps.resources` aceito e validado (`maxStreams` inteiro de 1 a 200; bytes e arquivos inteiros positivos); campo da pessoa vence o do perfil; sem configuração `maxStreams = 10`; dono 50 e sem upload; gravação só com `usage.manage`; Atividade `budget.update`.
- [ ] Implementar. Commit `feat(provedores): configuração dos limites de recursos por pessoa (2026-12-14-17)`.

### Tarefa 2: teto de conexões no servidor

**Arquivos:** `server/person-streams.ts` (novo), `server/routes/event-feed.ts`, `server/sse-fanout.ts` se preciso, ligação em `server/index.ts`; testes.

- [ ] **Testes vermelhos:** a conexão acima do teto fecha a mais antiga da mesma pessoa com `stream_replaced` (SSE) e 4001 (WebSocket); outra pessoa intacta; token de script conta para a pessoa dona; toda forma de fechamento solta a vaga; modo local sem teto.
- [ ] Implementar. Commit `feat(servidor): teto de conexões de eventos por pessoa (2026-12-14-17)`.

### Tarefa 3: cliente que não religa no motivo

**Arquivos:** `src/lib/live-events.ts` e a faixa que mostra o estado da conexão; catálogos; testes.

- [ ] **Testes vermelhos:** `stream_replaced` e 4001 não religam e mostram “Aberto em outra janela”; foco ou visibilidade religam; outras quedas religam como hoje.
- [ ] Implementar; `generate-locale --record-hashes`, `i18n:check`. Commit `feat(interface): aba substituída não religa sozinha (2026-12-14-17)`.

### Tarefa 4: limites diários de upload

**Arquivos:** `server/person-uploads.ts` (novo), `server/routes/threads.ts`, `server/routes/browser-viewers.ts`, ligação em `server/index.ts`; testes.

- [ ] **Testes vermelhos:** recusa 429 `upload_cap` com `resetsAt` antes de ler o corpo quando o `Content-Length` passa do limite; contagem pelos bytes reais; corpo sem `Content-Length` cortado ao passar; arquivos por dia; virada do dia UTC; gravação atômica; dono isento; modo local sem limite; frases traduzidas.
- [ ] Implementar. Commit `feat(servidor): limites diários de upload por pessoa (2026-12-14-17)`.

### Tarefa 5: uploads simultâneos no navegador

**Arquivos:** `server/routes/browser-viewers.ts` ou módulo próprio; testes.

- [ ] **Testes vermelhos:** terceiro `browser/upload` simultâneo da mesma pessoa recebe 429 `upload_busy`; outra pessoa passa; a vaga solta em sucesso, erro e cancelamento.
- [ ] Implementar. Commit `feat(servidor): no máximo dois envios do navegador por pessoa (2026-12-14-17)`.

### Tarefa 6: tela

**Arquivos:** o cartão “Limites por pessoa” da 2026-12-14-02, catálogos, testes de componente.

- [ ] **Testes vermelhos:** campos de conexões, MB por dia e arquivos por dia por perfil e por exceção; vazio como “sem limite” (conexões: “padrão: 10”); gravação pela rota existente.
- [ ] Implementar; `i18n:check`. Commit `feat(interface): limites de conexões e envio na tela de limites (2026-12-14-17)`.

### Tarefa 7: documentação

- [ ] Charter de Provedores e ferramentas (limites por pessoa), a página de limites/gastos em `docs/` e `apps/docs/`, e a nota de que não há limite de turnos por pessoa.
- [ ] Commit `docs(provedores): limites de conexões e upload por pessoa (2026-12-14-17)`.

### Tarefa 8: fechamento

- [ ] Conferir na tela pela skill `verify-dmz` (modo servidor, duas pessoas sintéticas): a aba substituída, a recusa de upload e o cartão.
- [ ] Ledger e relatório; linha `entregue` com o link do PR.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` e as baterias tocadas; push; PR em rascunho com `full-ci`; pronto uma vez; CI verde.
- [ ] Code Review do agente #8; correções até APROVADO; merge pela ADR 0006.
