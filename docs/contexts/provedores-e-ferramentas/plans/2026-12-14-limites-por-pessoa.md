# Plano — Limites de gasto e tokens por pessoa no modo servidor (2026-12-14-02)

> Execução por um executor do canvas, uma tarefa por vez, numa sessão limpa por tarefa. O orquestrador revisa cada commit antes da tarefa seguinte, e o Code Review aprova o fechamento. Sem subagentes. Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** no modo servidor, limites de gasto e tokens por pessoa, por dia e por mês, com padrão por perfil e exceção por pessoa, o próprio consumo visível e o teto de bancos DuckDB pela memória. O modo local fica como está.

**Spec:** [2026-12-14-limites-por-pessoa](../specs/2026-12-14-limites-por-pessoa.md). **Grilling:** [Q206 a Q220](../../../../.superpowers/sdd/2026-12-14-02-limites-por-pessoa/grilling.md).

**Stack:** Node 24, TypeScript, zod, React, Vitest e Oxlint. Nenhuma dependência nova.

**Quando:** pela [ordem](../../../changes/decisions.md#ordem-depois-da-04), depois do merge da 2026-12-13-05 (o `actor` do turno e o `createdBy` de rotinas e webhooks) e da 2026-12-14-13 (as camadas DuckDB por pessoa e sala). A Tarefa 0 confere isso.

## Restrições globais

- **Escopo:** só o da spec. Turnos, upload e conexões por pessoa são da 2026-12-14-17; as mensagens antigas em inglês, de uma correção própria.
- **Modo local intacto:** sem `DMZ_MODE=server`, nada muda além do teto de DuckDB (que não muda o comportamento visível). A bateria de consumo (`server/spend*.test.ts`, `server/usage-caps*.test.ts`, `server/host/usage-cap-gate.test.ts`, `server/usage-ledger*.test.ts`, `server/usage-attribution*.test.ts`, `src/components/Usage*.test.ts`) passa sem mudar expectativa.
- **Arquivos quentes:** `server/index.ts` só recebe ligações de uma linha; a lógica mora em módulos (`server/usage-caps.ts`, `server/host/usage-cap-gate.ts`, `server/person-caps.ts` novo). A catraca de tamanho do `index.ts` não sobe.
- **Commits** `tipo(contexto): resumo (2026-12-14-02)`, autoria Isaque Gonsalves, sem coautoria. Testes vermelhos vistos antes de cada implementação. Vitest com `--maxWorkers=2` e só os arquivos focados.

## Detalhes que o plano fixa

1. `server/person-caps.ts` (novo): `effectivePersonCaps(caps: UsageCapsConfig, person: { key: string; profileId: string | null; profileKind: "owner" | "admin" | "member" | "company" | null }): PersonCaps | null`, que devolve `null` para o dono e para quem não tem limite, e aplica a exceção campo a campo sobre o perfil.
2. `UsageRow.person?: string` (chave `p_`), gravado por `attributeUsage` a partir do `actor` do turno; trabalhos laterais herdam do pai.
3. `usageCaps.profiles` e `usageCaps.people` no esquema de `server/usage-caps-config.ts`, opcionais, com o mesmo formato de teto.
4. O portão (`server/host/usage-cap-gate.ts`) ganha `personRefusal(person, language)`, chamado ao lado de `assertTurn` e `refusal`, ignorando `stops`.
5. Recusa: `{ code: "spend_cap", scope: "person", resetsAt, errorKey: "serverError.usage.personCap", errorParams: { period, limit, resetsAt } }`.
6. `GET /api/usage/me` em `server/routes/usage-me.ts`, linha `base` em `route-permissions.ts`, 404 fora do modo servidor.
7. Orçamento DuckDB: `DMZ_DUCKDB_TOTAL_MEMORY_FRACTION` (padrão `0.5`), em `server/data/engine.ts`.

## Tarefas

### Tarefa 0: base

- [ ] Conferir que a 2026-12-13-05 e a 2026-12-14-13 estão `entregue` na `main` e que existem `turnActorOf`, `createdBy` em rotinas e webhooks e `layerId` no motor de dados. Uma falta para a execução.
- [ ] Worktree `.claude/worktrees/2026-12-14-02-limites-por-pessoa`, branch `dev/2026-12-14-02-limites-por-pessoa`, a partir da `main`; `pnpm install --frozen-lockfile`.
- [ ] Refazer no código atual os pontos do inventário (registro, atribuição, motor de tetos, portão, recusas, rotas e telas de consumo, motor de dados) com `arquivo:linha`, e anotar no ledger.
- [ ] Conferir como a versão anterior lê um `config.json` com `usageCaps.profiles` e `usageCaps.people` (esquema `.strict()`) e anotar no ledger.
- [ ] Ledger com o quadro das tarefas, a folga da catraca do `index.ts` e a bateria de consumo passando. Linha da 14-02 `em andamento`.

### Tarefa 1: pessoa no registro de uso

**Arquivos:** `server/usage-ledger.ts`, `server/usage-attribution.ts` e testes; a ligação do `actor` em `attributeUsage` (`server/index.ts`, uma linha).

- [ ] **Testes vermelhos:** linha nova com `person` pelo `actor` da mensagem, da rotina e do webhook (`createdBy`); repasse com a pessoa de origem; turno sem pessoa sem `person`; trabalho lateral herda do pai; modo local sem `person`; linhas antigas lidas sem erro.
- [ ] Implementar. Commit `feat(provedores): pessoa no registro de uso (2026-12-14-02)`.

### Tarefa 2: limites por perfil e por pessoa no config

**Arquivos:** `server/usage-caps-config.ts`, `server/person-caps.ts` (novo) e testes; `server/config.ts` (só o comentário de `budgets`, Q213).

- [ ] **Testes vermelhos:** esquema aceita `profiles` e `people` e recusa campos estranhos; limite efetivo campo a campo; dono isento mesmo configurado; perfil apagado sem efeito; sem configuração, sem limite.
- [ ] Implementar. Commit `feat(provedores): limites de gasto por perfil e por pessoa (2026-12-14-02)`.

### Tarefa 3: soma por pessoa e portão

**Arquivos:** `server/usage-caps.ts`, `server/host/usage-cap-gate.ts` e testes; ligações de uma linha em `server/index.ts` nos pontos do portão.

- [ ] **Testes vermelhos:** soma por pessoa em USD e tokens, dia e mês UTC, com cache e linhas em memória; recusa de mensagem, sala, rotina (`missed`), webhook (429) e repasse (texto ao modelo) com a pessoa no limite; o menor dos três tetos vale e a recusa nomeia o que bateu; `stops` não afeta o limite pessoal; o dono nunca é recusado; trabalhos laterais não recusados.
- [ ] Implementar. Commit `feat(provedores): portão do limite pessoal de gasto (2026-12-14-02)`.

### Tarefa 4: recusa, avisos e Atividade

**Arquivos:** `server/host/usage-cap-gate.ts`, `server/user-errors.ts` e catálogos; marcas em `cap-notices.json`; `server/admin-activity.ts` se o diff de `budget.update` não cobrir os mapas novos.

- [ ] **Testes vermelhos:** 409 com `scope: "person"`, `errorKey` e `errorParams`; frases em `en` e `pt-br`, sem “dono” nem “admin”; avisos de 80 % e 100 % uma vez por limite, período e pessoa, entregues à pessoa e a `usage.manage`, sem conversa; `budget.update` com antes e depois de `profiles` e `people`; nenhuma linha de auditoria na recusa.
- [ ] Implementar; `node scripts/generate-locale.mjs --record-hashes` e `pnpm i18n:check`. Commit `feat(provedores): recusa e avisos do limite pessoal (2026-12-14-02)`.

### Tarefa 5: o próprio consumo

**Arquivos:** `server/routes/usage-me.ts` (novo) e teste; `server/identity/route-permissions.ts` (linha `base`); registro da rota.

- [ ] **Testes vermelhos:** a pessoa lê só o próprio consumo, limites e `resetsAt`; dono com `exempt: true`; 404 fora do modo servidor; sem sessão, 401; a catraca de rotas passa.
- [ ] Implementar. Commit `feat(provedores): rota do próprio consumo (2026-12-14-02)`.

### Tarefa 6: telas

**Arquivos:** `src/components/` (cartão “Limites por pessoa” em Gastos; página “Meu consumo” em Configurações), `src/components/settings/settings-index.ts`, catálogos, `identity-preview`, `DESIGN.md` se houver padrão novo.

- [ ] **Testes vermelhos** de componente e estado, com respostas simuladas: padrão por perfil e exceções (adicionar, editar, remover), dono isento, estados carregando, vazio, erro, salvando e salvo; “Meu consumo” com e sem limite; a página só no modo servidor; teclado e leitor de tela; alvos de 44 px no estreito.
- [ ] Implementar seguindo `DESIGN.md` com Impeccable; galeria em Marinho e Marfim, larga e estreita; catálogos. Commit `feat(interface): limites por pessoa e meu consumo (2026-12-14-02)`.

### Tarefa 7: teto de bancos DuckDB

**Arquivos:** `server/data/engine.ts` e teste; frase traduzida da recusa.

- [ ] **Testes vermelhos** com a memória da máquina injetada: abrir além do orçamento fecha a instância parada há mais tempo; com todas em consulta, a abertura é recusada com a frase, sem lançar no processo; a fração da variável de ambiente vale; modo local com uma camada por bot sem mudança visível.
- [ ] Implementar. Commit `feat(servidor): orçamento de memória dos bancos de dados (2026-12-14-02)`.

### Tarefa 8: e2e do modo servidor

**Arquivo:** `server/identity/person-caps.e2e.test.ts` (novo).

- [ ] Ana com limite de perfil recusada ao passar, com a frase e o `resetsAt`; Carla sem limite segue; exceção do Beto vale; Diego (dono) nunca recusado; rotina da Ana não roda no limite; repasse da Ana conta para ela; `/api/usage/me` só da própria pessoa; avisos à Ana e a `usage.manage`; mudança de limite na Atividade.
- [ ] Commit `test(provedores): e2e dos limites por pessoa no modo servidor (2026-12-14-02)`.

### Tarefa 9: conferência e documentos

- [ ] Conferir na tela, numa instância isolada (skill `verify-dmz`), o cartão de limites, “Meu consumo”, a recusa e os avisos, em `pt-br`.
- [ ] Charter de Provedores e ferramentas (limites por pessoa, o risco da Q220 e o da volta de versão, se houver) e de Servidor e conversas (teto de DuckDB). Commit `docs(provedores): limites por pessoa nos charters (2026-12-14-02)`.

### Tarefa 10: fechamento

- [ ] Ledger e relatório; linha `entregue` com o link do PR.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` e a bateria de consumo; push; PR em rascunho com `full-ci`; pronto uma vez; CI verde.
- [ ] Code Review do agente #8; correções e nova revisão até APROVADO; merge pela ADR 0006.

## Efeitos e segurança

- Ninguém lê o consumo de outra pessoa sem `usage.manage`; o dono não é travado; o registro guarda a chave `p_`, não o e-mail, para a pessoa.
- O teto de DuckDB troca a queda do processo por uma recusa de abertura.
- `config.json` e o registro de uso são aditivos; o comportamento da versão anterior diante dos campos novos fica no ledger (Tarefa 0).

## Verificação e entrega

- Cada critério de aceite da spec tem um teste (Tarefas 1 a 8) e a conferência na tela (Tarefa 9).
- O CI do PR roda com `full-ci`; o que só roda em Linux fica provado pelo CI.
- O merge segue a ADR 0006: CI verde, `main` atual na branch, linha `entregue`, ledger e relatório commitados, nenhuma revisão aberta.
